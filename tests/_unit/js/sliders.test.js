import { describe, it, expect, afterEach, vi } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const OPTIONS = { context: 'interactive', label: 'wait', results: 'markup', output: 'true', warning: 'true', message: 'true', comment: '', 'fig-width': 7, 'fig-height': 5, dpi: 72, 'out-width': '700px' }
const CODE = 'hist(waiting, breaks = 20)'
const BREAKS = { name: 'breaks', min: 5, max: 50 }

/** An editor with as much of Monaco as sliders take */
function editorOf(code, onChange) {
  const editor = {
    value: code, stops: 0,
    getValue: () => editor.value,
    setValue: (value) => { editor.value = value; onChange() },
    getModel: () => ({
      getPositionAt: (offset) => ({ lineNumber: 1, column: offset + 1 }),
      pushStackElement: () => { editor.stops += 1 },
      pushEditOperations: (_, [{ range, text }]) => {
        editor.setValue(editor.value.slice(0, range.startColumn - 1) + text + editor.value.slice(range.endColumn - 1))
      },
    }),
  }
  return editor
}

describe('sliders', () => {
  let ctx
  let calls
  const $ = (selector) => ctx.document.querySelector(selector)
  const text = (selector) => $(selector).textContent.replace(/\s+/g, ' ').trim()
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

  /** A page with one cell. `calls` has its runs, which R answers once a test says so. */
  const cellOf = (code = CODE, sliders = [BREAKS], options = {}) => {
    const scripts = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-help-pages.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-cell-elements.js', 'qwebr-document-panel.js', 'qwebr-plots.js', 'qwebr-sliders.js', 'qwebr-compute-engine.js']
    const cell = { id: 1, code, sliders, options: { ...OPTIONS, ...options } }
    ctx = loadBrowserScript(scripts, '<header id="title-block-header"></header><main id="quarto-document-content"><div id="qwebr-insertion-location-1"></div></main>', {
      OffscreenCanvas: class {},
      TextDecoder,
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: [cell],
      qwebrEditorInstances: [],
      crossOriginIsolated: false,
    })
    calls = []
    ctx.mainWebR = { init: async () => {}, flush: async () => [] }
    ctx.mainWebRCodeShelter = {
      captureR: (call) => new Promise((resolve) => calls.push({ call, answer: async (...lines) => {
        resolve({ output: lines.map((data) => ({ type: 'stdout', data })), images: [] })
        await wait(5)
      } })),
      purge() {},
    }
    ctx.qwebrCreateHTMLElement(cell)
    ctx.qwebrSetInteractiveButtonState('')
    return cell
  }
  const withEditor = (cell) => {
    const editor = editorOf(ctx.qwebrCodeOf(cell), () => ctx.qwebrFollowEdits(cell))
    ctx.qwebrEditorInstances[cell.id] = editor
    return editor
  }
  const range = (n = 0) => ctx.document.querySelectorAll('.qwebr-slider input')[n]
  const shown = (n = 0) => ctx.document.querySelectorAll('.qwebr-slider output')[n].textContent
  const send = (type, n = 0) => range(n).dispatchEvent(new ctx.Event(type, { bubbles: true }))
  const move = async (value, n = 0) => { range(n).value = value; send('input', n); await wait() }
  const history = () => ctx.qwebrRCommandHistory.map(({ number, code }) => [number, code])

  afterEach(() => vi.useRealTimers())

  it.each([
    ['hist(x, breaks = 20)', 20], ['breaks <- 12.5\nhist(x, breaks)', 12.5], ['breaks<-3', 3], ['breaks <<- 4', 4], ['f(breaks = -3)', -3],
    ['f(breaks = .5)', 0.5], ['f(breaks = 1e3)', 1000], ['f(breaks = 20L)', 20], ['# breaks = 3\nf("breaks = 4", breaks = 5)', 5],
    ["f('it\\'s breaks = 1', breaks = 7)", 7], ['f(r"(a "breaks = 1")", breaks = 2)', 2], ['f(`breaks = 1` = 3, breaks = 2)', 2],
    ['f(n.breaks = 1, breaks = 2)', 2], ['x$breaks <- 1\nbreaks <- 2', 2], ['breaks == 3', null], ['breaks < -3', null],
    ['f(breaks = n)', null], ['f(breaks = 20n)', null], ['# breaks = 3', null], ['', null],
  ])('finds the number that %j sets', (code, value) => {
    cellOf()
    const found = ctx.qwebrFindNumber(code, 'breaks')
    expect(found?.value ?? null).toBe(value)
    if (found) expect(Number(code.slice(found.start, found.end))).toBe(value)
  })

  it('finds names with a dot, and only those', () => {
    cellOf()
    expect(ctx.qwebrFindNumber('nxmax <- 1\nn.max <- 2', 'n.max').value).toBe(2)
  })

  it('goes in whole steps between whole numbers, and else in about a hundred', () => {
    cellOf()
    const steps = [{ min: 5, max: 50 }, { min: 0.5, max: 4 }, { min: 0, max: 0.02 }, { min: 5, max: 50, step: 5 }].map(ctx.qwebrStepFor)
    expect(steps).toEqual([1, 0.05, 0.0002, 5])
  })

  it('has a slider for each name, between the buttons and the code', () => {
    cellOf('f(breaks = 20, cex = 1.5)', [BREAKS, { name: 'cex', min: 0.5, max: 4, step: 0.1 }])
    expect($('.qwebr-editor-toolbar + .qwebr-sliders + .qwebr-console-area')).not.toBe(null)
    expect([...ctx.document.querySelectorAll('.qwebr-slider')].map((row) => row.textContent)).toEqual(['breaks20', 'cex1.5'])
    const input = range(1)
    expect([input.min, input.max, input.step, input.value]).toEqual(['0.5', '4', '0.1', '1.5'])
    expect(input.labels[0].textContent).toBe('cex')
    expect([...ctx.document.querySelectorAll('.qwebr-slider output')].map((output) => output.style.minWidth), 'room for any value').toEqual(['2ch', '3ch'])
    expect($('.qwebr-sliders').hasAttribute('data-prevent-swipe'), 'swipes stay on the slide').toBe(true)
    cellOf(CODE, null)
    expect($('.qwebr-sliders')).toBe(null)
  })

  it('changes only its number and runs the cell, also before there is an editor', async () => {
    const cell = cellOf('hist(waiting, breaks = 20L) # 20')
    await move('30')
    expect(ctx.qwebrCodeOf(cell)).toBe('hist(waiting, breaks = 30L) # 20')
    expect(calls).toHaveLength(1)
    expect(calls[0].call).toContain('breaks = 30L')
    expect(shown()).toBe('30')
    expect($('.qwebr-button-reset').hidden).toBe(false)
  })

  it('works on whatever the reader writes', async () => {
    const cell = cellOf()
    const editor = withEditor(cell)
    editor.setValue('hist(waiting, col = "tomato", breaks = 12)')
    expect([range().value, shown()]).toEqual(['12', '12'])
    await move('40')
    expect(editor.value).toBe('hist(waiting, col = "tomato", breaks = 40)')
    editor.setValue('hist(waiting, breaks = 90)')
    expect([range().value, shown()], 'past its end').toEqual(['50', '90'])
  })

  it('is off without a number, and says why', () => {
    const cell = cellOf()
    const editor = withEditor(cell)
    const note = $('.qwebr-slider-note')
    expect(note.hidden).toBe(true)
    editor.setValue('hist(waiting)')
    expect([range().disabled, shown(), note.hidden]).toEqual([true, '', false])
    expect(note.textContent).toBe('The slider needs breaks = and a number in the code.')
    editor.setValue(CODE)
    expect([range().disabled, shown(), note.hidden]).toEqual([false, '20', true])
  })

  it('makes a whole drag one step to undo', async () => {
    const editor = withEditor(cellOf())
    await move('21')
    await move('22')
    expect(editor.stops).toBe(1)
    send('change')
    expect(editor.stops).toBe(2)
  })

  it('runs once at a time and ends with the last value', async () => {
    cellOf()
    for (const value of ['21', '22', '23']) await move(value)
    expect(calls).toHaveLength(1)
    await calls[0].answer('21')
    expect(calls).toHaveLength(2)
    expect(calls[1].call).toContain('breaks = 23')
    await calls[1].answer('23')
    expect(calls).toHaveLength(2)
    expect(text('.qwebr-output-code-area')).toBe('23')
  })

  it('waits for its turn with the last value', async () => {
    const cell = cellOf()
    ctx.qwebrExecuteCode(CODE, 1, cell.options)
    await wait()
    for (const value of ['21', '22', '23']) await move(value)
    await calls[0].answer('20')
    expect(calls).toHaveLength(2)
    expect(calls[1].call).toContain('breaks = 23')
    await calls[1].answer('23')
    expect(calls).toHaveLength(2)
  })

  it('shows the old output until there is new', async () => {
    cellOf()
    await move('21')
    await calls[0].answer('old')
    await move('22')
    expect(text('.qwebr-output-code-area')).toBe('old')
    await calls[1].answer('new')
    expect(text('.qwebr-output-code-area')).toBe('new')
  })

  it('leaves Run and the last result alone unless a run takes a while', async () => {
    cellOf()
    ctx.qwebrActivityDelay = 30
    await move('21')
    await calls[0].answer('21')
    const state = () => [$('.qwebr-button-run').disabled, /^Done in/.test(text('.qwebr-cell-status')), $('.qwebr-activity').hidden]
    await move('22')
    expect(state()).toEqual([false, true, true])
    await wait(50)
    expect(state()).toEqual([true, false, false])
    await calls[1].answer('22')
    expect(state()).toEqual([false, true, true])
  })

  it('counts moves in a row as one run', async () => {
    const cell = cellOf()
    const run = async (value) => { const done = ctx.qwebrExecuteCode(ctx.qwebrCodeOf(cell), 1, cell.options); await wait(); await calls.at(-1).answer(value); await done }
    const slideTo = async (value) => { await move(value); await calls.at(-1).answer(value) }
    await run('20')
    for (const value of ['21', '22', '23']) await slideTo(value)
    expect(text('.qwebr-run-number')).toBe('Run [2]')
    expect(history()).toEqual([[1, CODE], [2, 'hist(waiting, breaks = 23)']])
    expect(ctx.qwebrRCommandHistory[1].result.error).toBe(false)
    await run('23')
    await slideTo('30')
    expect(history().map(([number]) => number)).toEqual([1, 2, 3, 4])
    ctx.qwebrClearRunNumbers()
    ctx.qwebrLogRestart()
    await slideTo('31')
    expect(text('.qwebr-run-number')).toBe('Run [1]')
  })
})
