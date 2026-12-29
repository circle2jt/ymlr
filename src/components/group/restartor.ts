export class Restartor {
  private isStop?: boolean
  public t?: Promise<any>
  next?: Promise<any>

  constructor(public name: string) { }

  async exec() {
    let result: any
    while (!this.isStop && this.t) {
      result = await this.t
      this.t = this.next
      this.next = undefined
    }
    return result
  }

  async stop() {
    this.isStop = true
    await this.t
    this.t = this.next = undefined
  }
}
