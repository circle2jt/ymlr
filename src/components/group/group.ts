import assert from 'assert'
import { type AppEvent } from 'src/app-event'
import ENVGlobal from 'src/env-global'
import { GetLoggerLevel } from 'src/libs/logger/logger-level'
import { Sequence } from 'src/libs/sequence'
import { sleep } from 'src/libs/time'
import { cloneDeep } from 'src/libs/variable'
import { noop } from 'src/managers/constants'
import { ElementProxy } from '../element-proxy'
import { type Element, type ElementBaseProps, type ElementClass } from '../element.interface'
import { Scene } from '../scene/scene'
import { GroupShadow } from './group-shadow'
import { type GroupItemProps, type GroupProps } from './group.props'
import { Restartor } from './restartor'

export const QUICK_TAG_REGEX = /^([~;]*)((?:([a-zA-Z0-9].*)|(<-|->)))/

enum ExecReturnCode {
  CONTINUE = 1,
  BREAK = 2,
}

interface ExecOptions {
  shareElemPropsRef?: any
  isPassedCondition?: boolean
  parentState?: any
}

interface IncludeResult {
  idx: number
  runs: Array<ElementProxy<Element>>
}

/** |**  runs
  Group elements
  @example
  ```yaml
    - name: Print all of message
      runs:
        - echo: hello
        - echo: world
        - name: Stop
          runs:
            - exit:
  ```
*/
export class Group<GP extends GroupProps, GIP extends GroupItemProps> implements Element {
  private static readonly MAX_SEQUENCE_CACHE = 200
  private static readonly SequenceRestartJob = new Map<string, Sequence>()

  readonly isRootScene?: boolean
  readonly isScene?: boolean
  readonly ignoreEvalProps = ['isRootScene', 'isScene', 'runs']
  readonly proxy!: ElementProxy<this>

  hideName?: boolean

  protected get scene() {
    return this.proxy.scene
  }

  protected get rootScene() {
    return this.proxy.rootScene
  }

  protected get logger() {
    return this.proxy.logger
  }

  protected get innerScene() {
    return this.scene
  }

  private runs?: GroupItemProps[]

  constructor(props?: GP | GIP[]) {
    this.lazyInitRuns(props)
  }

  lazyInitRuns(props?: GP | GIP[]) {
    if (Array.isArray(props)) {
      this.runs = props
      return
    }

    if (!props) return

    // props = this.normalizeProps(props) as GP

    const { runs, ...otherProps } = props
    this.runs = runs
    globalThis.copyProps(this, otherProps)

    if (runs?.length && !(this instanceof Scene)) {
      console.warn(
        'Should use "runs" in proxy, not in the tag %j',
        this.proxy.tag
      )
    }
  }

  async newElementProxy<T extends Element>(
    nameOrClass: string | ElementClass,
    props: any,
    baseProps: any = {}
  ) {
    const elem = await this.newElement(nameOrClass, props) as T

    if (elem.overrideProxyProps) {
      const overrideProps = elem.overrideProxyProps()
      // baseProps = copyProps(baseProps, overrideProps)
      Object.keys(overrideProps)
        .filter(key => baseProps[key] === undefined)
        .forEach(key => {
          baseProps[key] = overrideProps[key]
        })
    }

    const elemProxy = new ElementProxy(elem, baseProps)

    let tagName =
      baseProps.tag ||
      (typeof nameOrClass === 'string'
        ? nameOrClass
        : ((nameOrClass as any).tag || nameOrClass.name))

    if (elem instanceof InnerGroup) {
      tagName = `${elem.owner.proxy.tag}/inner-group`
    }

    let parent: any =
      this instanceof InnerGroup
        ? this.owner
        : elem instanceof InnerGroup
          ? elem.owner
          : this

    if (parent instanceof GroupShadow) {
      parent = parent.owner
    }

    const innerScene = this.innerScene

    Object.defineProperties(elemProxy, {
      tag: {
        enumerable: false,
        configurable: false,
        writable: true,
        value: tagName
      },
      scene: {
        enumerable: false,
        configurable: false,
        writable: false,
        value: innerScene
      },
      rootScene: {
        enumerable: false,
        configurable: false,
        writable: false,
        value: innerScene.isRootScene ? innerScene : this.rootScene
      },
      parent: {
        enumerable: false,
        configurable: false,
        writable: false,
        value: parent
      },
      _creator: {
        enumerable: false,
        configurable: false,
        writable: false,
        value: this
      }
    })

    const appEvent = elemProxy.$ as any as AppEvent

    if (typeof appEvent.onAppExit === 'function') {
      this.rootScene.onAppExit.add(appEvent)
    }

    if (Object.getOwnPropertyDescriptor(elem, 'innerRunsProxy')) {
      const { name, ...groupProxyProps } = baseProps

      const innerGroupWrapperProxy = await this.newElementProxy(
        InnerGroupWrapper,
        {
          creator: this,
          owner: elem,
          groupProps: props,
          groupProxyProps
        },
        {
          runs: groupProxyProps.runs
        }
      )

      Object.defineProperty(innerGroupWrapperProxy, 'tag', {
        enumerable: false,
        configurable: false,
        writable: true,
        value: `${elemProxy.tag}/inner-group-wrapper`
      })

      innerGroupWrapperProxy.exec = function (parentState: any) {
        return this.$.exec(parentState)
      }

      innerGroupWrapperProxy.dispose = async function () {
        await this.$.dispose()
      }

      Object.defineProperty(elem, 'innerRunsProxy', {
        value: innerGroupWrapperProxy,
        enumerable: false,
        configurable: false,
        writable: false
      })
    }

    if (ENVGlobal.MODE) {
      elemProxy.evalPropsBeforeExec = noop
      elemProxy.setVarsAfterExec = noop
      elemProxy.dispose = noop

      if (!(elem instanceof Group) && !elem.innerRunsProxy) {
        elemProxy.element.exec = noop
      }
    }

    return elemProxy
  }

  async preExec() {
    this.resolveShortcutAsync(this.proxy)

    if (!this.proxy.runs?.length) {
      this.proxy.runs = this.runs || []

      if (
        this.proxy.runs.length &&
        !this.isScene &&
        this.constructor?.name !== 'Group'
      ) {
        this.logger.warn(
          `${this.proxy.name || this.proxy.tag} should set "runs" in parent proxy element`
        )
      }
    }

    this.runs = undefined

    const runs = this.proxy.runs

    if (!runs.length) return true

    await this.preHandleFilesInclude(runs)

    if (!this.preHandleOnlyRuns(runs)) {
      this.preHandleSkipRuns(runs)
    }

    return true
  }

  async exec() {
    const runs = this.proxy.runs

    if (!runs) return

    const asyncJobs: Array<Promise<any>> = []
    const result = ENVGlobal.DEBUG_GROUP_RESULT
      ? new Array<ElementProxy<Element>>()
      : undefined

    const condition: { isPassedCondition: boolean } = {
      isPassedCondition: false
    }

    const parentProxy =
      this instanceof InnerGroup ? this.owner?.proxy : this.proxy

    for (const runProps of runs) {
      if (parentProxy._forceStop) break

      const resultCode = await this.execElement(
        runProps,
        asyncJobs,
        result,
        condition
      )

      if (resultCode === ExecReturnCode.CONTINUE) continue
      if (resultCode === ExecReturnCode.BREAK) break
    }

    if (parentProxy._forceStop) {
      setImmediate(() => (parentProxy.$ as any)?.stop?.())
    }

    if (asyncJobs.length) {
      await Promise.all(asyncJobs)
    }

    return result
  }

  async dispose() {
    this.runs = undefined
  }

  private resolveShortcutAsync(props?: any) {
    if (!props?.['~runs']) return

    props.runs = props['~runs']
    props['~runs'] = undefined
    props.async = true
  }

  private normalizeProps(runProps: any): any {
    if (typeof runProps === 'string') {
      return { js: runProps }
    }

    const props = runProps

    for (const key of Object.keys(props)) {
      if (props[key] === undefined) continue

      if (validateProp(key)) continue

      const match = key.match(QUICK_TAG_REGEX)
      if (!match) continue

      const [, prefix, , tag, specProp] = match

      if (!prefix && !tag) continue

      if (!props.async && prefix.includes('~')) {
        props.async = true
      }

      if (!props.template && prefix.includes(';')) {
        props.template = true
      }
      if (tag) props[tag] = props[key]
      if (specProp) props[specProp] = props[key]
      props[key] = undefined
    }

    if (props.case !== undefined) {
      props.if = props.case
      props.skipNext = true
      props.case = undefined
    }

    return props
  }

  private async execElement(
    runProps: GroupItemProps,
    asyncJobs: Array<Promise<any>> | undefined,
    result: Array<ElementProxy<Element>> | undefined,
    opts: ExecOptions
  ) {
    if (opts.isPassedCondition) {
      if (runProps.elseif || runProps.else === null) {
        return ExecReturnCode.CONTINUE
      }

      opts.isPassedCondition = false
    }

    let { isTemplate, tagName, elemProps, baseProps = {} } = this.preHandlerProps(this.normalizeProps(runProps))

    if (isTemplate) return ExecReturnCode.CONTINUE

    if (!tagName) {
      throw new Error('Could not found tag name')
    }

    const { loop } = baseProps

    if (opts.shareElemPropsRef) {
      elemProps = globalThis.copyProps(
        {},
        elemProps,
        opts.shareElemPropsRef
      )
    }

    if (loop === undefined) {
      const { elemProxy } = await this.createAndExecuteElement(
        asyncJobs,
        tagName,
        baseProps,
        elemProps,
        undefined,
        opts.parentState
      ) || {}

      if (elemProxy) {
        opts.isPassedCondition = !!baseProps.if || !!baseProps.elseif
        result?.push(elemProxy)

        if (elemProxy.isSkipNext) {
          return ExecReturnCode.BREAK
        }
      }

      return ExecReturnCode.CONTINUE
    }

    const loopCondition = await this.innerScene.getVars(loop, this.proxy)

    if (!loopCondition) return

    if (Array.isArray(loopCondition)) {
      for (let i = 0; i < loopCondition.length; i++) {
        const { elemProxy } = await this.executeLoopItem(
          tagName,
          elemProps,
          baseProps,
          { loopKey: i, loopValue: loopCondition[i] },
          asyncJobs,
          opts.parentState
        ) || {}

        if (elemProxy) result?.push(elemProxy)
      }

      return
    }

    if (typeof loopCondition === 'object') {
      const keys = Object.keys(loopCondition)

      for (const key of keys) {
        const { elemProxy } = await this.executeLoopItem(
          tagName,
          elemProps,
          baseProps,
          { loopKey: key, loopValue: loopCondition[key] },
          asyncJobs,
          opts.parentState
        ) || {}

        if (elemProxy) result?.push(elemProxy)
      }

      return
    }

    if (loopCondition === true) {
      let currentCondition: any = loopCondition

      do {
        const { elemProxy } = await this.executeLoopItem(
          tagName,
          elemProps,
          baseProps,
          { loopValue: currentCondition },
          asyncJobs,
          opts.parentState
        ) || {}

        if (elemProxy) result?.push(elemProxy)

        currentCondition = await this.innerScene.getVars(loop, this.proxy)
      } while (currentCondition)
    }
  }

  private async executeLoopItem(
    tagName: string,
    elemProps: any,
    baseProps: ElementBaseProps,
    loopObject: { loopKey?: string | number, loopValue?: any },
    asyncJobs: Array<Promise<any>> | undefined,
    parentState: any
  ) {
    const newProps = cloneDeep(elemProps)
    const newBaseProps = cloneDeep(baseProps)

    return await this.createAndExecuteElement(
      asyncJobs,
      tagName,
      {
        ...newBaseProps,
        _loopObject: loopObject
      },
      newProps,
      undefined,
      parentState,
      true
    )
  }

  private preHandlerProps(
    props: GroupItemProps
  ): { isTemplate?: boolean, tagName?: string, elemProps?: any, baseProps?: ElementBaseProps } {
    const propCurDir = (props as any)._curDir
    const propErrorStack = (props as any).errorStack
    let { '<-': inheritKeys, '->': exposeKey, skip, only, ...eProps } = props
    eProps = cloneDeep(eProps)
    if (propCurDir && !eProps._curDir) eProps._curDir = propCurDir
    if (propErrorStack && !eProps.errorStack) eProps.errorStack = propErrorStack

    let tagName = this.rootScene.getTagName(eProps)
    const isTemplate = !!eProps.template

    if (tagName && eProps.template) {
      eProps.template = undefined
    }

    if (inheritKeys) {
      eProps = this.rootScene.inherit(tagName, eProps, inheritKeys) as any
      if (!tagName) {
        tagName = this.rootScene.getTagName(eProps)
      }
    }

    if (exposeKey) {
      this.rootScene.export(tagName, eProps, exposeKey)
    }

    if (isTemplate) return { isTemplate: true }

    let {
      if: condition,
      runs,
      errorStack,
      _curDir,
      elseif: elseIfCondition,
      else: elseCondition,
      failure,
      debug,
      vars,
      async,
      detach,
      skipNext,
      loop,
      name,
      icon,
      id,
      context,
      placeholder,
      cached,
      catch: catchHandler,
      finally: finallyHandler
    } = eProps

    if (elseCondition === null) {
      elseIfCondition = true
    }

    let elemProps: any

    if (tagName) {
      elemProps = (eProps as any)[tagName]
    } else if (runs) {
      tagName = 'group'
    } else {
      tagName = 'base'
    }

    if (debug === true) {
      debug = GetLoggerLevel('debug')
    } else if (debug === false) {
      debug = GetLoggerLevel('silent')
    } else if (debug) {
      debug = GetLoggerLevel(debug)
    }

    const baseProps: ElementBaseProps = {
      id,
      name,
      icon,
      if: condition,
      elseif: elseIfCondition,
      catch: catchHandler,
      finally: finallyHandler,
      failure,
      debug,
      vars,
      runs,
      detach,
      async,
      loop,
      context,
      placeholder,
      cached,
      skipNext,
      _curDir,
      errorStack: {
        ...this.proxy.errorStack,
        ...errorStack,
        name,
        tag: tagName
      }
    }

    if (ENVGlobal.MODE) {
      baseProps.loop = undefined
      baseProps.async = undefined
      baseProps.detach = undefined
      baseProps.skipNext = undefined
      baseProps.if = baseProps.elseif = undefined
    }

    return { elemProps, baseProps, tagName }
  }

  public async createAndExecuteElement(
    asyncJobs: Array<Promise<any>> | undefined,
    name: string,
    baseProps: ElementBaseProps & {
      _loopObject?: { loopKey?: string | number, loopValue?: any }
    },
    props: any,
    restartor?: Restartor,
    parentState?: any,
    newWps?: boolean
  ) {
    const elemProxy = await this.newElementProxy(name, props, baseProps)

    const [isAsync, isDetach] = await Promise.all([
      elemProxy.isAsync(),
      elemProxy.isDetach()
    ])

    if (asyncJobs?.length && !isAsync && !isDetach) {
      await Promise.all(asyncJobs)
      asyncJobs.length = 0
    }

    const isContinue = await elemProxy.isValid()
    if (!isContinue) return undefined

    const t = (async () => {
      let delayRetry: { t?: Promise<any>, msg?: string } = {}
      let error: any
      let globalError: any

      try {
        if (newWps) {
          const parentWps = this.proxy.wps?.deref()
          elemProxy.wps = parentState && Object.keys(parentState).length
            ? { ...parentWps, ...parentState }
            : parentWps ? { ...parentWps } : {}
        }
        return await elemProxy.exec(parentState)
      } catch (err: any) {
        error = err

        let failureLogger = elemProxy.logger
        const elementProxyFailure = elemProxy.failure
        const elementProxyErrorStack = elemProxy.logger.errorStack

        if (baseProps.catch?.length) {
          let innerGroupWrapperProxy: ElementProxy<Element> | undefined

          try {
            const groupProxyProps = {
              runs: baseProps.catch,
              failure: { debug: 'silent' }
            }

            innerGroupWrapperProxy = await this.newElementProxy(
              InnerGroupWrapper,
              {
                creator: this,
                owner: elemProxy.$,
                groupProps: {},
                groupProxyProps
              },
              groupProxyProps
            )

            await innerGroupWrapperProxy.exec({ error })
            globalError = error
            error = undefined
          } catch (catchError) {
            error = catchError
          } finally {
            await innerGroupWrapperProxy?.dispose()
          }
        }

        if (baseProps.failure) {
          const { filterDebug, ...failureProps } = baseProps.failure

          if (baseProps.failure.restart && elementProxyFailure?.restart) {
            baseProps.failure.restart.count =
              elementProxyFailure.restart.count || 0
          }

          const failure = await this.scene.getVars(
            cloneDeep(failureProps),
            this
          )

          if (failure.debug) {
            const failureDebug =
              !failure.debug || failure.debug === true
                ? 'warn'
                : failure.debug

            const prevLogger = failureLogger
            failureLogger = failureLogger.clone(
              failureLogger.context,
              GetLoggerLevel(failureDebug),
              elementProxyErrorStack
            )
            if (prevLogger !== elemProxy.logger) {
              prevLogger.dispose()
            }
          }

          const isLogError = !filterDebug || await filterDebug(error)

          if (isLogError) {
            const failureDebug =
              !failure.debug || failure.debug === true
                ? 'warn'
                : failure.debug

            if (failureDebug) {
              const prevLogger = failureLogger
              failureLogger = elemProxy.logger.clone(
                elemProxy.context,
                GetLoggerLevel(failureDebug),
                elemProxy.logger.errorStack
              )
              if (prevLogger !== elemProxy.logger) {
                prevLogger.dispose()
              }
            }
          }

          if (isLogError) {
            failureLogger.debug(error?.message)?.trace(error)
          }
          if (failureLogger !== elemProxy.logger) {
            failureLogger.dispose()
          }

          const canRestart =
            failure.restart?.max &&
            (failure.restart.max < 0 ||
              failure.restart.count + 1 <= failure.restart.max)

          if (canRestart) {
            ++failure.restart.count

            if (baseProps.failure.restart) {
              baseProps.failure.restart.count = failure.restart.count
            }

            delayRetry = {
              t: Promise.resolve(true),
              msg: `Restart after ${failure.restart.sleep || '0s'}(${failure.restart.count}/${failure.restart.max}) \t ${error.message}`
            }

            if (failure.restart.sleep) {
              if (typeof failure.restart.sleep === 'string' && failure.restart.sleep.includes(',')) {
                // 3s,*c,30s
                // 3s,+1s,30s
                const [sSleeps, sTimes = '*c', sMax] = failure.restart.sleep.split(',')
                const max = this.proxy.$u.format.textToMs(sMax)
                let sleepIs = this.proxy.$u.format.textToMs(sSleeps)
                if (sTimes[0] === '+') {
                  const addTime = this.proxy.$u.format.textToMs(sTimes.substring(1))
                  sleepIs += addTime * (failure.restart.count - 1)
                }
                if (max) {
                  sleepIs = Math.min(sleepIs, max)
                }
                failure.restart.sleep = sleepIs
              }
              this.logger.debug(`sleep ${failure.restart.sleep}`)
              // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
              delayRetry.t = delayRetry.t!.then(async () => { await sleep(failure.restart.sleep) }
              )
            }

            if (failure.restart.sequence) {
              const sequenceName = failure.restart.sequence.name
              let sequence = Group.SequenceRestartJob.get(sequenceName)

              if (!sequence) {
                if (Group.SequenceRestartJob.size >= Group.MAX_SEQUENCE_CACHE) {
                  const oldestKey = Group.SequenceRestartJob.keys().next().value
                  if (oldestKey !== undefined) {
                    Group.SequenceRestartJob.delete(oldestKey)
                  }
                }
                sequence = new Sequence(failure.restart.sequence.sleep)
                Group.SequenceRestartJob.set(sequenceName, sequence)
              }
              // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
              delayRetry.t = delayRetry.t!.then(async () => { await sequence!.wait() })
            }
          } else if (failure.retryEvent) {
            const retryEvent = failure.retryEvent
            const globalEvent = this.proxy.globalEvent

            delayRetry = {
              t: new Promise(resolve => {
                const onRetry = () => {
                  globalEvent.off(retryEvent, onRetry)
                  resolve(true)
                }
                globalEvent.once(retryEvent, onRetry)
              }),
              msg: `Waiting retry event "${retryEvent}"`
            }
          }

          if (delayRetry.t) return
        }

        if (error && !(baseProps?.failure as any)?.ignore) {
          throw error
        }
      } finally {
        if (!restartor?.next && baseProps.finally?.length) {
          let innerGroupWrapperProxy: ElementProxy<Element> | undefined

          try {
            const groupProxyProps = {
              runs: baseProps.finally,
              failure: { debug: 'silent' }
            }

            innerGroupWrapperProxy = await this.newElementProxy(
              InnerGroupWrapper,
              {
                creator: this,
                owner: elemProxy.$,
                groupProps: {},
                groupProxyProps
              },
              groupProxyProps
            )

            await innerGroupWrapperProxy.exec({ error: error ?? globalError })
          } finally {
            await innerGroupWrapperProxy?.dispose()
          }
        }

        const cached = elemProxy.cached
        await elemProxy.dispose()

        if (delayRetry.t) {
          this.logger.debug(delayRetry.msg)
          await delayRetry.t
          this.logger.debug('Continue')

          if (baseProps.async) baseProps.async = false
          if (baseProps.detach) baseProps.detach = false

          copyProps(baseProps, { cached })

          if (!restartor) {
            // eslint-disable-next-line no-unsafe-finally
            throw new Error('Why restartor is null ???')
          }

          restartor.next = this.createAndExecuteElement(
            undefined,
            name,
            baseProps,
            props,
            restartor,
            parentState
          ).then(rs => rs?.result)
        }
      }
    })()

    if (restartor) {
      return { elemProxy, result: await t }
    }

    const supportRestart =
      baseProps.failure?.restart || baseProps.failure?.retryEvent

    if (supportRestart) {
      restartor = new Restartor(name)
      restartor.t = t
    }

    const execution = restartor ? restartor.exec() : t

    if (isDetach) {
      this.rootScene.pushToBackgroundJob(execution)
      return { elemProxy }
    }

    if (isAsync && asyncJobs) {
      asyncJobs.push(execution)
      return { elemProxy }
    }

    return { elemProxy, result: await execution }
  }

  private async newElement(
    nameOrClass: string | ElementClass,
    props: any
  ) {
    const ElemClass =
      typeof nameOrClass === 'string'
        ? await this.rootScene.tagsManager.loadElementClass(
          nameOrClass,
          this.proxy
        )
        : nameOrClass

    return new ElemClass(props)
  }

  private async preHandleFilesInclude(runs: GroupItemProps[]) {
    const includes: Array<{ idx: number, include: any, _curDir?: string }> = []

    for (let i = 0; i < runs.length; i++) {
      const include = (runs[i] as any).include

      if (include) {
        includes.push({ idx: i, include, _curDir: (runs[i] as any)._curDir })
      }
    }

    if (!includes.length) return

    const allRuns: IncludeResult[] = await Promise.all(
      includes.map(async ({ idx, include, _curDir }) => {
        const { result = [] } = await this.createAndExecuteElement(
          undefined,
          'include',
          { _curDir: _curDir || this.proxy.curDir },
          include
        ) || {}

        return {
          idx,
          runs: result
        }
      })
    )

    // Reverse replacement preserves original indexes.
    for (let i = allRuns.length - 1; i >= 0; i--) {
      const { idx, runs: includedRuns } = allRuns[i]
      runs.splice(idx, 1, ...includedRuns)
    }
  }

  private preHandleOnlyRuns(runs: GroupItemProps[]) {
    let hasRunOnly = false

    for (const run of runs) {
      if (run.only === true) {
        hasRunOnly = true
        break
      }
    }

    if (!hasRunOnly) return false

    this.proxy.runs = runs.filter(run => run.only === true || run.template)
    return true
  }

  private preHandleSkipRuns(runs: GroupItemProps[]) {
    this.proxy.runs = runs.filter(run => !run.skip)
  }
}

export class InnerGroupWrapper implements Element {
  readonly proxy!: ElementProxy<this>

  private readonly _owner!: Element
  get owner() {
    return this._owner
  }

  private readonly _creator!: Group<any, any>
  get creator() {
    return this._creator
  }

  private readonly _groupProps: any
  get groupProps() {
    return this._groupProps
  }

  private readonly _groupProxyProps: any
  get groupProxyProps() {
    return this._groupProxyProps
  }

  constructor(props: {
    creator: Group<any, any>
    owner: Element
    groupProps: any
    groupProxyProps: any
  }) {
    this._owner = props.owner
    this._creator = props.creator
    this._groupProps = props.groupProps
    this._groupProxyProps = props.groupProxyProps
  }

  async exec(parentState: Record<any, any> = {}) {
    const innerGroupProxy = await this._creator.newElementProxy(
      InnerGroup,
      { owner: this._owner },
      { runs: this._groupProxyProps?.runs }
    )

    try {
      const parentWps = this.proxy.wps?.deref()
      innerGroupProxy.wps = Object.keys(parentState).length
        ? { ...parentWps, ...parentState }
        : parentWps ? { ...parentWps } : {}

      // Object.defineProperty(innerGroupProxy, 'wps', {})
      // Object.keys(parentState).forEach(key => {
      //   innerGroupProxy.wps.deref()[key] = parentState[key]
      // })

      return await innerGroupProxy.exec(parentState)
    } finally {
      await innerGroupProxy.dispose()
    }
  }

  async dispose() { }
}

export class InnerGroup<
  GP extends GroupProps,
  GIP extends GroupItemProps,
> extends Group<GP, GIP> {
  _owner!: Element

  get owner() {
    return this._owner
  }

  // get wps() {
  //   return this.proxy.wps
  // }

  constructor(baseProps?: GP & { owner: Element }) {
    assert(baseProps?.owner, 'owner is required')

    const { owner, ...props } = baseProps
    super(props as unknown as GP)

    this._owner = owner
  }
}

function validateProp(key: string) {
  const code = key.charCodeAt(0)
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) // a-z
  )
}
