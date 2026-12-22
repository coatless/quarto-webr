import { describe, it, expect } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

describe('light and dark pages', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  const load = ({ classes = 'quarto-light', background = '', toggle = false }) => {
    const editor = { themes: [], updateOptions({ theme }) { this.themes.push(theme) } }
    const link = toggle ? '<link class="quarto-color-scheme quarto-color-alternate">' : ''
    const style = `<style>body { background-color: ${background || 'transparent'} }</style>`
    const ctx = loadBrowserScript('qwebr-theme-switch.js', link + style, { qwebrEditorInstances: [, editor] })
    ctx.document.body.className = classes
    ctx.qwebrWatchTheme()
    return { ctx, editor, body: ctx.document.body }
  }

  // Quarto labels every page with a single theme `quarto-light`, dark ones too.
  it.each([
    ['rgb(34, 34, 34)', true],
    ['rgb(255, 255, 255)', false],
    ['', false],
  ])('goes by the background "%s" when the page has one theme', (background, dark) => {
    const { body, ctx } = load({ background })
    expect(body.classList.contains('qwebr-dark')).toBe(dark)
    expect(ctx.qwebrMonacoTheme()).toBe(dark ? 'vs-dark' : 'vs')
  })

  it('goes by the label when the page has a toggle, whose background arrives later', async () => {
    const { body, editor, ctx } = load({ toggle: true, background: 'rgb(34, 34, 34)' })
    expect(body.classList.contains('qwebr-dark')).toBe(false)
    expect(ctx.qwebrMonacoTheme()).toBe('vs')
    body.classList.replace('quarto-light', 'quarto-dark')
    await settle()
    expect(editor.themes.at(-1)).toBe('vs-dark')
    body.classList.replace('quarto-dark', 'quarto-light')
    await settle()
    expect(editor.themes.at(-1)).toBe('vs')
  })
})
