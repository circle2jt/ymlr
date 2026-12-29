import { Testing } from 'src/testing'
import { sleep } from 'src/libs/time'

beforeEach(async () => {
  await Testing.reset()
})

test('rootScene waits for dynamically pushed background jobs and clears them', async () => {
  const events: string[] = []
  const rootScene = Testing.rootScene

  rootScene.pushToBackgroundJob(
    (async () => {
      await sleep(30)
      events.push('job1')
      rootScene.pushToBackgroundJob(
        (async () => {
          await sleep(40)
          events.push('job2')
        })()
      )
    })()
  )

  expect(rootScene.backgroundJobs.size).toBe(1)
  await rootScene.exec()
  expect(events).toEqual(['job1', 'job2'])
  expect(rootScene.backgroundJobs.size).toBe(0)
})

test('rootScene dispose clears onAppExit and removes shutdown listeners', async () => {
  const rootScene = Testing.rootScene
  const initialSigintCount = process.listenerCount('SIGINT')
  const onAppExit = jest.fn()
  rootScene.onAppExit.add({ onAppExit })

  await rootScene.exec()
  expect(process.listenerCount('SIGINT')).toBe(initialSigintCount)

  await rootScene.dispose()
  expect(onAppExit).toHaveBeenCalledTimes(1)
  expect(rootScene.onAppExit.size).toBe(0)
  expect(process.listenerCount('SIGINT')).toBe(initialSigintCount - 1)
})
