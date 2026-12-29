export interface DebounceSettings {
  leading?: boolean
  trailing?: boolean
  maxWait?: number
}

export interface DebouncedFunc {
  (...args: any[]): Debounce

  readonly data: any

  cancel: () => void
  flush: (minWait?: number) => void
  waitToDispose: () => Promise<true>
  dispose: () => void
  onDone?: () => any
}

export function debounce(
  cb: (...args: any[]) => any,
  wait: number,
  opts: DebounceSettings & { autoDispose?: boolean } = {}
): DebouncedFunc {
  const db = new Debounce(cb, wait, opts)

  const fn = db.exec.bind(db) as DebouncedFunc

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

export class Debounce {
  public doneIt = false

  private tm?: ReturnType<typeof setTimeout>
  private tmMaxWait?: ReturnType<typeof setTimeout>

  private pendingArgs?: any[]

  private disposed = false

  private active: Promise<void> = Promise.resolve()
  private lastExecuteTime?: number

  private readonly disposePromise: Promise<true>
  private resolveDispose!: (value: true) => void

  private readonly opts: Required<Pick<DebounceSettings, 'leading' | 'trailing'>> & Pick<DebounceSettings, 'maxWait'>

  data?: any[]
  isRunning = false

  constructor(
    private readonly cb: (...args: any[]) => any,
    private readonly wait: number,
    opts: DebounceSettings = { trailing: true }
  ) {
    this.opts = {
      leading: opts.leading ?? false,
      trailing: opts.trailing ?? true,
      maxWait: opts.maxWait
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

      this.startMaxWait()
    } else if (this.opts.trailing) {
      this.pendingArgs = args
    }

    // Reset debounce timer on every call.
    this.startTimer()

    return this
  }

  private startTimer() {
    clearTimeout(this.tm)

    this.tm = setTimeout(() => {
      this.tm = undefined
      void this.finish()
    }, this.wait)
  }

  private startMaxWait() {
    if (!this.opts.trailing || !this.opts.maxWait) return

    clearTimeout(this.tmMaxWait)

    this.tmMaxWait = setTimeout(() => {
      this.tmMaxWait = undefined

      if (!this.isRunning || this.disposed) return

      const args = this.pendingArgs
      this.pendingArgs = undefined

      if (args) {
        this.invoke(args)
      }

      // Start another maxWait period.
      // The debounce timer continues independently.
      if (this.isRunning) {
        this.startMaxWait()
      }
    }, this.opts.maxWait)
  }

  private invoke(args: any[]) {
    this.active = this.active
      .then(async () => {
        if (this.disposed) return

        this.lastExecuteTime = Date.now()
        await this.cb(...args)
        this.doneIt = true
      })
      .catch((err) => {
        this.onError(err)
      })
  }

  private async finish() {
    if (!this.isRunning || this.disposed) return

    this.isRunning = false

    clearTimeout(this.tmMaxWait)
    this.tmMaxWait = undefined

    const args = this.pendingArgs
    this.pendingArgs = undefined

    if (args) {
      this.invoke(args)
    }

    await this.active

    if (this.disposed) return

    try {
      await this.afterDone()
    } catch (err) {
      this.onError(err)
    } finally {
      if (!this.disposed) {
        this.doneIt = false
      }
    }
  }

  private onError(err: unknown) {
    console.error('Debounce error:', err)
  }

  cancel() {
    if (this.disposed) return

    clearTimeout(this.tm)
    clearTimeout(this.tmMaxWait)

    this.tm = undefined
    this.tmMaxWait = undefined

    this.pendingArgs = undefined
    this.isRunning = false
    this.doneIt = false
  }

  flush(minWait?: number) {
    if (!this.isRunning || this.disposed) return
    if (minWait && this.lastExecuteTime && Date.now() - this.lastExecuteTime <= minWait) {
      return
    }

    clearTimeout(this.tm)
    clearTimeout(this.tmMaxWait)

    this.tm = undefined
    this.tmMaxWait = undefined

    void this.finish()
  }

  async afterDone() { }

  dispose() {
    if (this.disposed) return

    this.disposed = true

    clearTimeout(this.tm)
    clearTimeout(this.tmMaxWait)

    this.tm = undefined
    this.tmMaxWait = undefined

    this.pendingArgs = undefined
    this.isRunning = false
    this.doneIt = false
    this.data = undefined
    this.lastExecuteTime = undefined

    this.resolveDispose(true)
  }

  async waitToDispose(): Promise<true> {
    return await this.disposePromise
  }
}
