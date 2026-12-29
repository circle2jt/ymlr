import assert from 'assert'
import ENVGlobal from 'src/env-global'
import { singleton } from 'src/libs/singleton-function'
import { SingletonManager } from 'src/managers/singleton-manager'
import { type ElementProxy } from '../element-proxy'
import { type Element } from '../element.interface'
import { type Group } from '../group/group'
import { type GroupItemProps, type GroupProps } from '../group/group.props'

type SingletonFunc = ReturnType<typeof singleton>

/** |**  fn-singleton
  This is locked before run and unlock after done. When it's called many time, this is only run after unlock
  @order 6
  @example
  ```yaml
    - fn-singleton:
        name: Only run 1 time
        trailing: true              # In the processing which not finished yet, if it's called by others, it keeps the last params to cached then make the last call before done
        autoRemove: true            # Auto remove after done
        skipError: false            # Ignore error in the running
        singletonData:              # Pass input data to singleton to do async task
          dataFromParentState: ${ $ws().channelData.name }
      runs:
        - echo: Do this when it's free for 1s
  ```
*/
export class FNSingleton implements Element {
  readonly proxy!: ElementProxy<this>
  readonly innerRunsProxy!: ElementProxy<Group<GroupProps, GroupItemProps>>

  get logger() {
    return this.proxy.logger
  }

  overrideProxyProps() {
    return { detach: true }
  }

  name!: string
  trailing?: boolean
  autoRemove?: boolean
  singletonData?: any
  skipError = ENVGlobal.FN_SINGLETON_SKIP_ERROR

  private fn?: SingletonFunc

  private promise?: {
    t: Promise<void>
    resolve: () => void
    reject: (reason?: any) => void
  }

  constructor(props: any) {
    globalThis.copyProps(this, props)
  }

  async exec() {
    assert(this.name?.length, 'name is required')

    const manager = SingletonManager.Instance

    if (manager.has(this.name)) {
      manager.touch(this.name, this.singletonData)
      return
    }

    assert(this.proxy.runs, 'runs is required')

    this.logger.trace('%s: create a new one', this.name)

    let resolve!: () => void
    let reject!: (reason?: any) => void

    const t = new Promise<void>((_resolve, _reject) => {
      resolve = _resolve
      reject = _reject
    })

    this.promise = { t, resolve, reject }

    const fn = singleton(
      async (singletonData: any) => {
        try {
          await this.innerRunsProxy.exec({ singletonData })
        } catch (err) {
          if (!this.skipError) throw err
          this.logger.warn(err)
        }
      },
      { trailing: this.trailing }
    )

    this.fn = fn

    fn.onDone = () => {
      if (this.autoRemove) {
        this.remove()
      } else {
        this.promise?.resolve()
      }
    }

    manager.set(this.name, this)
    this.touch(this.singletonData)

    await t
  }

  touch(singletonData = this.singletonData) {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: touch', this.name)

    setImmediate(() => {
      Promise.resolve(fn(singletonData)).catch((err) => {
        this.promise?.reject(err)
      })
    })
  }

  cancel() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: cancel', this.name)
    fn.cancel()
  }

  remove() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: remove', this.name)

    const manager = SingletonManager.Instance
    if (manager.has(this.name)) {
      manager.delete(this.name)
    }

    this.cancel()
    this.singletonData = undefined
    this.promise?.resolve()
  }

  async dispose() {
    if (!this.fn) return

    this.logger.trace('%s: dispose', this.name)

    this.remove()
    await this.innerRunsProxy.dispose()

    this.promise = undefined
    this.fn = undefined
  }
}
