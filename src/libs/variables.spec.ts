import { Testing } from 'src/testing'

beforeEach(async () => {
  await Testing.reset()
})

test('set value to a variable to global', async () => {
  expect(Testing.vars.name).toBeUndefined()
  await Testing.rootScene.setVars('name', 'thanh')
  expect(Testing.vars.name).toBe('thanh')
})

test('set a map value to variable to global', async () => {
  expect(Testing.vars.name).toBeUndefined()
  await Testing.rootScene.setVars({
    name: '${this.name}'
  }, undefined, {
    name: 'thanh'
  })
  expect(Testing.vars.name).toBe('thanh')
})

test('get value from a variable in global without context', async () => {
  Testing.vars.name = 'thanh'
  const name = await Testing.rootScene.getVars('${$v.name}')
  expect(name).toBe('thanh')
})

test('get value from a variable in global with context', async () => {
  Testing.vars.name = 'thanh'
  const ctx = {
    sex: 'male'
  }
  const name = await Testing.rootScene.getVars('${$v.name}', ctx)
  const sex = await Testing.rootScene.getVars('${this.sex}', ctx)
  expect(name).toBe('thanh')
  expect(sex).toBe('male')
})

test('get value from a value which ref to another', async () => {
  Testing.vars.last = 'doan'
  Testing.vars.name = 'thanh ${$v.last}'
  const name = await Testing.rootScene.getVars('${$v.name}')
  expect(name).toBe('thanh doan')
})

test('get map value', async () => {
  Testing.vars.hobies = ['game', 'travel']
  Testing.vars.user = {
    name: 'thanh'
  }
  const { name, last, hobby } = await Testing.rootScene.getVars({
    name: '${$v.user.name}',
    last: 'doan',
    hobby: ['bia', '${$v.hobies[1]}']
  })
  expect(name).toBe('thanh')
  expect(last).toBe('doan')
  expect(hobby).toStrictEqual(['bia', 'travel'])
})

test('test regex value', async () => {
  const { regex } = await Testing.rootScene.getVars({
    regex: '${ /\\d/ }'
  })
  expect(regex).toBeInstanceOf(RegExp)
})

test('eval object and array preserve mixed plain values', async () => {
  Testing.vars.greeting = 'hi'
  const result = await Testing.rootScene.getVars({
    plain: 'hello',
    num: 42,
    flag: false,
    nil: null,
    expr: '${$v.greeting}',
    list: [1, 'two', '${$v.greeting}!', null, true]
  })
  expect(result).toStrictEqual({
    plain: 'hello',
    num: 42,
    flag: false,
    nil: null,
    expr: 'hi',
    list: [1, 'two', 'hi!', null, true]
  })
})

test('setVars supports @ws and @wps scopes', async () => {
  const state: Record<string, any> = {}
  const ctx = {
    contextExpose: () => ({
      ws: () => state
    })
  }
  await Testing.rootScene.setVars('item@ws', 'value-1', ctx)
  await Testing.rootScene.setVars({ 'other@wps': '${"value-2"}' }, undefined, ctx)
  expect(state).toStrictEqual({
    item: 'value-1',
    other: 'value-2'
  })
})

test('getVars throws when expression loops infinitely', async () => {
  Testing.vars.loop = '${$v.loop}'
  await expect(Testing.rootScene.getVars('${$v.loop}')).rejects.toThrow('loop forever')
})
