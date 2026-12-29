import { singleton } from './singleton'
import { sleep } from './time'

test('singleton calls onDone only after execution finishes', async () => {
  const events: string[] = []
  const fn = singleton(async () => {
    events.push('start')
    await sleep(60)
    events.push('end')
    return 'ok'
  })
  fn.onDone = () => {
    events.push('done')
  }

  const rs = await fn()
  expect(rs).toBe('ok')
  expect(events).toEqual(['start', 'end', 'done'])
})

test('singleton deduplicates concurrent calls when trailing is false', async () => {
  let count = 0
  const fn = singleton(async (value: number) => {
    count++
    await sleep(60)
    return value
  }, { trailing: false })

  const [r1, r2, r3] = await Promise.all([fn(1), fn(2), fn(3)])
  expect(count).toBe(1)
  expect(r1).toBe(1)
  expect(r2).toBe(1)
  expect(r3).toBe(1)
})

test('singleton runs once more with latest args when trailing is true', async () => {
  const calls: number[] = []
  const fn = singleton(async (value: number) => {
    calls.push(value)
    await sleep(40)
    return value
  }, { trailing: true })

  const [r1, r2, r3] = await Promise.all([fn(1), fn(2), fn(3)])
  expect(calls).toEqual([1, 3])
  expect(r1).toBe(3)
  expect(r2).toBe(3)
  expect(r3).toBe(3)
})

test('singleton cancel clears pending trailing call', async () => {
  const calls: number[] = []
  const fn = singleton(async (value: number) => {
    calls.push(value)
    await sleep(40)
    return value
  }, { trailing: true })

  const p1 = fn(1)
  const p2 = fn(2)
  fn.cancel()

  const [r1, r2] = await Promise.all([p1, p2])
  expect(calls).toEqual([1])
  expect(r1).toBe(1)
  expect(r2).toBe(1)
})

test('singleton runs onDone and unlocks after error', async () => {
  let doneCount = 0
  let shouldThrow = true
  const fn = singleton(async () => {
    await sleep(20)
    if (shouldThrow) {
      shouldThrow = false
      throw new Error('boom')
    }
    return 'recovered'
  })
  fn.onDone = () => {
    doneCount++
  }

  await expect(fn()).rejects.toThrow('boom')
  expect(doneCount).toBe(1)
  await expect(fn()).resolves.toBe('recovered')
  expect(doneCount).toBe(2)
})
