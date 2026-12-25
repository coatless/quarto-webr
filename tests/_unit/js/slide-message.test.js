import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const DECK = `
  <div class="reveal"><div class="slides"><section id="title-slide"></section></div><div class="slide-menu-button"></div></div>
  <div class="slide-menu-panel" data-panel="Custom0"><ul class="slide-menu-items"><li class="slide-tool-item" data-item="0"><a>Tool</a></li></ul></div>`
const NO_MENU = '<div class="reveal"><div class="slides"></div></div>'

describe('what R is doing, on slides', () => {
  let ctx
  const $ = (selector) => ctx.document.querySelector(selector)
  const toast = () => $('.reveal > .quarto-startup-messages > .qwebr-toast')
  const headline = () => $('#qwebr-status-message-text').textContent.trim()
  const hint = () => toast().querySelector('.qwebr-toast-hint')

  const load = (body = DECK, globals = {}) => {
    ctx = loadBrowserScript(['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-document-panel.js'], body, {
      OffscreenCanvas: class {},
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: [{ id: 1, code: '1', options: { context: 'interactive', label: 'one' } }],
      qwebrEditorInstances: [],
      crossOriginIsolated: false,
      setTimeout: (...args) => setTimeout(...args),
      clearTimeout: (id) => clearTimeout(id),
      ...globals,
    })
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sits outside the slides, so it shows on all of them', () => {
    load()
    expect(toast().hidden).toBe(false)
    expect(headline()).toBe('Loading R…')
    expect($('#title-slide').childElementCount).toBe(0)
  })

  it('says the rest of longer news below the headline', () => {
    load()
    const detail = () => toast().querySelectorAll('p[aria-live]')[1]
    ctx.qwebrUpdateStatusHeader('Installing dplyr (1 of 2)')
    expect([headline(), detail().hidden]).toEqual(['Installing dplyr (1 of 2)', true])
    ctx.qwebrUpdateStatusHeader('Still loading R. The connection seems slow.')
    expect([headline(), detail().hidden, detail().textContent]).toEqual(['Still loading R', false, 'The connection seems slow.'])
  })

  it('goes once the reader runs something, as it would cover the output', () => {
    load()
    ctx.qwebrMarkReady()
    ctx.qwebrRunStarted()
    expect(toast().hidden).toBe(true)

    // R may not be ready yet, which is still news.
    load()
    ctx.qwebrRunStarted()
    expect(toast().hidden).toBe(false)
    ctx.qwebrMarkReady()
    expect(toast().hidden).toBe(true)

    ctx.qwebrUpdateStatusHeader('Restarting R…')
    ctx.qwebrMarkReady()
    expect(toast().hidden).toBe(false)
  })

  it('does not stay over the output of the run that made R load', () => {
    load()
    ctx.qwebrUpdateStatusHeader('Loads when you run code', 'idle')
    expect(toast().hidden).toBe(true)
    ctx.qwebrRunStarted()
    ctx.qwebrUpdateStatusHeader('Loading R…')
    expect(toast().hidden).toBe(false)
    expect(hint(), 'nobody has read it yet').not.toBe(null)
    ctx.qwebrMarkReady()
    expect(toast().hidden).toBe(true)
  })

  it('goes away by itself once R is ready, but not from under the pointer', () => {
    load()
    vi.advanceTimersByTime(60000)
    expect(toast().hidden).toBe(false)
    const matches = vi.spyOn(toast(), 'matches').mockReturnValue(true)
    ctx.qwebrMarkReady()
    expect(headline()).toBe('R is ready')
    expect($('#qwebr-status-message-text').dataset.phase).toBe('ready')
    vi.advanceTimersByTime(60000)
    expect(toast().hidden).toBe(false)
    matches.mockReturnValue(false)
    vi.advanceTimersByTime(10000)
    expect(toast().hidden).toBe(true)
  })

  it('stays closed for the rest of that start, and comes back for a restart', () => {
    load()
    toast().querySelector('[aria-label="Close"]').click()
    ctx.qwebrUpdateStatusHeader('Loading dplyr (1 of 1)')
    ctx.qwebrMarkReady()
    expect(toast().hidden).toBe(true)
    ctx.qwebrUpdateStatusHeader('Restarting R…')
    expect(toast().hidden).toBe(false)
    expect(hint(), 'who restarts has found the tools').toBe(null)
  })

  it('stays when R could not start, also after the reader closed it', () => {
    load()
    toast().querySelector('[aria-label="Close"]').click()
    ctx.qwebrUpdateStatusHeader("R couldn't start", 'failed')
    vi.advanceTimersByTime(60000)
    expect(toast().hidden).toBe(false)
    expect(toast().textContent).toContain('Reload the page to try again.')
    expect(hint()).toBe(null)
  })

  it('says where the tools are, and opens the menu there', () => {
    const openPanel = vi.fn()
    load(DECK, { Reveal: { isReady: () => true, getPlugin: () => ({ openPanel }) } })
    expect(hint().textContent).toBe('Find variables, history and restart in the menu under Tools.')
    hint().querySelector('button').click()
    expect(openPanel).toHaveBeenCalledWith(null, 'Custom0')
    expect(toast().hidden).toBe(true)
    load(NO_MENU)
    expect(hint().textContent, 'a deck may have no menu').toBe('Find variables, history and restart at the bottom left.')
  })

  it('shares its corner with quarto-pyodide, whichever comes first', () => {
    load('<div class="reveal"><div class="slides"></div><div class="quarto-startup-messages"><div id="other"></div></div></div>')
    expect(ctx.document.querySelectorAll('.quarto-startup-messages')).toHaveLength(1)
    expect($('#other + .qwebr-toast')).not.toBe(null)
  })

  it('stays away from documents that turn it off', () => {
    load(DECK, { qwebrShowStartupMessage: false })
    expect($('.quarto-startup-messages')).toBe(null)
    expect(() => ctx.qwebrMarkReady()).not.toThrow()
  })

  it('leaves the keys of its buttons to them, as the space bar turns slides', () => {
    load()
    const turned = vi.fn()
    ctx.document.addEventListener('keydown', turned)
    const press = (key) => toast().querySelector('button').dispatchEvent(new ctx.window.KeyboardEvent('keydown', { key, bubbles: true }))
    press(' ')
    press('Enter')
    expect(turned).not.toHaveBeenCalled()
    press('ArrowRight')
    expect(turned).toHaveBeenCalledOnce()
  })
})
