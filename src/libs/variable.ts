import { callFunctionScript } from 'src/libs/async-function'

const PATTERN_JS_CODE_BLOCK = /^\s*\$\{(.*?)\}\s*$/s // Removed 'g' flag to fix the loop bug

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
      others.$vars[name] = vl
    } else if (scope === 'wps') {
      others.$wps.deref()[name] = vl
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
          others.$vars[name] = evaluatedVal // Fixed to use 'name' for consistency with string branch
        } else if (scope === 'wps') {
          others.$wps.deref()[name] = evaluatedVal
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
  if (!evalExp) return exp

  if (evalExp === String) {
    let vl = exp
    let numOfEval = 0
    const maxEvalCount = others.$maxEvalCount ?? 3

    do {
      if (PATTERN_JS_CODE_BLOCK.test(vl)) {
        // Safe now because PATTERN_JS_CODE_BLOCK does not have the 'g' flag
        const str = vl.replace(PATTERN_JS_CODE_BLOCK, '$1')
        try {
          vl = await callFunctionScript('return (' + str + ')', ctx, others)
        } catch {
          vl = await callFunctionScript('return `' + vl + '`', ctx, others)
        }
      } else {
        vl = await callFunctionScript('return `' + vl + '`', ctx, others)
      }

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
    return await evalObject(exp, ctx, others)
  }
}

export function isGetEvalExp(vl: any) {
  if (!vl) return null

  const type = typeof vl

  if (type === 'string') {
    return vl.includes('${') ? String : null
  }

  if (type === 'object') {
    // Avoid inspect() overhead by checking values directly
    const values = Array.isArray(vl) ? vl : Object.values(vl)

    for (let i = 0; i < values.length; i++) {
      if (isGetEvalExp(values[i])) {
        return Object // Preserves your original return behavior
      }
    }
  }

  return null
}

export function cloneDeep<T>(obj: T): T {
  return obj ? structuredClone(obj) : obj
}

async function evalObject(obj: any, ctx: any, others: any) {
  if (!obj || typeof obj !== 'object') return obj

  if (Array.isArray(obj)) {
    // Run all array items concurrently
    const evaluated = await Promise.all(
      obj.map(async item => await getVars(item, ctx, others))
    )
    for (let i = 0; i < evaluated.length; i++) {
      obj[i] = evaluated[i]
    }
    return obj
  }

  // Filter keys and run evaluations concurrently
  const validKeys = Object.keys(obj).filter(validateKey)
  const values = await Promise.all(
    validKeys.map(async key => await getVars(obj[key], ctx, others))
  )

  for (let i = 0; i < validKeys.length; i++) {
    obj[validKeys[i]] = values[i]
  }

  return obj
}

// Original

// const REGEX_FIRST_ALPHA = /(^_$)|(^[A-Za-z])/
// const PATTERN_JS_CODE_BLOCK = /^\s*(?<!\\)\$\{(.*?)\}\s*$/s
// const PATTERN_JS_CODE_BLOCK = /^\s*\$\{(.*?)\}\s*$/gs

// function validateKey(key: string) {
//   const code = key.charCodeAt(0)
//   return (
//     code === 95 || // '_'
//     (code >= 65 && code <= 90) || // 'A-Z'
//     (code >= 97 && code <= 122) // 'a-z'
//   )
// }

// export async function setVars(varObj: any, vl: any, ctx: any, others: any) {
//   if (!varObj) return
//   if (typeof varObj === 'string') {
//     const [name, scope] = varObj.split('@')
//     if (!scope) {
//       others.$vars[name] = vl
//     } else if (scope === 'wps') {
//       others.$wps.deref()[name] = vl
//     }
//     return [varObj]
//   }
//   const keys = Object.keys(varObj).filter(validateKey)
//   for (const k of keys) {
//     if (k !== '_') {
//       const [name, scope] = k.split('@')
//       if (!scope) {
//         others.$vars[k] = await getVars(varObj[k], ctx, others)
//       } else if (scope === 'wps') {
//         others.$wps.deref()[name] = await getVars(varObj[k], ctx, others)
//       }
//       continue
//     }
//     await getVars(varObj[k], ctx, others)
//   }
//   return keys
// }

// export async function getVars(exp: any, ctx: any, others: any) {
//   if (!exp) return exp

//   const evalExp = isGetEvalExp(exp)
//   if (!evalExp) return exp

//   if (evalExp === String) {
//     let vl = exp
//     let numOfEval = 0
//     const maxEvalCount = others.$maxEvalCount ?? 3
//     do {
//       if (PATTERN_JS_CODE_BLOCK.test(vl)) {
//         const str = vl.replace(PATTERN_JS_CODE_BLOCK, '$1')
//         try {
//           vl = await callFunctionScript('return (' + str + ')', ctx, others)
//         } catch {
//           vl = await callFunctionScript('return `' + vl + '`', ctx, others)
//         }
//       } else {
//         vl = await callFunctionScript('return `' + vl + '`', ctx, others)
//       }
//       // @TODO: Check it, should not break to eval multiple level in placeholder
//       // const tag = others.$tag
//       // if (tag && ['js', 'sh'].includes(tag)) {
//       //   break
//       // }
//       if (!maxEvalCount) break
//       if (++numOfEval >= maxEvalCount) {
//         const err = new Error('variable.getVars() is loop forever ???')
//         err.cause = `exp=${exp}, vl=${vl}`
//         throw err
//       }
//     } while (typeof vl === 'string' && vl.includes('${'))
//     return vl
//   }
//   if (evalExp === Object) {
//     const obj = await evalObject(exp, ctx, others)
//     return obj
//   }
// }

// export function isGetEvalExp(vl: any) {
//   if (!vl) return null
//   if (typeof vl === 'string') {
//     if (vl.includes('${')) {
//       return String
//     }
//   } else if (vl.constructor === Object || vl.constructor === Array) {
//     if (isGetEvalExp(inspect(vl, false, Infinity, false))) {
//       return Object
//     }
//   }
//   return null
// }

// async function evalObject(obj: any, ctx: any, others: any) {
//   if (Array.isArray(obj)) {
//     for (let i = 0; i < obj.length; i++) {
//       obj[i] = await getVars(obj[i], ctx, others)
//     }
//     return obj
//   }
//   const validKeys = Object.keys(obj).filter(validateKey)
//   for (const key of validKeys) {
//     obj[key] = await getVars(obj[key], ctx, others)
//   }
//   return obj
// }
