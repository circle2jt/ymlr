import assert from 'assert'
import ENVGlobal from 'src/env-global'
import { FileTemp } from 'src/libs/file-temp'
import { type FileStorage } from 'src/libs/storage/file-storage'
import { type MemStorage } from 'src/libs/storage/mem-storage'
import { type StorageInterface } from 'src/libs/storage/storage.interface'
import { StoreFactory } from 'src/libs/storage/store-factory'
import { timeout } from 'src/libs/timeout'
import { type ElementProxy } from '../element-proxy'
import { type Element } from '../element.interface'
import { type Group } from '../group/group'
import { type GroupItemProps, type GroupProps } from '../group/group.props'

/** |**  fn-queue
  Register a queue job
  @order 6
  @example
  ```yaml
    - id: myQueue
      fn-queue:
        name: My Queue 1        # Use stateless queue, not reload after startup
        concurrent: 2
        startup: true           # Run ASAP. Default is true. If its false then it only declare job, not run yet, need call $v.myQueue.$.start() to manual start.
        timeout: 1000           # Timeout for each job. Default is 0 (no timeout)
        queueFilter:
          expiredJobAfter: 6000 # When jobs are pending after 6s, then auto be removed
        autoRemove: true        # Auto remove queue after finshed all of jobs. Default is false
        queueData:              # Pass input data to queue to do async task
          dataFromParentState: ${ $r.ws().channelData.name }
      runs:
        - echo: ${ $r.ws().queueData.key1 } is ${ $r.ws().queueData.value1 }
        - echo: ${ $r.ws().queueData.dataFromParentState }

        - echo: ${ $r.ws().queueData }        # Queue data
        - echo: ${ $r.ws().queueErrorCount }  # Num of error when retry this job
        - echo: ${ $r.ws().queueCreatedAt }   # Time which a queue is created for the first time
        - echo: ${ $r.ws().queueCount }       # Count of queue which not done
        - echo: ${ $r.ws().queueName }        # Queue name

    - fn-queue:
        name: My Queue 1
        queueData:
          key1: value1
          key2: value 2
  ```
  File Store
  ```yaml
    - fn-queue:
        name: My Queue 1
        concurrent: 2
        skipError: false       # Not throw error when a job failed
        db:                    # Optional: Statefull queue, it's will reload after startup
          path: /tmp/db        #  - Optional: Default is "tempdir/queuename"
          password: abc        #  - Optional: Default is no encrypted by password
      runs:
        - echo: ${ $r.ws().queueData.key1 } is ${ $r.ws().queueData.value1 }

    - fn-queue:
        name: My Queue 1
        queueData:
          key1: value1
          key2: value 2
  ```
  External Store
  ```yaml
    - id: fileDataStore
      file'store:
        path: /tmp/data.json      # Path to store data
        password:                 # Password to encrypt/decrypt data content
        initData: []              # Default data will be stored when file not found

    - fn-queue:
        name: My Queue 1
        concurrent: 2
        skipError: false       # Not throw error when a job failed
        store: ${ $v.fileDataStore.$.store }
      runs:
        - echo: ${ $r.ws().queueData.key1 } is ${ $r.ws().queueData.value1 }

    - fn-queue:
        name: My Queue 1
        queueData:
          key1: value1
          key2: value 2
  ```
*/
interface QueueData { queueData: any, createdAt?: number, errorCount: number }

export class FNQueue implements Element {
  static readonly Caches = new Map<string, FNQueue>()

  readonly proxy!: ElementProxy<this>
  readonly innerRunsProxy!: ElementProxy<Group<GroupProps, GroupItemProps>>

  get logger() {
    return this.proxy.logger
  }

  overrideProxyProps() {
    return { detach: true }
  }

  public name!: string
  public startup = true
  public concurrent = 1
  public timeout?: number
  public skipError = ENVGlobal.FN_QUEUE_SKIP_ERROR
  public autoRemove = false
  public queueData: any

  queueFilter: {
    expiredJobAfter?: number
    filter?: (queueData: any) => boolean
  } = {}

  db!: {
    path: string
    password?: string
  }

  store?: StorageInterface

  private _queue: QueueData[] = []
  private _taskCount = 0
  private _isStoped?: boolean
  private _t?: Promise<any>
  private _resolve?: () => void

  get availQueue(): QueueData[] {
    const queue = this._queue
    const expiredAfter = this.queueFilter.expiredJobAfter
    const now = expiredAfter ? Date.now() : 0

    let write = 0

    for (let read = 0; read < queue.length; read++) {
      const job = queue[read]

      if (!job.createdAt) continue

      if (expiredAfter) {
        if (now - job.createdAt > expiredAfter) continue
        if (this.queueFilter.filter?.(job) === false) continue
      }

      queue[write++] = job
    }

    queue.length = write
    return queue
  }

  constructor(props: any) {
    globalThis.copyProps(this, props)
  }

  async exec() {
    assert(this.name?.length, 'name is required')

    const existed = FNQueue.Caches.get(this.name)

    if (existed) {
      if (this.queueData !== undefined) {
        existed.push(this.queueData)
      }
      return
    }

    FNQueue.Caches.set(this.name, this)

    if (!this.store) {
      if (this.db !== undefined) {
        if (this.db === null) {
          this.db = { path: '' }
        }

        if (!this.db.path) {
          this.db.path = new FileTemp('-' + this.name).file
        }

        this.store = StoreFactory.Create<FileStorage>(this.logger, {
          type: 'file',
          file: this.db.path,
          pwd: this.db.password
        })
      } else {
        this.store = StoreFactory.Create<MemStorage>(this.logger)
      }
    }

    this.load()

    if (this.queueData !== undefined) {
      this.push(this.queueData)
    }

    if (this.startup) {
      await this.start()
    }
  }

  push(queueData: any) {
    this.logger.debug('Add a job in queue "%s"\t%j', this.name, queueData)

    this._queue.push({
      queueData,
      createdAt: Date.now(),
      errorCount: 0
    })

    this.save()

    if (this._isStoped === false) {
      this.run()
    }
  }

  clear() {
    this._queue = []
  }

  run() {
    while (this._isStoped === false) {
      if (this._taskCount >= this.concurrent) {
        this.logger.debug(
          'Concurent is full %d/%d',
          this._taskCount,
          this.concurrent
        )
        return
      }

      const queue = this.availQueue.shift()

      if (!queue) {
        this.logger.debug('Queue is empty, done all')

        if (this.autoRemove && this._taskCount === 0) {
          this.remove()
        }

        return
      }

      ++this._taskCount

      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      setImmediate(async (job: QueueData) => {
        const { queueData, createdAt, errorCount } = job

        this.logger.debug(
          'Run a job in queue "%s"\t%j',
          this.name,
          queueData
        )

        let shouldStop = false

        try {
          const context = {
            queueName: this.name,
            queueData,
            queueCount: this._queue.length + this._taskCount,
            queueErrorCount: errorCount,
            queueCreatedAt: createdAt
          }

          const execution = this.innerRunsProxy.exec(context)
          const timeoutMS = this.timeout

          if (timeoutMS != null && timeoutMS > 0) {
            await timeout(execution, timeoutMS)
          } else {
            await execution
          }
        } catch (err) {
          job.errorCount++

          if (!this.skipError) {
            this.logger.error(
              'Job in queue "%s" error, retry later',
              this.name,
              err
            )

            this._queue.push(job)
            shouldStop = true
          } else {
            this.logger.warn(
              'Job in queue "%s" error, skipped',
              this.name,
              err
            )
          }
        } finally {
          --this._taskCount

          this.save()

          if (shouldStop) {
            this.stop()
          } else {
            this.run()
          }
        }
      }, queue)
    }
  }

  private load() {
    this.logger.debug('Load queue jobs %s', this.name)

    this._queue = this.store?.load<QueueData[]>([]) || []
    this._taskCount = 0
    this._isStoped = undefined
    this._t = undefined
    this._resolve = undefined
  }

  async start() {
    if (this._isStoped === false) return

    this._t = new Promise<void>((resolve) => {
      this._resolve = resolve
    })

    this.logger.debug('Start queue %s', this.name)

    this._isStoped = false
    this.run()

    await this._t
  }

  filter(filter: (queue: any) => boolean) {
    this.queueFilter.filter = filter
  }

  stop() {
    if (this._isStoped) return

    this.logger.debug('Stop queue %s', this.name)
    this._isStoped = true
  }

  remove() {
    if (!this._t) return

    this.logger.debug('Remove queue %s', this.name)

    if (FNQueue.Caches.get(this.name) === this) {
      FNQueue.Caches.delete(this.name)
    }

    this.stop()
    this._queue = []
    this.store?.clean()

    const resolve = this._resolve
    this._resolve = undefined
    this._t = undefined
    resolve?.()
  }

  async dispose() {
    this.logger.debug('Dispose the queue "%s"', this.name)
    await this.innerRunsProxy.dispose()
  }

  private save() {
    this.logger.debug('Save queue %s', this.name)
    this.store?.save(this.availQueue)
  }
}
