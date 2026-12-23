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

  describe('checking the answer', () => {
    let runs
    const $ = (selector) => ctx.document.querySelector(selector)
    const verdict = () => $('.qwebr-verdict')

    const loadCheck = (data) => {
      ctx = loadBrowserScript(['qwebr-cell-elements.js', 'qwebr-exercises.js'], '<div id="cell"><button class="qwebr-button-run"></button><span></span><div class="qwebr-output-graph-area"></div></div>')
      runs = []
      ctx.qwebrExecuteCode = (...args) => runs.push(args)
      ctx.qwebrEditorInstances = []
      ctx.qwebrAddCheck($('#cell'), { id: 3, code: 'total', options: { label: 'ex01' }, ...data })
    }
    const say = (result) => { ctx.qwebrShowVerdict(3, result); return [verdict().hidden, verdict().dataset.verdict, verdict().textContent] }

    it('has a button next to Run that runs what is in the editor against the solution', () => {
      loadCheck({ solution: '6' })
      const check = $('.qwebr-button-run + .qwebr-button-check')
      expect([check.textContent, check.disabled]).toEqual(['Check', true])
      check.disabled = false
      check.click()
      ctx.qwebrEditorInstances[3] = { getValue: () => 'edited' }
      check.click()
      expect(runs).toEqual(['total', 'edited'].map((code) => [code, 3, { label: 'ex01' }, { check: true }]))
    })

    it('says how it went under the output', () => {
      loadCheck({ solution: '6' })
      expect($('.qwebr-output-graph-area').nextElementSibling).toBe(verdict())
      expect(verdict().hidden).toBe(true)
      expect(say({ correct: true, message: '' })).toEqual([false, 'correct', 'Correct!'])
      expect(say({ correct: false, message: "Your code doesn't define `a<b>`." })).toEqual([false, 'wrong', "Not yet. Your code doesn't define a<b>."])
      expect(verdict().querySelector('code').textContent, 'code looks like code').toBe('a<b>')
      expect(say({ correct: null, message: 'No idea.' })).toEqual([false, 'unknown', 'No idea.'])
      expect(say(null)[0]).toBe(true)
    })

    it('has the words of the author for a common mistake', () => {
      loadCheck({ solution: '6', mistakes: [{ code: '1', message: 'One.' }, { code: '2', message: 'Use <strong>both</strong> <code>a&lt;b&gt;</code>.' }] })
      expect(say({ correct: false, message: '', mistake: 1 })).toEqual([false, 'wrong', 'Not yet. Use both a<b>.'])
      expect(verdict().querySelector('p > strong + strong').textContent).toBe('both')
    })

    it('tells the author, not the reader, when the solution fails', () => {
      loadCheck({ solution: 'stop("oops")' })
      const warnings = []
      ctx.window.console.warn = (...args) => warnings.push(args.join(' '))
      expect(say({ correct: null, message: 'No idea.', detail: 'oops' })[2]).toBe('No idea.')
      expect(warnings).toEqual([expect.stringMatching(/ex01[^]*oops/)])
    })

    it('is there for a check of the author too, but not without either', () => {
      loadCheck({ checks: 'result == 6' })
      expect($('.qwebr-button-check')).not.toBe(null)
      loadCheck({})
      expect([$('.qwebr-button-check'), verdict()]).toEqual([null, null])
      ctx.qwebrShowVerdict(3, null)
    })
  })
})
