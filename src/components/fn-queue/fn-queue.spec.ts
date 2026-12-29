import { Testing } from 'src/testing'
import { setTimeout } from 'timers/promises'
import { FNQueue } from './fn-queue'

beforeEach(async () => {
  await Testing.reset()
})

afterEach(async () => {

})

test('executes queued job with file storage and passes queueData', async () => {
  Testing.vars.i = 0
  const fn = await Testing.createElementProxy<FNQueue>(FNQueue, {
    name: 'queue1',
    db: null,
    concurrent: 1,
    queueData: {
      key1: 'value 1'
    }
  }, {
    runs: [
      {
        js: '$v.key1 = $r.ws().queueData.key1'
      }
    ]
  })
  try {
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    setImmediate(async () => await fn.exec())
    await setTimeout(200)
    expect(Testing.vars.key1).toBe('value 1')
  } finally {
    fn.$.remove()
  }
})

test('runs up to concurrent limit in parallel when started manually', async () => {
  Testing.vars.rs = []
  const fn = await Testing.createElementProxy<FNQueue>(FNQueue, {
    name: 'queue2',
    concurrent: 5,
    startup: false
  }, {
    runs: [
      {
        sleep: 800
      },
      {
        js: '$v.rs.push($r.ws().queueData.key1)'
      }
    ]
  })
  try {
    await Promise.race([
      fn.exec(),
      setTimeout(200)
    ])
    fn.$.push({ key1: 'value 1' })
    fn.$.push({ key1: 'value 2' })
    fn.$.push({ key1: 'value 3' })
    fn.$.push({ key1: 'value 4' })
    fn.$.push({ key1: 'value 5' })
    fn.$.push({ key1: 'value 6' })
    fn.$.push({ key1: 'value 7' })
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    setImmediate(async () => { await fn.$.start() })
    await setTimeout(1000)
    expect(Testing.vars.rs).toHaveLength(5)
  } finally {
    fn.$.remove()
  }
})

test('skips expired jobs using expiredJobAfter and auto-removes empty queue', async () => {
  Testing.vars.executed = []
  const fn = await Testing.createElementProxy<FNQueue>(FNQueue, {
    name: 'queue-expired',
    startup: false,
    autoRemove: true,
    queueFilter: {
      expiredJobAfter: 30
    }
  }, {
    runs: [
      {
        js: '$v.executed.push($r.ws().queueData)'
      }
    ]
  })
  try {
    await fn.exec()
    fn.$.push('stale')
    await setTimeout(60)
    fn.$.push('fresh')
    await fn.$.start()
    expect(Testing.vars.executed).toEqual(['fresh'])
    expect(FNQueue.Caches.has('queue-expired')).toBe(false)
  } finally {
    fn.$.remove()
  }
})

test('continues processing remaining jobs when skipError is true', async () => {
  Testing.vars.processed = []
  const fn = await Testing.createElementProxy<FNQueue>(FNQueue, {
    name: 'queue-skip-error',
    startup: false,
    skipError: true,
    autoRemove: true
  }, {
    runs: [
      {
        js: `
          const item = $r.ws().queueData
          if (item === 'bad') throw new Error('boom')
          $v.processed.push(item)
        `
      }
    ]
  })
  try {
    await fn.exec()
    fn.$.push('bad')
    fn.$.push('good')
    await fn.$.start()
    expect(Testing.vars.processed).toEqual(['good'])
  } finally {
    fn.$.remove()
  }
})
