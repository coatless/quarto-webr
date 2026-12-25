import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { loadBrowserScript } from '../../_harness/load-globals.js'

// jsdom's contexts can't import modules, so the script gets webR handed to it.
const source = readFileSync('_extensions/webr/qwebr-document-engine-initialization.js', 'utf8')

describe('restarting R', () => {
  let ctx
  let instances
  const messages = []
  const wait = () => new Promise((resolve) => setTimeout(resolve))

  const load = ({ packages = [''], isolationWorker = null, url, baseUrl = 'https://webr.test/', onDemand = 'auto', cells = [], body = '' } = {}) => {
    instances = []
    messages.length = 0
    ctx = loadBrowserScript(['qwebr-compute-engine.js'], '<script type="text/x-r" class="qwebr-r-source">runtime</script><script type="text/x-r" class="qwebr-r-source">more of it</script>' + body, {
      qwebrLoadOnDemand: onDemand,
      qwebrCellDetails: cells,
      qwebrCustomizedWebROptions: { baseUrl },
      qwebrPackageRepoURLS: [''],
      qwebrIsolationWorker: isolationWorker,
      qwebrInstallRPackagesList: packages,
      qwebrSetupRPackages: !packages.includes(''),
      qwebrAutoloadRPackages: false,
      qwebrUpdateStatusHeader: (message, phase = 'starting') => messages.push([message, phase]),
      qwebrUpdateStatusMessage: () => {},
      qwebrSetInteractiveButtonState: (...state) => { ctx.buttons = state },
      qwebrMarkReady: () => messages.push(['Ready', 'ready']),
      qwebrLogRun: () => {},
      qwebrLogRestart: () => messages.push('noted in the history'),
      qwebrPanel: { restarting: () => messages.push('marks cleared') },
      qwebrClearRunNumbers: () => messages.push('numbers cleared'),
    }, { url })
    ctx.webRModule = Promise.resolve({
      WebR: class {
        constructor() { this.code = []; this.closed = false; this.Shelter = class {}; instances.push(this) }
        init() { return ctx.startWebR?.(instances.length) ?? Promise.resolve() }
        close() { this.closed = true }
        async flush() {}
        async evalRVoid(code) { if (ctx.broken) throw new Error('offline'); this.code.push(code) }
      },
    })
  }
  const begin = () => ctx.eval(source.replace(/import\([^)]*\)/, 'webRModule'))
  const start = async (options) => {
    load(options)
    begin()
    await ctx.qwebrInstance
  }

  it('replaces webR, with its packages and the setup cells that had run', async () => {
    await start({ packages: ['dplyr'] })
    await ctx.qwebrRunSetupCell({ code: 'a <- 1', options: {} })
    await ctx.qwebrRunSetupCell({ code: 'b <- 2', options: { envir: 'ex01', inherit: 'false' } })
    ctx.qwebrStarted = true
    messages.length = 0
    await ctx.qwebrRestart()
    expect(instances.map((webR) => webR.closed)).toEqual([true, false])
    expect(ctx.mainWebR).toBe(instances[1])
    expect(instances[1].code.slice(-3)).toEqual(["webr::install('dplyr');", '.qwebr$set_up("a <- 1", "", TRUE)', '.qwebr$set_up("b <- 2", "ex01", FALSE)'])
    expect(messages[0]).toEqual(['Restarting R…', 'starting'])
    expect(messages).toEqual(expect.arrayContaining(['marks cleared', 'numbers cleared', 'noted in the history']))
    expect(messages.at(-1)).toEqual(['Ready', 'ready'])
    expect(ctx.qwebrRestarting).toBe(null)
    // Not once more for every restart.
    await ctx.qwebrRestart()
    expect(instances[2].code.filter((code) => code.includes('a <- 1'))).toHaveLength(1)
  })

  it.each([
    ['auto', { context: 'interactive' }, 'hidden', true],
    ['auto', { context: 'interactive' }, '', false],
    ['true', { context: 'interactive' }, '', true],
    ['false', { context: 'interactive' }, 'hidden', false],
    ['true', { context: 'interactive', autorun: 'true' }, 'hidden', false],
    ['true', { context: 'output' }, 'hidden', false],
    ['true', { context: 'setup' }, 'hidden', false],
  ])('with load-on-demand %s and a cell %o that is %s, waits: %s', async (onDemand, options, hidden, waits) => {
    load({ onDemand, cells: [{ id: 1, options }], body: `<div ${hidden}><div id="qwebr-insertion-location-1"></div></div>` })
    begin()
    await wait()
    expect(instances).toHaveLength(waits ? 0 : 1)
    if (!waits) return
    expect(messages).toEqual([['Loads when you run code', 'idle']])
    ctx.qwebrUse()
    await ctx.qwebrInstance
    expect(instances).toHaveLength(1)
    expect(messages[1]).toEqual(['Loading R…', 'starting'])
  })

  it("doesn't wait on slides, which hide those that aren't showing", async () => {
    load({ cells: [{ id: 1, options: { context: 'interactive' } }], body: '<section hidden><div id="qwebr-insertion-location-1"></div></section>' })
    begin()
    await wait()
    expect(instances).toHaveLength(1)
  })

  it.each([[true, 0], [false, 1]])('with a service worker to install, and a page that reloads: %s, starts webR %s times', async (reloads, times) => {
    load({ isolationWorker: './worker.js' })
    ctx.qwebrIsolate = async (url) => { expect(url).toBe('./worker.js'); return reloads }
    begin()
    await wait()
    expect(instances).toHaveLength(times)
    // A reload would lose what the reader has started until then.
    expect(ctx.buttons).toEqual(reloads ? undefined : [''])
  })

  it('restarts once for two requests at the same time', async () => {
    await start()
    ctx.qwebrRestart()
    await ctx.qwebrRestart()
    expect(instances).toHaveLength(2)
  })

  it('during startup, leaves it to startup to say that R is ready', async () => {
    await start()
    await ctx.qwebrRestart()
    expect(messages.map(([message]) => message)).not.toContain('Ready')
  })

  it('says so when R does not come back', async () => {
    await start()
    ctx.qwebrStarted = true
    ctx.broken = true
    expect(await ctx.qwebrRestart()).toBe(false)
    expect(messages.at(-1)).toEqual(["R couldn't restart", 'failed'])
    expect(await ctx.qwebrRestarting).toBe(false)
  })

  describe('on a page opened from disk', () => {
    let workers
    /** Start a webR that makes its worker the way the real one does. */
    const startFrom = async (url) => {
      load({ url })
      workers = []
      ctx.Worker = class { constructor(address) { workers.push(address) } }
      ctx.Blob = class { constructor(parts) { this.source = parts.join('') } }
      ctx.URL.createObjectURL = ({ source }) => source
      const { WebR } = await ctx.webRModule
      ctx.Base = WebR
      ctx.webRModule = Promise.resolve({
        WebR: ctx.eval(`(class extends Base {
          constructor({ baseUrl }) {
            super()
            const page = new URL(location.href), script = new URL(baseUrl, location.origin)
            if (page.host === script.host && page.protocol === script.protocol) new Worker(baseUrl + 'webr-worker.js')
          }
        })`),
      })
      begin()
      await ctx.qwebrInstance
    }

    it('starts webR although the page has no origin', async () => {
      await startFrom('file:///Users/reader/homework.html')
      expect(instances).toHaveLength(1)
      expect(workers).toHaveLength(1)
      expect(workers[0]).toMatch(/importScripts\("https:\/\/webr\.test\/webr-worker\.js"\);$/)
      // Only webR sees the page like that.
      expect(new ctx.URL('a.html', 'https://example.test/').href).toBe('https://example.test/a.html')
      ctx.eval('new Worker("other.js")')
      expect(workers[1]).toBe('other.js')
    })

    it('leaves webR alone everywhere else', async () => {
      await startFrom('https://example.test/')
      expect(instances).toHaveLength(1)
      expect(workers).toEqual([])
    })

    /** A worker in which files can be read, or can't, as in Safari. */
    const runWorker = (readable) => {
      const reads = []
      const scope = vm.createContext({
        Blob: class {
          constructor(parts) { this.size = Buffer.concat(parts.map((part) => Buffer.from(part))).length }
          slice(start, end) { return Object.assign(new scope.Blob([]), { size: end - start }) }
        },
        FileReaderSync: class {
          readAsArrayBuffer(blob) { reads.push(blob); if (!readable) throw new Error('NotReadableError'); return 'from the browser' }
        },
        importScripts() {},
      })
      scope.self = scope
      vm.runInContext(workers[0], scope)
      const read = (code) => vm.runInContext(`(() => { const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5]).buffer]); const data = new FileReaderSync().readAsArrayBuffer(${code}); return typeof data === 'string' ? data : [...new Uint8Array(data)] })()`, scope)
      return { read, reads }
    }

    it("reads R's packages in Safari, whose workers can't read files there", async () => {
      await startFrom('file:///Users/reader/homework.html')
      const { read } = runWorker(false)
      expect([...read('blob')]).toEqual([1, 2, 3, 4, 5])
      expect([...read('blob.slice(1, 5).slice(1, 3)')]).toEqual([3, 4])
      expect(() => read("new Blob(['text'])")).toThrow('NotReadableError')
    })

    it('leaves the reading to the browser if it can', async () => {
      await startFrom('file:///Users/reader/homework.html')
      expect(runWorker(true).read('blob')).toBe('from the browser')
    })
  })

  describe('with a download that takes long', () => {
    const forever = new Promise(() => {})
    const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    /** Start webR while another connection needs `ms` for a file, or is offline if that is null. */
    const slowly = async (startWebR, ms = 0, page) => {
      load(page)
      ctx.qwebrPatience = 40
      ctx.startWebR = startWebR
      ctx.asked = []
      ctx.kept = []
      ctx.fetch = async (url, options) => {
        ctx.asked.push([url, options])
        if (ms === null) throw new TypeError('offline')
        return { url, signal: options.signal }
      }
      ctx.caches = {
        open: async () => ({
          put: async (url, { signal }) => {
            await Promise.race([after(ms), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))])
            ctx.kept.push(url)
          },
        }),
        delete: vi.fn(async () => true),
      }
      begin()
      await ctx.qwebrInstance
    }

    it('starts again once its files came over another connection, as then it is stuck', async () => {
      await slowly((nth) => (nth === 1 ? forever : Promise.resolve()))
      expect(instances.map((webR) => webR.closed)).toEqual([true, false])
      expect(ctx.mainWebR).toBe(instances[1])
      expect(ctx.kept).toEqual(['R.wasm', 'libRblas.so', 'libRlapack.so'].map((name) => `https://webr.test/${name}`))
      // Browsers don't use the same connection for requests with and without credentials.
      expect(ctx.asked[0][1]).toMatchObject({ mode: 'no-cors', credentials: 'include', cache: 'reload' })
      expect(ctx.caches.delete, "the browser's own cache has them").toHaveBeenCalled()
      expect(messages[0]).toEqual(['Still loading R. The connection seems slow.', 'starting'])
    })

    it('asks no other server', async () => {
      const baseUrl = 'https://webr.r-wasm.org/v0.6.1/'
      await slowly((nth) => (nth < 2 ? forever : Promise.resolve()), 0, { baseUrl })
      expect(ctx.asked.every(([url]) => url.startsWith(baseUrl))).toBe(true)
      expect(ctx.qwebrCustomizedWebROptions.baseUrl).toBe(baseUrl)
    })

    it('leaves the connection to webR if another is no faster, and tries again later', async () => {
      await slowly(() => after(400), 10000)
      expect(instances.map((webR) => webR.closed)).toEqual([false])
      expect(ctx.kept).toEqual([])
      const signals = ctx.asked.map(([, { signal }]) => signal.aborted)
      expect(signals.length).toBeGreaterThan(3)
      expect(signals.slice(0, 3)).toEqual([true, true, true])
    })

    it('keeps an R that gets ready while it tries another connection', async () => {
      await slowly(() => vi.waitFor(() => expect(ctx.asked).not.toEqual([]), { interval: 1 }), 10000)
      expect(instances.map((webR) => webR.closed)).toEqual([false])
    })

    it('waits for a connection that is gone to come back', async () => {
      await slowly(() => after(150), null)
      expect(instances.map((webR) => webR.closed)).toEqual([false])
    })

    it('waits in browsers that have nowhere to keep the files', async () => {
      load()
      ctx.qwebrPatience = 40
      ctx.startWebR = () => after(150)
      ctx.fetch = async () => ({})
      begin()
      await ctx.qwebrInstance
      expect(instances.map((webR) => webR.closed)).toEqual([false])
    })

    it('starts again only once, and then says what the reader can do', async () => {
      // Private windows don't keep the files, so starting again would only lose what has come so far.
      await slowly((nth) => (nth === 1 ? forever : after(400)))
      expect(instances.map((webR) => webR.closed)).toEqual([true, false])
      expect(ctx.kept).toHaveLength(3)
      expect(messages.at(-1)).toEqual(['Still loading R. Reopening the browser can help.', 'starting'])
    })

    it('reports a webR that cannot start at all', async () => {
      await expect(slowly(() => Promise.reject(new Error('no worker')))).rejects.toThrow('no worker')
      expect(ctx.asked).toEqual([])
    })
  })
})
