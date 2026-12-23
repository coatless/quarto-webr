// Cross-origin isolation for hosts that can't send its headers, set by the
// `cross-origin-isolation` option. A service worker adds the headers, but it
// only sees the visits after the one that installs it, so that one reloads.

// The browser version that last reloaded for this, cleared once it worked. If
// it stays, that version ignores the headers, as Safari 27 does, and
// reloading again would not help.
const RELOADED = 'quarto-isolation-reloaded'

// Any worker with such a name does this job, whichever extension brought it.
const SAME_JOB = /-isolation-worker\.js$/

/** Whether the worker would add the headers to this page. */
function ask(worker) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      port1.close()
      resolve(data === true)
    }
    worker.postMessage('quarto-isolation', [port2])
  })
}

/**
 * Install the service worker and reload the page through it. Resolves to
 * whether the page is about to reload. If not, it works like any other page.
 */
globalThis.qwebrIsolate = async function(workerURL, { win = globalThis, patience = 3000 } = {}) {
  const doc = win.document
  // By default this is a bonus, and no news if it can't be had.
  const explain = (reason) => {
    if (doc.querySelector('meta[name="quarto-isolation"]')?.content === 'true') console.warn(`quarto-webr: ${reason}`)
  }
  try {
    if (win.crossOriginIsolated) {
      win.localStorage.removeItem(RELOADED)
      return false
    }
    const { serviceWorker: workers, locks, userAgent } = win.navigator
    if (!workers || win.top !== win.self || win.localStorage.getItem(RELOADED) === userAgent) return false

    const install = async () => {
      // Two tabs, or two extensions on a page, must not install a worker each.
      // One would replace the other during the reload, and Chrome never loads
      // the page then.
      const present = await locks.request('quarto-isolation', async () => {
        const registration = await workers.getRegistration()
        return registration ?? workers.register(new URL(workerURL, doc.baseURI).href)
      })
      const worker = present.active || present.waiting || present.installing
      if (worker && !SAME_JOB.test(worker.scriptURL)) {
        explain("this page already has a service worker, so it can't be cross-origin isolated.")
        return false
      }
      return ask((await workers.ready).active)
    }
    const late = new Promise((resolve) => setTimeout(resolve, patience, false))
    if (!(await Promise.race([install(), late]))) return false
    win.localStorage.setItem(RELOADED, userAgent)
    win.location.reload()
    return true
  } catch (error) {
    explain(`couldn't make this page cross-origin isolated: ${error.message}`)
    return false
  }
}
