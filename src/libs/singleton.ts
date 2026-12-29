const NO_CALL = Symbol('SINGLETON_NO_CALL')

export interface SingletonFunc {
  (...args: any[]): Promise<any>

  onDone?: () => any
  cancel: () => void
}

export function singleton<T extends (...args: any[]) => any>(
  func: T,
  opts: { trailing?: boolean } = {}
) {
  const trailing = opts.trailing ?? false

  let running: Promise<Awaited<ReturnType<T>>> | undefined
  let lastArgs: any[] | typeof NO_CALL = NO_CALL

  const fn = async (...args: Parameters<T>): Promise<Awaited<ReturnType<T>>> => {
    if (running) {
      if (trailing) lastArgs = args
      return await running
    }

    const execute = async (): Promise<Awaited<ReturnType<T>>> => {
      let result!: Awaited<ReturnType<T>>

      try {
        do {
          if (lastArgs !== NO_CALL) {
            args = lastArgs as Parameters<T>
            lastArgs = NO_CALL
          }

          result = await func(...args)
        } while (lastArgs !== NO_CALL)

        return result
      } finally {
        try {
          await fn.onDone?.()
        } finally {
          running = undefined
        }
      }
    }

    running = execute()

    return await running
  }

  fn.onDone = undefined as (() => any) | undefined

  fn.cancel = () => {
    lastArgs = NO_CALL
  }

  return fn
}
