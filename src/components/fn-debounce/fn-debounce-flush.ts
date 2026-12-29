import { DebounceManager } from 'src/managers/debounce-manager'
import { type ElementProxy } from '../element-proxy'
import { type Element } from '../element.interface'

/** |**  fn-debounce'flush
  Force to call debounce function ASAP if it's called before that (#Ref: lodash.debounce)
  @order 6
  @example
  ```yaml
    - fn-debounce'flush:
        name: Delay to do something                 # Debounce name to delete
        minWait: 2s                                 # Current time must greater than last call time at least 2s then flush, other ignore
    # OR
    - fn-debounce'flush: Delay to do something      # Debounce name to delete
    # OR
    - fn-debounce'flush:
        - delay1
        - delay2
  ```
*/
export class FNDebounceFlush implements Element {
  readonly proxy!: ElementProxy<this>

  name?: string[]
  minWait?: number

  constructor(props: any) {
    if (typeof props === 'string' || Array.isArray(props)) {
      props = {
        name: props
      }
    }
    globalThis.copyProps(this, props)
    if (this.name && !Array.isArray(this.name)) {
      this.name = [this.name]
    }
  }

  exec() {
    this.name?.forEach(name => { DebounceManager.Instance.flush(name, this.minWait) })
  }

  dispose() { }
}
