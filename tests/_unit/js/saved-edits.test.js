import { describe, it, expect } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const KEY = 'quarto-webr:/docs/page.html:fit'

describe('saved edits', () => {
  let ctx
  const $ = (selector) => ctx.document.querySelector(selector)
  const status = () => $('.qwebr-cell-status').textContent
  const stored = () => ctx.localStorage.getItem(KEY)
  const save = (code, original = 'x <- 1') => ({ [KEY]: JSON.stringify({ original, code }) })

  /** Stand in for Monaco: an editor that only holds text */
  const fakeEditor = (_div, { value }) => {
    const listeners = []
    const editor = {
      getValue: () => value,
      setValue: (code) => { value = code; listeners.forEach((listener) => listener()) },
      onDidChangeModelContent: (listener) => listeners.push(listener),
      getModel: () => ({ setEOL() {} }),
      getLayoutInfo: () => ({ contentLeft: 40 }),
      getContentHeight: () => 20,
    }
    for (const name of ['layout', 'onDidFocusEditorText', 'onDidContentSizeChange', 'onDidLayoutChange']) editor[name] = () => {}
    return editor
  }

  const load = ({ storage = {}, options = {}, code = 'x <- 1', editors = true, blocked = false } = {}) => {
    const cell = { id: 1, code, options: { context: 'interactive', label: 'fit', ...options } }
    const scripts = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-cell-elements.js', 'qwebr-document-panel.js', 'qwebr-monaco-editor-element.js']
    ctx = loadBrowserScript(scripts, '<header id="title-block-header"></header><main id="quarto-document-content"><div id="qwebr-insertion-location-1"></div></main>', {
      OffscreenCanvas: class {},
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: [cell],
      crossOriginIsolated: false,
      qwebrMonacoTheme: () => 'vs',
      require: (_names, done) => { if (editors) done() },
      monaco: { editor: { create: fakeEditor, EndOfLineSequence: { LF: 0 } } },
    })
    ctx.history.replaceState(null, '', '/docs/page.html')
    for (const [key, value] of Object.entries(storage)) ctx.localStorage.setItem(key, value)
    if (blocked) Object.defineProperty(ctx, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
    ctx.qwebrCreateHTMLElement(cell)
    ctx.qwebrCreateMonacoEditorInstance(cell)
    return cell
  }
  const editor = () => ctx.qwebrEditorInstances[1]

  it('are there again on the next visit, and are what runs', () => {
    load()
    expect([status(), stored()]).toEqual(['', null])
    editor().setValue('x <- 2')
    expect(JSON.parse(stored())).toEqual({ original: 'x <- 1', code: 'x <- 2' })

    const cell = load({ storage: save('x <- 2') })
    expect(editor().getValue()).toBe('x <- 2')
    expect(status()).toBe('Showing your saved edits')
    expect($('.qwebr-button-reset').hidden).toBe(false)
    expect(ctx.qwebrCodeOf(cell)).toBe('x <- 2')
  })

  it('run before the editor is there too', () => {
    const cell = load({ storage: save('x <- 2'), editors: false })
    expect(ctx.qwebrCodeOf(cell)).toBe('x <- 2')
  })

  it('go with Reset, or once the code is as it was', () => {
    load({ storage: save('x <- 2') })
    $('.qwebr-button-reset').click()
    expect([editor().getValue(), status(), stored(), $('.qwebr-button-reset').hidden]).toEqual(['x <- 1', '', null, true])
    editor().setValue('x')
    expect(stored()).not.toBe(null)
    // Running the last line adds an empty one below it.
    editor().setValue('x <- 1\n')
    expect(stored()).toBe(null)
  })

  it('make way for code that the author has changed since', () => {
    load({ storage: save('x <- 2', 'old code') })
    expect([editor().getValue(), status()]).toEqual(['x <- 1', ''])
  })

  it.each([{ 'save-edits': 'false' }, { 'read-only': 'true' }])('are neither kept nor shown with %o', (options) => {
    load({ storage: save('x <- 2'), options })
    expect(editor().getValue()).toBe('x <- 1')
    editor().setValue('x <- 3')
    expect(JSON.parse(stored()).code).toBe('x <- 2')
  })

  it('are only missing if the browser keeps nothing', () => {
    load({ blocked: true })
    expect(() => editor().setValue('x <- 3')).not.toThrow()
    expect(editor().getValue()).toBe('x <- 3')
  })
})
