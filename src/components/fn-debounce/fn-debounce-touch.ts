import { DebounceManager } from 'src/managers/debounce-manager'
import { FNDebounceFlush } from './fn-debounce-flush'

/** |**  fn-debounce'touch
  touch debounce function. Reused last agruments(#Ref: lodash.debounce)
  @order 6
  @example
  ```yaml
    - fn-debounce'touch:
        name: Delay to do something               # Debounce name to touch
    # OR
    - fn-debounce'touch: Delay to do something    # Debounce name to touch
    # OR
    - fn-debounce'touch:
        - delay1
        - delay2
  ```
*/
export class FNDebounceTouch extends FNDebounceFlush {
  debounceData: any

  constructor(props: any) {
    super(props)
    if (typeof props === 'object' && props.debounceData) {
      this.debounceData = props.debounceData
    }
  }

  override exec() {
    this.name?.forEach(name => { DebounceManager.Instance.touch(name, this.debounceData) })
  }
}
