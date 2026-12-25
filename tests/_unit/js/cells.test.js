import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const OPTIONS = { context: 'interactive', label: 'fit', results: 'markup', output: 'true', warning: 'true', message: 'true', comment: '', 'fig-width': 7, 'fig-height': 5, dpi: 72, 'out-width': '700px' }

/** An editor with as much of Monaco as adding a line takes */
const editorOf = (code) => {
  const editor = {
    value: code, steps: [], focused: false,
    getValue: () => editor.value,
    getModel: () => ({
      getLineCount: () => editor.value.split('\n').length,
      getLineContent: (line) => editor.value.split('\n')[line - 1],
      getLineMaxColumn: (line) => editor.value.split('\n')[line - 1].length + 1,
      getFullModelRange() { return { startLineNumber: 1, startColumn: 1, endLineNumber: this.getLineCount(), endColumn: this.getLineMaxColumn(this.getLineCount()) } },
    }),
    pushUndoStop: () => editor.steps.push('undo'),
    executeEdits: (_, [{ range, text }]) => {
      // All of it, or a place at the end
      editor.value = range.startLineNumber === 1 && range.startColumn === 1 ? text : editor.value + text
      editor.steps.push('edit')
    },
    setPosition: (position) => { editor.position = position },
    revealLine() {},
    focus: () => { editor.focused = true },
  }
  return editor
}

describe('R cells', () => {
  let ctx
  const $ = (selector) => ctx.document.querySelector(selector)
  const text = (selector) => $(selector).textContent.replace(/\s+/g, ' ').trim()
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

  const load = (options = {}) => {
    const scripts = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-help-pages.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-cell-elements.js', 'qwebr-document-panel.js', 'qwebr-plots.js', 'qwebr-compute-engine.js']
    const cell = { id: 1, code: 'x', options: { ...OPTIONS, ...options } }
    ctx = loadBrowserScript(scripts, '<header id="title-block-header"></header><main id="quarto-document-content"><div id="qwebr-insertion-location-1"></div></main>', {
      OffscreenCanvas: class {},
      TextDecoder,
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: [cell],
      qwebrEditorInstances: [],
      crossOriginIsolated: false,
    })
    ctx.qwebrActivityDelay = 0
    ctx.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} })
    ctx.HTMLCanvasElement.prototype.toDataURL = function () { return `data:image/png,${this.width}` }
    ctx.qwebrCreateHTMLElement(cell)
    return cell
  }

  /** Run the cell on an R that answers with `output` and `images`. */
  const run = (cell, { output = [], images = [], messages = [], files = {} } = {}) => {
    const readFile = async (path) => { await wait(files[path].delay); return new TextEncoder().encode(files[path].text) }
    ctx.mainWebR = { init: async () => {}, flush: async () => messages, FS: { readFile } }
    ctx.mainWebRCodeShelter = { captureR: async () => ({ output, images }), purge() {} }
    ctx.qwebrSetInteractiveButtonState('')
    return ctx.qwebrExecuteCode(cell.code, cell.id, cell.options)
  }
  const out = (data) => ({ type: 'stdout', data })
  const err = (data) => ({ type: 'stderr', data })
  /** The mark R leaves where a plot, help page or widget belongs. */
  const mark = (what, count = 1, before = '') => err(`${before}\u0002qwebr:${what}:${count}\u0003`)

  afterEach(() => vi.useRealTimers())

  it('can run once the page knows that it stays, unless R cannot start', () => {
    load()
    expect(text('.qwebr-button-run')).toBe('Run')
    expect($('.qwebr-button-run').disabled).toBe(true)
    ctx.qwebrSetInteractiveButtonState('')
    expect([$('.qwebr-button-run').disabled, text('.qwebr-cell-loading')]).toEqual([false, ''])
    ctx.qwebrSetInteractiveButtonState("R couldn't restart", false)
    expect([$('.qwebr-button-run').disabled, text('.qwebr-cell-loading')]).toEqual([true, "R couldn't restart"])
  })

  it('offers no Reset for untouched code', () => {
    load()
    expect($('.qwebr-button-reset').hidden).toBe(true)
    expect([...ctx.document.querySelectorAll('.qwebr-editor-toolbar button')].map((button) => button.getAttribute('aria-label') || button.textContent.trim())).toEqual(['Run', 'Reset code', 'Copy code'])
    expect(text('.qwebr-activity .qwebr-button-stop')).toBe('Stop')
  })

  it('numbers its runs next to Run, starting again after a restart', async () => {
    const cell = load()
    const number = () => text('.qwebr-button-run + .qwebr-run-number')
    expect(number()).toBe('')
    await run(cell)
    await run(cell)
    expect(number()).toBe('Run [2]')
    expect($('.qwebr-run-number').title).toBe('Run 2 since R started')
    expect(text('.qwebr-editor-toolbar-left-buttons')).toMatch(/^Run\s*Run \[2\]\s*Done in /)
    ctx.qwebrClearRunNumbers()
    expect([number(), $('.qwebr-run-number').title]).toEqual(['', ''])
    await run(cell)
    expect(number()).toBe('Run [1]')
  })

  it('says that it is R only on pages that have Python cells too', () => {
    load()
    expect($('.qwebr-language')).toBe(null)
    ctx.document.body.insertAdjacentHTML('beforeend', '<div id="qwebr-insertion-location-2"></div><div id="qpyodide-insertion-location-1"></div>')
    ctx.qwebrCreateHTMLElement({ id: 2, code: '1', options: { context: 'interactive', label: 'b' } })
    const logo = $('#qwebr-interactive-area-2 .qwebr-language')
    expect([logo.title, logo.getAttribute('role'), logo.getAttribute('aria-label')]).toEqual(['R', 'img', 'R'])
    expect(logo.querySelector('i').dataset.icon).toBe('r-project')
    expect($('#qwebr-interactive-area-2 .qwebr-language + .qwebr-button-run')).not.toBe(null)
  })

  it('says so on every page, or on none, if the document asks for it', () => {
    load()
    let id = 1
    const logos = (choice) => {
      id += 1
      ctx.qwebrShowLanguageLogo = choice
      ctx.document.body.insertAdjacentHTML('beforeend', `<div id="qwebr-insertion-location-${id}"></div>`)
      ctx.qwebrCreateHTMLElement({ id, code: '1', options: { context: 'interactive', label: `cell-${id}` } })
      return ctx.document.querySelectorAll(`#qwebr-interactive-area-${id} .qwebr-language`).length
    }
    expect([logos('auto'), logos('true'), logos('false')]).toEqual([0, 1, 0])
    ctx.document.body.insertAdjacentHTML('beforeend', '<div id="qpyodide-insertion-location-1"></div>')
    expect([logos('auto'), logos('true'), logos('false')]).toEqual([1, 1, 0])
  })

  it('runs in its environment, and lists its variables under a button', async () => {
    const cell = load({ envir: 'ex01', inherit: 'false' })
    const calls = []
    await run(cell)
    ctx.mainWebRCodeShelter = { captureR: async (code) => { calls.push(code); return { output: [], images: [] } }, purge() {} }
    await ctx.qwebrExecuteCode('x', 1, cell.options)
    expect(calls).toEqual(['.qwebr$run("x", "ex01", FALSE)'])
    const tag = $('.qwebr-button-envir')
    expect([tag.textContent, tag.getAttribute('aria-label')]).toEqual(['', 'Environment ex01'])
    expect(tag.title).toContain('ex01')
    expect(tag.nextElementSibling.className).toContain('qwebr-button-reset')
    const list = $('.qwebr-editor-toolbar + .qwebr-cell-variables')
    expect(list.hidden).toBe(true)
    tag.click()
    expect(list.hidden).toBe(false)
  })

  it('takes the code for a variable at its end', () => {
    load({ envir: 'ex01' })
    const { adder } = ctx.qwebrEnvironmentTag(1, { envir: 'ex01' }).variables
    expect(adder(), 'nowhere to put it yet').toBe(undefined)
    const editor = editorOf('x <- 1')
    ctx.qwebrEditorInstances[1] = editor
    adder().add('cars$dist')
    expect(editor.value).toBe('x <- 1\ncars$dist')
    expect(editor.steps, 'one step to undo').toEqual(['undo', 'edit', 'undo'])
    expect([editor.position, editor.focused]).toEqual([{ lineNumber: 2, column: 10 }, true])
    editor.value += '\n'
    adder().add('cars')
    expect(editor.value, 'without an empty line').toBe('x <- 1\ncars$dist\ncars')
    load({ envir: 'ex01', 'read-only': 'true' })
    expect(ctx.qwebrEnvironmentTag(1, { envir: 'ex01', 'read-only': 'true' }).variables.adder).toBe(undefined)
  })

  it('takes other code in place of its own, wherever it is', () => {
    load()
    const editor = editorOf('x <- 1\nx')
    ctx.qwebrEditorInstances[1] = editor
    const calls = []
    $('#qwebr-editor-1').scrollIntoView = (options) => calls.push(options)
    ctx.qwebrReplaceCode(1, 'y <- 2\ny + 1')
    expect([editor.value, editor.steps, editor.focused]).toEqual(['y <- 2\ny + 1', ['undo', 'edit', 'undo'], true])
    expect(calls).toEqual([{ block: 'center' }])
    // Slides don't scroll.
    const cell = $('#qwebr-interactive-area-1')
    ctx.document.body.innerHTML = '<div class="reveal"><div class="slides"><section></section></div></div>'
    $('section').append(cell)
    ctx.Reveal = { getIndices: (slide) => ({ h: slide === $('section') ? 3 : 0, v: 1 }), slide: (...at) => calls.push(at) }
    ctx.qwebrReplaceCode(1, 'z')
    expect(calls.slice(1)).toEqual([[3, 1]])
  })

  it('finds the cell for code from the window', () => {
    load()
    const cells = [['a', { 'read-only': 'true' }], ['b'], ['c'], ['ex01', { envir: 'ex01' }], ['clean', { envir: 'clean', inherit: 'false' }], ['hidden', { context: 'setup' }]]
      .map(([label, options], i) => ({ id: i + 2, code: '', options: { ...OPTIONS, label, ...options } }))
    ctx.qwebrCellDetails.splice(0, 1, ...cells)
    ctx.innerHeight = 600
    const areas = cells.map((cell, i) => {
      ctx.document.body.insertAdjacentHTML('beforeend', `<div id="qwebr-interactive-area-${cell.id}" class="qwebr-interactive-area"></div>`)
      const area = ctx.document.body.lastElementChild
      if (cell.options.context === 'interactive') ctx.qwebrEditorInstances[cell.id] = {}
      Object.defineProperty(area, 'offsetWidth', { value: 500, configurable: true })
      area.getBoundingClientRect = () => ({ top: 200 * i, bottom: 200 * i + 100 })
      return area
    })
    const found = (envir) => cells.find(({ id }) => id === ctx.qwebrCellFor(envir)?.id)?.options.label
    expect(found(), 'the closest one to the middle').toBe('b')
    expect([found('ex01'), found('clean'), found('gone')]).toEqual(['ex01', 'clean', undefined])
    areas[3].dispatchEvent(new ctx.Event('pointerdown', { bubbles: true }))
    expect(found(), 'one that sees the shared variables').toBe('ex01')
    expect(found('clean')).toBe('clean')
    ctx.document.body.insertAdjacentHTML('beforeend', '<div id="tab" class="tab-pane"></div>')
    ctx.document.getElementById('tab').append(areas[3])
    expect(found(), 'not one in a closed tab').toBe('b')
    ctx.document.getElementById('tab').classList.add('active')
    expect(found()).toBe('ex01')
    // As far slides are
    Object.defineProperty(areas[1], 'offsetWidth', { value: 0 })
    areas[3].hidden = true
    expect(found()).toBe('c')
    delete ctx.qwebrEditorInstances[cells[2].id]
    expect(found(), 'one that has its editor').toBe('b')
  })

  it('tells R how to show data frames if that is not as text', async () => {
    for (const [dfPrint, call] of [['default', '.qwebr$run("x", "", TRUE)'], ['tibble', '.qwebr$run("x", "", TRUE)'], ['paged', '.qwebr$run("x", "", TRUE, "paged")']]) {
      const calls = []
      const ran = run(load({ 'df-print': dfPrint }))
      ctx.mainWebRCodeShelter.captureR = async (code) => { calls.push(code); return { output: [], images: [] } }
      await ran
      expect(calls).toEqual([call])
    }
  })

  it('starts an exercise over, unless only a part of its code runs', async () => {
    const cell = load({ label: 'ex01', envir: 'shop' })
    cell.options.exercise = 'true'
    cell.setup = [{ label: 'ex01-setup', code: 'n <- 1' }]
    const calls = []
    ctx.mainWebR = { init: async () => {}, flush: async () => [] }
    ctx.mainWebRCodeShelter = { captureR: async (code) => { calls.push(code); return { output: [], images: [] } }, purge() {} }
    await ctx.qwebrExecuteCode('x <- 1', 1, cell.options)
    await ctx.qwebrExecuteCode('x', 1, cell.options, { part: true })
    expect(calls).toEqual(['.qwebr$attempt("x <- 1", "ex01", "shop", TRUE, FALSE, FALSE, list("n <- 1"))', '.qwebr$attempt("x", "ex01", "shop", TRUE, TRUE, FALSE, list("n <- 1"))'])
  })

  describe('an exercise with a solution', () => {
    let cell, asked, answer, finished
    const verdict = () => $('.qwebr-verdict').textContent
    const setup = async (output = []) => {
      load()
      ctx.eval(readFileSync('_extensions/webr/qwebr-exercises.js', 'utf8'))
      cell = { id: 1, code: 'x', options: { ...OPTIONS, label: 'ex01', envir: 'ex01', exercise: 'true' }, solution: '"6"', mistakes: [{ code: '0', message: '<em>Zero.</em>' }] }
      $('#qwebr-insertion-location-1').replaceChildren()
      ctx.qwebrCreateHTMLElement(cell)
      ctx.qwebrSetInteractiveButtonState('')
      asked = []
      finished = []
      const finish = ctx.qwebrCellFinished
      ctx.qwebrCellFinished = (...args) => { finished.push(args); finish(...args) }
      ctx.mainWebR = { init: async () => {}, flush: async () => [] }
      ctx.mainWebRCodeShelter = {
        captureR: async (code) => { asked.push(code); return { output, images: [] } },
        evalR: async (code) => { asked.push(code); return { toArray: async () => answer } },
        purge() {},
      }
    }
    const press = async (name) => {
      $(`.qwebr-button-${name}`).focus()
      $(`.qwebr-button-${name}`).click()
      await wait(5)
    }

    it('asks R about the answer, and says what it thinks', async () => {
      await setup()
      answer = ['yes', '', '', '']
      expect($('.qwebr-button-check').disabled).toBe(false)
      await press('check')
      expect(asked).toEqual(['.qwebr$attempt("x", "ex01", "ex01", TRUE, FALSE, TRUE, list())', '.qwebr$judge("\\"6\\"", NULL, list("0"))'])
      expect(verdict()).toBe('Correct!')
      expect(finished[0][4]).toEqual({ correct: true, message: '', detail: '', mistake: null })
      expect(ctx.document.activeElement).toBe($('.qwebr-button-check'))
      answer = ['no', 'Wrong.', '', '1']
      await press('check')
      expect(verdict()).toBe('Not yet. Zero.')
    })

    it('forgets the verdict once the code runs again', async () => {
      await setup()
      answer = ['no', 'Wrong.', '', '']
      await press('check')
      expect(verdict()).toBe('Not yet. Wrong.')
      ctx.document.activeElement.blur()
      await ctx.qwebrExecuteCode('x', 1, cell.options)
      expect([$('.qwebr-verdict').hidden, asked.length, finished[1][4]]).toEqual([true, 3, null])
    })

    it('has no verdict for code that fails', async () => {
      await setup()
      answer = ['no', 'Wrong.', '', '']
      await press('check')
      const { captureR } = ctx.mainWebRCodeShelter
      let held
      ctx.mainWebRCodeShelter.captureR = async (...args) => {
        held = $('.qwebr-verdict').hasAttribute('data-held')
        return { ...await captureR(...args), output: [err("Error: object 'x' not found")] }
      }
      answer = []
      await press('check')
      expect(held, 'the last one keeps its place until then').toBe(true)
      expect([$('.qwebr-verdict').hidden, finished[1][1], finished[1][4]]).toEqual([true, true, null])
    })
  })

  it('names no environment if the variables are shared', async () => {
    const cell = load({ envir: 'global' })
    expect($('.qwebr-button-envir')).toBe(null)
    expect($('.qwebr-cell-variables')).toBe(null)
    await run(cell)
  })

  it('shows what it is doing under the code, with the time, and how it went', async () => {
    load()
    ctx.qwebrMarkReady()
    vi.useFakeTimers({ toFake: ['Date'], now: 0 })
    expect($('.qwebr-activity').hidden).toBe(true)
    ctx.qwebrShowCellPhase(1, 'queued')
    await wait(20)
    expect($('.qwebr-activity').hidden).toBe(false)
    expect(text('.qwebr-activity')).toBe('Queued Stop')
    ctx.qwebrShowCellPhase(1, 'running')
    vi.setSystemTime(3200)
    await wait(300)
    expect(text('.qwebr-activity')).toBe('Running 3 s Stop')
    ctx.qwebrShowCellPhase(1, 'done', 3240)
    expect($('.qwebr-activity').hidden).toBe(true)
    expect(text('.qwebr-cell-status')).toBe('Done in 3.2 s')
    ctx.qwebrShowCellPhase(1, 'error')
    expect(text('.qwebr-cell-status')).toBe('Error')
    expect($('#qwebr-interactive-area-1').dataset.phase).toBe('error')
    ctx.qwebrShowCellPhase(1, 'skipped')
    expect(text('.qwebr-cell-status')).toBe('Not run')
    ctx.qwebrShowCellPhase(1, 'stopped')
    expect(text('.qwebr-cell-status')).toBe('Stopped')
  })

  it('never shows that a quick cell was busy', async () => {
    load()
    ctx.qwebrActivityDelay = 30
    ctx.qwebrShowCellPhase(1, 'running')
    ctx.qwebrShowCellPhase(1, 'done', 5)
    await wait(60)
    expect($('.qwebr-activity').hidden).toBe(true)
  })

  it.each([[0.4, '0 ms'], [12, '12 ms'], [340, '0.3 s'], [59960, '1 min 0 s'], [125000, '2 min 5 s']])('describes %s ms as "%s"', (ms, words) => {
    load()
    expect(ctx.qwebrFormatDuration(ms)).toBe(words)
  })

  it('tells printed text, messages, warnings and errors apart', () => {
    load()
    const kinds = (...events) => ctx.qwebrSortOutput(events).map((line) => line.kind).join(' ')
    expect(kinds(out('1'), err('Hi'), err('Warning in f() :'), err('  careful'), err('Bye'), out('2'))).toBe('stdout message warning warning message stdout')
    expect(kinds(err('Warning message:'), err('In f() : careful'), err('Hi'))).toBe('warning warning warning')
    expect(kinds(out('1'), err('Error in f() :'), err('  no'))).toBe('stdout error error')
    expect(kinds(err('Error: <text>:2:0: unexpected end of input'), err('1: f('), err('   ^'))).toBe('error error error')
    // An error ends the code, so this can only be a message.
    expect(kinds(err('Error: just kidding'), out('1'))).toBe('message stdout')
  })

  it('puts an error in its own box and reports it', async () => {
    const cell = load()
    expect(await run(cell, { output: [out('[1] 1 <b>'), err('Error: boom')] })).toMatchObject({ error: true })
    expect(text('#qwebr-output-code-area-1 > pre')).toBe('[1] 1 <b>')
    expect(text('#qwebr-output-code-area-1 > .qwebr-output-error')).toBe('Error: boom')
    expect(text('.qwebr-cell-status')).toBe('Error')
  })

  it('shows errors even in cells that hide messages', async () => {
    const cell = load({ message: 'false' })
    await run(cell, { output: [err('Loading a package'), err('Error: boom')] })
    expect(text('#qwebr-output-code-area-1')).toBe('Error: boom')
  })

  it('leaves no gap where there is no text', async () => {
    const cell = load()
    expect($('#qwebr-output-code-area-1').childElementCount).toBe(0)
    await run(cell, { images: [{ width: 1008, height: 720 }] })
    expect($('#qwebr-output-code-area-1').childElementCount).toBe(0)
    expect(text('.qwebr-cell-status')).toMatch(/^Done in \d+ ms$/)
  })

  describe('order of the output', () => {
    /** What the cell shows from top to bottom, with plots by their width. */
    const shown = () => [...ctx.document.querySelectorAll('#qwebr-interactive-area-1 :is(.qwebr-output-code-area > pre, .qwebr-output-error, .qwebr-output-notice, canvas, iframe, figcaption, table)')]
      .map((node) => (node.tagName === 'CANVAS' ? `plot ${node.width}` : node.tagName === 'IFRAME' ? 'widget' : node.textContent.trim()))
    const plots = (...widths) => widths.map((width) => ({ width, height: 1 }))

    it('is the order of the code', async () => {
      await run(load(), { output: [out('Hi'), mark('plot', 1), out('Summary'), mark('plot', 2)], images: plots(1, 2) })
      expect(shown()).toEqual(['Hi', 'plot 1', 'Summary', 'plot 2'])
      expect($('#qwebr-output-code-area-1').textContent.trim()).toBe('Hi')
      expect(ctx.document.querySelectorAll('#qwebr-output-graph-area-1 canvas')).toHaveLength(2)
    })

    it('keeps plots without text in between together, with the caption under the last one', async () => {
      const cell = load({ 'fig-cap': 'Mileage' })
      await run(cell, { output: [mark('plot', 1), mark('plot', 1), mark('plot', 2), out('Done'), mark('plot', 3)], images: plots(1, 2, 3) })
      expect(shown()).toEqual(['plot 1', 'plot 2', 'Done', 'plot 3', 'Mileage'])
      expect(ctx.document.querySelectorAll('figure')).toHaveLength(2)
    })

    it('shows plots R did not announce before the next one or at the end', async () => {
      await run(load(), { output: [out('a'), mark('plot', 2), out('b')], images: plots(1, 2, 3) })
      expect(shown()).toEqual(['a', 'plot 1', 'plot 2', 'b', 'plot 3'])
    })

    it('never shows the marks, nor lets them split a warning from its text', async () => {
      const cell = load()
      await run(cell, { output: [err('Warning in f() :'), err('  careful'), mark('plot', 1, 'Drawing...'), err('Bye'), mark('plot', 1)], images: plots(1) })
      expect(shown()).toEqual(['Warning in f() :\n  careful\nDrawing...', 'plot 1', 'Bye'])
      await run(cell, { output: [mark('plot', 0)] })
      expect(shown()).toEqual([])
    })

    it('leaves out what the cell hides, also between plots', async () => {
      await run(load({ message: 'false' }), { output: [mark('plot', 1), err('Loading'), mark('plot', 2)], images: plots(1, 2) })
      expect(shown()).toEqual(['plot 1', 'plot 2'])
      expect(ctx.document.querySelectorAll('figure')).toHaveLength(1)
    })

    it('has an error and why it stopped last', async () => {
      await run(load(), { output: [mark('plot', 1), out('a'), err('Error: boom')], images: plots(1) })
      expect(shown()).toEqual(['plot 1', 'a', 'Error: boom'])
      expect(text('.qwebr-output-error')).toBe('Error: boom')
    })

    it('holds for data frames that show as tables', async () => {
      const cell = load({ 'df-print': 'kable' })
      const asked = []
      ctx.qwebrOutputTable = (fields, options) => Object.assign(ctx.document.createElement('table'), { textContent: `${fields} ${options['df-print']}` })
      const ran = run(cell, { output: [out('a'), mark('table', 1), mark('plot', 1), mark('table', 2), out('b')], images: plots(1) })
      ctx.mainWebR.evalRRaw = async (call, type) => { asked.push([call, type]); return [`table ${asked.length}`] }
      await ran
      expect(shown()).toEqual(['a', 'table 1 kable', 'plot 1', 'table 2 kable', 'b'])
      expect(asked).toEqual([['.qwebr$shown_table(1)', 'string[]'], ['.qwebr$shown_table(2)', 'string[]']])
    })

    it('holds for tables and widgets in HTML', async () => {
      const html = [['table', '<table><tr><td>1</td></tr></table>'], ['part', '<b>bold</b>'], ['page', '<!DOCTYPE html><html><head></head><body>map</body></html>'], []]
      const ran = run(load(), { output: [out('a'), mark('html', 1), out('b'), mark('html', 2), mark('html', 3), mark('html', 4), out('c')] })
      const asked = []
      ctx.mainWebR.evalRRaw = async (call) => { asked.push(call); return html[asked.length - 1] }
      await ran
      expect(asked[0]).toBe('.qwebr$shown_html(1)')
      expect([...$('#qwebr-output-code-area-1').children].map((node) => node.className)).toEqual([
        '', 'qwebr-output-table', '', 'qwebr-output-html', 'qwebr-output-widget', '',
      ])
      expect($('.qwebr-output-table .qwebr-output-table-holder td').textContent).toBe('1')
      expect($('.qwebr-output-html b').textContent).toBe('bold')
      expect($('.qwebr-output-widget').srcdoc).toMatch(/^<!DOCTYPE html><html><head><style>body \{ margin: 0; padding: 4px; font-family: .*<body>map/)
    })

    it('holds for help pages and widgets, however long they take to read', async () => {
      const messages = [{ type: 'pager', data: { path: 'slow' } }, { type: 'pager', data: { path: 'quick' } }, { type: 'browse', data: { url: 'widget' } }, { type: 'pager', data: { path: 'last' } }]
      const files = { slow: { text: 'First', delay: 20 }, quick: { text: 'Second', delay: 0 }, widget: { text: '<p>Map</p>', delay: 0 }, last: { text: 'Third', delay: 0 } }
      await run(load(), { output: [mark('pager'), out('a'), mark('pager'), mark('viewer'), out('b')], messages, files })
      expect(shown()).toEqual(['First', 'a', 'Second', 'widget', 'b', 'Third'])
    })

    it('holds for help pages with sections, which open if there is nothing else', async () => {
      const cell = load()
      const drawn = []
      ctx.qwebrReadHelp = async (text) => (text === 'Notes' ? null : { title: text })
      ctx.qwebrHelpPage = ({ title }, options) => {
        drawn.push([title, options.open])
        return Object.assign(ctx.document.createElement('div'), { textContent: title })
      }
      const files = { mean: { text: 'Mean', delay: 0 }, notes: { text: 'Notes', delay: 0 } }
      const pages = Object.keys(files).map((path) => ({ type: 'pager', data: { path } }))
      await run(cell, { output: [mark('pager')], messages: pages.slice(0, 1), files })
      await run(cell, { output: [mark('pager'), out('a')], messages: pages.slice(0, 1), files })
      await run(cell, { output: [mark('pager'), mark('pager')], messages: pages, files })
      expect([...$('#qwebr-output-code-area-1').children].map((node) => [node.tagName, node.textContent])).toEqual([['DIV', 'Mean'], ['PRE', 'Notes']])
      expect(drawn).toEqual([['Mean', true], ['Mean', false], ['Mean', false]])
    })
  })

  describe('a question of R', () => {
    const asked = (question) => out(`${question}\u0002qwebr:ask:1\u0003`)
    const form = () => $('#qwebr-output-code-area-1 form')
    const answer = (value) => { form().querySelector('input').value = value; form().dispatchEvent(new ctx.Event('submit', { cancelable: true })) }
    const phase = () => $('#qwebr-interactive-area-1').dataset.phase
    let reply

    /** Run the cell on an R that prints `output` and asks `question` below it. */
    const runAndAsk = async (cell, output, question) => {
      const ran = run(cell)
      ctx.mainWebRCodeShelter.captureR = async () => {
        const lines = [...output, asked(question)]
        reply = await ctx.qwebrAsk(question, lines.map((line) => line.type).join('\n'), lines.map((line) => line.data).join('\n'))
        const result = { toBoolean: async () => reply === '' }
        return { output: [...lines, out(reply.slice(1)), out('[1] 1')], images: [], result }
      }
      return ran
    }

    it('shows below the output so far, and goes on with the answer', async () => {
      const cell = load()
      const ran = runAndAsk(cell, [out('[1] "<b>"'), mark('plot'), err('note')], 'Name <i>? ')
      await vi.waitFor(() => expect(form()).toBeTruthy())
      expect(text('#qwebr-output-code-area-1')).toBe('[1] "<b>" noteName <i>? Enter')
      expect($(`label[for="${form().querySelector('input').id}"]`).textContent).toBe('Name <i>? ')
      expect(ctx.document.activeElement).toBe(form().querySelector('input'))
      expect([phase(), text('.qwebr-activity-message'), $('.qwebr-activity').hidden]).toEqual(['waiting', 'Waiting for your answer', false])
      answer('Ada <u>')
      expect(form()).toBe(null)
      await ran
      expect(reply).toBe('aAda <u>')
      expect(text('.qwebr-output-answer')).toBe('Ada <u>')
      expect($('#qwebr-output-graph-area-1').textContent + $('#qwebr-output-code-area-1').textContent).toContain('Name <i>? Ada <u>')
      expect(ctx.document.activeElement).toBe($('.qwebr-button-run'))
    })

    it('has a name for screen readers even if it has no words', async () => {
      const ran = runAndAsk(load(), [], '')
      await vi.waitFor(() => expect(form()).toBeTruthy())
      expect(form().querySelector('input').getAttribute('aria-label')).toBe('Input for R')
      answer('')
      await ran
      expect(reply).toBe('a')
    })

    it('ends with Stop', async () => {
      const cell = load()
      const ran = runAndAsk(cell, [], 'Name? ')
      ctx.mainWebR.evalRVoid = async () => {}
      await vi.waitFor(() => expect(form()).toBeTruthy())
      $('.qwebr-activity .qwebr-button-stop').click()
      await ran
      expect(reply).toBe('')
      expect(phase()).toBe('stopped')
      expect(text('.qwebr-output-notice')).toBe('Execution interrupted.')
    })

    it('leaves the keyboard to a reader who is busy elsewhere', async () => {
      const cell = load()
      const elsewhere = ctx.document.body.appendChild(ctx.document.createElement('input'))
      elsewhere.focus()
      const ran = runAndAsk(cell, [], 'Name? ')
      await vi.waitFor(() => expect(form()).toBeTruthy())
      expect(ctx.document.activeElement).toBe(elsewhere)
      answer('Ada')
      await ran
      expect(ctx.document.activeElement).toBe(elsewhere)
    })

    it('has nobody to answer it outside of cells with an editor', () => {
      load()
      expect(ctx.qwebrAsk('Name? ', '', '')).toBe('nobody')
    })
  })

  it('gives every plot its own download button, named after the cell', async () => {
    const cell = load({ 'fig-cap': 'Mileage' })
    await run(cell, { images: [{ width: 1, height: 1 }, { width: 2, height: 1 }] })
    const plots = [...ctx.document.querySelectorAll('.qwebr-canvas-image-plot')]
    expect(plots.map((plot) => [plot.querySelectorAll('canvas').length, plot.querySelectorAll('button').length])).toEqual([[1, 1], [1, 1]])
    const saved = []
    ctx.HTMLAnchorElement.prototype.click = function () { saved.push([this.download, this.href]) }
    for (const plot of plots) plot.querySelector('button[aria-label="Download image"]').click()
    expect(saved).toEqual([['fit-1.png', 'data:image/png,1'], ['fit-2.png', 'data:image/png,2']])
    expect(ctx.document.querySelectorAll('figcaption')).toHaveLength(1)
  })

  it('has a button on every plot to enlarge it, if the page has the expanded view', async () => {
    const cell = load()
    ctx.qwebrEnlargeButton = () => [ctx.document.createElement('button')]
    await run(cell, { images: [{ width: 1, height: 1 }, { width: 2, height: 1 }] })
    expect([...ctx.document.querySelectorAll('.qwebr-canvas-image-plot')].map((plot) => plot.querySelectorAll('button').length)).toEqual([2, 2])
  })

  it('has that button also if the page ran the cell, but not without an editor to go with it', async () => {
    const cell = load()
    ctx.qwebrEnlargeButton = () => [ctx.document.createElement('button')]
    const startup = { ...cell, options: { ...cell.options, context: 'output' } }
    const buttons = () => ctx.document.querySelectorAll('.qwebr-canvas-image-plot button').length
    await run(startup, { images: [{ width: 1, height: 1 }] })
    expect(buttons()).toBe(2)
    $('#qwebr-interactive-area-1').className = 'qwebr-noninteractive-area'
    await run(startup, { images: [{ width: 1, height: 1 }] })
    expect(buttons()).toBe(1)
  })

  describe('with several plots in a row', () => {
    const images = (count) => Array.from({ length: count }, (_, i) => ({ width: 480 + i, height: 240 }))
    const plots = () => [...ctx.document.querySelectorAll('.qwebr-canvas-image-plot')]
    const shown = () => plots().flatMap((plot, i) => plot.matches('.qwebr-plot-other') ? [] : [i + 1])
    const buttons = () => [...ctx.document.querySelectorAll('.qwebr-plot-strip button')]

    it('shows one at a time from three plots on, and small ones to choose from', async () => {
      const cell = load({ 'fig-cap': 'Mileage' })
      await run(cell, { images: images(2) })
      expect([shown(), buttons().length], 'two of them fit').toEqual([[1, 2], 0])
      await run(cell, { images: images(3) })
      expect(shown()).toEqual([1])
      expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Show plot 1 of 3', 'Show plot 2 of 3', 'Show plot 3 of 3'])
      expect(buttons().map((button) => button.querySelector('canvas').width), 'copies are small').toEqual([240, 240, 240])
      expect($('.qwebr-plot-strip').nextElementSibling.textContent, 'above the caption').toBe('Mileage')
      const fitted = []
      ctx.qwebrFitCell = (area) => fitted.push(area.id)
      buttons()[2].click()
      expect(shown()).toEqual([3])
      expect(buttons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true'])
      expect(fitted, 'which may need other room').toEqual(['qwebr-interactive-area-1'])
    })

    it('goes through them with the arrow keys, and not on to the next slide', async () => {
      const cell = load()
      await run(cell, { images: images(3) })
      const slides = vi.fn()
      ctx.document.addEventListener('keydown', slides)
      const press = (key, more) => ctx.document.activeElement.dispatchEvent(new ctx.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
      buttons()[0].focus()
      press('ArrowRight')
      expect([shown(), ctx.document.activeElement]).toEqual([[2], buttons()[1]])
      press('ArrowRight')
      press('ArrowRight')
      expect([shown(), ctx.document.activeElement], 'the last one').toEqual([[3], buttons()[2]])
      press('ArrowLeft')
      expect(shown()).toEqual([2])
      expect(slides).not.toHaveBeenCalled()
      press('ArrowLeft', { altKey: true })
      expect(slides, 'the browser has its own keys').toHaveBeenCalledTimes(1)
    })

    it('leaves them all in place in cells without an editor, which look like the rest of the page', async () => {
      load()
      const figure = ctx.document.createElement('figure')
      ctx.document.body.append(figure)
      figure.append(...images(3).map(() => ctx.document.createElement('div')))
      ctx.qwebrGroupPlots(figure)
      expect(figure.children).toHaveLength(3)
    })
  })

  it.each([
    [{ 'fig-alt': 'A falling line', 'fig-cap': 'Mileage' }, 'A falling line'],
    [{ 'fig-cap': 'Mileage' }, 'Mileage'],
    [{}, 'Plot 1 from fit'],
  ])('describes a plot to screen readers with %j', async (options, words) => {
    await run(load(options), { images: [{ width: 1, height: 1 }] })
    expect($('canvas').getAttribute('role')).toBe('img')
    expect($('canvas').getAttribute('aria-label')).toBe(words)
  })

  it('gives the keyboard back to Run after a run', async () => {
    const cell = load()
    ctx.qwebrSetInteractiveButtonState('')
    $('.qwebr-button-run').focus()
    const running = run(cell)
    // A browser takes the focus from a button that gets disabled.
    ctx.mainWebRCodeShelter.captureR = async () => {
      ctx.document.activeElement.blur()
      return { output: [], images: [] }
    }
    await running
    expect(ctx.document.activeElement.id).toBe('qwebr-button-run-1')
  })

  it('waits its turn when the keyboard starts a cell during another run', async () => {
    const cell = load()
    ctx.document.querySelector('main').insertAdjacentHTML('beforeend', '<div id="qwebr-insertion-location-2"></div>')
    ctx.qwebrCreateHTMLElement({ ...cell, id: 2 })
    const phases = () => [1, 2].map((id) => $(`#qwebr-interactive-area-${id}`).dataset.phase)
    const ends = []
    ctx.mainWebR = { init: async () => {}, flush: async () => [] }
    ctx.mainWebRCodeShelter = { captureR: () => new Promise((resolve) => ends.push(() => resolve({ output: [], images: [] }))), purge() {} }

    const runs = [1, 2, 1].map((id) => ctx.qwebrExecuteCode('x', id, cell.options))
    await wait()
    expect(phases(), 'a second run of a running cell changes nothing yet').toEqual(['running', 'queued'])
    expect(ends).toHaveLength(1)
    ends[0]()
    await runs[0]
    await wait()
    expect(phases()).toEqual(['done', 'running'])
    ends[1]()
    await runs[1]
    await wait()
    expect(phases()).toEqual(['running', 'done'])
    ends[2]()
    expect(await runs[2]).toMatchObject({ error: false })
    expect(phases()).toEqual(['done', 'done'])
  })

  it('runs the next cell even if webR fails on this one', async () => {
    const cell = load()
    ctx.mainWebR = { init: async () => {}, flush: async () => [] }
    let calls = 0
    ctx.mainWebRCodeShelter = { captureR: async () => { calls += 1; if (calls === 1) throw new Error('lost'); return { output: [], images: [] } }, purge() {} }
    const [first, second] = [1, 1].map((id) => ctx.qwebrExecuteCode('x', id, cell.options))
    await expect(first).rejects.toThrow('lost')
    expect(await second).toMatchObject({ error: false })
  })

  describe('Stop', () => {
    const stop = (id = 1) => $(`#qwebr-button-stop-${id}`).click()
    const phase = (id = 1) => $(`#qwebr-interactive-area-${id}`).dataset.phase

    // An R whose runs last until the test ends them. Interrupting one ends it
    // too, unless it is `stuck`.
    const slowR = ({ isolated, stuck = false } = {}) => {
      ctx.crossOriginIsolated = isolated
      const r = { runs: [], probes: 0, interrupts: 0, restarts: 0 }
      const ended = (interrupted, output = [out('[1] 1')]) => ({ output, images: [], result: { toBoolean: async () => interrupted } })
      ctx.mainWebR = {
        init: async () => {},
        flush: async () => [],
        evalRVoid: async () => { r.probes += 1 },
        interrupt: () => { r.interrupts += 1; if (!stuck) r.runs.at(-1).resolve(ended(true)) },
      }
      ctx.mainWebRCodeShelter = {
        captureR: (code) => new Promise((resolve, reject) => r.runs.push({ code, resolve, reject, end: () => resolve(ended(false)) })),
        purge() {},
      }
      ctx.qwebrRestart = () => { r.restarts += 1; ctx.qwebrRestarting = new Promise((done) => { r.ready = () => { ctx.qwebrRestarting = null; done() } }) }
      ctx.qwebrSetInteractiveButtonState('')
      return r
    }
    const twoCells = () => {
      const cell = load()
      ctx.document.querySelector('main').insertAdjacentHTML('beforeend', '<div id="qwebr-insertion-location-2"></div>')
      ctx.qwebrCreateHTMLElement({ ...cell, id: 2 })
      return cell
    }

    it('on an isolated page interrupts R, and keeps what the code printed so far', async () => {
      const cell = load()
      const r = slowR({ isolated: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait()
      expect($('#qwebr-button-stop-1').title).toBe('Stop')
      stop()
      expect(await run).toMatchObject({ stopped: true, error: false })
      expect([r.interrupts, r.restarts]).toEqual([1, 0])
      expect(text('#qwebr-output-code-area-1 pre')).toBe('[1] 1')
      expect(text('#qwebr-output-code-area-1 .qwebr-output-notice')).toBe('Execution interrupted.')
      expect(text('.qwebr-cell-status')).toBe('Stopped')
      // An interrupt that came too late would swallow R's next task.
      expect(r.probes).toBe(1)
    })

    it('counts as done if the code ended by itself just before', async () => {
      const cell = load()
      const r = slowR({ isolated: true, stuck: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait()
      stop()
      r.runs[0].end()
      expect(await run).toMatchObject({ stopped: false, error: false })
      expect(r.probes).toBe(1)
      expect($('.qwebr-output-notice')).toBe(null)
    })

    it('copes with an interrupt outside the code itself, which webR throws', async () => {
      const cell = load()
      const r = slowR({ isolated: true, stuck: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait()
      stop()
      r.runs[0].reject(new Error('A non-local transfer of control occurred during evaluation'))
      expect(await run).toMatchObject({ stopped: true })
      expect(text('#qwebr-output-code-area-1')).toBe('Execution interrupted.')
    })

    it('pressed twice restarts an R that does not respond', async () => {
      const cell = load()
      const r = slowR({ isolated: true, stuck: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait()
      vi.useFakeTimers({ toFake: ['Date'], now: 0 })
      stop()
      vi.setSystemTime(300)
      stop()
      expect(r.restarts, 'a double click means Stop, not restart').toBe(0)
      vi.setSystemTime(600)
      stop()
      expect(await run).toMatchObject({ stopped: true })
      expect(r.restarts).toBe(1)
    })

    it('on any other page restarts R, says so, and lets nothing run until R is back', async () => {
      const cell = twoCells()
      const r = slowR({ isolated: false })
      const first = ctx.qwebrExecuteCode('x', 1, cell.options)
      const second = ctx.qwebrExecuteCode('y', 2, cell.options)
      await wait()
      expect($('#qwebr-button-stop-1').title).toBe('Stop (restarts R and clears variables)')
      expect($('#qwebr-button-stop-2').title).toBe('Take this cell out of the queue')
      stop()
      expect(await first).toMatchObject({ stopped: true })
      expect([r.interrupts, r.restarts]).toEqual([0, 1])
      expect(text('#qwebr-output-code-area-1')).toBe('Stopped. R was restarted, so variables from earlier cells were cleared. Setup cells were run again.')
      await wait()
      expect([phase(1), phase(2), r.runs.length]).toEqual(['stopped', 'queued', 1])
      r.ready()
      await wait()
      expect([phase(2), r.runs.length]).toEqual(['running', 2])
      r.runs[1].end()
      expect(await second).toMatchObject({ error: false, stopped: false })
    })

    it('runs nothing more if R does not come back', async () => {
      const cell = twoCells()
      const r = slowR({ isolated: false })
      ctx.qwebrRestart = () => { ctx.qwebrRestarting = Promise.resolve(false) }
      ctx.qwebrExecuteCode('x', 1, cell.options)
      const second = ctx.qwebrExecuteCode('y', 2, cell.options)
      await wait()
      stop()
      expect(await second).toMatchObject({ stopped: true })
      expect([phase(2), r.runs.length]).toEqual(['skipped', 1])
      expect(await ctx.qwebrExecuteCode('z', 2, cell.options)).toMatchObject({ stopped: true })
    })

    it('takes a cell out of the queue without touching the running one', async () => {
      const cell = twoCells()
      const r = slowR({ isolated: true })
      const first = ctx.qwebrExecuteCode('x', 1, cell.options)
      const second = ctx.qwebrExecuteCode('y', 2, cell.options)
      await wait()
      stop(2)
      expect(await second).toMatchObject({ stopped: true, error: false })
      expect([phase(1), phase(2), r.interrupts]).toEqual(['running', 'skipped', 0])
      r.runs[0].end()
      await first
      await wait()
      expect(r.runs).toHaveLength(1)
    })

    it('gives the keyboard to Run', async () => {
      const cell = load()
      slowR({ isolated: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait(20)
      $('#qwebr-button-stop-1').focus()
      stop()
      await run
      expect(ctx.document.activeElement.id).toBe('qwebr-button-run-1')
    })

    it('leaves code waiting while webR is still loading', async () => {
      const cell = load()
      let loaded
      ctx.qwebrInstance = new Promise((resolve) => { loaded = resolve })
      const r = slowR({ isolated: true })
      const run = ctx.qwebrExecuteCode('x', 1, cell.options)
      await wait()
      expect([phase(), r.runs.length]).toEqual(['queued', 0])
      loaded()
      await wait()
      expect([phase(), r.runs.length]).toEqual(['running', 1])
      r.runs[0].end()
      await run
    })
  })
})
