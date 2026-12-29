import { bindFunctionScript, callFunctionScript } from './async-function'

describe('async-function', () => {
  test('callFunctionScript evaluates script with context and params without mutating others', async () => {
    const ctx = { prefix: 'hi' }
    const others: Record<string, any> = { name: 'ymlr' }

    const result = await callFunctionScript('return `${this.prefix} ${name}`', ctx, others)
    expect(result).toBe('hi ymlr')
    expect(Object.prototype.hasOwnProperty.call(others, 'require')).toBe(false)
  })

  test('callFunctionScript provides require when not specified', async () => {
    const result = await callFunctionScript('return typeof require', {})
    expect(result).toBe('function')
  })

  test('callFunctionScript respects caller-provided require override', async () => {
    const customRequire = () => 'custom'
    const result = await callFunctionScript('return require()', {}, { require: customRequire })
    expect(result).toBe('custom')
  })

  test('bindFunctionScript binds this context and declared argument names', async () => {
    const fn = bindFunctionScript('return this.base + a + b', { base: 10 }, 'a', 'b')
    await expect(fn(2, 3)).resolves.toBe(15)
  })

  test('callFunctionScript works across more than 500 distinct scripts (cache eviction)', async () => {
    let last = 0
    for (let i = 0; i < 510; i++) {
      last = await callFunctionScript(`return ${i}`, {})
    }
    expect(last).toBe(509)
  })
})
