import chalk from 'chalk'
import type EventEmitter from 'events'
import { dump, load, type DumpOptions } from 'js-yaml'
import { Base64 } from 'src/libs/encode/base64'
import { Url } from 'src/libs/encode/url'
import { AES } from 'src/libs/encrypt/aes'
import { MD5 } from 'src/libs/encrypt/md5'
import { formatDate, formatDuration, formatFileName, formatFixLengthNumber, formatNumber, formatTextToMs } from 'src/libs/format'
import { GlobalEvent } from 'src/libs/global-event'
import { sleep, toDate } from 'src/libs/time'
import { DebounceManager } from './debounce-manager'
import { ThrottleManager } from './throttle-manager'

export class UtilityFunctionManager {
  private static _Instance: UtilityFunctionManager
  static get Instance() {
    this._Instance ??= new UtilityFunctionManager()
    return this._Instance
  }

  [key: string]: any

  get uuid(): string {
    return require('crypto').randomUUID()
  }

  /** |**  $u.globalEvent
    Reference global event in application
    @position bottom
    @tag Utility function
    @example
    ```yaml
      - js: |
          this.globalEvent.on('say', (name) => {
            this.logger.info('Hello', name)
          })

      - js: |
          this.globalEvent.emit('say', 'Thanh 01')
    ```
  */
  get globalEvent(): EventEmitter {
    return GlobalEvent
  }

  /** |**  $u.url
    URL encode/decode a string
    @position bottom
    @tag Utility function
    @example
    ```yaml
      - echo: ${ $u.url.encode('hello world') }

      - echo: ${ $u.url.decode('$ENCODED_STRING') }
    ```
  */
  get url(): Url {
    return new Url()
  }

  /** |**  $u.base64
    Base64 encrypt/decrypt a string
    @position bottom
    @tag Utility function
    @example
    ```yaml
      - echo: ${ $u.base64.encode('hello world') }

      - echo: ${ $u.base64.decrypt('$ENCODED_STRING') }
    ```
  */
  get base64(): Base64 {
    return new Base64()
  }

  /** |**  $u.md5
    Encrypt a string to md5
    @position bottom
    @tag Utility function
    @example
    ```yaml
      - echo: ${ $u.md5.encrypt('hello world') }
    ```
  */
  get md5(): MD5 {
    return new MD5()
  }

  /** |**  $u.aes
    AES encrypt/decrypt a string
    @position bottom
    @tag Utility function
    @example
    ```yaml
      - echo: ${ $u.aes.encrypt('hello world') }

      - echo: ${ $u.aes.decrypt('$ENCRYPTED_STRING') }
    ```
  */
  get aes(): AES {
    return new AES()
  }

  /** |**  $u.format
    Formater
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - echo: ${ $u.format.fileName('a@(*&#à.jpg', ' ') }                             # => a a.jpg

    - echo: ${ $u.format.number(1000000) }                                          # => 1,000,000

    - echo: ${ $u.format.number(1000000, {locale:'vi-VN'}) }                        # => 1.000.000

    - echo: ${ $u.format.fixLengthNumber(1, 2) }                                    # => 001
    - echo: ${ $u.format.fixLengthNumber(10, 2) }                                   # => 010

    - echo: ${ $u.format.textToMs('1d 1h 1m 1s 100') }                        # => 90061100

    - echo: ${ $u.format.date(new Date(), 'DD/MM/YYYY hh:mm:ss.ms') }     # => 01/12/2023 23:59:59.0

    - echo: ${ $u.format.yaml({name: 'yaml title'})}                                # => name: yaml title
    ```
  */
  format = {
    date(date: Date, format: string) {
      return formatDate(date, format)
    },
    fileName(fileName: string) {
      return formatFileName(fileName)
    },
    fixLengthNumber(n: number, length?: number) {
      return formatFixLengthNumber(n, length)
    },
    number(num: number, opts?: Intl.NumberFormatOptions) {
      return formatNumber(num, opts)
    },
    duration(ms: number) {
      return formatDuration(ms)
    },
    textToMs(time: string | number) {
      return formatTextToMs(time)
    },
    yaml(obj: any, opts: DumpOptions) {
      if (obj === null || obj === undefined) {
        return obj
      }
      return dump(obj, opts)
    }
  }

  /** |**  $u.parse
    Parser
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - name: parse string to yaml content text
      echo: ${ $u.parse.yaml('title: "yaml title"') }       # => { "title": "yaml title" }

    - name: parse string to Date object
      echo: ${ $u.parse.date('2024/11/06 23:11:00.000', 'YYYY/MM/DD hh:mm:ss.ms') }
  */
  parse = {
    yaml(content?: string) {
      if (!content) return undefined
      return load(content)
    },
    date(dateString: string, format: string) {
      if (!dateString) return undefined
      return toDate(dateString, format)
    }
  }

  /** |**  $u.sleep
    Sleep before do the next
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - js: |
        this.logger.info('Sleep 5s')
        await $u.sleep('5s')
        this.logger.info('Do it')
  */
  sleep = sleep

  /** |**  $u.debounceManager
    Return using map debounce function via fn-debounce
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - fn-debounce:
        name: testDebounce
        wait: 5s
      runs:
        - echo: Hello
    - js: |
        const count = $u.debounceManager.size()
        const hasDebounce = $u.debounceManager.has('testDebounce')
        $u.debounceManager.get('testDebounce').flush()
  */
  get debounceManager() {
    return DebounceManager.Instance
  }

  /** |**  $u.throttleManager
    Return using map throttle function via fn-throttle
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - fn-throttle:
        name: testThrottle
        wait: 5s
      runs:
        - echo: Hello
    - js: |
        const count = $u.throttleManager.size()
        const hasThrottle = $u.throttleManager.has('testThrottle')
        $u.throttleManager.get('testThrottle').flush()
  */
  get throttleManager() {
    return ThrottleManager.Instance
  }

  /** |**  $u.styles
    Return [chalk](https://www.npmjs.com/package/chalk) which decorate text style (color, italic, bold, bgColor....)
    @position bottom
    @tag Utility function
    @example
    ```yaml
    - js: |
        this.logger.debug($u.styles.red('Red text'))
        this.logger.debug($u.styles.blue.italic('Blue and italic text'))
  */
  get styles() {
    return chalk
  }
}
