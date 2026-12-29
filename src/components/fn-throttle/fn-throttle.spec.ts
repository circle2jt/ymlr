import { sleep } from 'src/libs/time'
import { ThrottleManager } from 'src/managers/throttle-manager'
import { Testing } from 'src/testing'
import { FNThrottle } from './fn-throttle'

beforeEach(async () => {
  await Testing.reset()
})

afterEach(async () => {

})

test('fn-throttle should be run correctly', async () => {
  Testing.vars.i = 0
  const elems = []
  for (let i = 0; i < 4; i++) {
    const fnThrottle = await Testing.createElementProxy(FNThrottle, {
      name: 'ttask1',
      leading: true,
      trailing: true,
      wait: 500,
      autoRemove: false
    }, {
      runs: [
        {
          js: '$v.i++'
        }
      ]
    })
    elems.push(fnThrottle)
    void fnThrottle.exec()
    await sleep(50)
    void fnThrottle.exec()
    if (i > 1) {
      await sleep(550)
    } else {
      await sleep(10)
    }
  }
  await sleep(1000)

  expect(Testing.vars.i).toBe(4)
  expect(ThrottleManager.Instance.has('ttask1')).toBe(true)
  await Promise.all(elems.map(async (e) => {
    await e.dispose()
  }))
})

test('fn-throttle recall', async () => {
  const fnThrottle = await Testing.createElementProxy(FNThrottle, {
    name: 'ttask2',
    leading: false,
    trailing: true,
    wait: 200
    // autoRemove: true
  }, {
    runs: [
      {
        js: '$v.i++'
      }
    ]
  })
  Testing.vars.i = 0
  void fnThrottle.exec()
  for (let i = 0; i < 3; i++) {
    await sleep(90)
    const recaller = await Testing.createElementProxy(FNThrottle, 'ttask2')
    await recaller.exec()
    await recaller.dispose()
  }
  await sleep(1000)
  expect(Testing.vars.i).toBe(2) // Removed then no found ttask2 to reset
  expect(ThrottleManager.Instance.has('ttask2')).toBe(true);
  (fnThrottle.$ as FNThrottle).remove()
  expect(ThrottleManager.Instance.has('ttask2')).toBe(false)
  await fnThrottle.dispose()
})
