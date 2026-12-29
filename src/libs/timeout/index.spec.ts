import { timeout } from './index'
import { sleep } from '../time'

describe('timeout', () => {
  test('resolves with original promise value when completed before timeout', async () => {
    const value = await timeout(
      sleep(10).then(() => 'done'),
      100,
      'fast-job'
    )
    expect(value).toBe('done')
  })

  test('rejects with timeout error when promise exceeds duration', async () => {
    await expect(
      timeout(sleep(100), 20, 'slow-job')
    ).rejects.toThrow('Timeout - slow-job')
  })

  test('propagates rejection from original promise before timeout', async () => {
    const failing = sleep(10).then(() => {
      throw new Error('original error')
    })
    await expect(timeout(failing, 100, 'err-job')).rejects.toThrow('original error')
  })
})
