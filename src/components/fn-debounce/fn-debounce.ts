import assert from 'assert'
import ENVGlobal from 'src/env-global'
import { debounce, type DebouncedFunc, type DebounceSettings } from 'src/libs/debounce'
import { formatTextToMs } from 'src/libs/format'
import { DebounceManager } from 'src/managers/debounce-manager'
import { type ElementProxy } from '../element-proxy'
import { type Element } from '../element.interface'
import { type Group } from '../group/group'
import { type GroupItemProps, type GroupProps } from '../group/group.props'

/** |**  fn-debounce
  Debounce function (#Ref: lodash.debounce)
  - Without "wait" and "runs" then it's only touch with last agruments
  - Specific "wait" and "runs" then it's run with new agruments
  @order 6
  @example
  ```yaml
    - fn-debounce:
        name: Delay to do something
        wait: 1s                # The number of milliseconds to delay.
        trailing: true          # Specify invoking on the trailing edge of the timeout. Default is true
        leading: false          # Specify invoking on the leading edge of the timeout. Default is false
        maxWait: 2s             # The maximum time func is allowed to be delayed before it's invoked.
        autoRemove: true        # Auto remove it when reached the event. Default is false.
        skipError: false        # Ignore error in the running
        debounceData:           # Pass input debounceData to debounce to do async task
          dataFromParentState: ${ $r.ws().channelData.name }
      runs:
        - name: Do this when it's free for 1s
          echo: ${ $r.ws().debounceData.dataFromParentState }

    # touch if debounce is existed
    - fn-debounce:                          # Touch the existed throttle with last agruments
        name: Delay to do something
        debounceData:
          overrideData: new debounce data
    # OR
    - fn-debounce: Delay to do something    # Touch the existed throttle with last agruments
  ```
*/
export class FNDebounce implements Element {
  readonly proxy!: ElementProxy<this>
  readonly innerRunsProxy!: ElementProxy<Group<GroupProps, GroupItemProps>>

  get logger() {
    return this.proxy.logger
  }

  overrideProxyProps() {
    return { detach: true }
  }

  name!: string
  wait?: number | string
  maxWait?: number | string
  trailing = true
  leading = false
  autoRemove?: true | string | number
  debounceData?: any
  skipError = ENVGlobal.FN_DEBOUNCE_SKIP_ERROR

  private fn?: DebouncedFunc

  constructor(props: any) {
    globalThis.copyProps(this, typeof props === 'string' ? { name: props } : props)
  }

  async exec() {
    if (!this.name) this.name = `fn-debounce-${this.proxy.$u.uuid}`

    const manager = DebounceManager.Instance
    if (manager.has(this.name)) {
      this.logger.trace('%s: reused', this.name)
      manager.touch(this.name, this.debounceData)
      return
    }

    assert(this.wait != null, 'wait is required')

    const wait =
      typeof this.wait === 'string'
        ? formatTextToMs(this.wait)
        : this.wait

    this.wait = wait

    const opts: DebounceSettings = {
      leading: this.leading,
      trailing: this.trailing
    }

    if (this.maxWait != null) {
      const maxWait =
        typeof this.maxWait === 'string'
          ? formatTextToMs(this.maxWait)
          : this.maxWait

      this.maxWait = maxWait
      opts.maxWait = maxWait
    }

    this.logger.trace('%s: create a new one', this.name)

    const fn = debounce(
      async (debounceData: any) => {
        this.logger.trace('%s: run', this.name)

        try {
          await this.innerRunsProxy.exec({ debounceData })
        } catch (err) {
          if (!this.skipError) throw err
          this.logger.warn(err)
        }
      },
      wait,
      {
        ...opts,
        autoDispose: Boolean(this.autoRemove)
      }
    )

    this.fn = fn

    if (this.autoRemove) {
      fn.onDone = () => {
        this.logger.trace('%s: schedule auto remove after', this.name)
        this.remove()
      }
    }

    manager.set(this.name, this)

    this.touch(this.debounceData)
    await fn.waitToDispose()
  }

  touch(debounceData?: any) {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: touch', this.name)
    if (debounceData !== undefined) {
      this.debounceData = debounceData
    }
    fn(this.debounceData)
  }

  cancel() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: cancel', this.name)
    fn.cancel()
  }

  flush(minWait?: number | number) {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: flush', this.name)
    const minWaitNumber =
      typeof minWait === 'string'
        ? formatTextToMs(minWait)
        : minWait
    fn.flush(minWaitNumber)
  }

  remove() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: remove', this.name)

    DebounceManager.Instance.delete(this.name)
    fn.cancel()
    fn.dispose()
  }

  async dispose() {
    this.logger.trace('%s: dispose', this.name)
    this.remove()
    await this.innerRunsProxy.dispose()
  }
}
