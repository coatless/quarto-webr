import { describe, it, expect } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const context = loadBrowserScript('qwebr-monaco-editor-element.js')

describe('isValidCodeLineNumbers', () => {
  const accepted = ['1', '12', '1,3', '1-5', '1,3-5,7', '2-4,9']
  const rejected = ['', 'a', '1-', '-1', '1,', '1,,2', '1 - 5', '1;2']

  it.each(accepted)('accepts %s', (input) => {
    expect(context.isValidCodeLineNumbers(input)).toBe(true)
  })

  it.each(rejected)('rejects %s', (input) => {
    expect(context.isValidCodeLineNumbers(input)).toBe(false)
  })
})

describe('suggestions while typing', () => {
  /** What Monaco gets to hear about suggestions for a cell with this option. */
  const suggestions = (option) => {
    let settings
    const monaco = { editor: { create: (_div, given) => { settings = given; throw new Error('enough') } } }
    const page = loadBrowserScript('qwebr-monaco-editor-element.js', '<div id="qwebr-editor-1"></div>', {
      monaco, require: (_names, done) => done(), qwebrCodeOf: (cell) => cell.code, qwebrMonacoTheme: () => 'vs', qwebrScaledFontSize: () => 14,
    })
    const options = { 'editor-font-scale': '1', 'editor-quick-suggestions': option }
    expect(() => page.qwebrCreateMonacoEditorInstance({ id: 1, code: '1', options })).toThrow('enough')
    return settings.quickSuggestions
  }

  it('show unless a cell turns them off', () => {
    expect([suggestions('true'), suggestions(undefined), suggestions('false')]).toEqual([true, true, false])
  })
})
