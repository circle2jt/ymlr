import { sleep } from '../time'

export class Sequence {
  private t = Promise.resolve()

  constructor(public readonly minTaskTimeout: string | number = 250) {
  }

  async wait() {
    const t = this.t.then(async () => { await sleep(this.minTaskTimeout) })
    this.t = t
    await t
  }
}
