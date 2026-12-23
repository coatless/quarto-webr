// Service worker for cross-origin isolation: adds its headers to pages that
// ask for them, for hosts such as GitHub Pages that can't send them. Other pages
// pass by untouched.
const MARK = /<meta name="quarto-isolation" content="(\w+)"/

// Isolation stops pages from other sites that are embedded in this one. These
// are the usual ways to embed them, some of which only a script puts in.
const EMBEDS = /<(iframe|embed|object)\b|data-background-iframe|giscus\.app\/client|utteranc\.es\/client|hypothes\.is\/embed|disqus\.com\/embed|platform\.twitter\.com\/widgets/i

/** Whether the page wants the headers. Reads no further than it must. */
async function wantsIsolation(response) {
  if (!response.body) return false
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let page = ''
  let mode = null
  try {
    while (true) {
      const { done, value } = await reader.read()
      page += decoder.decode(value, { stream: !done })
      if (mode === null) {
        const end = page.indexOf('</head>')
        const mark = page.match(MARK)
        if (mark && (end < 0 || mark.index < end)) mode = mark[1]
        else if (done || end >= 0) return false
      }
      if (mode === 'true') return true
      if (done) return mode === 'auto' && !EMBEDS.test(page)
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

// Unlike `require-corp`, this lets images and scripts from other sites load.
const EMBEDDER = { 'Cross-Origin-Embedder-Policy': 'credentialless' }

function withHeaders(response, added) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(added)) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

async function visit(request) {
  const response = await fetch(request)
  if (!response.body || !(await wantsIsolation(response.clone()))) return response
  return withHeaders(response, { 'Cross-Origin-Opener-Policy': 'same-origin', ...EMBEDDER })
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('fetch', (event) => {
  const { request } = event
  // Frames too: the speaker view of an isolated deck shows its slides in them.
  if (request.mode === 'navigate' && ['document', 'iframe'].includes(request.destination)) {
    event.respondWith(visit(request))
  } else if (request.destination === 'worker') {
    // An isolated page can't start workers without this header.
    event.respondWith(fetch(request).then((response) => withHeaders(response, EMBEDDER)))
  }
})

// A page asks whether reloading would isolate it.
self.addEventListener('message', (event) => {
  if (event.data !== 'quarto-isolation') return
  event.waitUntil(
    fetch(event.source.url, { cache: 'force-cache' })
      .then(wantsIsolation)
      .catch(() => false)
      .then((answer) => event.ports[0].postMessage(answer)),
  )
})
