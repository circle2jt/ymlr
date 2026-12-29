import assert from 'assert'
import ENVGlobal from 'src/env-global'
import { formatTextToMs } from 'src/libs/format'
import { throttle, type ThrottledFunc, type ThrottleSettings } from 'src/libs/throttle'
import { ThrottleManager } from 'src/managers/throttle-manager'
import { type ElementProxy } from '../element-proxy'
import { type Element } from '../element.interface'
import { type Group } from '../group/group'
import { type GroupItemProps, type GroupProps } from '../group/group.props'

/** |**  fn-throttle
  Throttle function (#Ref: lodash.throttle)
  - Without "wait" and "runs" then it's only touch with last agruments
  - Specific "wait" and "runs" then it's run with new agruments
  @order 6
  @example
  ```yaml
    - fn-throttle:
        name: Delay to do something
        wait: 1s            # The number of milliseconds to throttle invocations to.
        trailing: true      # Specify invoking on the trailing edge of the timeout. Default is true
        leading: true       # Specify invoking on the leading edge of the timeout. Default is true
        autoRemove: true    # Auto remove it when reached the event. Default is false
        skipError: false    # Ignore error in the running
        throttleData:       # Pass input debounceData to debounce to do async task
          dataFromParentState: ${ $r.ws().channelData.name }
      runs:
        - name: Do this ASAP and do again when it's called more than 1 times
          echo: ${ $r.ws().throttleData.dataFromParentState }

    # Call if throttle is existed
    - fn-throttle:                         # Touch the existed throttle with last agruments
        name: Delay to do something
        throttleData:
          overrideData: new throttle data
    # OR
    - fn-throttle: Delay to do something   # Touch the existed throttle with last agruments
  ```
*/
export class FNThrottle implements Element {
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
  leading = true
  trailing = true
  autoRemove?: true | string | number
  throttleData?: any
  skipError = ENVGlobal.FN_THROTTLE_SKIP_ERROR

  private fn?: ThrottledFunc

  constructor(props: any) {
    globalThis.copyProps(this, typeof props === 'string' ? { name: props } : props)
  }

  async exec() {
    if (!this.name) this.name = `fn-throttle-${this.proxy.$u.uuid}`

    const manager = ThrottleManager.Instance
    if (manager.has(this.name)) {
      this.logger.trace('%s: reused', this.name)
      manager.touch(this.name, this.throttleData)
      return
    }

    assert(this.wait != null, 'wait is required')

    const wait =
      typeof this.wait === 'string'
        ? formatTextToMs(this.wait)
        : this.wait

    this.wait = wait

    this.logger.trace('%s: create a new one', this.name)

    const opts: ThrottleSettings = {
      leading: this.leading,
      trailing: this.trailing
    }

    const fn = throttle(
      async (throttleData: any) => {
        this.logger.trace('%s: run', this.name)

        try {
          await this.innerRunsProxy.exec({ throttleData })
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

    this.touch(this.throttleData)
    await fn.waitToDispose()
  }

  touch(throttleData = this.throttleData) {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: touch', this.name)
    if (throttleData !== undefined) {
      this.throttleData = throttleData
    }
    fn(this.throttleData)
  }

  cancel() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: cancel', this.name)
    fn.cancel()
  }

  flush() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: flush', this.name)
    void fn.flush()
  }

  remove() {
    const fn = this.fn
    if (!fn) return

    this.logger.trace('%s: remove', this.name)

    ThrottleManager.Instance.delete(this.name)
    this.cancel()
    fn.dispose()
  }

  async dispose() {
    this.logger.trace('%s: dispose', this.name)
    this.remove()
    await this.innerRunsProxy.dispose()
  }
}
