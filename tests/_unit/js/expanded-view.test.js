import { describe, it, expect, vi } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const SCRIPTS = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-help-pages.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-expanded-view.js', 'qwebr-cell-elements.js', 'qwebr-document-panel.js', 'qwebr-plots.js', 'qwebr-compute-engine.js']

const PAGE = `
  <header id="title-block-header"></header>
  <main id="quarto-document-content">
    <section id="data"><h2>Look at the data</h2><p id="text">Text</p><div id="qwebr-insertion-location-1"></div></section>
    <section id="fit"><h2>Fit a model</h2><div id="qwebr-insertion-location-2"></div>
      <div class="tab-content"><div class="tab-pane"><div id="qwebr-insertion-location-3"></div></div></div></section>
    <section id="plot"><h2>Plot it</h2><div id="qwebr-insertion-location-4"></div></section>
  </main>`

const cell = (id, options = {}) => ({ id, code: `x${id} <- ${id}`, options: { context: 'interactive', label: `unnamed-chunk-${id}`, ...options } })
const CELLS = [cell(1), cell(2, { envir: 'fit' }), cell(3), cell(4)]

describe('the expanded view', () => {
  let ctx
  const $ = (selector) => ctx.document.querySelector(selector)
  const $$ = (selector) => [...ctx.document.querySelectorAll(selector)]
  const area = (id) => $(`#qwebr-interactive-area-${id}`)
  const view = () => $('.qwebr-expanded')
  const expand = (id) => area(id).querySelector('.qwebr-button-expand').click()
  const press = (name) => $$('.qwebr-expanded button').find((button) => (button.getAttribute('aria-label') ?? button.textContent.trim()) === name).click()
  const key = (target, name) => target.dispatchEvent(new ctx.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  const closed = () => view().dataset.closed
  let ran = () => []
  /** Have every run end by itself, with an error for the cell `failing` */
  const play = (failing) => {
    const run = vi.fn(async (code, id) => {
      ctx.qwebrCellStarted(id)
      await null
      ctx.qwebrCellFinished(id, id === failing, 5)
      return { error: id === failing, stopped: false }
    })
    ctx.qwebrExecuteCode = run
    ran = () => run.mock.calls.map(([, id]) => id)
  }
  const type = (id, code) => {
    ctx.qwebrEditorInstances[id].getValue = () => code
    ctx.qwebrFollowEdits(CELLS[id - 1])
  }
  const start = (id) => {
    ctx.qwebrPanel.noteCode(id)
    ctx.qwebrCellStarted(id)
  }
  const finish = (id) => ctx.qwebrCellFinished(id, false, 5)

  /** The page on a screen that is `width` pixels wide */
  const load = ({ width = 1200, body = PAGE, cells = CELLS, scripts = SCRIPTS } = {}) => {
    ctx = loadBrowserScript(scripts, body, { OffscreenCanvas: class {}, TextDecoder, innerWidth: width, qwebrShowStartupMessage: null, qwebrShowHeaderMessage: false, qwebrCellDetails: cells, qwebrEditorInstances: [], crossOriginIsolated: false, scrollTo: vi.fn() })
    ctx.matchMedia = (query) => ({ matches: width <= Number(query.match(/max-width: ([\d.]+)rem/)[1]) * 16, addEventListener() {} })
    // jsdom has no popovers.
    ctx.HTMLElement.prototype.showPopover = function () { this.dataset.onTop = '' }
    ctx.HTMLElement.prototype.hidePopover = function () { delete this.dataset.onTop }
    ctx.HTMLElement.prototype.scrollIntoView = vi.fn()
    ctx.qwebrPanelDelay = 0
    ctx.qwebrActivityDelay = 0
    for (const each of cells) {
      ctx.qwebrCreateHTMLElement(each)
      const editor = { sizes: [], updateOptions: ({ fontSize }) => editor.sizes.push(fontSize), layout() {}, getValue: () => each.code }
      ctx.qwebrEditorInstances[each.id] = editor
    }
    ctx.qwebrVariables.requestVariables = vi.fn()
    ctx.qwebrMarkReady()
    ctx.qwebrSetInteractiveButtonState('')
  }

  it('has a button in every cell, after the others', () => {
    load()
    for (const id of [1, 2, 3, 4]) expect(area(id).querySelector('.qwebr-editor-toolbar-right-buttons').lastChild.getAttribute('aria-label')).toBe('Expand')
  })

  it('has no button if the author turned it off, or the browser is too old', () => {
    load({ scripts: SCRIPTS.filter((name) => name !== 'qwebr-expanded-view.js') })
    expect($('.qwebr-button-expand')).toBe(null)
    expect($$('.qwebr-button-copy')).toHaveLength(4)
  })

  it('puts the code on the left, and leaves the output where it is', () => {
    load()
    const output = $('#qwebr-output-code-area-1')
    const home = output.parentElement
    expand(1)
    expect(view()).toBe(area(1))
    expect(view().dataset.onTop).toBe('')
    expect($('.qwebr-view-code').contains($('#qwebr-editor-1'))).toBe(true)
    expect($('.qwebr-view-code').contains($('#qwebr-button-run-1'))).toBe(true)
    // Widgets start again when they move.
    expect(output.parentElement).toBe(home)
    expect(output.previousElementSibling.className).toBe('qwebr-view-empty')
    expect([view().getAttribute('role'), view().getAttribute('aria-modal'), view().getAttribute('aria-label')]).toEqual(['dialog', 'true', 'Look at the data'])
  })

  it('keeps sliders between the buttons and the code', () => {
    const cell = { ...CELLS[0], code: 'hist(x, breaks = 20)', sliders: [{ name: 'breaks', min: 5, max: 50 }] }
    load({ cells: [cell, ...CELLS.slice(1)], scripts: ['qwebr-sliders.js', ...SCRIPTS] })
    expand(1)
    expect($('.qwebr-view-code .qwebr-editor-toolbar + .qwebr-sliders + .qwebr-editor')).not.toBe(null)
    press('Back to the page')
    expect(area(1).querySelector(':scope > .qwebr-editor-toolbar + .qwebr-sliders + .qwebr-console-area')).not.toBe(null)
  })

  it('leaves the cell as it was', () => {
    load()
    for (const id of [1, 2]) {
      const before = area(id).outerHTML
      expand(id)
      expect(area(id).outerHTML).not.toBe(before)
      press('Back to the page')
      expect(view()).toBe(null)
      expect(area(id).outerHTML).toBe(before)
      expect(ctx.document.activeElement).toBe(area(id).querySelector('.qwebr-button-expand'))
    }
  })

  it('takes away the buttons for what it has itself, also from the menu of an exercise', () => {
    load()
    const hidden = () => ['envir', 'expand', 'copy'].map((kind) => area(2).querySelector(`.qwebr-button-${kind}`).hidden)
    expect(hidden()).toEqual([false, false, false])
    expand(2)
    expect(hidden()).toEqual([true, true, false])
    press('Back to the page')
    expect(hidden()).toEqual([false, false, false])
  })

  it('has no sections, which decks take for slides', () => {
    load()
    expand(1)
    expect(area(1).querySelectorAll('section')).toHaveLength(0)
    expect($$('.qwebr-expanded [role=region]').map((part) => part.getAttribute('aria-label'))).toEqual(['Cells', 'Code', 'Variables'])
  })

  it('gives the code a size to read, and takes it back', () => {
    load()
    const editor = ctx.qwebrEditorInstances[1]
    expand(1)
    expect(editor.sizes).toHaveLength(1)
    press('Back to the page')
    expect(editor.sizes).toEqual([expect.any(Number), ctx.qwebrScaledFontSize($('#qwebr-editor-1'), {})])
  })

  it('keeps everything else out of reach', () => {
    load()
    const inert = () => $$('body *').filter((node) => node.inert).map((node) => node.id || node.className || node.tagName)
    expand(1)
    expect(inert()).toEqual(expect.arrayContaining(['title-block-header', 'text', 'fit', 'plot']))
    expect(view().closest('[inert]')).toBe(null)
    press('Next cell: Fit a model')
    expect(inert()).toEqual(expect.arrayContaining(['data', 'plot']))
    expect(inert()).not.toContain('fit')
    press('Back to the page')
    expect(inert()).toEqual([])
  })

  it('goes on to the cells that can show', () => {
    load()
    expand(1)
    const place = () => [$('.qwebr-view-place').textContent, $('.qwebr-view-name').textContent]
    // The third is in a tab that doesn't show.
    expect(place()).toEqual(['1 of 3', 'Look at the data'])
    expect($('.qwebr-view-back').getAttribute('aria-disabled')).toBe('true')
    press('Next cell: Fit a model')
    expect(view()).toBe(area(2))
    expect(ctx.document.activeElement).toBe($('.qwebr-view-forth'))
    press('Next cell: Plot it')
    expect(view()).toBe(area(4))
    expect(place()).toEqual(['3 of 3', 'Plot it'])
    $('.qwebr-view-forth').click()
    expect(view()).toBe(area(4))
    press('Previous cell: Fit a model')
    expect(view()).toBe(area(2))
  })

  it('has no arrows on a page with one cell', () => {
    load({ cells: [cell(1)] })
    expand(1)
    expect($('.qwebr-view-steps').hidden).toBe(true)
  })

  it('opens and closes its parts, but always shows the code or the output', () => {
    load()
    expand(1)
    expect(closed()).toBe('')
    press('Variables')
    expect(closed()).toBe('variables')
    press('Code')
    expect(closed()).toBe('code variables')
    press('Output')
    expect(closed()).toBe('variables output')
    // What is open stays open for the next cell.
    press('Next cell: Fit a model')
    expect(closed()).toBe('variables output')
    expect($$('.qwebr-view-fold').map((fold) => fold.getAttribute('aria-expanded'))).toEqual(['true', 'true', 'false', 'false'])
    press('Variables')
    expect(closed()).toBe('output')
    expect($('.qwebr-view-variables .qwebr-cell-variables').hidden).toBe(false)
    press('Variables')
    expect(closed()).toBe('variables output')
  })

  it('closes the list of variables at Esc', () => {
    load()
    expand(1)
    const list = $('.qwebr-view-variables .qwebr-variables-list')
    list.focus()
    key(list, 'Escape')
    expect(closed()).toBe('variables')
    expect(ctx.document.activeElement).toBe($('.qwebr-view-head-variables .qwebr-view-fold'))
    expect(view()).toBe(area(1))
  })

  it('starts without the list and the variables on narrower screens', () => {
    load({ width: 800 })
    expand(1)
    expect(closed()).toBe('cells variables')
  })

  it('shows the output again once the code runs', () => {
    load()
    expand(1)
    press('Output')
    expect(closed()).toBe('output')
    ctx.qwebrCellStarted(1)
    expect(closed()).toBe('')
  })

  it('lists the variables that the cell uses', () => {
    load()
    expand(1)
    const refresh = (id, variables) => ctx.qwebrVariables.emit('variables', variables)
    const x = { envir: '', name: 'x', type: 'numeric', value: '1', opens: false }
    const y = { ...x, envir: 'fit', name: 'y' }
    refresh(1, [x, y])
    const names = () => $$('.qwebr-view-variables tbody tr').map((row) => row.cells[0].textContent.trim())
    expect(names()).toEqual(['x'])
    expect($('.qwebr-view-variables .qwebr-variables-envir')).toBe(null)
    press('Next cell: Fit a model')
    refresh(2, [x, y])
    expect(names()).toEqual(['y'])
    expect($('.qwebr-view-variables').textContent).toContain('In fit')
  })

  it('has Stop in place of Restart while something runs', () => {
    load()
    expand(1)
    ctx.qwebrRestartR = vi.fn()
    ctx.qwebrStopAll = vi.fn()
    const shown = () => $$('.qwebr-view-session button').filter((button) => !button.hidden).map((button) => button.textContent.trim())
    expect(shown()).toEqual(['History', 'Restart'])
    press('Restart')
    expect(ctx.qwebrRestartR).toHaveBeenCalled()
    $('.qwebr-view-restart').focus()
    ctx.qwebrCellStarted(4)
    expect(shown()).toEqual(['History', 'Stop'])
    expect(ctx.document.activeElement).toBe($('.qwebr-view-stop'))
    press('Stop')
    expect(ctx.qwebrStopAll).toHaveBeenCalled()
    ctx.qwebrCellFinished(4, false, 5)
    expect(shown()).toEqual(['History', 'Restart'])
  })

  it('leaves the editor at Esc, and then the view', () => {
    load()
    $('#qwebr-editor-1').innerHTML = '<div class="monaco-editor"><textarea></textarea><div class="suggest-widget visible"></div></div>'
    const passed = vi.fn()
    ctx.document.addEventListener('keydown', passed)
    expand(1)
    const code = $('#qwebr-editor-1 textarea')
    code.focus()
    key(code, 'Escape')
    expect(ctx.document.activeElement).toBe(code)
    $('.suggest-widget').classList.remove('visible')
    key(code, 'Escape')
    expect(ctx.document.activeElement).toBe($('#qwebr-button-run-1'))
    key(ctx.document.activeElement, 'Escape')
    expect(view()).toBe(null)
    // Slides would turn at some keys.
    expect(passed).not.toHaveBeenCalled()
  })

  it('opens with only the output from a button on a plot, and goes back to it', async () => {
    load()
    const [enlarge] = ctx.qwebrEnlargeButton()
    $('#qwebr-output-code-area-1').append(enlarge)
    enlarge.focus()
    enlarge.click()
    expect([view(), closed().split(' ').slice(0, 2)]).toEqual([area(1), ['cells', 'code']])
    // There may be other plots and text above it.
    await vi.waitFor(() => expect(ctx.HTMLElement.prototype.scrollIntoView.mock.contexts).toContain(enlarge.parentElement))
    key(area(1), 'Escape')
    expect(ctx.document.activeElement).toBe(enlarge)
    expand(1)
    expect(closed(), 'the list is back for the cell').toBe('')
  })

  it('goes back to where the page was, or to the cell that is open by now with the text above it', () => {
    load()
    Object.assign(ctx, { innerHeight: 800, scrollY: 120, scrollX: 0 })
    const leave = () => {
      key(ctx.document.activeElement, 'Escape')
      return ctx.scrollTo.mock.lastCall[0].top
    }
    expand(1)
    expect(leave()).toBe(120)
    const leaveOther = (height) => {
      area(2).getBoundingClientRect = () => ({ top: 2000, height })
      expand(1)
      press('Next cell: Fit a model')
      expect(view()).toBe(area(2))
      return leave()
    }
    expect(leaveOther(200), 'in the middle').toBe(120 + 2000 - 300)
    expect(leaveOther(1500), 'from its top').toBe(120 + 2000 - 240)
  })

  it('hears the keys when nothing has the focus', () => {
    load()
    const passed = vi.fn()
    ctx.document.addEventListener('keydown', passed)
    expand(1)
    // A button that gets disabled loses it.
    ctx.document.activeElement.blur()
    key(ctx.document.body, 'ArrowRight')
    expect(passed).not.toHaveBeenCalled()
    key(ctx.document.body, 'Escape')
    expect(view()).toBe(null)
    key(ctx.document.body, 'Escape')
    expect(passed).toHaveBeenCalledTimes(1)
  })

  it('opens a cell from the history', () => {
    load()
    expect(ctx.qwebrExpandedView.follow(2)).toBe(false)
    expand(1)
    expect(ctx.qwebrExpandedView.follow(2)).toBe(true)
    expect(view()).toBe(area(2))
    // One that can't show is on the page.
    expect(ctx.qwebrExpandedView.follow(3)).toBe(false)
    expect(view()).toBe(null)
  })

  it('has the variables come up from below on phones', () => {
    load({ width: 390 })
    expand(1)
    expect(closed()).toBe('')
    expect(view().dataset.sheet).toBe('')
    press('Show the variables')
    expect(view().dataset.sheet).toBe('variables')
    expect(ctx.document.activeElement).toBe($('.qwebr-view-variables .qwebr-close'))
    key(ctx.document.activeElement, 'Escape')
    expect(view().dataset.sheet).toBe('')
    expect(ctx.document.activeElement.getAttribute('aria-label')).toBe('Show the variables')
    press('Show the variables')
    $('.qwebr-view-shade').click()
    expect(view().dataset.sheet).toBe('')
    key(ctx.document.activeElement, 'Escape')
    expect(view()).toBe(null)
  })

  describe('has a list of the cells', () => {
    const items = () => $$('.qwebr-view-cell')
    const marks = () => items().map((item) => item.querySelector('.qwebr-toc-mark').dataset.phase)
    const edited = () => items().map((item) => !item.querySelector('.qwebr-view-edited').hidden)

    it('names them, shows their first line, and says how far each one is', () => {
      load()
      expand(1)
      expect(items().map((item) => [item.querySelector('.qwebr-view-cell-name').textContent, item.querySelector('code').textContent])).toEqual([
        ['Look at the data', 'x1 <- 1'], ['Fit a model', 'x2 <- 2'], ['Plot it', 'x4 <- 4'],
      ])
      expect(items().map((item) => item.getAttribute('aria-current'))).toEqual(['true', null, null])
      expect(marks()).toEqual(['idle', 'idle', 'idle'])
      start(4)
      expect(marks()).toEqual(['idle', 'idle', 'running'])
      finish(4)
      expect(marks()).toEqual(['idle', 'idle', 'done'])
      expect(items()[2].querySelector('.qwebr-toc-mark').getAttribute('aria-label')).toBe('Done')
    })

    it('goes to the one that is clicked', () => {
      load()
      expand(1)
      items()[2].click()
      expect(view()).toBe(area(4))
      expect(items().map((item) => item.getAttribute('aria-current'))).toEqual([null, null, 'true'])
      expect(ctx.document.activeElement).toBe(items()[2])
    })

    it('says whose code has changed since it ran', () => {
      load()
      expand(1)
      type(1, 'x1 <- 9')
      expect(items()[0].querySelector('code').textContent).toBe('x1 <- 9')
      expect(edited(), 'it has not run yet').toEqual([false, false, false])
      start(1)
      finish(1)
      expect(edited()).toEqual([false, false, false])
      type(1, 'x1 <- 10')
      expect(edited()).toEqual([true, false, false])
      expect($('.qwebr-view-since').hidden, 'also next to the button').toBe(false)
      press('Back to the page')
      expect($('.qwebr-view-since')).toBe(null)
    })

    it('opens and closes, and starts closed on narrower screens', () => {
      load({ width: 900 })
      expand(1)
      expect(closed()).toBe('cells variables')
      press('Cells')
      expect(closed()).toBe('variables')
      expect(items()).toHaveLength(3)
    })

    it('is not there for a single cell', () => {
      load({ cells: [cell(1)] })
      expand(1)
      expect($('.qwebr-view-cells').hidden).toBe(true)
    })

    it('comes up from below on phones, with the history and the restart', () => {
      load({ width: 390 })
      expand(1)
      expect($('.qwebr-view-bar .qwebr-view-session')).toBe(null)
      press('Show the cells')
      expect(view().dataset.sheet).toBe('cells')
      expect($('.qwebr-view-cells .qwebr-view-session')).not.toBe(null)
      expect(ctx.document.activeElement).toBe(items()[0])
      items()[1].click()
      expect(view()).toBe(area(2))
      expect(view().dataset.sheet).toBe('')
    })
  })

  describe('runs several cells', () => {
    const runs = () => $$('.qwebr-view-runs button')
    const offers = () => $$('.qwebr-view-menu button')
    const names = (all) => all.map((each) => each.getAttribute('aria-label'))
    const off = (all) => all.map((each) => each.getAttribute('aria-disabled') === 'true')
    const news = () => $('.qwebr-view-news')

    it('from the list, and from a menu that says how many', async () => {
      load()
      expand(2)
      expect(names(runs())).toEqual(['Run above', 'Run all', 'Run below'])
      expect(names(offers())).toEqual(['Run above, 2 cells', 'Run all, 3 cells', 'Run below, 2 cells'])
      play()
      offers()[2].click()
      await vi.waitFor(() => expect(ran()).toEqual([2, 4]))
      await vi.waitFor(() => expect(off(runs())).toEqual([false, false, false]))
      runs()[0].click()
      await vi.waitFor(() => expect(ran()).toEqual([2, 4, 1, 2]))
    })

    it('has none above the first, and none below the last', async () => {
      load()
      play()
      expand(1)
      expect([off(runs()), off(offers())]).toEqual([[true, false, false], [true, false, false]])
      runs()[0].click()
      press('Next cell: Fit a model')
      press('Next cell: Plot it')
      expect([off(runs()), off(offers())]).toEqual([[false, false, true], [false, false, true]])
      expect(ran()).toEqual([])
    })

    it('waits for what is running', async () => {
      load()
      expand(1)
      start(4)
      expect([off(runs()), off(offers())]).toEqual([[true, true, true], [true, true, true]])
      // The arrow next to Run is off like Run itself, and has no menu to open.
      expect([off($$('.qwebr-view-more')), $('.qwebr-view-more').popoverTargetElement]).toEqual([[true], null])
    })

    it('says which other cell is running, and which one failed', async () => {
      load()
      expand(1)
      expect(news().hidden).toBe(true)
      start(4)
      expect([news().hidden, news().querySelector('span:not([aria-hidden])').textContent]).toEqual([false, 'Running “Plot it”'])
      finish(4)
      expect(news().hidden).toBe(true)
      play(2)
      runs()[1].click()
      await vi.waitFor(() => expect(news().textContent).toContain('Stopped at an error in “Fit a model”'))
      expect(ran().at(-1), 'the last one did not run').not.toBe(4)
      press('Show it')
      expect(view()).toBe(area(2))
      expect(news().hidden).toBe(true)
    })

    it('puts the list away on phones', async () => {
      load({ width: 390 })
      expand(1)
      press('Show the cells')
      play()
      runs()[1].click()
      expect(view().dataset.sheet).toBe('')
      await vi.waitFor(() => expect(ran()).toEqual([1, 2, 4]))
    })

    it('offers nothing for a single cell', async () => {
      load({ cells: [cell(1)] })
      expand(1)
      expect($('.qwebr-view-more').hidden).toBe(true)
    })
  })

  describe('shows an exercise', () => {
    const HELP = (kind, text) => `<details class="qwebr-help-source" data-exercise="ex01" data-kind="${kind}" data-number="1"><summary>x</summary><p>${text}</p></details>`
    const EXERCISE = `
      <header id="title-block-header"></header>
      <main id="quarto-document-content">
        <section id="data"><h2>Look at the data</h2><p>Text</p><div id="qwebr-insertion-location-1"></div></section>
        <section id="turn"><h2>Your turn</h2><p id="first">How far do they go?</p><p>Use <code>mean()</code>.</p><div class="cell"><div id="qwebr-insertion-location-2"></div></div>
          ${HELP('hint', 'Look it up.')}${HELP('solution', 'mean(x)')}</section>
        <section id="plot"><h2>Plot it</h2><p>More text</p><div id="qwebr-insertion-location-4"></div></section>
      </main>`
    const exercises = { body: EXERCISE, cells: [cell(1), { ...cell(2, { label: 'ex01', exercise: 'true' }), solution: 'mean(x)' }, cell(4)], scripts: ['qwebr-exercises.js', ...SCRIPTS] }
    const said = () => $('.qwebr-view-said')
    const names = (root) => [...root.querySelectorAll('button')].filter((each) => !each.hidden).map((each) => each.textContent.trim())
    const judge = (correct) => ctx.qwebrShowVerdict(2, { correct, message: '' })
    /** The run that a button asked for begins. */
    const begin = () => start(2)

    it('with what it asks above the code', () => {
      load(exercises)
      expand(2)
      expect($('.qwebr-view-question').textContent.replace(/\s+/g, ' ').trim()).toBe('How far do they go?Use mean().')
      expect($$('#first'), 'one of each id').toHaveLength(1)
      press('Next cell: Plot it')
      expect($('.qwebr-view-question'), 'the text above other cells is on the page').toBe(null)
      press('Back to the page')
      expect($$('#turn p')).toHaveLength(2 + 2)
    })

    it('with the hint, the solution and the way on under the verdict', () => {
      load(exercises)
      expand(2)
      expect(names(said())).toEqual(['Hint', 'Solution', 'Next: Plot it'])
      expect(said().contains($('.qwebr-verdict'))).toBe(true)
      expect(said().previousElementSibling.matches('.qwebr-editor')).toBe(true)
      judge(true)
      expect(said().textContent).toContain('Correct!')
      press('Next: Plot it')
      expect(view()).toBe(area(4))
      expect(said()).toBe(null)
    })

    it('without a way on after the last cell', () => {
      load({ ...exercises, cells: exercises.cells.slice(0, 2) })
      expand(2)
      expect(names(said())).toEqual(['Hint', 'Solution'])
    })

    it('and leaves the cell as it was', () => {
      load(exercises)
      judge(false)
      const before = area(2).outerHTML
      expand(2)
      press('Hint')
      press('Hint')
      press('Back to the page')
      expect(area(2).outerHTML).toBe(before)
    })

    it('and scrolls to a hint that opens', () => {
      load(exercises)
      const scrolls = []
      ctx.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolls.push(this.className) }
      expand(2)
      scrolls.length = 0
      press('Hint')
      expect(scrolls).toEqual(['qwebr-help'])
      press('Hint')
      expect(scrolls, 'there is nothing to see').toHaveLength(1)
    })

    it('and keeps a closed output closed while it checks', () => {
      load(exercises)
      expand(2)
      press('Output')
      ctx.qwebrExecuteCode = vi.fn()
      area(2).querySelector('.qwebr-button-check').click()
      begin()
      expect(closed().split(' ')).toContain('output')
      finish(2)
      area(2).querySelector('.qwebr-button-run').click()
      begin()
      expect(closed().split(' ')).not.toContain('output')
    })
  })
})
