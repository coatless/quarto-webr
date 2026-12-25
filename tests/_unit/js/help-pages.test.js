import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const row = (name, text) => `<tr><td><code id="x">${name}</code></td><td><p>${text}</p></td></tr>`
const page = (args = 2) => `<!DOCTYPE html><html><head><title>R: Means</title></head><body><main>
<table><tr><td>mean</td><td>R Documentation</td></tr></table>
<h2>Arithmetic Mean</h2>
<h3>Description</h3><p onclick="alert(1)">Averages <a href="../../base/html/sum.html">sums</a>, see <a href="https://r-project.org">R</a>.</p><script>alert(1)</script>
<h3>Usage</h3><pre><code class="language-R">mean(x, ...)</code></pre>
<h3>Arguments</h3><table>${Array.from({ length: args }, (_, i) => row(`x${i}`, `Thing ${i}`)).join('')}</table>
<h3>Value</h3><p>A number.</p>
</main></body></html>`

const TEXT = 'mean                  package:base                   R Documentation\n\nArithmetic Mean\n'

describe('help pages', () => {
  let ctx
  let ask
  const all = (root, selector) => [...root.querySelectorAll(selector)]
  const names = (root, selector) => all(root, selector).map((node) => node.textContent)
  const press = (node, key) => node.dispatchEvent(new ctx.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

  const read = (html = page(), text = TEXT) => {
    ask = vi.fn(async () => html)
    ctx.mainWebR = { evalRString: ask }
    ctx.qwebrCallR = (name, ...values) => `${name}(${values.join()})`
    return ctx.qwebrReadHelp(text)
  }
  const draw = async (options, html) => {
    const node = ctx.qwebrHelpPage(await read(html), options)
    ctx.document.body.append(node)
    return node
  }

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-help-pages.js'])
    ctx.matchMedia = () => ({ matches: false })
  })

  it('are read by their sections', async () => {
    const help = await read()
    expect(ask).toHaveBeenCalledWith('help_page(mean,base)')
    expect([help.title, help.topic, help.source]).toEqual(['Arithmetic Mean', 'mean', 'base'])
    expect(help.sections.map(({ name }) => name)).toEqual(['Description', 'Usage', 'Arguments', 'Value'])
  })

  it('stay text if there is no page to read', async () => {
    expect(await read(page(), 'Just a file\n')).toBe(null)
    expect(ask).not.toHaveBeenCalled()
    expect(await read('')).toBe(null)
    expect(await read('<p>No sections</p>')).toBe(null)
    ctx.mainWebR.evalRString = async () => { throw new Error('no') }
    expect(await ctx.qwebrReadHelp(TEXT)).toBe(null)
  })

  it('keep their text and links to the web, and nothing that could run', async () => {
    const node = await draw({ open: true })
    expect(node.querySelector('script, [onclick], [id="x"]')).toBe(null)
    expect(all(node, 'a').map((link) => [link.textContent, link.href, link.target])).toEqual([['R', 'https://r-project.org/', '_blank']])
    expect(node.textContent).toContain('Averages sums, see R.')
  })

  describe('on a page', () => {
    it('show how to use a function first, and fold the rest', async () => {
      const node = await draw({ open: true })
      expect(names(node, 'h5')).toEqual(['Description', 'Usage', 'Arguments'])
      expect(names(node, 'summary')).toEqual(['Value'])
      expect(names(node, 'dt')).toEqual(['x0', 'x1'])
    })

    it('fold a long list of arguments too, sooner on a phone', async () => {
      expect(names(await draw({ open: true }, page(7)), 'summary')).toEqual(['Arguments', 'Value'])
      ctx.matchMedia = () => ({ matches: true })
      expect(names(await draw({ open: true }), 'summary')).toEqual(['Arguments', 'Value'])
    })

    it('are one line next to other results, which unfolds in place', async () => {
      const node = await draw({ open: false })
      const button = node.querySelector('button')
      const help = node.querySelector('.qwebr-doc')
      expect(button.textContent.replace(/\s+/g, ' ').trim()).toBe('Arithmetic Mean mean base Show help')
      expect([help.hidden, button.getAttribute('aria-expanded')]).toEqual([true, 'false'])
      button.click()
      expect([help.hidden, button.getAttribute('aria-expanded')]).toEqual([false, 'true'])
      expect(button.title).toBe('Close the help')
      expect(button.querySelector('.qwebr-doc-toggle').textContent, 'only a cross').toBe('')
      expect(button.getAttribute('aria-controls')).toBe(help.id)
    })
  })

  describe('on a slide', () => {
    const selected = (node) => names(node, '[role=tab][aria-selected=true]')

    it('have a tab for each section', async () => {
      const node = await draw({ open: true, slide: true })
      expect(names(node, '[role=tab]')).toEqual(['Overview', 'Arguments', 'Value'])
      const panel = node.querySelector('[role=tabpanel]')
      expect(names(panel, 'h5')).toEqual(['Description', 'Usage'])
      node.querySelectorAll('[role=tab]')[2].click()
      expect(selected(node)).toEqual(['Value'])
      expect(panel.textContent.trim()).toBe('A number.')
      expect(panel.getAttribute('aria-labelledby')).toBe(node.querySelectorAll('[role=tab]')[2].id)
    })

    it('keep the keys pressed in them from the slides', async () => {
      const node = await draw({ open: true, slide: true })
      const slides = vi.fn()
      ctx.document.addEventListener('keydown', slides)
      const tabs = node.querySelectorAll('[role=tab]')
      tabs[0].focus()
      press(tabs[0], 'ArrowLeft')
      expect([selected(node), ctx.document.activeElement]).toEqual([['Value'], tabs[2]])
      press(tabs[2], 'ArrowRight')
      expect(selected(node)).toEqual(['Overview'])
      press(tabs[0], 'End')
      expect(selected(node)).toEqual(['Value'])
      press(node.querySelector('[role=tabpanel]'), 'ArrowDown')
      press(node.querySelector('.qwebr-doc-row'), ' ')
      expect(slides).not.toHaveBeenCalled()
      press(node.querySelector('.qwebr-doc-row'), 'ArrowRight')
      expect(slides, 'the line is a button, and slides go on from there').toHaveBeenCalledOnce()
    })

    it('open in a window next to other results, and only that closes at Escape', async () => {
      const node = await draw({ slide: true, window: true })
      const slides = vi.fn()
      ctx.document.addEventListener('keydown', slides)
      const button = node.querySelector('button')
      const window = () => ctx.document.getElementById('qwebr-help-window')
      expect([button.getAttribute('aria-haspopup'), window()]).toEqual(['dialog', null])
      for (const close of [() => press(ctx.document.activeElement, 'Escape'), () => window().querySelector('[aria-label="Close"]').click()]) {
        button.click()
        expect(window().querySelector('h2').textContent.replace(/\s+/g, ' ')).toBe('Arithmetic Mean mean base')
        expect(ctx.document.activeElement).toBe(window().querySelector('[role=tab]'))
        close()
        expect([window(), ctx.document.activeElement]).toEqual([null, button])
      }
      expect(slides).not.toHaveBeenCalled()
    })
  })
})
