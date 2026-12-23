import { describe, it, expect, beforeEach } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const help = (exercise, kind, text, number = '') =>
  `<details class="qwebr-help-source" data-exercise="${exercise}" data-kind="${kind}" data-number="${number}"><summary>x</summary><p>${text}</p></details>`

describe('exercises', () => {
  let ctx
  let cell

  const load = (bodyHtml) => {
    ctx = loadBrowserScript(['qwebr-exercises.js'], bodyHtml)
    const { document } = ctx
    const element = document.createElement('div')
    element.innerHTML = '<div class="qwebr-editor-toolbar-right-buttons"><button id="envir"></button><button id="reset" class="qwebr-button-reset"></button></div><div class="qwebr-editor"></div><div class="qwebr-output"></div>'
    cell = { element, editorArea: element.querySelector('.qwebr-editor') }
    ctx.qwebrAddHelp(element, 3, 'ex01')
  }

  const button = (kind) => cell.element.querySelector(`.qwebr-button-${kind}`)
  const step = (name) => cell.element.querySelector(`.qwebr-help button[aria-label="${name} hint"]`)
  // Each open part of the help: its title, then the text it shows.
  const shown = () => [...cell.element.querySelectorAll('.qwebr-help > :not([hidden])')]
    .map((part) => [part.querySelector('.qwebr-help-title span').textContent, ...[...part.querySelectorAll('p')]
      .filter((text) => !text.closest('[hidden]')).map((text) => text.textContent)])

  beforeEach(() => load([
    help('ex01', 'solution', 'the answer'),
    help('ex01', 'hint', 'second', 2),
    help('ex01', 'hint', 'first', 1),
    help('ex02', 'hint', 'of another exercise'),
  ].join('')))

  it('takes what belongs to the exercise out of the page', () => {
    expect([...ctx.document.querySelectorAll('.qwebr-help-source')].map((source) => source.dataset.exercise)).toEqual(['ex02'])
    expect(shown()).toEqual([])
  })

  it('puts the buttons before Reset and the help under the code', () => {
    const toolbar = cell.element.querySelector('.qwebr-editor-toolbar-right-buttons')
    expect([...toolbar.children].map((each) => each.textContent.trim() || each.id)).toEqual(['envir', 'Hint', 'Solution', 'reset'])
    expect(cell.editorArea.nextElementSibling.className).toBe('qwebr-help')
  })

  // In revealjs every <section> is a slide.
  it('adds no sections', () => {
    expect(cell.element.querySelector('section')).toBe(null)
  })

  it('shows and hides the hints with one button', () => {
    const hint = button('hint')
    const press = () => { hint.click(); return [hint.textContent.trim(), hint.getAttribute('aria-expanded')] }
    expect(hint.getAttribute('aria-expanded')).toBe('false')
    expect(press()).toEqual(['Hide hint', 'true'])
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
    expect(press(), 'without having seen the next one').toEqual(['Hint', 'false'])
    expect(shown()).toEqual([])
  })

  it('goes from hint to hint and back, one at a time', () => {
    button('hint').click()
    const ends = () => ['Previous', 'Next'].map((name) => step(name).getAttribute('aria-disabled'))
    expect(ends()).toEqual(['true', 'false'])
    step('Next').click()
    expect(shown()).toEqual([['Hint 2 of 2', 'second']])
    expect(cell.element.querySelector('[role="group"]').getAttribute('aria-label')).toBe('Hint 2 of 2')
    expect(ends()).toEqual(['false', 'true'])
    step('Next').click()
    expect(shown(), 'there is no third').toEqual([['Hint 2 of 2', 'second']])
    button('hint').click()
    button('hint').click()
    expect(shown(), 'opens where the reader left off').toEqual([['Hint 2 of 2', 'second']])
    step('Previous').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
  })

  it('shows the solution apart from the hints', () => {
    button('solution').click()
    expect(shown()).toEqual([['Solution', 'the answer']])
    expect(button('solution').textContent.trim()).toBe('Hide solution')
    button('hint').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first'], ['Solution', 'the answer']])
    button('solution').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
    expect(button('solution').textContent.trim()).toBe('Solution')
  })

  it('does not number a hint that is alone', () => {
    load(help('ex01', 'hint', 'only'))
    expect(button('solution')).toBe(null)
    button('hint').click()
    expect(shown()).toEqual([['Hint', 'only']])
    expect(step('Next'), 'and has nowhere to go').toBe(null)
  })

  it('leaves an exercise without help as it is', () => {
    load(help('ex02', 'hint', 'of another exercise'))
    expect(cell.element.querySelector('.qwebr-help')).toBe(null)
    expect(cell.element.querySelectorAll('button')).toHaveLength(2)
  })
})
