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
  const OK = { error: false, stopped: false, ms: 12 }
  const load = (globals) => {
    page = loadBrowserScript(['qwebr-cell-elements.js', 'qwebr-document-dialog.js', 'qwebr-document-history.js'], '<div id="qwebr-insertion-location-1"></div>', {
      require: (_, done) => done(), monaco, qwebrCellDetails: [], ...globals,
    })
    return page
  }
  const open = (globals) => {
    load(globals)
    const at = (minute) => new Date(2026, 7, 23, 9, minute, 3)
    page.qwebrLogRun({ label: 'data', context: 'setup' }, 'z <- 0', { date: at(4) })
    page.qwebrFinishRun(page.qwebrLogRun({ label: 'fit', context: 'interactive' }, `${CODE}\nx`, { id: 1, number: 1, date: at(5) }), OK)
    page.qwebrFinishRun(page.qwebrLogRun({ label: 'unnamed-chunk-2', context: 'interactive' }, 'y <- 2', { id: 2, number: 2, date: at(6) }), { ...OK, error: true })
    page.qwebrOpenHistory()
    return page.document.getElementById('qwebr-history-dialog')
  }
  const texts = (root, selector) => [...root.querySelectorAll(selector)].map((node) => node.textContent)

  it('shows the number of each run and how it went', () => {
    const dialog = open()
    expect(dialog.querySelector('h2').textContent).toBe('R history 3 runs')
    expect(texts(dialog, '.qwebr-run-number')).toEqual(['Setup', 'Run [1]', 'Run [2]'])
    expect(texts(dialog, '.qwebr-cell-status')).toEqual(['', 'Done in 12 ms', 'Error'])
    expect(dialog.querySelectorAll('[data-phase="error"]')).toHaveLength(1)
    const links = [...dialog.querySelectorAll('.qwebr-history-label a')]
    expect(links.map((link) => [link.textContent, link.getAttribute('href')]), 'to cells on the page').toEqual([['fit', '#qwebr-insertion-location-1']])
    links[0].addEventListener('click', (event) => event.preventDefault())
    links[0].click()
    expect(dialog.hasAttribute('open')).toBe(false)
  })

  it('says that the code of a cell is hidden, and has it nowhere', () => {
    load()
    const date = new Date(2026, 7, 23, 9, 7, 3)
    page.qwebrFinishRun(page.qwebrLogRun({ label: 'data', context: 'interactive', history: 'false' }, 'secret <- 1', { number: 1, date }), OK)
    expect(page.qwebrFormatRHistory()).toBe(`# Run 1: data, ${date.toLocaleString()} ----\n# The code of this cell is hidden.`)
    expect(JSON.stringify(page.qwebrRCommandHistory)).not.toContain('secret')
    page.qwebrOpenHistory()
    const dialog = page.document.getElementById('qwebr-history-dialog')
    expect(dialog.querySelector('pre')).toBe(null)
    expect(dialog.querySelector('.qwebr-button-copy')).toBe(null)
    expect(texts(dialog, '.qwebr-history-hidden')).toEqual(['The code of this cell is hidden.'])
    expect(texts(dialog, '.qwebr-cell-status')).toEqual(['Done in 12 ms'])
  })

  it('goes on while it is open', () => {
    const dialog = open()
    const entry = page.qwebrLogRun({ label: 'slow', context: 'interactive' }, 'Sys.sleep(9)', { number: 3 })
    expect(texts(dialog, '.qwebr-cell-status').at(-1)).toBe('Running')
    page.qwebrFinishRun(entry, { error: false, stopped: true, ms: 0 })
    expect(texts(dialog, '.qwebr-cell-status').at(-1)).toBe('Stopped')
    page.qwebrLogRestart()
    page.qwebrLogRestart()
    expect(texts(dialog, '.qwebr-history-restart'), 'once in a row').toEqual([expect.stringMatching(/^R restarted /)])
    expect(dialog.querySelector('h2').textContent).toBe('R history 4 runs')
  })

  it('copies the code of a run', async () => {
    const copied = []
    const dialog = open()
    Object.defineProperty(page.navigator, 'clipboard', { value: { writeText: async (text) => { copied.push(text) } } })
    dialog.querySelector('[aria-label="Copy the code of run 2"]').click()
    await settle()
    expect(copied).toEqual(['y <- 2'])
    expect(dialog.querySelectorAll('[data-icon=check]').length, 'and says so').toBeGreaterThan(0)
  })

  it('puts the code of a run back into its cell', () => {
    const cell = (id, options = {}) => ({ id, options: { context: 'interactive', label: `cell-${id}`, ...options } })
    load({ qwebrCellDetails: [cell(1), cell(2, { 'read-only': 'true' }), cell(3)] })
    page.document.body.innerHTML = [1, 2, 3].map((id) => `<div id="qwebr-insertion-location-${id}"><div id="qwebr-interactive-area-${id}"></div></div>`).join('')
    page.qwebrEditorInstances = [undefined, {}, {}]
    const replaced = []
    page.qwebrReplaceCode = (...args) => replaced.push(args)
    const run = (id, code, more) => page.qwebrLogRun({ ...cell(id).options, ...more }, code, { id, number: 1 })
    run(1, 'x <- 1')
    // One line of a cell isn't all of it.
    page.qwebrLogRun(cell(1).options, 'x', { id: 1, number: 2, part: true })
    run(1, 'secret', { history: 'false' })
    run(2, 'read only')
    run(3, 'its editor has not loaded')
    page.qwebrLogRun({ label: 'data', context: 'setup' }, 'z <- 0')
    page.qwebrOpenHistory()
    const dialog = page.document.getElementById('qwebr-history-dialog')
    const buttons = [...dialog.querySelectorAll('.qwebr-button-reuse')]
    expect(buttons.map((button) => [button.textContent, button.title, button.closest('section').querySelector('pre').textContent]))
      .toEqual([['Reuse', 'Put this code back into “cell-1”', 'x <- 1']])
    buttons[0].click()
    expect([dialog.hasAttribute('open'), replaced]).toEqual([false, [[1, 'x <- 1']]])
  })

  it('shows each run with its cell and time, coloured like the editors', async () => {
    const dialog = open()
    await settle()
    expect(dialog.hasAttribute('open')).toBe(true)
    expect([...dialog.querySelectorAll('.qwebr-history-label')].map((label) => label.textContent)).toEqual(['data', 'fit', 'cell 2'])
    const [, first] = dialog.querySelectorAll('pre')
    // Copying it gives the code back, and HTML in it stays text.
    expect(first.textContent).toBe(`${CODE}\nx`)
    expect([...first.querySelectorAll('span')].map((span) => [span.className, span.textContent])).toEqual([
      ['qwebr-code-keyword', 'if'], ['qwebr-code-constant', 'TRUE'], ['qwebr-code-string', '"<b>"'], ['qwebr-code-comment', '# note'],
    ])
  })

  it('shows plain code when the editor library did not load', async () => {
    const dialog = open({ require: undefined, monaco: undefined })
    await settle()
    expect(dialog.querySelectorAll('pre')[1].innerHTML).toBe('if (TRUE) "&lt;b&gt;" # note\nx')
  })

  it('shows on which sides long code goes on', () => {
    const code = open().querySelectorAll('pre')[1]
    Object.defineProperties(code, { scrollWidth: { value: 500 }, clientWidth: { value: 300 } })
    const scrollTo = (left) => {
      code.scrollLeft = left
      code.dispatchEvent(new page.Event('scroll'))
      return ['qwebr-more-left', 'qwebr-more-right'].filter((name) => code.classList.contains(name))
    }
    expect(scrollTo(0)).toEqual(['qwebr-more-right'])
    expect(code.tabIndex, 'for the keyboard').toBe(0)
    expect(scrollTo(100)).toEqual(['qwebr-more-left', 'qwebr-more-right'])
    expect(scrollTo(200)).toEqual(['qwebr-more-left'])
  })

  it('says so when nothing has run, and offers no download', () => {
    const buttons = (dialog) => [...dialog.querySelector('header').querySelectorAll('button')].map((button) => button.textContent.trim() || button.getAttribute('aria-label'))
    load().qwebrLogRestart()
    page.qwebrOpenHistory()
    const dialog = page.document.getElementById('qwebr-history-dialog')
    expect(dialog.textContent).toContain('No code has been run yet.')
    expect(buttons(dialog)).toEqual(['Close'])
    expect(buttons(open()), 'next to the title').toEqual(['Download .R', 'Close'])
  })

  it('downloads the runs as an R script', () => {
    open()
    page.qwebrLogRestart(new Date(2026, 7, 23, 9, 7, 3))
    const at = (minute) => new Date(2026, 7, 23, 9, minute, 3).toLocaleString()
    expect(page.qwebrFormatRHistory()).toBe([
      `# Setup: data, ${at(4)} ----\nz <- 0`,
      `# Run 1: fit, ${at(5)} ----\n${CODE}\nx`,
      `# Run 2: cell 2, ${at(6)}, ended with an error ----\ny <- 2`,
      `# R restarted, ${at(7)} ----`,
    ].join('\n\n'))
  })
})
