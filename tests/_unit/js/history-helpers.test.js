import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const context = loadBrowserScript('qwebr-document-history.js')

describe('formatDateTime', () => {
  beforeAll(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 23, 9, 5, 3))
  })
  afterAll(() => {
    vi.useRealTimers()
  })

  it('pads every component to two digits', () => {
    expect(context.formatDateTime()).toBe('2026-08-23-09-05-03')
  })
})

describe('safeFileName', () => {
  it('replaces characters that are unsafe in a filename', () => {
    // Title exercises every character the source's replace class targets
    // (_extensions/webr/qwebr-document-history.js: /[\\/:\*\?! "<>\|]/g),
    // including the space, which is the most likely unsafe character to
    // appear in a real page title.
    context.document.title = 'Test: "webR"/demo? \\*!<>|'
    const result = context.safeFileName()
    expect(result).toMatch(/^Rhistory-/)
    expect(result).not.toMatch(/[\\/:*?! "<>|]/)
  })
})

describe('the history window', () => {
  // What Monaco makes of the first line of each test entry.
  const CODE = 'if (TRUE) "<b>" # note'
  const monaco = {
    editor: {
      colorize: async () => '',
      tokenize: (code) => code.split('\n').map((line) => line === CODE
        ? [[0, 'keyword.r'], [2, 'white.r'], [3, 'delimiter.parenthesis.r'], [4, 'constant.r'], [8, ''], [10, 'string.r'], [15, ''], [16, 'comment.r']]
          .map(([offset, type]) => ({ offset, type }))
        : [{ offset: 0, type: 'identifier.r' }]),
    },
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  let page
  const open = (globals) => {
    page = loadBrowserScript('qwebr-document-history.js', '', { require: (_, done) => done(), monaco, ...globals })
    page.qwebrRCommandHistory.push(
      { label: 'fit', code: `${CODE}\nx`, date: new Date(2026, 7, 23, 9, 5, 3) },
      { label: 'unnamed-chunk-2', code: 'y <- 2', date: new Date(2026, 7, 23, 9, 6, 0) },
    )
    page.qwebrOpenHistory()
    return page.document.getElementById('qwebr-history-dialog')
  }

  it('shows each run with its cell and time, coloured like the editors', async () => {
    const dialog = open()
    await settle()
    expect(dialog.hasAttribute('open')).toBe(true)
    expect([...dialog.querySelectorAll('.qwebr-history-label')].map((label) => label.textContent)).toEqual(['fit', 'unnamed-chunk-2'])
    const [first] = dialog.querySelectorAll('pre')
    // Copying it gives the code back, and HTML in it stays text.
    expect(first.textContent).toBe(`${CODE}\nx`)
    expect([...first.querySelectorAll('span')].map((span) => [span.className, span.textContent])).toEqual([
      ['qwebr-code-keyword', 'if'], ['qwebr-code-constant', 'TRUE'], ['qwebr-code-string', '"<b>"'], ['qwebr-code-comment', '# note'],
    ])
  })

  it('shows plain code when the editor library did not load', async () => {
    const dialog = open({ require: undefined, monaco: undefined })
    await settle()
    expect(dialog.querySelector('pre').innerHTML).toBe('if (TRUE) "&lt;b&gt;" # note\nx')
  })

  it('says so when nothing has run, and offers no download', () => {
    page = loadBrowserScript('qwebr-document-history.js')
    page.qwebrOpenHistory()
    const dialog = page.document.getElementById('qwebr-history-dialog')
    expect(dialog.textContent).toContain('No code has been run yet.')
    expect(dialog.querySelector('.btn-primary').disabled).toBe(true)
  })

  it('downloads the runs as an R script', () => {
    open()
    expect(page.qwebrFormatRHistory()).toBe([
      `# Ran code in fit at ${new Date(2026, 7, 23, 9, 5, 3).toLocaleString()} ----\n${CODE}\nx`,
      `# Ran code in unnamed-chunk-2 at ${new Date(2026, 7, 23, 9, 6, 0).toLocaleString()} ----\ny <- 2`,
    ].join('\n\n'))
  })
})
