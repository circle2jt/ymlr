export interface ThrottleSettings {
  leading?: boolean
  trailing?: boolean
}

export interface ThrottledFunc {
  (...args: any[]): Throttle

  readonly data: any

  cancel: () => void
  flush: () => Promise<void>
  waitToDispose: () => Promise<true>
  dispose: () => void
  onDone?: () => any
}

export function throttle(
  cb: (...args: any[]) => any,
  wait: number,
  opts: ThrottleSettings & { autoDispose?: boolean } = {}
): ThrottledFunc {
  const db = new Throttle(cb, wait, opts)

  const fn = db.exec.bind(db) as ThrottledFunc

  Object.defineProperty(fn, 'data', {
    get: () => db.data
  })

  fn.cancel = db.cancel.bind(db)
  fn.flush = db.flush.bind(db)
  fn.dispose = db.dispose.bind(db)
  fn.waitToDispose = db.waitToDispose.bind(db)

  db.afterDone = async () => {
    if (!db.doneIt) return
    try {
      await fn.onDone?.()
    } finally {
      if (opts.autoDispose) {
        db.dispose()
      }
    }
  }

  return fn
}

export class Throttle {
  public doneIt = false

  private tm?: ReturnType<typeof setTimeout>
  private pendingArgs?: any[]

  private disposed = false

  private active: Promise<void> = Promise.resolve()
  private finishing?: Promise<void>

  private readonly disposePromise: Promise<true>
  private resolveDispose!: (value: true) => void

  data?: any[]
  isRunning = false

  private readonly opts: Required<ThrottleSettings>

  constructor(
    private readonly cb: (...args: any[]) => any,
    private readonly wait: number,
    opts: ThrottleSettings = { trailing: true }
  ) {
    this.opts = {
      leading: opts.leading ?? false,
      trailing: opts.trailing ?? true
    }

    if (!this.opts.leading && !this.opts.trailing) {
      throw new Error('At least one of leading or trailing must be true')
    }

    this.disposePromise = new Promise<true>((resolve) => {
      this.resolveDispose = resolve
    })
  }

  exec(...args: any[]): this {
    if (this.disposed) return this

    this.data = args

    if (!this.isRunning) {
      this.isRunning = true
      this.doneIt = false

      if (this.opts.leading) {
        this.invoke(args)
      } else {
        this.pendingArgs = args
      }

      this.startTimer()
      return this
    }

    if (this.opts.trailing) {
      this.pendingArgs = args
    }

    return this
  }

  private startTimer() {
    clearTimeout(this.tm)

    this.tm = setTimeout(() => {
      this.tm = undefined
      void this.finish()
    }, this.wait)
  }

  private invoke(args: any[]) {
    this.active = this.active
      .then(async () => {
        if (this.disposed) return

        await this.cb(...args)
        this.doneIt = true
      })
      .catch((err) => {
        this.onError(err)
      })
  }

  private async finish() {
    if (this.finishing) {
      await this.finishing
      return
    }

    if (!this.isRunning || this.disposed) return

    this.finishing = (async () => {
      this.isRunning = false

      const args = this.pendingArgs
      this.pendingArgs = undefined

      if (args) {
        this.invoke(args)
      }

      await this.active

      if (this.disposed) return

      // Nếu có chu kỳ mới bật lên trong lúc chờ cb, đợi chu kỳ đó xong rồi mới afterDone
      if (this.isRunning) return

      try {
        await this.afterDone()
      } catch (err) {
        this.onError(err)
      } finally {
        if (!this.disposed && !this.isRunning) {
          this.doneIt = false
        }
      }
    })()

    try {
      await this.finishing
    } finally {
      this.finishing = undefined
    }
  }

  private onError(err: unknown) {
    console.error('Throttle error:', err)
  }

  cancel() {
    if (this.disposed) return

    clearTimeout(this.tm)

    this.tm = undefined
    this.pendingArgs = undefined
    this.isRunning = false
    this.doneIt = false
  }

  async flush() {
    if (this.disposed) return

    if (this.finishing) {
      await this.finishing
      return
    }

    if (!this.isRunning) return

    clearTimeout(this.tm)
    this.tm = undefined

    await this.finish()
  }

  async afterDone() { }

  dispose() {
    if (this.disposed) return

    this.disposed = true

    clearTimeout(this.tm)

    this.tm = undefined
    this.pendingArgs = undefined
    this.isRunning = false
    this.doneIt = false
    this.data = undefined

    this.resolveDispose(true)
  }

  async waitToDispose(): Promise<true> {
    return await this.disposePromise
  }
}
