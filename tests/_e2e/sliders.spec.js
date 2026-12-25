import { test, expect } from '@playwright/test'
import path from 'node:path'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

// Cells in sliders.qmd
const DOTS = 1
const SLOW = 2
const LOCKED = 3

let server
let baseURL

test.beforeAll(async () => {
  renderFixture('sliders')
  renderFixture('sliders-slides', 'revealjs')
  const started = await startServer(path.resolve('tests/_fixtures'))
  server = started.server
  baseURL = `http://127.0.0.1:${started.port}`
})

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

const slider = (page, id, name) => page.locator(`#qwebr-interactive-area-${id}`).getByRole('slider', { name })
const output = (page, id) => page.locator(`#qwebr-output-code-area-${id}`)
const code = (page, id) => page.evaluate((cell) => qwebrCodeOf(qwebrCellDetails.find((each) => each.id === cell)), id)
const open = async (page, name = 'sliders.html') => {
  await page.goto(`${baseURL}/${name}`)
  await expect(page.locator(`#qwebr-editor-${DOTS} .monaco-editor`)).toBeVisible()
}

test('dragging changes the number and runs the cell, over and over', async ({ page }) => {
  await open(page)
  const input = slider(page, DOTS, 'n')
  const box = await input.boundingBox()
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  const n = Number(await input.inputValue())
  expect(n).toBeGreaterThan(15)
  expect(await code(page, DOTS)).toBe(`n <- ${n}\ngap = 0.5\ncat(strrep(".", n), gap)`)
  await expect(output(page, DOTS)).toHaveText(`${'.'.repeat(n)} 0.5`)
  await expect(page.locator(`#qwebr-interactive-area-${DOTS} .qwebr-run-number`)).toHaveText('Run [1]')
  expect(await page.evaluate(() => qwebrRCommandHistory.length)).toBe(1)

  // The keyboard works as well, and the slider keeps the focus.
  await slider(page, DOTS, 'gap').press('ArrowRight')
  await expect(output(page, DOTS)).toHaveText(`${'.'.repeat(n)} 0.75`)
  await expect(slider(page, DOTS, 'gap')).toBeFocused()
})

test('typing moves the slider, and Undo takes back a drag at once', async ({ page }) => {
  await open(page)
  const line = page.locator(`#qwebr-editor-${DOTS} .monaco-editor .view-line`).first()
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.type('0')
  await expect(slider(page, DOTS, 'n')).toHaveValue('20')
  expect(await code(page, DOTS)).toContain('n <- 30\n')
  await slider(page, DOTS, 'n').evaluate((input) => {
    for (const value of ['9', '8', '7']) {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(await code(page, DOTS)).toContain('n <- 7\n')
  await line.click()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await code(page, DOTS)).toContain('n <- 30\n')
  await expect(slider(page, DOTS, 'n')).toHaveValue('20')
})

test('a slow cell ends with the last value', async ({ page }) => {
  await open(page)
  for (let i = 0; i < 5; i++) await slider(page, SLOW, 'n').press('ArrowRight')
  await expect(output(page, SLOW)).toHaveText('slept with 6')
  expect(await code(page, SLOW)).toContain('n <- 6L\n')
  await expect(page.locator(`#qwebr-cell-status-${SLOW}`)).toHaveText(/^Done/)
})

test('sliders move code that readers can only look at', async ({ page }) => {
  await open(page)
  await slider(page, LOCKED, 'n').press('End')
  await expect(output(page, LOCKED)).toHaveText('[1] 99')
})

test('arrow keys move the slider and not the deck', async ({ page }) => {
  await open(page, 'sliders-slides.html#/one')
  await slider(page, DOTS, 'n').press('ArrowRight')
  await expect(output(page, DOTS)).toHaveText('....')
  expect(await page.evaluate(() => Reveal.getIndices().h)).toBe(1)
})
