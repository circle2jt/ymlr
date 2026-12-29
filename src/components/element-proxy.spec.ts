import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Testing } from 'src/testing'
import { RootScene } from './root-scene'

describe('ElementProxy.getPath', () => {
  let tempRoot: string

  beforeEach(async () => {
    await Testing.reset()
    tempRoot = mkdtempSync(join(tmpdir(), 'ymlr-getpath-'))
    mkdirSync(join(tempRoot, 'childs'), { recursive: true })
    mkdirSync(join(tempRoot, 'partials'), { recursive: true })
  })

  afterEach(() => {
    rmSync(tempRoot, { recursive: true, force: true })
  })

  test('resolves all path prefixes in rootScene, child scene, and included partial', async () => {
    const partialPath = join(tempRoot, 'partials', 'p1.yaml')
    const childPath = join(tempRoot, 'childs', 'child1.yaml')
    const rootPath = join(tempRoot, 'rootscene.yaml')

    writeFileSync(partialPath, `
- js: |
    $v.partialPaths = {
      run: this.getPath('~~/a.yaml'),
      root: this.getPath('~/a.yaml'),
      scene: this.getPath('~./a.yaml'),
      cur: this.getPath('./a.yaml'),
      parent: this.getPath('../a.yaml'),
      abs: this.getPath('/abs/a.yaml')
    }
`)

    writeFileSync(childPath, `
- js: |
    $v.ChildPaths = {
      run: this.getPath('~~/a.yaml'),
      root: this.getPath('~/a.yaml'),
      scene: this.getPath('~./a.yaml'),
      cur: this.getPath('./a.yaml'),
      parent: this.getPath('../a.yaml'),
      abs: this.getPath('/abs/a.yaml')
    }
`)

    writeFileSync(rootPath, `
runs:
  - js: |
      $v.rootPaths = {
        run: this.getPath('~~/a.yaml'),
        root: this.getPath('~/a.yaml'),
        scene: this.getPath('~./a.yaml'),
        cur: this.getPath('./a.yaml'),
        parent: this.getPath('../a.yaml'),
        abs: this.getPath('/abs/a.yaml')
      }
  - include: ./partials/p1.yaml
  - scene:
      path: ./childs/child1.yaml
`)

    const rootScene = await Testing.createElementProxy<RootScene>(RootScene, { path: rootPath })
    try {
      await rootScene.exec()
      const vars = rootScene.element.localVars
      const runDir = rootScene.element.runDir

      expect(vars.rootPaths).toEqual({
        run: join(runDir, 'a.yaml'),
        root: join(tempRoot, 'a.yaml'),
        scene: join(tempRoot, 'a.yaml'),
        cur: join(tempRoot, 'a.yaml'),
        parent: join(tempRoot, '..', 'a.yaml'),
        abs: resolve('/abs/a.yaml')
      })

      expect(vars.partialPaths).toEqual({
        run: join(runDir, 'a.yaml'),
        root: join(tempRoot, 'a.yaml'),
        scene: join(tempRoot, 'a.yaml'),
        cur: join(tempRoot, 'partials', 'a.yaml'),
        parent: join(tempRoot, 'a.yaml'),
        abs: resolve('/abs/a.yaml')
      })

      expect(vars.ChildPaths).toEqual({
        run: join(runDir, 'a.yaml'),
        root: join(tempRoot, 'a.yaml'),
        scene: join(tempRoot, 'childs', 'a.yaml'),
        cur: join(tempRoot, 'childs', 'a.yaml'),
        parent: join(tempRoot, 'a.yaml'),
        abs: resolve('/abs/a.yaml')
      })
    } finally {
      await rootScene.dispose()
    }
  })
})
