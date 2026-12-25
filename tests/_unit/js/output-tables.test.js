import { describe, it, expect } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

describe('data frames in the output', () => {
  let ctx, shown
  const texts = (selector) => [...shown.querySelectorAll(selector)].map((node) => node.textContent)
  const page = () => shown.querySelector('.qwebr-table-pages')?.textContent
  const turn = (label) => shown.querySelector(`button[aria-label="${label}"]`)

  /** A table as R sends it: `count` of its `rows`, with a number and a text column */
  const show = (count, dfPrint = 'kable', { rows = count, labels, ...options } = {}) => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-cell-elements.js', 'qwebr-document-variables.js', 'qwebr-output-tables.js'], '', { qwebrInstance: new Promise(() => {}) })
    const numbers = Array.from({ length: count }, (_, i) => String(i + 1))
    const fields = ['data.frame', 'x', rows, 2, 0, count, 2, 'n', 'text <b>', 'integer', 'character', ...(labels ?? numbers), ...numbers, ...numbers.map((n) => `t${n}`)].map(String)
    shown = ctx.qwebrOutputTable(fields, { 'df-print': dfPrint, ...options })
  }

  it('come as one plain table with kable', () => {
    show(12)
    expect(texts('thead th')).toEqual(['n', 'text <b>'])
    expect(texts('tbody tr')).toHaveLength(12)
    expect(texts('tbody tr:nth-child(2) > *')).toEqual(['2', 't2'])
    expect(page()).toBe(undefined)
    expect([...shown.querySelectorAll('thead th')].map((title) => title.className)).toEqual(['qwebr-number', ''])
  })

  it('have the names of the rows only if they say something', () => {
    show(2, 'kable', { labels: ['Mazda', 'Fiat'] })
    expect(texts('thead th')).toEqual(['', 'n', 'text <b>'])
    expect(texts('tbody th')).toEqual(['Mazda', 'Fiat'])
    show(2, 'kable', { labels: ['1', '5'] })
    expect(texts('tbody th')).toEqual(['1', '5'])
  })

  it('have row numbers and types as the author wants', () => {
    show(2, 'kable', { 'row-numbers': 'true', 'column-types': 'true' })
    expect([texts('tbody th'), texts('thead small')]).toEqual([['1', '2'], ['int', 'chr']])
    show(2, 'paged', { 'row-numbers': 'false', 'column-types': 'false', labels: ['1', '5'] })
    expect([texts('tbody th'), texts('thead small')]).toEqual([[], []])
    show(2, 'kable', { 'row-numbers': 'false', labels: ['Mazda', 'Fiat'] })
    expect(texts('tbody th'), 'names are no numbers').toEqual(['Mazda', 'Fiat'])
  })

  it('come ten rows at a time with paged, and with their types', () => {
    show(25, 'paged')
    expect(texts('thead small')).toEqual(['int', 'chr'])
    expect([texts('tbody tr').length, page()]).toEqual([10, 'Rows 1 to 10 of 25'])
    expect(turn('Previous rows').disabled).toBe(true)
    turn('Next rows').click()
    turn('Next rows').click()
    expect([texts('tbody td:first-child'), page()]).toEqual([['21', '22', '23', '24', '25'], 'Rows 21 to 25 of 25'])
    expect(turn('Next rows').disabled).toBe(true)
    turn('Previous rows').click()
    expect(page()).toBe('Rows 11 to 20 of 25')
    show(10, 'paged')
    expect(page()).toBe(undefined)
  })

  it('say so if R sent only a part, or if there are no rows', () => {
    show(20, 'kable', { rows: 50000 })
    expect(page()).toBe('First 20 of 50,000 rows')
    show(20, 'paged', { rows: 50000 })
    expect(page()).toBe('Rows 1 to 10 of the first 20, out of 50,000')
    show(0)
    expect(page()).toBe('0 rows')
  })
})
