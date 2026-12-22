import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadBrowserScript, loadWorkerScript } from '../../_harness/load-globals.js'

const marked = (mode, body = 'é') => `<!doctype html><html><head><meta name="quarto-isolation" content="${mode}"></head><body>${body}</body></html>`
const MARKED = marked('auto')
const PLAIN = '<!doctype html><html><head></head><body><meta name="quarto-isolation" content="auto"></body></html>'

describe('isolation service worker', () => {
  let answer
  let ask
  let served

  beforeEach(() => {
    const listeners = {}
    loadWorkerScript('qwebr-isolation-worker.js', {
      addEventListener: (type, listener) => { listeners[type] = listener },
      fetch: async () => served,
      Response, Headers, TextDecoder,
    })
    answer = (request) => {
      let answered
      listeners.fetch({ request: { mode: 'navigate', destination: 'document', ...request }, respondWith: (response) => { answered = response } })
      return answered
    }
    ask = (data = 'quarto-isolation') => new Promise((resolve) => {
      const port = { postMessage: resolve }
      let waiting = null
      listeners.message({ data, source: { url: 'https://example.test/page.html' }, ports: [port], waitUntil: (work) => { waiting = work } })
      if (!waiting) resolve('no answer')
    })
  })

  const page = (body, init) => new Response(body, { headers: { 'Content-Type': 'text/html', 'X-Host': 'kept' }, ...init })
  const isolationHeaders = (response) => ['Cross-Origin-Opener-Policy', 'Cross-Origin-Embedder-Policy'].map((name) => response.headers.get(name))

  it('adds the headers to a page that asks for them and leaves the rest of it alone', async () => {
    served = page(MARKED, { status: 203 })
    const response = await answer({})
    expect(isolationHeaders(response)).toEqual(['same-origin', 'credentialless'])
    expect(response.headers.get('X-Host')).toBe('kept')
    expect(response.status).toBe(203)
    expect(await response.text()).toBe(MARKED)
  })

  it('finds the mark when it arrives in pieces', async () => {
    const bytes = new TextEncoder().encode(MARKED)
    served = page(new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7))
        controller.close()
      },
    }))
    const response = await answer({})
    expect(isolationHeaders(response)).toEqual(['same-origin', 'credentialless'])
    expect(await response.text()).toBe(MARKED)
  })

  it('returns every other page as it came', async () => {
    served = page(PLAIN)
    const response = await answer({})
    expect(response).toBe(served)
    expect(await response.text()).toBe(PLAIN)
  })

  // Isolation stops pages from other sites that are embedded in this one.
  it.each([
    ['a video', '<iframe src="https://www.youtube.com/embed/x"></iframe>'],
    ['a slide with a page behind it', '<section data-background-iframe="https://example.com"></section>'],
    ['comments', '<script>script.src = "https://giscus.app/client.js"</script>'],
    ['annotations', '<script async src="https://hypothes.is/embed.js"></script>'],
  ])('leaves a page with %s alone, unless its author insists', async (_, body) => {
    served = page(marked('auto', body))
    expect(await answer({})).toBe(served)
    served = page(marked('auto', body))
    expect(await ask()).toBe(false)
    served = page(marked('true', body))
    expect(isolationHeaders(await answer({}))).toEqual(['same-origin', 'credentialless'])
  })

  it('does not mistake code about embedding for an embedded page', async () => {
    served = page(marked('auto', '<pre>&lt;iframe src="x"&gt;</pre><script>config = "\\u003ciframe>"</script>'))
    expect(await ask()).toBe(true)
  })

  it('tells a page whether it would add the headers', async () => {
    served = page(MARKED)
    expect(await ask()).toBe(true)
    served = page(PLAIN)
    expect(await ask()).toBe(false)
    expect(await ask('something else')).toBe('no answer')
  })

  it('returns a redirect as it came', async () => {
    served = new Response(null, { status: 302 })
    expect(await answer({})).toBe(served)
  })

  // An isolated page refuses workers without this header, such as those of a
  // webR that the site hosts itself.
  it('lets the page start workers from its own site', async () => {
    served = new Response('postMessage(1)', { headers: { 'X-Host': 'kept' } })
    const response = await answer({ mode: 'same-origin', destination: 'worker' })
    expect(isolationHeaders(response)).toEqual([null, 'credentialless'])
    expect(response.headers.get('X-Host')).toBe('kept')
    expect(await response.text()).toBe('postMessage(1)')
  })

  it('stays out of requests that are not page visits', () => {
    expect(answer({ mode: 'cors', destination: 'script' })).toBe(undefined)
  })

  // The speaker view of a deck shows its slides in frames.
  it('adds the headers to such a page in a frame, which an isolated page needs to show it', async () => {
    served = page(MARKED)
    expect(isolationHeaders(await answer({ destination: 'iframe' }))).toEqual(['same-origin', 'credentialless'])
  })
})

describe('isolate', () => {
  const SCRIPT = 'https://example.test/qwebr-isolation-worker.js'
  let isolate
  let win
  let workers
  let stored
  let console
  let mark
  // What the worker answers when the page asks whether it would add the headers.
  let would

  beforeEach(() => {
    console = { warn: vi.fn() }
    const ctx = loadBrowserScript('qwebr-isolation.js', '<meta name="quarto-isolation" content="auto">', { console, MessageChannel })
    mark = ctx.document.querySelector('meta[name="quarto-isolation"]')
    stored = new Map()
    would = true
    const active = { postMessage: vi.fn((message, [port]) => { port.postMessage(would) }) }
    workers = { ready: Promise.resolve({ active }), register: vi.fn(async () => ({})), getRegistration: vi.fn(async () => undefined) }
    // Locks are held one after the other, like the browser's.
    let held = Promise.resolve()
    const locks = { request: (name, work) => { const mine = held.then(work); held = mine.catch(() => {}); return mine } }
    win = {
      crossOriginIsolated: false,
      navigator: { serviceWorker: workers, locks, userAgent: 'Safari 27' },
      document: ctx.document,
      location: { reload: vi.fn() },
      localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) },
    }
    win.self = win.top = win
    isolate = (options) => ctx.qwebrIsolate('../qwebr-isolation-worker.js', { win, ...options })
  })

  it('registers the worker and reloads once', async () => {
    expect(await isolate()).toBe(true)
    expect(workers.register).toHaveBeenCalledWith(SCRIPT)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('does nothing on a page that is isolated, and may reload again later', async () => {
    await isolate()
    win.crossOriginIsolated = true
    expect(await isolate()).toBe(false)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    // A forced refresh skips the service worker.
    win.crossOriginIsolated = false
    expect(await isolate()).toBe(true)
  })

  it('reloads once in a browser that ignores the headers, and tries again after an update', async () => {
    await isolate()
    expect(await isolate()).toBe(false)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    win.navigator.userAgent = 'Safari 28'
    expect(await isolate()).toBe(true)
  })

  it.each([
    ['service workers are missing, as on http or in a private window', () => { win.navigator = {} }],
    ['the page is in a frame', () => { win.top = {} }],
    ['the worker cannot be registered', () => { workers.register = async () => { throw new Error('404') } }],
    ['the browser blocks storage', () => { win.localStorage = { getItem() { throw new Error('denied') } } }],
    ['another service worker handles the page', () => { workers.getRegistration = async () => ({ active: { scriptURL: 'https://example.test/webr-serviceworker.js' } }) }],
    ['the worker takes too long', () => { workers.ready = new Promise(() => {}) }],
    ['the worker takes too long to install', () => { workers.register = () => new Promise(() => {}) }],
  ])('goes on without a reload if %s', async (_, arrange) => {
    arrange()
    expect(await isolate({ patience: 20 })).toBe(false)
    expect(win.location.reload).not.toHaveBeenCalled()
  })

  // Two tabs or two extensions would otherwise install a worker each. One then
  // replaces the other during the reload, and Chrome never loads the page.
  it('installs a single worker when asked twice at the same time', async () => {
    let installed
    workers.getRegistration = async () => installed
    workers.register = vi.fn(async (url) => { await null; installed = { installing: { scriptURL: url } }; return installed })
    expect(await Promise.all([isolate(), isolate()])).toEqual([true, true])
    expect(workers.register).toHaveBeenCalledTimes(1)
  })

  it('leaves another service worker in place', async () => {
    workers.getRegistration = async () => ({ active: { scriptURL: 'https://example.test/other.js' } })
    await isolate()
    expect(workers.register).not.toHaveBeenCalled()
  })

  // quarto-pyodide brings the same worker under its own name. If each page
  // installed its own, they would keep replacing one another.
  it('shares a worker that does the same job', async () => {
    workers.getRegistration = async () => ({ active: { scriptURL: 'https://example.test/qpyodide-isolation-worker.js' } })
    expect(await isolate()).toBe(true)
    expect(workers.register).not.toHaveBeenCalled()
  })

  it('does not reload a page the worker would leave alone, and asks again next time', async () => {
    would = false
    expect(await isolate()).toBe(false)
    expect(win.location.reload).not.toHaveBeenCalled()
    would = true
    expect(await isolate()).toBe(true)
  })

  it('explains itself only to authors who asked for it', async () => {
    workers.register = async () => { throw new Error('404') }
    await isolate()
    expect(console.warn).not.toHaveBeenCalled()
    mark.content = 'true'
    await isolate()
    expect(console.warn).toHaveBeenCalledTimes(1)
  })
})
