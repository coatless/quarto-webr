import { describe, it, expect } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const { qwebrArrangePlots } = loadBrowserScript('qwebr-slide-layout.js')

/** How plots of 700 by 500 pixels go on a slide, with the width and height there is for them. */
const arrange = (figures, below, beside) => {
  const room = ([width, height]) => ({ width, height })
  const { scale, beside: isBeside } = qwebrArrangePlots({ width: 700, height: 500, figures, below: room(below), beside: beside && room(beside) })
  return [isBeside ? 'beside' : 'below', Math.round(700 * scale)]
}

describe('plots on a slide', () => {
  it('are never larger than on a page', () => {
    expect(arrange([1], [2000, 2000], [2000, 2000])).toEqual(['below', 700])
  })

  it('go next to the code only if that makes them clearly larger', () => {
    expect(arrange([1], [900, 250], [500, 550])).toEqual(['beside', 500])
    expect(arrange([1], [900, 350], [500, 550])).toEqual(['below', 490])
  })

  it('share rows, unless there is text between them', () => {
    expect(arrange([2], [912, 400])).toEqual(['below', 450])
    expect(arrange([1, 1], [912, 700])).toEqual(['below', 490])
    expect(arrange([4], [900, 100], [612, 600])).toEqual(['beside', 300])
  })

  it('stay large enough to read, but no wider than their room', () => {
    expect(arrange([3], [900, 60])).toEqual(['below', 240])
    expect(arrange([1], [900, 20], [200, 550])).toEqual(['beside', 200])
  })

  it('have the room they need in a cell that fills the window', () => {
    const ctx = loadBrowserScript('qwebr-slide-layout.js', '<div class="reveal"><div class="slides"><section><div id="qwebr-interactive-area-1" class="qwebr-expanded qwebr-beside qwebr-text-scrolls"></div></section></div></div>')
    const cell = ctx.document.getElementById('qwebr-interactive-area-1')
    ctx.qwebrFitCell(cell)
    expect(cell.className).toBe('qwebr-expanded')
  })
})
