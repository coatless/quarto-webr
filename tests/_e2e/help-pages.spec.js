import { test, expect } from '@playwright/test'
import path from 'node:path'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

let server
let baseURL

test.beforeAll(async () => {
  renderFixture('help-page')
  renderFixture('slide-help', 'revealjs')
  const started = await startServer(path.resolve('tests/_fixtures'))
  server = started.server
  baseURL = `http://127.0.0.1:${started.port}`
})

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

const run = async (page, id) => {
  const cell = page.locator(`#qwebr-interactive-area-${id}`)
  await cell.locator('.qwebr-button-run').click()
  await expect(cell.locator('.qwebr-cell-status')).toHaveText(/Done/)
  return cell
}
const names = (part, role) => part.getByRole(role).allTextContents()
const height = (part) => part.evaluate((node) => node.offsetHeight)

test('help on a page folds what is long, and is one line next to other results', async ({ page }) => {
  await page.goto(`${baseURL}/help-page.html`)
  const only = await run(page, 1)
  await expect(only.locator('.qwebr-doc')).toContainText('lm is used to fit linear models')
  await expect(only.locator('.qwebr-doc pre').first()).toContainText('lm(formula, data, subset')
  await only.locator('summary', { hasText: 'Arguments' }).click()
  await expect(only.locator('dt', { hasText: 'formula' })).toBeVisible()

  const both = await run(page, 2)
  await expect(both.locator('.qwebr-output-code-area')).toContainText('[1] 5.5')
  await expect(both.locator('.qwebr-doc')).toBeHidden()
  await both.getByRole('button', { name: 'Show help' }).click()
  await expect(both.locator('.qwebr-doc')).toContainText('mean(x, ...)')

  // Files that aren't help stay text.
  const file = await run(page, 3)
  await expect(file.locator('.qwebr-output-code-pager')).toHaveText('Just a file')
})

test('output has the background of the code, whatever the color of the page', async ({ page }) => {
  await page.goto(`${baseURL}/help-page.html`)
  await page.addStyleTag({ content: 'body { background-color: rgb(200, 150, 100) !important; }' })
  const cell = page.locator('.qwebr-interactive-area').first()
  for (const theme of ['vs', 'vs-dark']) {
    await expect(cell.locator('.monaco-editor').first()).toHaveClass(new RegExp(`(^| )${theme}( |$)`))
    const [output, code] = await cell.evaluate((node) => [node, node.querySelector('.monaco-editor .margin')]
      .map((part) => getComputedStyle(part).backgroundColor.match(/[\d.]+/g).map(Number)))
    // Opaque, and at most a shade off
    expect(output, theme).toHaveLength(3)
    expect(Math.max(...output.map((value, index) => Math.abs(value - code[index]))), theme).toBeLessThan(2)
    await page.evaluate(() => document.body.classList.add('quarto-dark'))
  }
})

test.describe('on a slide', () => {
  const go = async (page, number) => {
    await page.evaluate((index) => globalThis.Reveal.slide(index), number)
    await page.waitForTimeout(900)
  }
  const where = (page) => page.evaluate(() => [globalThis.Reveal.getIndices().h, globalThis.Reveal.isOverview()])

  test('help opens in a window next to a plot, and only that closes', async ({ page }) => {
    await page.setViewportSize({ width: 1050, height: 700 })
    await page.goto(`${baseURL}/slide-help.html`)
    await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready')
    await go(page, 1)
    const cell = await run(page, 1)
    const plot = await cell.locator('.qwebr-canvas-image canvas').boundingBox()
    expect(plot.width).toBeGreaterThan(500)
    expect(plot.y + plot.height).toBeLessThanOrEqual(700)

    const button = cell.getByRole('button', { name: 'Show help' })
    await button.click()
    const window = page.getByRole('dialog', { name: 'Fitting Linear Models' })
    await expect(window.getByRole('tab', { name: 'Overview' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(window.getByRole('tab', { name: 'Arguments' })).toHaveAttribute('aria-selected', 'true')
    await expect(window.getByRole('tabpanel')).toContainText('an object of class')
    await page.keyboard.press('Escape')
    await expect(window).toHaveCount(0)
    await expect(button).toBeFocused()
    expect(await where(page)).toEqual([1, false])
  })

  test('help by itself opens in the cell, with tabs of one height', async ({ page }) => {
    await page.setViewportSize({ width: 1050, height: 700 })
    await page.goto(`${baseURL}/slide-help.html`)
    await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready')
    await go(page, 2)
    const cell = await run(page, 2)
    expect((await names(cell, 'tab')).slice(0, 3)).toEqual(['Overview', 'Arguments', 'Details'])
    const heights = []
    for (const tab of await cell.getByRole('tab').all()) {
      await tab.click()
      heights.push(await height(cell))
    }
    expect(new Set(heights).size).toBe(1)
    const line = await page.locator('.slides section.present p', { hasText: 'A line below' }).boundingBox()
    expect(line.y + line.height).toBeLessThanOrEqual(700)

    await page.keyboard.press('ArrowRight')
    await cell.getByRole('tabpanel').click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    expect(await where(page)).toEqual([2, false])
  })

  test('help fills the screen of a phone', async ({ browser }) => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })
    const page = await phone.newPage()
    await page.goto(`${baseURL}/slide-help.html`)
    await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready')
    await go(page, 2)
    const cell = await run(page, 2)
    await expect(cell.locator('.qwebr-doc')).toHaveCount(0)
    await cell.getByRole('button', { name: 'Show help' }).click()
    const window = page.getByRole('dialog')
    const box = await window.boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(390)
    expect(box.height).toBeGreaterThan(600)
    await window.getByRole('button', { name: 'Close' }).click()
    await expect(window).toHaveCount(0)
    await phone.close()
  })
})
