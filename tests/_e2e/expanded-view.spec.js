import { test, expect } from '@playwright/test'
import path from 'node:path'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

let server
let url

test.beforeAll(async () => {
  renderFixture('expanded-view')
  const started = await startServer(path.resolve('tests/_fixtures'))
  server = started.server
  url = `http://127.0.0.1:${started.port}/expanded-view.html`
})

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

test('a cell fills the window, with its output next to the code', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.goto(url)
  const cell = (id) => page.locator(`#qwebr-interactive-area-${id}`)
  const run = async (id) => {
    await page.locator(`#qwebr-button-run-${id}`).click()
    await expect(page.locator(`#qwebr-cell-status-${id}`)).toHaveText(/^Done/, { timeout: 60000 })
  }
  await cell(1).getByRole('button', { name: 'Expand' }).click()
  await expect(page.getByRole('dialog', { name: 'Look at the data' })).toBeVisible()
  expect(await cell(1).boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 760 })
  await run(1)
  await expect(cell(1).locator('.qwebr-view-variables')).toContainText('speeds')

  await page.getByRole('button', { name: 'Next cell' }).click()
  await expect(page.getByRole('dialog', { name: 'Plot it' })).toBeVisible()
  await run(2)
  const code = await cell(2).locator('.qwebr-editor').boundingBox()
  const plot = await cell(2).locator('canvas[role=img]').boundingBox()
  expect(plot.x).toBeGreaterThanOrEqual(code.x + code.width)
  expect(plot.height, 'as large as there is room for').toBeGreaterThan(500)
  expect(plot.y + plot.height).toBeLessThanOrEqual(760)

  // The list leads to the cells, and tells which ran and which changed since.
  const items = page.locator('.qwebr-view-cell')
  await cell(2).locator('.view-lines').click()
  await page.keyboard.type(' ')
  await expect(items.nth(1)).toContainText('edited')
  await expect(items.nth(0)).not.toHaveAttribute('data-edited')
  await items.nth(0).click()
  await expect(page.getByRole('dialog', { name: 'Look at the data' })).toBeVisible()
  await expect(items.nth(0)).toBeFocused()
  await items.nth(1).click()

  // The menu next to Run runs this cell and those above. Esc closes only the menu.
  const others = page.getByRole('button', { name: 'Run other cells' })
  await others.click()
  await expect(page.getByRole('menuitem', { name: 'Run above, 2 cells' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Plot it' })).toBeVisible()
  await others.click()
  await page.getByRole('menuitem', { name: 'Run above, 2 cells' }).click()
  await expect(items.nth(1)).not.toHaveAttribute('data-edited')
  await expect(items.locator('[role=img][data-phase=done]')).toHaveCount(2, { timeout: 60000 })

  // The first Esc leaves the editor, where keys belong to the code.
  await cell(2).locator('.view-lines').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#qwebr-button-run-2')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cell(2).getByRole('button', { name: 'Expand' })).toBeFocused()

  await cell(2).locator('canvas[role=img]').hover()
  await cell(2).getByRole('button', { name: 'Enlarge' }).click()
  await expect(cell(2).locator('.qwebr-editor')).toBeHidden()
  expect((await cell(2).locator('canvas[role=img]').boundingBox()).width).toBeGreaterThan(1100)
  await page.getByRole('button', { name: 'Back to the page' }).click()
  await expect(cell(2).locator('.qwebr-editor')).toBeVisible()
})

test('on a phone, the code stays in view while R loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.route(/\.wasm/, () => {}) // R never arrives
  await page.goto(url)
  const cell = page.locator('#qwebr-interactive-area-1')
  await expect(cell).toHaveAttribute('data-starting')
  await cell.getByRole('button', { name: 'Expand' }).click()
  const bar = await cell.locator('.qwebr-view-bar').boundingBox()
  const buttons = await cell.locator('.qwebr-editor-toolbar').boundingBox()
  const code = await cell.locator('.qwebr-editor').boundingBox()
  expect(buttons.y).toBeCloseTo(bar.y + bar.height, 0)
  expect(code.y).toBeGreaterThanOrEqual(buttons.y + buttons.height)
})
