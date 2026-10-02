import { callFunctionScript } from 'src/libs/async-function'
import { inspect } from 'util'

const REGEX_FIRST_ALPHA = /(^_$)|(^[A-Za-z])/
const PATTERN_JS_CODE_BLOCK = /^\s*\$\{(.*?)\}\s*$/gs
// const PATTERN_JS_CODE_BLOCK = /^\s*(?<!\\)\$\{(.*?)\}\s*$/s

export async function setVars(varObj: any, vl: any, ctx: any, others: any) {
  if (!varObj) return
  if (typeof varObj === 'string') {
    const [name, scope] = varObj.split('@')
    if (!scope) {
      others.$vars[name] = vl
    } else if (scope === 'wps') {
      others.$wps.deref()[name] = vl
    }
    return [varObj]
  }
  const keys = Object.keys(varObj)
    .filter(key => REGEX_FIRST_ALPHA.test(key))
  if (keys.length) {
    await Promise.all(keys.map(async (k) => {
      if (k !== '_') {
        const [name, scope] = k.split('@')
        if (!scope) {
          others.$vars[k] = await getVars(varObj[k], ctx, others)
        } else if (scope === 'wps') {
          others.$wps.deref()[name] = await getVars(varObj[k], ctx, others)
        }
      } else {
        await getVars(varObj[k], ctx, others)
      }
    }))
  }
  return keys
}

export async function getVars(exp: any, ctx: any, others: any) {
  if (!exp) return exp

  const evalExp = isGetEvalExp(exp)
  if (!evalExp) return exp

  if (evalExp === String) {
    let vl = exp
    let numOfEval = 0
    const maxEvalCount = others.$maxEvalCount
    do {
      if (PATTERN_JS_CODE_BLOCK.test(vl)) {
        const str = vl.replace(PATTERN_JS_CODE_BLOCK, '$1')
        try {
          vl = await callFunctionScript('return (' + str + ')', ctx, others)
        } catch {
          vl = await callFunctionScript('return `' + vl + '`', ctx, others)
        }
      } else {
        vl = await callFunctionScript('return `' + vl + '`', ctx, others)
      }
      // @TODO: Check it, should not break to eval multiple level in placeholder
      // const tag = others.$tag
      // if (tag && ['js', 'sh'].includes(tag)) {
      //   break
      // }
      if (!maxEvalCount) break
      if (++numOfEval >= maxEvalCount) {
        const err = new Error('variable.getVars() is loop forever ???')
        err.cause = `exp=${exp}, vl=${vl}`
        throw err
      }
    } while (typeof vl === 'string' && vl.includes('${'))
    return vl
  }
  if (evalExp === Object) {
    const obj = await evalObject(exp, ctx, others)
    return obj
  }
}

export function isGetEvalExp(vl: any) {
  if (!vl) return null
  if (typeof vl === 'string') {
    if (vl.includes('${')) {
      return String
    }
  } else if (vl.constructor === Object || vl.constructor === Array) {
    if (isGetEvalExp(inspect(vl, false, Infinity, false))) {
      return Object
    }
  }
  return null
}

export function cloneDeep<T>(obj: T): T {
  return obj ? JSON.parse(JSON.stringify(obj)) : obj
}

async function evalObject(obj: any, ctx: any, others: any) {
  if (Array.isArray(obj)) {
    const vl: any[] = await Promise.all(
      obj.map(async o => await getVars(o, ctx, others))
    )
    return vl
  }
  const validKeys = Object.keys(obj).filter(key => REGEX_FIRST_ALPHA.test(key))
  if (validKeys.length) {
    await Promise.all(validKeys.map(async key => {
      obj[key] = await getVars(obj[key], ctx, others)
    }))
  }
  return obj
}
