type AnyFunction = (...args: any[]) => any
type AsyncFunctionConstructor = new (
  ...args: string[]
) => (...args: any[]) => Promise<any>

const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor as AsyncFunctionConstructor

const functionCache = new Map<string, AnyFunction>()

function compileFunction(script: string, args: string[] = []): AnyFunction {
  // Include parameter names because they affect compilation.
  const key = `${args.join('\0')}\n${script}`

  let fn = functionCache.get(key)

  if (!fn) {
    fn = new AsyncFunction(...args, script)
    functionCache.set(key, fn)
  }

  return fn
}

export async function callFunctionScript(
  script: string,
  ctx: any,
  others: Record<string, any> = {}
): Promise<any> {
  const keys = Object.keys(others)
  const args = keys.map(key => others[key])

  // Preserve the existing behavior: `require` is always available.
  const requireIndex = keys.indexOf('require')
  if (requireIndex === -1) {
    keys.unshift('require')
    args.unshift(require)
  } else {
    args[requireIndex] = others.require
  }

  return compileFunction(script, keys).call(ctx, ...args)
}

export function bindFunctionScript<T extends AnyFunction>(
  script: string,
  ctx: any,
  ...args: string[]
): T {
  return compileFunction(script, args).bind(ctx) as T
}
