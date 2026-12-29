import { isAbsolute, join, resolve } from 'path'
import { type Scene } from 'src/components/scene/scene'
import ENVGlobal from 'src/env-global'
import { bindFunctionScript, callFunctionScript } from 'src/libs/async-function'
import { type ErrorStack } from 'src/libs/error-stack'
import { GlobalEvent } from 'src/libs/global-event'
import { type Logger } from 'src/libs/logger'
import { LevelFactory } from 'src/libs/logger/level-factory'
import { GetLoggerLevel, LoggerLevel } from 'src/libs/logger/logger-level'
import { isGetEvalExp, validateAlphaKey } from 'src/libs/variable'
import { Constants } from 'src/managers/constants'
import { UtilityFunctionManager } from 'src/managers/utility-function-manager'
import { type Element } from './element.interface'
import { type GroupItemProps, type GroupProps } from './group/group.props'
import { type RootScene } from './root-scene'
import { Returns } from './scene/returns'
import { type VarsProps } from './vars.props'

const ICON_MULTIPLE_STEP = '' // '▼'
const ICON_SINGLE_STEP = '' // '▸'

// const REGEX_VALIDATE_VARS_NAME = /^[a-zA-Z0-9]/
const DEFAULT_AUTO_EVAL_BASE_PROPS = new Set(['name', 'icon'])
const DEFAULT_IGNORE_EVAL_ELEMENT_PROPS = new Set([
  // Injected enumerable: false by system
  'proxy',
  'innerRunsProxy',

  // Injected by user so need to ignore handle them
  'placeholder',
  'cached',
  'context',
  'failure',
  'hideName',
  'ignoreEvalProps',
  'catch',
  'finally',
  // 'runs',
  'errorStack'
])

export class ElementProxy<T extends Element> {
  static DEBUG_LIFE_CIRCLE = false

  /** |**  id
    ID Reference to element object in the $v
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - id: echo1
        echo: Hello

      - js: |
          this.logger.debug($v.echo1.content)

    ```
  */
  id?: string
  /** |**  ->
    Expose item properties for others extends
    @position top
    @tag It's a property in a tag
    @example
    Use a shortcut `;`
    ```yaml
      - ->: helloTemplate
        ;echo: Hello              # Not run. ";" is same "template: true"

      - <-: helloTemplate         # => Hello

    ```

    Use `template`
    ```yaml
      - ->: helloTemplate         # Not run
        template: true
        echo: Hello

      - <-: helloTemplate         # => Hello

    ```

    Use `template`
    ```yaml
      - ->: hiTemplate            # Not run
        ;event'emit:
          name: test-event
          data: Hi

      - <-: hiTemplate            # => send "Hi" to "test-event"

      - <-: hiTemplate            # => send "Hello" to "test-event"
        props:
          data: Hello
    ```
  */
  '->'?: string
  /** |**  <-
    Copy properties from others (a item, or list items)
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - ->: baseRequest
        ;props:
          baseURL: http://localhost

      - <-: baseRequest
        ->: user1Request
        ;props:
          headers:
            authorization: Bearer user1_token

      - ->: user2RequestWithoutBaseURL
        ;props:
          headers:
            authorization: Bearer user2_token

      - <-: user1Request
        http'get:                      # Send a get request with baseURL is "http://localhost" and headers.authorization is "Bearer user1_token"
          url: /posts
        vars: user1Posts

      - <-: [baseRequest, user2RequestWithoutBaseURL]
        http'get:                      # Send a get request with baseURL is "http://localhost" and headers.authorization is "Bearer user2_token"
          url: /posts
        vars: user2Posts
    ```
  */
  '<-'?: string | string[]
  /** |**  template
    Declare a template to extends later
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - ->: localhost
        template: true          # Template is true then it will be not run
        props:
          baseURL: http://localhost:3000

      - ->: localhost
        ;props:                 # Same with "template: true" then it will be not run
          baseURL: http://localhost:3000

      - <-: localhost           # Auto inherits "baseURL" from localhost
        http'get:               # => make a http request to http://localhost:3000/items
          url: /items
    ```
  */
  template?: boolean
  /** |**  skip
    No run this
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - echo: Hi                   # Print "hi"

      - skip: true
        echo: Hello                # No print "Hello"

      - echo: world                # Print "world"

      - ->: testEvent
        ;event'emit:
          name: test_event
          data:
            hello: ${ this.$.cusName }

      - name: say hello to A
        <-: testEvent
        props:
          cusName: A

      - name: say hello to B
        <-: testEvent
        props:
          cusName: B
    ```
  */
  skip?: boolean
  /** |**  only
    Only run this
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - echo: Hi                   # No print "hi"

      - only: true
        echo: Hello                # Only print "Hello"

      - echo: world                # No print "world"

      - only: true
        echo: Bye                  # Only print "Bye"
    ```
  */
  only?: boolean
  /** |**  failure
    Handle error when do something wrong. Default it will exit app when something error.
    - ignore: Ignore error then keep playing the next
    - restart:
        max: 3     When got something error, it will be restarted automatically ASAP (-1/0 is same)
        sleep: 3000
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - failure:
          debug: warn                                 # Show warning when failed
          filterDebug: |-                             # Filter error. Example: error message includes the text "ignore print error here" then not show log
            return !error?.message?.includes('ignore print error here')
          restart:                                    # Try to restart 3 time before exit app. Each of retry, it will be sleep 3s before restart
            max: 3
            sleep: 3s                                 # wait 3s before retry
            # sleep: 3s,+3s,30s                       # the first wait 3s, the seconds is 6s, the third is 9s, ... max is 30s
            # sleep: 3s,+1s,30s                       # the first wait 3s, the seconds is 4s, the third is 5s, ... max is 30s
            sequence:                                 # all of failed elements in same name will be restart sequence after sleep time
              name: test
              sleep: 1s
          retryEvent: retryIt                         # After could not restart (reach of limit restart) then it wait event "retryIt" then retry. (Use "event'emit" for the trigger)
          ignore: true                                # After retry 3 time failed, it keeps playing, not exit
        js: |
          const a = 1/0
      - failure:
          ignore: true                                # Ignore error then play the next
        js: |
          const a = 1/0
    ```
  */
  failure?: {
    ignore?: boolean
    filterDebug?: string | any // ((error: any, ...prms: any) => any | Promise<any>)
    debug?: string | boolean
    restart?: {
      sequence?: {
        name: string
        sleep: number
      }
      count?: number
      max: number
      sleep?: number | string
    }
    retryEvent?: string
  }

  /** |**  catch
    After retried and keep failing, it will execute steps in this block and ignore throw error.
    If you want throw error, you need throw in catch
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - js: throw new Error('Should error here')
        failure:
          restart: 2
        catch:
          - name: Print the rror is ${ $r.ws().error.message } after retried 2 times    # => Should error here
            js: throw $r.ws().error                                                     # Throw error
    ```
  */

  catch?: Array<GroupProps | GroupItemProps>
  /** |**  finally
    Always run this block when finish success or error
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - js: throw new Error('Should error here')
        failure:
          restart: 2
        catch:
          - name: Print the error is ${ $r.ws().error.message } after retried 2 times     # => Should error here
            js: throw new Error('Error in catch')
        finally:
          - name: Should show error in catch is ${ $r.ws().error.message }                # => Error in catch
    ```
  */
  finally?: Array<GroupProps | GroupItemProps>

  /** |**  context
  Context logger name which is allow filter log by cli "ymlr --debug-context context_name=level --"
  @position top
  @tag It's a property in a tag
  @example
  ```yaml
    - name: Get list user
      context: userapi
      debug: warn
      http'get: ...

    - name: Get user details
      context: userapi
      debug: warn
      http'get: ...

    - name: Get product details
      context: productapi
      debug: warn
      http'get: ...
  ```
  Now, we have 2 choices to debug all of user APIs and product APIs
  1. Replace all "debug: warn" to "debug: debug"
  2. Only run cli as below
  ```sh
    ymlr --debug-context userapi=debug --debug-context productapi=trace -- $SCENE_FILE.yaml
  ```
*/
  context?: string
  /** |**  icon
    Icon which is prepended before the step name
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - ->: sleepID
        icon: ⏳
        ;sleep: 1000

      - name: Sleep in 1s       # => ⏳ Sleep in 1s
        <-: sleepID
        props: 1s

      - name: Sleep in 2s       # => ⏳ Sleep in 2s
        <-: sleepID
        props: 2s
    ```
  */
  icon?: string
  /** |**  name
    Step name
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - name: Sleep in 1s
        sleep: 1000
    ```
  */
  name?: string

  /* _name
    No print step name when running but print step name in preview mode
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - _name: Sleep in 1s
        sleep: 1000
    ```
  */
  // _name?: string
  /** |**  cached
    Share value after restart.
    Without cached, after restart on failed then all of variable is re-eval
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - loop: ${ [1,2,3] }
        runs:
          - if: ${ $r.lv === 2 }
            cached:                                             # Cached value to reuse after restart
              lv: ${ $r.lv }
            js: throw new Error('error here ' + this.cached.lv)
            failure:
              ignore: true
              restart:
                max: 1
                sleep: 10s
    ```
  */
  cached?: any
  /** |**  placeholder
    It store values which are overrided when inherit a template
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - ->: printMyLog
        placeholder:
          name: ""
        ;js: this.logger("[MyLog] %s", this.placeholder.name)

      - <-: printMyLog        # expected print to "[MyLog] Test 1"
        placeholder:
          name: Test 1

      - <-: printMyLog        # expected print to "[MyLog] Test 2"
        placeholder:
          name: Test 2
    ```
  */
  placeholder?: any
  /** |**  debug
    How to print log details for each of item.
    Default is `info`
    Value must be in:
      - `true`: is `debug`
      - `all`: Same `trace`
      - `trace`: Print all of messages
      - `debug`: Print of `debug`, `info`, `warn`, `error`, `fatal` messages
      - `info`: Print `info`, `warn`, `error`, `fatal` messages
      - `warn`: Print `warn`, `error`, `fatal` messages
      - `error`: Print `error`, `fatal` messages
      - `fatal`: Print `fatal` messages
      - `secret`: Only show secret log. Example config, password, keys...
      - `silent`: Not print anything
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - name: Get data from a API
        debug: debug
        http'get:
          url: http://...../data.json
    ```
  */
  debug?: LoggerLevel | boolean
  /** |**  vars
    - Set value in the item to global vars to reused later
    - Declare and set value to variables to reused in the scene/global scope
    - If the first character is uppercase, it's auto assigned to global which is used in the program (all of scenes)
    - If the first character is NOT uppercase, it will be assigned to scene scope which is only used in the scene
    Variables:
      - `$v`, `$v`: Reference to variables
    @position top
    @tag It's a property in a tag
    @example
    A main scene file
    ```yaml
      - echo: Hello world
        vars: helloText             # Save output from echo to global variable "helloText"
      - echo: ${$v.helloText}    # => Hello world

      - vars:
          MainName: global var      # Is used in all of scenes
          mainName: local var       # Only used in this scene

      - name: test weak ref variables in parent state
        runs:
          - vars:
              url@wps: http://localhost/data.json
          - fetch'get:
              url: ${ $wps.deref().url }                        # Refer to "url@wps". It will be revoked after "test weak ref variables" finished
            vars:
              weakResponseData@wps: ${ this.$.response.data }   # Create a "weakResponseData" weakref state which is only available in "test weak ref variables" lifecycle

          - echo: ${ $wps.deref().weakResponseData }

      - name: test weak ref variables
        runs:
          - vars:
              url@wps: http://localhost/data.json
          - fetch'get:
              url: ${ $wps.deref().url }                        # Refer to "url@wps". It will be revoked after "test weak ref variables" finished
            vars:
              weakResponseData@wps: ${ this.$.response.data }   # Create a "weakResponseData" weakref state which is only available in "test weak ref variables" lifecycle

      - scene:
          path: ./child.scene.yaml

      - fetch'get:
          url: http://localhost/data.json
        vars:
          myResponseData: ${ this.$.response.data }                         # Assign response data to scene variable
          MyResponseData: ${ this.$.response.data }                         # Assign response data to global variable
          _: ${ $r.ws().responseDataInContext = this.$.response.data } # Assign response data to context variable

      - echo: ${$v.MainName}      # => global var
      - echo: ${$v.mainName}      # => local var
      - echo: ${$v.name}          # => undefined
      - echo: ${$v.Name}          # => global name here
    ```
    A scene file `child.scene.yaml` is:
    ```yaml
      - vars:
          Name: global name here
          name: scene name here     # Only used in this scene

      - echo: ${$v.MainName}      # => global var
      - echo: ${$v.mainName}      # => undefined
      - echo: ${$v.name}          # => scene name here
      - echo: ${$v.Name}          # => global name here
    ```
  */
  vars?: VarsProps
  /** |**  loop
    Loop to run items with a condition.
    Variables:
      - `$r.lv`: Get loop value
      - `$r.lk`: Get loop key
    @position top
    @tag It's a property in a tag
    @example
    Loop in array
    ```yaml
      - vars:
          arrs: [1,2,3,4]
      - loop: ${$v.arrs}
        echo: Index is ${$r.lk}, value is ${$r.lv}    # $r.lk ~ this.loopKey AND $r.lv ~ this.loopValue
      # =>
      # Index is 0, value is 1
      # Index is 1, value is 2
      # Index is 2, value is 3
      # Index is 3, value is 4
    ```

    Loop in object
    ```yaml
      - vars:
          obj: {
            "name": "thanh",
            "sex": "male"
          }
      - loop: ${$v.obj}
        echo: Key is ${$r.lk}, value is ${$r.lv}
      # =>
      # Key is name, value is thanh
      # Key is sex, value is male
    ```

    Dynamic loop in a condition
    ```yaml
      - vars:
          i: 0
      - loop: ${$v.i < 3}
        echo: value is ${$v.i++}
      # =>
      # value is 0
      # value is 1
      # value is 2
    ```

    Loop in nested items
    ```yaml
      - vars:
          arrs: [1,2,3]
      - loop: ${$v.arrs}
        name: group ${$loopValue}
        runs:
          - echo: value is ${$loopValue}                                  # => item value is "1" then "2" then "3"

          - loop: ${ [4,5,6] }
            runs:
              - echo: value is ${$loopValue}                              # => item value is "4" then "5" then "6"

              - echo: parent is ${this.parentProxy.parentProxy.loopValue} # => item value is "1" then "2" then "3"
      # =>
      # group 1
      # item value is 1
    ```
  */
  loop?: string | object[] | object
  /** |**  else
    Check condition before run the item and skip the next cases when it passed
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - vars:
          number: 11

      - if: ${$v.number === 11}
        echo: Value is 11                   # => Value is 11

      - elseif: ${$v.number > 10}
        echo: Value is greater than 10      # =>

      - else:
        echo: Value is lessthan than 10     # =>

      - echo: Done                          # => Done
    ```
  */
  else?: null
  /** |**  elseif
    Check condition before run the item and skip the next cases when it passed
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - vars:
          number: 11

      - if: ${$v.number === 11}
        echo: Value is 11                   # => Value is 11

      - elseif: ${$v.number > 10}
        echo: Value is greater than 10      # =>

      - elseif: ${$v.number < 10}
        echo: Value is lessthan than 10     # =>

      - echo: Done                          # => Done
    ```
  */
  elseif?: boolean | string
  /** |**  case
    shortcut for if + skipNext
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - vars:
          number: 11

      - case: ${$v.number === 11}        # When reach the conditional then execute and skip the next steps
        echo: Value is 11

      - case: ${$v.number > 10}
        echo: Value is greater than 10      # When reach the conditional then execute and skip the next steps

      - echo: Done                          # Never echo when reach the any conditional
    ```
  */
  case?: boolean | string
  /** |**  if
    Check condition before run the item
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - vars:
          number: 11

      - if: ${$v.number === 11}
        echo: Value is 11                   # => Value is 11

      - if: ${$v.number > 10}
        echo: Value is greater than 10      # => Value is greater than 10

      - if: ${$v.number < 10}
        echo: Value is lessthan than 10     # =>

      - echo: Done                          # => Done
    ```
  */
  if?: boolean | string
  /** |**  detach
    Push the tag execution to background jobs to run async, the next steps will be run ASAP. Before the program is exited, it will be released
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - name: job1
        detach: true
        loop: ${[1,2,3]}
        runs:
          - echo: Hello ${this.parentProxy.loopValue}
          - sleep: 1s
      - name: job2
        echo: first
      - name: job3
        echo: second
    ```
    In above example, job2, job3 will run step by step, but job1 run in background, the program will wait job1 done then finish the program
  */
  detach?: boolean | string
  /** |**  skipNext
    Skip the next steps in the same parent group when done this
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - loop: ${ [1,2,3] }
        runs:
          - echo: begin                                          # Always print begin

          - echo: ${ this.parentProxy.loopValue }
            skipNext: ${ this.parentProxy.loopValue === 2 }      # When $loopValue is 2, skip the next step

          - echo: end                                            # Only print end when $loopValue is not equals 2
    ```
  */
  skipNext?: boolean | string
  /** |**  async
    Execute parallel tasks
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - async: true
        http'get:
          url: /categories
        vars: categories
      - ~http'get:            # Can use shortcut by add "~"" before tag name
          url: /product/1
        vars: product

      - name: The product ${$v.product.name} is in the categories ${$v.categories.map(c => c.name)}
    ```
  */
  async?: boolean | string
  /** |**  runs
    Steps will be run in the running element
    @position top
    @tag It's a property in a tag
    @example
    ```yaml
      - http'server:
          address: 0.0.0.0:1234
        runs:
          - echo: Do something when a request comes
          - echo: Do something when a request comes...
          ...

    ```
  */
  runs?: GroupItemProps[]

  _forceStop?: true
  /** |**  parentState
    - Set/Get value to context variables. Used in tags support `runs` and support parentState
    Variables:
      - `$r.ws()`: Reference to context state
    @position top
    @tag It's used in js code
    @example
    ```yaml
      - name: listen to handle an events
        event'on:
          name: test-event
        runs:
          - echo: ${ $r.ws().eventData }   # => { name: Test event, data: Hello }
          - echo: ${ $r.ws().eventOpts }            # => [ params 1, params 2 ]

      - event'emit:
          name: test-event
          data:
            name: Test event
            data: Hello
          opts:
            - params 1
            - params 2
    ```
    Access $r.ws() incursive
    ```yaml
      - name: Connect to redis
        ymlr-redis:
          uri: redis://localhost:6379
        runs:
          - name: access redis
            js: |
              await $r.ws().redis.client.publish('test-event/ping', 'level 1')

          - name: after redis is connected, start listening to handle an events
            event'on:
              name: test-event
            runs:
              - echo: ${ $r.ws().eventData }   # => { name: Test event, data: Hello }
              - echo: ${ $r.ws().eventOpts }            # => [ params 1, params 2 ]

              - name: access redis
                js: |
                  await $r.ws().redis.client.publish('test-event/ping', 'level 2')

      - event'emit:
          name: test-event
          data:
            name: Test event
            data: Hello
          opts:
            - params 1
            - params 2
    ```
  */
  private _weakParentState: any | null = null
  private _wpsRef?: { deref: () => any }
  get wps(): { deref: () => any } {
    if (this._wpsRef) return this._wpsRef
    if (this._creator) return this._creator.proxy.wps
    this.wps = {}
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this._wpsRef!
  }

  set wps(weakParentState: any) {
    this._weakParentState = weakParentState
    if (!this._wpsRef) {
      this._wpsRef = { deref: () => this._weakParentState }
    }
  }

  _curDir?: string

  get curDir(): string {
    return this._curDir || this.parentProxy?.curDir as string
  }

  set curDir(p: string) {
    this._curDir = p
  }

  /** |**  Prefix path
    Prefix path which is support in all of tags.
    Can used in code by: proxy.getPath(pathOfFile: string)
    @position top
    @tag Global Notes
    @example
    ```sh
      cd /app
      yaml /scene/my-root-scene.yaml

      # in /scene/my-root-scene.yaml
      - scene:
          path: /scene/childs/child.yaml

      - include: ./partials/part1.yaml
    ```
    - `~~/`: map to current dir `/app/`
    -  `~/`: map to root scene dir `/scene/`
    - `~./`: map to current scene dir
             Example:
               + in `/scene/my-root-scene.yaml`:  => /scene
               + in `/scene/childs/child.yaml`:   => /scene/childs
               + in `./partials/part1.yaml`:      => /scene
    -  `./`: map to directory of the current yaml file
             Example:
               + in `/scene/my-root-scene.yaml`:  => /scene
               + in `/scene/childs/child.yaml`:   => /scene/childs
               + in `./partials/part1.yaml`:      => /scene/partials
    - `../`: map to parent directory of the current yaml file
             Example:
               + in `/scene/my-root-scene.yaml`:  => /
               + in `/scene/childs/child.yaml`:   => /
               + in `./partials/part1.yaml`:      => /scene
    -   `/`: absolute path
  */
  getPath(p: string) {
    if (!p) return p
    if (p.startsWith('~~/')) return join(this.rootScene.runDir, p.substring(3))
    if (p.startsWith('~./')) return join(this.sceneProxy.curDir, p.substring(3))
    if (p.startsWith('~/')) return join(this.rootSceneProxy.curDir, p.substring(2))
    if (p.startsWith('../')) return join(this.curDir, '..', p.substring(3))
    if (p.startsWith('./')) return join(this.curDir, p.substring(2))
    if (isAbsolute(p)) return resolve(p)
    return p
  }

  tag!: string
  _loopObject?: {
    loopKey?: any
    loopValue: any
  }

  get loopObject(): any {
    return this._loopObject ?? this.parentProxy?.loopObject
  }

  get loopKey(): any {
    return this.loopObject?.loopKey
  }

  get loopValue(): any {
    return this.loopObject?.loopValue
  }

  get globalEvent() {
    return GlobalEvent
  }

  get $v() {
    return this.scene.localVars
  }

  get $u() {
    return UtilityFunctionManager.Instance
  }

  get $c() {
    return Constants
  }

  readonly parent?: Element
  errorStack?: ErrorStack

  readonly _creator?: Element
  get parentProxy() {
    return this.parent?.proxy
  }

  readonly scene!: Scene

  get sceneProxy() {
    return this.scene?.proxy
  }

  readonly rootScene!: RootScene

  get rootSceneProxy() {
    return this.rootScene?.proxy
  }

  get $() {
    return this.element
  }

  get contextName() {
    return this.context || `@${this.tag}`
  }

  get isSkipNext() {
    return this.skipNext === null || !!this.skipNext
  }

  private _logger?: Logger | null
  get logger(): Logger {
    if (!this._logger) {
      this._logger = (this.parentProxy || this.rootSceneProxy).logger.clone(this.contextName, this.debug, this.errorStack)
    }
    return this._logger
  }

  // TODO: need to update others plugins before remove it
  set logger(logger: Logger) {
    this._logger = logger
  }

  contextExpose() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this
    return {
      ws: () => self.wps.deref(),
      get lk() {
        return self.loopKey
      },
      get lv() {
        return self.loopValue
      }
    }
  }

  result?: any
  error?: Error

  private elementAsyncProps?: any

  constructor(public element: T, props: any = {}) {
    globalThis.copyProps(this, props)
    // this.tag = element.constructor?.name
    Object.defineProperty(element, 'proxy', {
      enumerable: false,
      configurable: false,
      writable: false,
      value: this
    })
    if (element.asyncConstructor) this.elementAsyncProps = props
  }

  setDebug(debug?: string) {
    if (!debug) return
    this.debug = GetLoggerLevel(debug)
    if (this._logger) {
      this._logger.level = LevelFactory.GetInstance(this.debug)
    }
  }

  // getParentByClassName<T extends Element>(...ClazzTypes: Array<new (...args: any[]) => T>): ElementProxy<T> | undefined {
  //   let parentElement: Element | undefined = this.parent
  //   while (parentElement) {
  //     if (ClazzTypes.some(ClazzType => parentElement instanceof ClazzType)) {
  //       return parentElement.proxy as ElementProxy<T>
  //     }
  //     parentElement = parentElement.proxy.parent
  //   }
  //   return undefined
  // }

  getParentByClassName<T extends Element>(...ClazzTypes: Array<new (...args: any[]) => T>): ElementProxy<T> | undefined {
    for (let parent = this.parent; parent; parent = parent.proxy.parent) {
      for (const ClazzType of ClazzTypes) {
        if (parent instanceof ClazzType) {
          return parent.proxy
        }
      }
    }
    return undefined
  }

  async setVarsAfterExec() {
    if (this.vars) {
      const keys = await this.scene.setVars(this.vars, this.result, this)
      if (!keys?.length || !this.logger.is(LoggerLevel.trace)) return
      this.logger.trace('[vars] \t%j', keys.reduce<Record<string, any>>((sum, e) => {
        sum[e] = this.scene.localVars[e]
        return sum
      }, {}))
    }
  }

  async evalPropsBeforeExec() {
    if (typeof this.failure?.filterDebug === 'string') {
      this.failure.filterDebug = await bindFunctionScript(
        this.failure.filterDebug,
        this,
        'error'
      )
    }

    const element: any = this.element
    const ignoredProps = element.ignoreEvalProps?.length
      ? new Set(element.ignoreEvalProps)
      : undefined

    const tasks: Array<Promise<unknown>> = []

    for (const key of Object.keys(element)) {
      if (
        !validateAlphaKey(key) ||
        DEFAULT_IGNORE_EVAL_ELEMENT_PROPS.has(key) ||
        ignoredProps?.has(key) ||
        !isGetEvalExp(element[key])
      ) {
        continue
      }

      tasks.push(
        this.scene.getVars(element[key], this).then(value => {
          element[key] = value
        })
      )
    }

    for (const key of DEFAULT_AUTO_EVAL_BASE_PROPS) {
      const value = (this as any)[key]

      if (isGetEvalExp(value)) {
        tasks.push(
          this.scene.getVars(value, this).then(result => {
            ; (this as any)[key] = result
          })
        )
      }
    }

    await Promise.all(tasks)
  }

  async callFunctionScript(script: string, others: Record<string, any> = {}) {
    const $r = this.contextExpose()
    const rs = await callFunctionScript(script, this, {
      ...others,
      $r,
      $ws: $r.ws,
      $lv: $r.lv,
      $lk: $r.lk,
      $v: this.scene.localVars,
      $u: this.rootScene.globalUtils,
      $c: Constants,
      $e: process.env
    })
    return rs
  }

  async exec(parentState: Record<string, any> = {}) {
    if (this.element.asyncConstructor) {
      await this.element.asyncConstructor(this.elementAsyncProps)
      this.elementAsyncProps = undefined
      this.element.asyncConstructor = undefined
    }

    ElementProxy.DEBUG_LIFE_CIRCLE && this.globalEvent.emit('@elementProxy:exec.0', this)

    const isAddIndent = this.parentProxy?.logger.meta?.printedName
    if (isAddIndent) this.logger.addIndent()
    try {
      try {
        await this.evalPropsBeforeExec()
        if (!this.element.hideName) {
          if (this.name) {
            if (this.logger.info(`${this.runs?.length ? ICON_MULTIPLE_STEP : ICON_SINGLE_STEP}${this.icon ? `${this.icon} ` : ''}${this.name}`)) {
              this.logger.meta = { printedName: true }
            }
          } else if (this.name === '') {
            this.logger.meta = { printedName: true }
          }
        }
        const isContinue = await this.element.preExec?.()
        if (isContinue === false) {
          return null
        }
        const result = await this.element.exec(parentState)
        if (this.result instanceof Returns) {
          this.result = this.result.result
        } else {
          this.result = result
        }
      } catch (cause: unknown) {
        const err: any =
          cause instanceof Error
            ? cause
            : new Error(
              typeof cause === 'string'
                ? cause
                : `Non-Error value thrown: ${String(cause)}`
            )

        if (!err.proxyName && this.name) {
          err.proxyName = this.name
        }

        this.error = err
        throw err
      }
      await this.setVarsAfterExec()
    } catch (err) {
      ElementProxy.DEBUG_LIFE_CIRCLE && this.globalEvent.emit('@elementProxy:exec.1', this, err)
      throw err
    } finally {
      if (isAddIndent) this.logger.removeIndent()
      ElementProxy.DEBUG_LIFE_CIRCLE && this.globalEvent.emit('@elementProxy:exec.1', this)
    }
    return this.result
  }

  async isValid() {
    if (this.placeholder) {
      this.placeholder = await this.scene.getVars(this.placeholder, this)
    }
    if (this.cached) {
      this.cached = await this.scene.getVars(this.cached, this)
    }
    const condition = this.elseif ?? this.if
    const isValid = (condition === undefined) || await this.scene.getVars(condition, this)
    if (!isValid) {
      return isValid
    }
    if (this.id) {
      this.id = await this.scene.getVars(this.id, this)
      await this.scene.setVars(this.id, this)
    }
    if (this.context) {
      this.context = await this.scene.getVars(this.context, this)
    }
    return isValid
  }

  async isAsync() {
    if (typeof this.async === 'string') {
      this.async = await this.scene.getVars(this.async, this)
    }
    return this.async
  }

  async isDetach() {
    if (typeof this.detach === 'string') {
      this.detach = await this.scene.getVars(this.detach, this)
    }
    return this.detach
  }

  async dispose() {
    if (this._logger === null) return
    ElementProxy.DEBUG_LIFE_CIRCLE && this.globalEvent.emit('@elementProxy:dispose.0', this)
    try {
      try {
        await this.element.innerRunsProxy?.dispose()
      } finally {
        try {
          await this.element.dispose?.()
        } finally {
          this.rootScene?.onAppExit?.delete(this.element as any)
          this._logger?.dispose()
          this._logger = null
          this._weakParentState = null
          this._wpsRef = undefined
          this.cached = undefined
          this.placeholder = undefined
          this.elementAsyncProps = undefined
          if (!ENVGlobal.DEBUG_GROUP_RESULT) {
            this.result = undefined
            this.error = undefined
          }
        }
      }
    } finally {
      ElementProxy.DEBUG_LIFE_CIRCLE && this.globalEvent.emit('@elementProxy:dispose.1', this)
    }
  }
}

export class BaseElementProxy<T extends Element> extends ElementProxy<T> {
  constructor(public element: T, props: any = {}) {
    super(element, props)
  }

  override async exec(parentState: Record<string, any>) {
    const rs = await this.element.exec(parentState)
    return rs
  }

  override async dispose() {
    await this.element.dispose()
  }
}
