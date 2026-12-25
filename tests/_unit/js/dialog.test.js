import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

describe('a window in the middle of the page', () => {
  let ctx
  let dialog

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js'])
    dialog = new ctx.QwebrDialog('demo', 'R demo')
    dialog.onClose = vi.fn()
  })

  const inPage = () => ctx.document.getElementById('demo')
  const press = (key) => {
    const event = new ctx.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    dialog.closer.dispatchEvent(event)
    return event
  }

  it('is in the page only while it is open', () => {
    expect(inPage()).toBe(null)
    dialog.open()
    expect(inPage().open).toBe(true)
    expect(inPage().getAttribute('aria-labelledby')).toBe('demo-title')
    expect(ctx.document.getElementById('demo-title').textContent).toBe('R demo')
    dialog.closer.click()
    expect(inPage()).toBe(null)
    expect(dialog.onClose).toHaveBeenCalledTimes(1)
    dialog.open()
    expect(inPage()).not.toBe(null)
  })

  it('has the button that closes it at the top right, and starts there', () => {
    dialog.open()
    expect([...dialog.header.children].at(-1)).toBe(dialog.closer)
    expect(dialog.closer.getAttribute('aria-label')).toBe('Close')
    expect(dialog.closer.querySelector('svg')).not.toBe(null)
    expect(dialog.closer.autofocus).toBe(true)
  })

  it('keeps its keys from the slides behind it', () => {
    const slides = vi.fn()
    ctx.document.addEventListener('keydown', slides)
    dialog.open()
    expect(press('ArrowRight').defaultPrevented, 'still scrolls').toBe(false)
    press('Escape')
    expect(slides).not.toHaveBeenCalled()
    expect(inPage()).toBe(null)
  })

  it('may have something else to do on Escape first', () => {
    dialog.onEscape = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
    dialog.open()
    press('Escape')
    expect(inPage()).not.toBe(null)
    press('Escape')
    expect(inPage()).toBe(null)
  })

  it('keeps the focus after a click on an empty part of it', () => {
    dialog.open()
    expect(inPage().getAttribute('tabindex')).toBe('-1')
  })

  it('goes back on the back gesture of a phone too, then lets the browser close it', () => {
    dialog.onEscape = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
    dialog.open()
    const back = () => {
      const event = new ctx.Event('cancel', { cancelable: true })
      inPage().dispatchEvent(event)
      return event
    }
    expect(back().defaultPrevented).toBe(true)
    expect(back().defaultPrevented).toBe(false)
  })

  it('notices when the browser closes it', () => {
    dialog.open()
    const element = inPage()
    element.open = false
    element.dispatchEvent(new ctx.Event('close'))
    expect(inPage()).toBe(null)
    expect(dialog.onClose).toHaveBeenCalledTimes(1)
  })

  it('stays when it was opened again before the browser reports that it was closed', () => {
    dialog.open()
    dialog.close()
    dialog.open()
    inPage().dispatchEvent(new ctx.Event('close'))
    expect(inPage()).not.toBe(null)
    expect(dialog.onClose).toHaveBeenCalledTimes(1)
  })
})
