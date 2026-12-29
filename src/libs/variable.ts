import { callFunctionScript } from 'src/libs/async-function'

const PATTERN_JS_CODE_BLOCK = /^\s*(?<!\\)\$\{(.*?)\}\s*$/s // Removed 'g' flag to fix the loop bug
const PATTERN_JS_STRING = /(?<!\\)\$\{(.*?)\}/s
const MAX_EVAL_COUNT = 3

export function validateKey(key: string) {
  const code = key.charCodeAt(0)
  return (
    code === 95 || // '_'
    (code >= 65 && code <= 90) || // 'A-Z'
    (code >= 97 && code <= 122) // 'a-z'
  )
}

export function validateAlphaKey(key: string) {
  const code = key.charCodeAt(0)
  return (
    (code >= 65 && code <= 90) || // 'A-Z'
    (code >= 97 && code <= 122) // 'a-z'
  )
}

export async function setVars(varObj: any, vl: any, ctx: any, others: any) {
  if (!varObj) return

  if (typeof varObj === 'string') {
    const [name, scope] = varObj.split('@')
    if (!scope) {
      others.$v[name] = vl
    } else if (scope === 'ws' || scope === 'wps') {
      others.$r.ws()[name] = vl
    }
    return [varObj]
  }

  const keys = Object.keys(varObj).filter(validateKey)

  // Run all variable evaluations concurrently using Promise.all
  await Promise.all(
    keys.map(async (k) => {
      const val = varObj[k]
      if (k !== '_') {
        const [name, scope] = k.split('@')
        const evaluatedVal = await getVars(val, ctx, others)

        if (!scope) {
          others.$v[name] = evaluatedVal // Fixed to use 'name' for consistency with string branch
        } else if (scope === 'ws' || scope === 'wps') {
          others.$r.ws()[name] = evaluatedVal
        }
      } else {
        await getVars(val, ctx, others)
      }
    })
  )

  return keys
}

export async function getVars(exp: any, ctx: any, others: any) {
  if (!exp) return exp

  const evalExp = isGetEvalExp(exp)
  switch (evalExp) {
    case String: {
      let vl = exp
      let numOfEval = 0
      do {
        if (PATTERN_JS_CODE_BLOCK.test(vl)) {
          try {
            const str = vl.replace(PATTERN_JS_CODE_BLOCK, '$1')
            vl = await callFunctionScript('return (' + str + ')', ctx, others)
          } catch {
            vl = await callFunctionScript('return `' + vl + '`', ctx, others)
          }
        } else {
          vl = await callFunctionScript('return `' + vl + '`', ctx, others)
        }

        if (typeof vl !== 'string') {
          return vl
        }

        if (PATTERN_JS_STRING.test(vl)) {
          if (++numOfEval >= MAX_EVAL_COUNT) {
            const err = new Error('variable.getVars() is loop forever ???')
            err.cause = `exp=${exp}, vl=${vl}`
            throw err
          }
          continue
        }

        if (!vl.includes('\\${')) {
          return vl
        }

        return vl.replaceAll('\\${', '${')
      } while (true)
    }
    case Object:
      return await evalObject(exp, ctx, others)
    default:
      return exp
  }
}

export function isGetEvalExp(vl: any) {
  if (!vl) return null

  const type = typeof vl
  switch (type) {
    case 'string':
      return PATTERN_JS_STRING.test(vl) ? String : null
    case 'object': {
      const values = Array.isArray(vl) ? vl : Object.values(vl)
      const someEval = values.some(value => isGetEvalExp(value))
      return someEval ? Object : null
    }
    default:
      return null
  }
}

export function cloneDeep<T>(obj: T): T {
  return obj ? structuredClone(obj) : obj
}

async function evalObject(obj: any, ctx: any, others: any) {
  if (!obj || typeof obj !== 'object') return obj

  if (Array.isArray(obj)) {
    const tasks: Array<Promise<void>> = []
    for (let i = 0; i < obj.length; i++) {
      if (isGetEvalExp(obj[i])) {
        const idx = i
        tasks.push(
          getVars(obj[idx], ctx, others).then(val => {
            obj[idx] = val
          })
        )
      }
    }
    if (tasks.length) await Promise.all(tasks)
    return obj
  }

  const tasks: Array<Promise<void>> = []
  for (const key of Object.keys(obj)) {
    if (validateKey(key) && isGetEvalExp(obj[key])) {
      tasks.push(
        getVars(obj[key], ctx, others).then(val => {
          obj[key] = val
        })
      )
    }
  }
  if (tasks.length) await Promise.all(tasks)
  return obj
}
