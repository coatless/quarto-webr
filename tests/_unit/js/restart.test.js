import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { loadBrowserScript } from '../../_harness/load-globals.js'

// jsdom's contexts can't import modules, so the script gets webR handed to it.
const source = readFileSync('_extensions/webr/qwebr-document-engine-initialization.js', 'utf8')

describe('restarting R', () => {
  let ctx
  let instances
  const messages = []
  const wait = () => new Promise((resolve) => setTimeout(resolve))

  const load = ({ packages = [''], isolationWorker = null } = {}) => {
    instances = []
    messages.length = 0
    ctx = loadBrowserScript([], '', {
      qwebrCustomizedWebROptions: { baseURL: 'https://webr.test/' },
      qwebrPackageRepoURLS: [''],
      qwebrIsolationWorker: isolationWorker,
      qwebrInstallRPackagesList: packages,
      qwebrSetupRPackages: !packages.includes(''),
      qwebrAutoloadRPackages: false,
      qwebrUpdateStatusHeader: (message, phase = 'starting') => messages.push([message, phase]),
      qwebrUpdateStatusMessage: () => {},
      qwebrSetInteractiveButtonState: () => {},
      qwebrMarkReady: () => messages.push(['Ready', 'ready']),
      qwebrLogRun: () => {},
      qwebrLogRestart: () => messages.push('noted in the history'),
      qwebrPanel: { restarting: () => messages.push('marks cleared') },
      qwebrClearRunNumbers: () => messages.push('numbers cleared'),
    })
    ctx.webRModule = Promise.resolve({
      WebR: class {
        constructor() { this.code = []; this.closed = false; this.Shelter = class {}; instances.push(this) }
        async init() {}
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
    await ctx.qwebrRunSetupCell({ code: 'b <- 2', options: {} })
    ctx.qwebrStarted = true
    messages.length = 0
    await ctx.qwebrRestart()
    expect(instances.map((webR) => webR.closed)).toEqual([true, false])
    expect(ctx.mainWebR).toBe(instances[1])
    expect(instances[1].code.slice(-3)).toEqual(["webr::install('dplyr');", 'a <- 1', 'b <- 2'])
    expect(messages[0]).toEqual(['Restarting R…', 'starting'])
    expect(messages).toEqual(expect.arrayContaining(['marks cleared', 'numbers cleared', 'noted in the history']))
    expect(messages.at(-1)).toEqual(['Ready', 'ready'])
    expect(ctx.qwebrRestarting).toBe(null)
    // Not once more for every restart.
    await ctx.qwebrRestart()
    expect(instances[2].code.filter((code) => code === 'a <- 1')).toHaveLength(1)
  })

  it.each([[true, 0], [false, 1]])('with a service worker to install, and a page that reloads: %s, starts webR %s times', async (reloads, times) => {
    load({ isolationWorker: './worker.js' })
    ctx.qwebrIsolate = async (url) => { expect(url).toBe('./worker.js'); return reloads }
    begin()
    await wait()
    expect(instances).toHaveLength(times)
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
    expect(messages.at(-1)).toEqual(["webR couldn't restart", 'failed'])
    expect(await ctx.qwebrRestarting).toBe(false)
  })
})
