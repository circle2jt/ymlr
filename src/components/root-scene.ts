import chalk from 'chalk'
import { Summary } from 'src/analystic/summary'
import { type AppEvent } from 'src/app-event'
import ENVGlobal from 'src/env-global'
import { GlobalEvent } from 'src/libs/global-event'
import { StyleFactory } from 'src/libs/logger/console/styles/style-factory'
import { LoggerFactory } from 'src/libs/logger/logger-factory'
import { noop } from 'src/managers/constants'
import { TagsManager } from 'src/managers/tags-manager'
import { UtilityFunctionManager } from 'src/managers/utility-function-manager'
import { WorkerManager } from 'src/managers/worker-manager'
import { ElementBaseKeys } from './element.interface'
import { type RootSceneProps } from './root-scene.props'
import { Scene } from './scene/scene'

/** |** Root scene
Root scene file includes all of steps to run
@order 0
@position top
@tag It's a scene file
@example
```yaml
  name: Scene name                  # Scene name
  description: Scene description    # Scene description
  summary: true                     # Show log result after finished
  debug: info                       # Show log when run. Default is info. [silent, error, warn, info, debug, trace, all]
  password:                         # Encrypted this file with the password. To run this file, need to provides a password in the command line
  vars:                             # Declare global variables which are used in the program.
    env: production                 # |- Only the variables which are declared in the top of root scene just can be overrided by environment variables
  env:                              # Set value to environment variable (process.env)
    DEBUG: all
    NODE_ENV: production
    env: dev                        # It overrides to $v.env
    SERVER_NAME:                    # Auto load from process.env
    # - NODE_ENV=production
  envFiles:                         # Load env variable from files (string | string[])
    - .env
    - .env.dev
  varsFiles:                        # Load vars from json or yaml files (string | string[])
    - ./var1.json
    - ./var2.yaml
  runs:                             # Defined all of steps which will be run in the scene
    - echo: Hello world
    - test: test props
  catch:
    - name: handle error here ${ $wps.deref().error }
  finally:
    - name: always handle these steps before exit
```
*/

// const TAG_REGEX = /^[a-zA-Z0-9]/
// export const QUICK_TAG_REGEX = /^([a-zA-Z0-9].*)/
export class RootScene extends Scene {
  override readonly isRootScene = true
  override readonly isScene = true

  private _workerManager?: WorkerManager
  get workerManager() {
    return this._workerManager || (this._workerManager = new WorkerManager(this.logger.clone('worker-manager')))
  }

  readonly backgroundJobs = new Set<Promise<any>>()
  readonly tagsManager = new TagsManager(this)
  readonly globalUtils = UtilityFunctionManager.Instance
  readonly onAppExit = new Set<AppEvent>()
  readonly runDir = process.cwd()

  private resolveBgWaiter?: () => void
  private rejectBgWaiter?: (err: unknown) => void
  private bgError?: unknown

  summary?: boolean

  #summary?: Summary
  #shutdownHandler?: () => void

  #localVars!: Record<string, any>
  override set localVars(vars: Record<string, any>) {
    this.#localVars = vars
  }

  override get localVars() {
    if (!this.#localVars) {
      this.localVars = {}
    }
    return this.#localVars
  }

  protected override get rootScene() {
    return this
  }

  protected override get scene() {
    return this
  }

  constructor({ globalVars, summary, ...props }: RootSceneProps) {
    super(props)
    if (globalVars) {
      this.localVars = globalVars
    }
    this.ignoreEvalProps.push('globalUtils', 'tagsManager', 'runDir', 'onAppExit')
  }

  override async asyncConstructor() {
    await this.handleFile()
    const logger = this.logger.clone('Configurations')
    logger.secret('Environments', [
      'DEBUG',
      'DEBUG_CONTEXT_FILTER',
      'DEBUG_SECRET',
      'MODE',
      'DEBUG_GROUP_RESULT',
      'SAND_SCENE_PASSWORD',
      'PACKAGE_MANAGERS',
      'LOG_FORMAT',
      'DISABLE_LOG_COLOR',
      'DISABLE_LOG_TIMESTAMP',
      'DISABLE_LOG_CONTEXT',
      'DISABLE_LOG_INDENT',
      'DISABLE_LOG_THREAD'
    ].reduce((obj: Record<string, any>, k) => {
      obj[k] = process.env[k]
      return obj
    }, {}))
    logger.secret('Global Configurations', {
      DEBUG: LoggerFactory.DEBUG,
      DEBUG_CONTEXT_FILTER: LoggerFactory.DEBUG_CONTEXT_FILTER,
      DEBUG_SECRET: LoggerFactory.DEBUG_SECRET,
      LOG_STYLE: StyleFactory.Instance.constructor.name,
      TTY: !!chalk.supportsColor,
      MODE: ENVGlobal.MODE,
      DEBUG_GROUP_RESULT: ENVGlobal.DEBUG_GROUP_RESULT,
      SAND_SCENE_PASSWORD: ENVGlobal.SAND_SCENE_PASSWORD,
      PACKAGE_MANAGERS: ENVGlobal.PACKAGE_MANAGERS
    })
    if (this.summary) {
      this.#summary = new Summary(this.proxy)
    }
  }

  pushToBackgroundJob(task: Promise<any>) {
    const tracked = Promise.resolve(task)
      .catch((err) => {
        if (this.bgError === undefined) {
          this.bgError = err
        }
      })
      .finally(() => {
        this.backgroundJobs.delete(tracked)
        if (this.backgroundJobs.size === 0) {
          const resolve = this.resolveBgWaiter
          const reject = this.rejectBgWaiter
          const error = this.bgError
          this.resolveBgWaiter = undefined
          this.rejectBgWaiter = undefined
          this.bgError = undefined
          if (error !== undefined) {
            reject?.(error)
          } else {
            resolve?.()
          }
        }
      })
    this.backgroundJobs.add(tracked)
  }

  private async waitForBackgroundJobs() {
    if (this.backgroundJobs.size === 0) {
      if (this.bgError !== undefined) {
        const error = this.bgError
        this.bgError = undefined
        throw error instanceof Error ? error : new Error(String(error))
      }
      return
    }
    await new Promise<void>((resolve, reject) => {
      this.resolveBgWaiter = resolve
      this.rejectBgWaiter = reject
    })
  }

  override async exec() {
    this.handleShutdown()
    const rs = await super.exec()

    if (this._workerManager) {
      this.pushToBackgroundJob(this._workerManager.exec())
    }
    if (this.backgroundJobs.size > 0 || this.bgError !== undefined) {
      const tm = setInterval(noop, 24 * 60 * 60 * 1000)
      try {
        await this.waitForBackgroundJobs()
      } finally {
        clearInterval(tm)
      }
    }
    return rs
  }

  override async dispose() {
    const proms = [
      super.dispose()
    ]
    try {
      if (this._workerManager) proms.push(this._workerManager.dispose())
      if (this.onAppExit.size) {
        for (const elem of this.onAppExit) {
          proms.push(elem.onAppExit())
        }
        this.onAppExit.clear()
      }
      await Promise.all(proms)
    } finally {
      this.backgroundJobs.clear()
      this.resolveBgWaiter = undefined
      this.rejectBgWaiter = undefined
      this.bgError = undefined
      this.removeShutdownHandlers()
      GlobalEvent.removeAllListeners()
    }
    await this.#summary?.print()
  }

  getTagName(props: any) {
    let tagName: string | undefined
    const keys = Object.keys(props)
    if (ENVGlobal.IS_PROD) {
      return keys.find(key => !ElementBaseKeys.has(key) && props[key] !== undefined && checkTagName(key))
    }
    for (const key of keys) {
      if (!ElementBaseKeys.has(key) && props[key] !== undefined && checkTagName(key)) {
        if (tagName) {
          throw new Error(`Could not declare multiple tags "${tagName}"`)
        }
        tagName = key
      }
    }
    return tagName
  }

  private handleShutdown() {
    this.removeShutdownHandlers()
    const handler = () => {
      void this.dispose().finally(() => {
        process.exit(0)
      })
    }
    this.#shutdownHandler = handler
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGQUIT']) {
      process.once(signal, handler)
    }
  }

  private removeShutdownHandlers() {
    const handler = this.#shutdownHandler
    if (!handler) return
    this.#shutdownHandler = undefined
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGQUIT']) {
      process.removeListener(signal, handler)
    }
  }
}

function checkTagName(name: string) {
  const code = name.charCodeAt(0)
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) // a-z
  )
}
