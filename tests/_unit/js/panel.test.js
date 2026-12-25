import { describe, it, expect, vi } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const PAGE = `
  <div id="quarto-margin-sidebar"><nav id="TOC" role="doc-toc"><ul>
    <li><a href="#one" class="nav-link" data-scroll-target="#one">One</a></li>
    <li><a href="#two" class="nav-link" data-scroll-target="#two">Two</a>
      <ul class="collapse"><li><a href="#two-a" class="nav-link" data-scroll-target="#two-a">Two A</a></li></ul></li>
  </ul></nav></div>
  <main id="quarto-document-content">
    <header id="title-block-header"></header>
    <section id="one"><div id="qwebr-insertion-location-1"></div><div id="qwebr-insertion-location-2"></div></section>
    <section id="two"><section id="two-a"><div id="qwebr-insertion-location-3"></div></section></section>
  </main>`

const SLIDES = `
  <div class="reveal"><div class="slides"><section id="title-slide"></section><section id="one">
    <div id="qwebr-insertion-location-1"></div><div id="qwebr-insertion-location-2"></div><div id="qwebr-insertion-location-3"></div></section></div><div class="slide-menu-button"></div></div>
  <div data-panel="Custom0"><ul class="slide-menu-items"><li class="slide-tool-item" data-item="0"><a>Tool</a></li></ul></div>`

const cell = (id, context = 'interactive', label = `unnamed-chunk-${id}`) => ({ id, code: `code ${id}`, options: { context, label } })

describe('the R panel', () => {
  let ctx
  const $ = (selector) => ctx.document.querySelector(selector)
  const text = (selector) => $(selector).textContent.replace(/\s+/g, ' ').trim()
  const mark = (id) => $(`#TOC a[href="#${id}"] .qwebr-toc-mark`)?.dataset.phase
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  /** The links that show, by name. */
  const links = () => [...$('.qwebr-panel').querySelectorAll('ul a[role="button"]')].filter((link) => !link.hidden).map((link) => link.textContent)

  const load = (body = PAGE, globals = {}) => {
    const scripts = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-cell-elements.js', 'qwebr-document-panel.js']
    ctx = loadBrowserScript(scripts, `${body}<script id="qwebr-monaco-editor-init" type="module"></script>`, {
      OffscreenCanvas: class {},
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: [cell(1), cell(2, 'interactive', 'fit'), cell(3), cell(4, 'setup')],
      qwebrEditorInstances: [],
      crossOriginIsolated: false,
      ...globals,
    })
    ctx.qwebrPanelDelay = 0
  }

  /** Stand in for the engine: every run waits until the test ends it. */
  const runs = []
  const fakeEngine = () => {
    runs.length = 0
    ctx.qwebrExecuteCode = async (code, id) => {
      ctx.qwebrCellStarted(id)
      const { error = false, stopped = false } = await new Promise((end) => runs.push({ code, id, end }))
      ctx.qwebrCellFinished(id, error, 0, stopped)
      return { error, stopped }
    }
    ctx.qwebrStopAll = () => runs.at(-1).end({ stopped: true })
    ctx.qwebrRestartR = () => { runs.restarted = true }
  }

  it('says which cell needs an answer', async () => {
    load()
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    ctx.qwebrCellWaiting(1, true)
    expect(text('.qwebr-panel-status')).toBe('Cell 1 needs an answer, 2 waiting')
    expect(mark('one')).toBe('waiting')
    ctx.qwebrCellWaiting(1, false)
    expect(text('.qwebr-panel-status')).toBe('Running cell 1, 2 waiting')
    expect(mark('one')).toBe('running')
  })

  it("lists its links the way Quarto lists the margin's other links", () => {
    load()
    const panel = $('#quarto-margin-sidebar > #TOC + .quarto-code-links.qwebr-panel')
    expect([panel.getAttribute('role'), panel.getAttribute('aria-label')]).toEqual(['group', 'R'])
    expect(text('.qwebr-panel > h2')).toBe('R')
    // Always there, so that news never moves the links below it.
    expect(text('.qwebr-panel > h2 + .qwebr-panel-status')).toBe('Loading R…')
    expect(links()).toEqual(['Run all cells', 'View variables', 'View history', 'Restart'])
  })

  it('marks each section with cells, with a ring until all of them have run', () => {
    load()
    const marks = () => [...ctx.document.querySelectorAll('.qwebr-toc-mark')].map(({ dataset, title }) => [dataset.phase, title])
    expect(marks()).toEqual([['idle', 'Not run yet'], ['idle', 'Not run yet']])
    ctx.qwebrCellStarted(1)
    ctx.qwebrCellFinished(1, false, 5)
    expect(marks()[0]).toEqual(['idle', 'Not finished'])
    ctx.qwebrCellStarted(2)
    ctx.qwebrCellFinished(2, false, 5)
    expect(marks()).toEqual([['done', 'Done'], ['idle', 'Not run yet']])
  })

  it('makes a margin sidebar on a page without one', () => {
    load('<div id="quarto-content"><main id="quarto-document-content" class="content column-page"><header id="title-block-header"><div class="quarto-title-meta column-page"></div></header></main></div>')
    expect($('#quarto-margin-sidebar').nextElementSibling.id).toBe('quarto-document-content')
    expect($('#quarto-margin-sidebar .qwebr-panel')).not.toBe(null)
    // `page-layout: full` runs the text under an empty margin, and Quarto folds
    // the margin away as long as anything reaches into it.
    expect($('main').className).toBe('content column-page-left')
    expect($('.quarto-title-meta').className).toBe('quarto-title-meta column-page-left')
  })

  it('leaves out Run all on a page without cells to run', () => {
    load(PAGE, { qwebrCellDetails: [cell(1, 'output')] })
    expect(links()).toEqual(['View variables', 'View history', 'Restart'])
  })

  it('follows R from loading to ready, in place of the line under the title', () => {
    load()
    expect($('.qwebr-panel > h2').dataset.phase).toBe('starting')
    expect(text('.qwebr-panel-status')).toBe('Loading R…')
    expect($('#qwebr-run-all').hasAttribute('aria-disabled')).toBe(false)
    ctx.qwebrUpdateStatusHeader('Installing dplyr (1 of 2)')
    expect(text('.qwebr-panel-status')).toBe('Installing dplyr (1 of 2)')
    ctx.qwebrMarkReady()
    expect($('.qwebr-panel > h2').dataset.phase).toBe('ready')
    expect(text('.qwebr-panel-status')).toBe('Ready')
    expect($('#qwebr-run-all').hasAttribute('aria-disabled')).toBe(false)
  })

  it('says so when webR cannot finish loading', () => {
    load()
    ctx.qwebrUpdateStatusHeader("R couldn't start", 'failed')
    expect($('.qwebr-panel > h2').dataset.phase).toBe('failed')
    expect(text('.qwebr-panel-status')).toBe("R couldn't start")
    expect($('#qwebr-run-all').getAttribute('aria-disabled')).toBe('true')
  })

  // The margin is hidden on narrow screens, so the line stays on for those.
  it.each([[null, true], [true, false]])('shows the line under the title, with the option at %s only on narrow screens: %s', (option, narrow) => {
    load(PAGE, { qwebrShowStartupMessage: option })
    expect(text('#qwebr-status-message-title')).toBe('WebR Status')
    expect($('#title-block-header .quarto-title-meta').classList.contains('qwebr-narrow-only')).toBe(narrow)
    expect(text('#qwebr-status-message-text')).toBe('Loading R…')
    ctx.qwebrMarkReady()
    expect(text('#qwebr-status-message-text')).toBe('Ready')
    expect($('#qwebr-status-message-text').dataset.phase).toBe('ready')
  })

  it('leaves the line out for documents that turn it off', () => {
    load(PAGE, { qwebrShowStartupMessage: false })
    expect($('#qwebr-status-message-area')).toBe(null)
    expect(() => ctx.qwebrMarkReady()).not.toThrow()
  })

  it('Run all runs what is in each editor, in order, and names the running cell', async () => {
    load()
    fakeEngine()
    ctx.qwebrEditorInstances[2] = { getValue: () => 'edited', __qwebrOptions: {} }
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    expect(runs.map(({ code, id }) => [id, code])).toEqual([[1, 'code 1']])
    expect(text('.qwebr-panel-status')).toBe('Running cell 1, 2 waiting')
    expect($('.qwebr-panel-status a').getAttribute('href')).toBe('#qwebr-insertion-location-1')
    expect([mark('one'), mark('two')]).toEqual(['running', 'queued'])
    // A second press while R is busy does nothing.
    $('#qwebr-run-all').click()
    runs[0].end({})
    await settle()
    expect(runs.map(({ code, id }) => [id, code])).toEqual([[1, 'code 1'], [2, 'edited']])
    expect(text('.qwebr-panel-status')).toBe('Running fit, 1 waiting')
    runs[1].end({})
    await settle()
    runs[2].end({})
    await settle()
    expect(runs).toHaveLength(3)
    expect(text('.qwebr-panel-status')).toBe('Ready')
    expect([mark('one'), mark('two')]).toEqual(['done', 'done'])
  })

  it('Run all ends at the first error and links to it', async () => {
    load()
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    runs[0].end({})
    await settle()
    runs[1].end({ error: true })
    await settle()
    expect(runs).toHaveLength(2)
    expect(text('.qwebr-panel-note')).toBe('Stopped at an error in fit')
    expect($('.qwebr-panel-status > a').classList.contains('qwebr-visually-hidden'), 'the error takes the place of "Ready"').toBe(true)
    expect($('.qwebr-panel-note a').getAttribute('href')).toBe('#qwebr-insertion-location-2')
    expect([mark('one'), mark('two')]).toEqual(['error', 'idle'])
    // The note goes once the reader runs something else.
    ctx.qwebrCellStarted(2)
    expect(text('.qwebr-panel-note')).toBe('')
  })

  it('Run all can be used again after webR itself fails', async () => {
    load()
    ctx.qwebrExecuteCode = async (code, id) => {
      ctx.qwebrCellStarted(id)
      ctx.qwebrCellFinished(id, true)
      throw new Error('webR crashed')
    }
    ctx.qwebrMarkReady()
    await expect(ctx.qwebrPanel.runAll()).rejects.toThrow('webR crashed')
    expect($('#qwebr-run-all').hasAttribute('aria-disabled')).toBe(false)
    expect(text('.qwebr-panel-note')).toBe('Stopped at an error in cell 1')
    expect([mark('one'), mark('two')]).toEqual(['error', 'idle'])
  })

  it('offers Stop all in place of Run all while R is busy', async () => {
    load()
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').focus()
    $('#qwebr-run-all').click()
    await settle()
    expect(links()).toEqual(['Stop all cells', 'View variables', 'View history', 'Restart'])
    expect(ctx.document.activeElement.id).toBe('qwebr-stop-all')
    $('#qwebr-stop-all').click()
    await settle()
    expect(runs.map(({ id }) => id), 'nothing starts in its place').toEqual([1])
    expect(links()).toEqual(['Run all cells', 'View variables', 'View history', 'Restart'])
    expect(text('.qwebr-panel-status')).toBe('Ready')
    expect([mark('one'), mark('two')]).toEqual(['idle', 'idle'])
  })

  it('Run all ends without calling it an error when a cell is stopped', async () => {
    load()
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    runs[0].end({})
    await settle()
    runs[1].end({ stopped: true })
    await settle()
    expect(runs).toHaveLength(2)
    expect(text('.qwebr-panel-note')).toBe('')
  })

  it('takes a single cell out of Run all', async () => {
    load()
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    expect(ctx.qwebrPanel.withdraw(2)).toBe(true)
    expect(ctx.qwebrPanel.withdraw(2)).toBe(false)
    runs[0].end({})
    await settle()
    expect(runs.map(({ id }) => id)).toEqual([1, 3])
    runs[1].end({})
    await settle()
  })

  it('an exercise with a Check button is done once its answer is right', () => {
    load(PAGE, { qwebrCellDetails: [{ ...cell(1), solution: '6' }, cell(2)] })
    const after = (id, ...verdict) => {
      ctx.qwebrCellStarted(id)
      ctx.qwebrCellFinished(id, false, 0, false, ...verdict)
      const { dataset, title } = $('#TOC .qwebr-toc-mark')
      return [dataset.phase, title]
    }
    expect(after(1)).toEqual(['idle', 'Not finished'])
    expect(after(2)).toEqual(['idle', 'Not checked yet'])
    expect(after(1, { correct: false })).toEqual(['wrong', 'Not correct yet'])
    expect(after(1), 'running it says nothing about the answer').toEqual(['idle', 'Not checked yet'])
    expect(after(1, { correct: true })).toEqual(['done', 'Done'])
    expect(after(1, { correct: null }), 'nobody can tell').toEqual(['done', 'Done'])
  })

  it('Restart waits until R is ready, and clears the marks of what R forgets', () => {
    load()
    fakeEngine()
    const restart = $('#qwebr-restart')
    restart.click()
    expect([restart.getAttribute('aria-disabled'), runs.restarted]).toEqual(['true', undefined])
    ctx.qwebrMarkReady()
    ctx.qwebrCellFinished(3, false, 5)
    expect(mark('two')).toBe('done')
    restart.click()
    expect(runs.restarted).toBe(true)
    ctx.qwebrPanel.restarting()
    expect(mark('two')).toBe('idle')
  })

  it('moves a mark when the table of contents unfolds while scrolling', async () => {
    load()
    ctx.qwebrCellStarted(3)
    expect([mark('two'), mark('two-a')]).toEqual(['running', undefined])
    $('#TOC ul ul').classList.remove('collapse')
    await settle()
    expect([mark('two'), mark('two-a')]).toEqual([undefined, 'running'])
  })

  it('on slides, adds its links to the tools menu', () => {
    load(SLIDES)
    expect([...ctx.document.querySelectorAll('.slide-tool-item a')].map((link) => link.textContent.trim())).toEqual(['Tool', 'Run all cells', 'View variables', 'View history', 'Restart'])
    expect([...ctx.document.querySelectorAll('.slide-menu-items kbd > i')].map((icon) => icon.dataset.icon)).toEqual(['play', 'table', 'clock-rotate-left', 'rotate-right'])
    expect([...ctx.document.querySelectorAll('.slide-menu-items li')].map((item) => item.dataset.item)).toEqual(['0', undefined, '1', '2', '3', '4'])
    expect($('.qwebr-panel')).toBe(null)
    expect(() => ctx.qwebrMarkReady()).not.toThrow()
  })

  it('on slides, the menu says what R is doing', async () => {
    load(SLIDES)
    fakeEngine()
    const status = () => text('.qwebr-menu-status')
    expect(status()).toBe('R Loading R…')
    expect($('.qwebr-menu-status > span').dataset.phase).toBe('starting')
    ctx.qwebrMarkReady()
    expect(status()).toBe('R Ready')
    $('#qwebr-run-all').click()
    await settle()
    expect(status()).toBe('R Running cell 1, 2 waiting')
    expect($('.qwebr-menu-status > span').dataset.phase).toBe('running')
    runs[0].end({ error: true })
    await settle()
    expect(text('.qwebr-menu-status .qwebr-panel-note')).toBe('Stopped at an error in cell 1')
  })

  it('on slides, Run all turns into Stop all', async () => {
    load(SLIDES)
    fakeEngine()
    ctx.qwebrMarkReady()
    $('#qwebr-run-all').click()
    await settle()
    expect(text('#qwebr-run-all')).toBe('Stop all cells')
    expect($('#qwebr-run-all i').dataset.icon).toBe('stop')
    $('#qwebr-run-all').click()
    await settle()
    expect(runs).toHaveLength(1)
    expect(text('#qwebr-run-all')).toBe('Run all cells')
  })

  /** A deck whose menu lists its slides, once Reveal is ready. */
  const deck = (isReady = true) => {
    const indices = { one: { h: 0 }, two: { h: 1, v: 1 } }
    const listeners = []
    load(`
      <div class="reveal"><div class="slides"><section id="one"><div id="qwebr-insertion-location-1"></div></section>
        <section class="stack"><section id="two"><div id="qwebr-insertion-location-2"></div><div id="qwebr-insertion-location-3"></div></section></section></div>
        <div class="slide-menu-button"><a href="#"></a></div></div>
      <div data-panel="Slides"><ul class="slide-menu-items">
        <li class="slide-menu-item" data-slide-h="0" data-slide-v="0"><span class="slide-menu-item-title">One</span></li>
        <li class="slide-menu-item-vertical" data-slide-h="1" data-slide-v="1"><span class="slide-menu-item-title">Two</span></li></ul></div>
      <div data-panel="Custom0"><ul class="slide-menu-items"></ul></div>`,
    { Reveal: { isReady: () => isReady, on: (_, listener) => listeners.push(listener), getIndices: (slide) => indices[slide.id] } })
    return listeners
  }
  const slideMarks = () => [...ctx.document.querySelectorAll('[data-panel="Slides"] li')].map((item) => item.querySelector('.qwebr-toc-mark')?.dataset.phase)

  it('on slides, marks the ones with cells in the menu', async () => {
    deck()
    fakeEngine()
    ctx.qwebrMarkReady()
    expect(slideMarks()).toEqual(['idle', 'idle'])
    $('#qwebr-run-all').click()
    await settle()
    runs[0].end({})
    await settle()
    expect(slideMarks()).toEqual(['done', 'running'])
    runs[1].end({ error: true })
    await settle()
    expect(slideMarks()).toEqual(['done', 'error'])
  })

  it('on slides that are still being set up, marks them once they are ready', () => {
    const listeners = deck(false)
    expect(slideMarks()).toEqual([undefined, undefined])
    for (const listener of listeners) listener()
    expect(slideMarks()).toEqual(['idle', 'idle'])
  })

  it('on slides, the button of the menu shows what R is doing', async () => {
    deck()
    fakeEngine()
    // Python has a mark there too, which goes by the button's own attribute.
    const button = () => $('.slide-menu-button > .qwebr-menu-mark').dataset.phase
    expect($('.slide-menu-button').hasAttribute('data-phase')).toBe(false)
    expect(button()).toBe('starting')
    ctx.qwebrMarkReady()
    expect(button()).toBe('ready')
    $('#qwebr-run-all').click()
    await settle()
    expect(button()).toBe('running')
  })

  describe('on slides without a menu', () => {
    const DECK = '<div class="reveal"><div class="slides"><section id="one"><div id="qwebr-insertion-location-1"></div></section></div></div>'
    const button = () => $('.reveal > .quarto-slide-buttons > details.qwebr-slide-button')
    const press = (target, key) => {
      const event = new ctx.KeyboardEvent('keydown', { key, bubbles: true })
      const heard = vi.fn()
      ctx.document.addEventListener('keydown', heard, { once: true })
      target.dispatchEvent(event)
      ctx.document.removeEventListener('keydown', heard)
      return heard.mock.calls.length > 0
    }

    it('opens the links from a button in the corner', async () => {
      load(DECK)
      fakeEngine()
      expect(button().open).toBe(false)
      expect(button().querySelector('summary i').dataset.icon).toBe('r-project')
      expect(links()).toEqual(['Run all cells', 'View variables', 'View history', 'Restart'])
      expect([...button().querySelectorAll('ul i')].map((icon) => icon.dataset.icon)).toEqual(['page-run', 'page-variables', 'page-history', 'page-restart'])

      ctx.qwebrMarkReady()
      button().open = true
      $('#qwebr-run-all').click()
      expect(button().open, 'closes after a choice').toBe(false)
      await settle()
      expect(runs).toHaveLength(1)
      expect(links()[0]).toBe('Stop all cells')
      expect($('#qwebr-run-all i').dataset.icon).toBe('page-stop')
    })

    it('is there when a menu has no button of its own', () => {
      load(`${DECK}<div data-panel="Custom0"><ul class="slide-menu-items"></ul></div>`)
      expect(button()).not.toBe(null)
      expect($('[data-panel="Custom0"] li')).toBe(null)
    })

    it('says on the button what R is doing', async () => {
      load(DECK)
      fakeEngine()
      const state = () => [text('.qwebr-slide-button summary'), $('.qwebr-slide-button .qwebr-menu-mark').dataset.phase]
      expect(state()).toEqual(['Loading R…', 'starting'])
      ctx.qwebrMarkReady()
      expect(state()).toEqual(['R is ready', 'ready'])
      $('#qwebr-run-all').click()
      await settle()
      expect(state()).toEqual(['Running cell 1', 'running'])
    })

    it('closes on Escape and on a click elsewhere, and keeps its keys from the slides', () => {
      load(DECK)
      const summary = button().querySelector('summary')
      button().open = true
      expect(press(summary, 'Escape')).toBe(false)
      expect(button().open).toBe(false)
      expect(ctx.document.activeElement).toBe(summary)
      expect(press(summary, 'Escape'), 'shows all slides').toBe(true)
      expect([' ', 'Enter', 'ArrowRight'].map((key) => press(summary, key))).toEqual([false, false, true])
      button().open = true
      $('.slides').click()
      expect(button().open).toBe(false)
    })

    it('lets go of the keys after a click, so that the space bar moves on', () => {
      load(DECK)
      const summary = button().querySelector('summary')
      const click = (target) => target.dispatchEvent(new ctx.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      summary.focus()
      button().open = true
      click(summary)
      expect(ctx.document.activeElement).toBe(ctx.document.body)
      button().open = true
      $('#qwebr-view-variables').focus()
      click($('#qwebr-view-variables'))
      expect(ctx.document.activeElement).not.toBe(summary)
    })

    it('shares the corner with quarto-pyodide', () => {
      load(DECK.replace(/<\/div>$/, '<div class="quarto-slide-buttons"><details class="qpyodide-slide-button"></details></div></div>'))
      expect($('.quarto-slide-buttons').children).toHaveLength(2)
      expect(ctx.document.querySelectorAll('.quarto-slide-buttons')).toHaveLength(1)
    })

    it('can be opened by the message that R is starting', () => {
      load(DECK, { qwebrShowStartupMessage: true })
      const hint = $('.qwebr-toast-hint')
      expect(hint.textContent).toBe('Find variables, history and restart at the bottom left.')
      hint.querySelector('button').click()
      expect(button().open).toBe(true)
    })
  })
})
