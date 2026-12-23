import { test, expect } from '@playwright/test'
import path from 'node:path'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

test.beforeAll(() => {
  renderFixture('stop')
})

/** Open the page on a host of its own, and wait for R. */
async function open(page, isolated) {
  const { server, port } = await startServer(path.resolve('tests/_fixtures'), { isolated })
  page.on('close', () => server.close())
  await page.goto(`http://127.0.0.1:${port}/stop.html`)
  await expect(page.locator('.qwebr-button-run').first()).toBeEnabled()
}

const status = (page, id) => page.locator(`#qwebr-cell-status-${id}`)
const output = (page, id) => page.locator(`#qwebr-output-code-area-${id}`)

async function runCell(page, id) {
  await page.locator(`#qwebr-button-run-${id}`).click()
  await expect(status(page, id)).toHaveText(/^Done/)
}

test('on an isolated page, Stop keeps the variables, and what the cell showed so far', async ({ page }) => {
  await open(page, true)
  await runCell(page, 2)
  await page.locator('#qwebr-button-run-3').click()
  await page.waitForTimeout(1500)
  await page.locator('#qwebr-button-stop-3').click()
  await expect(status(page, 3)).toHaveText('Stopped', { timeout: 3000 })
  const graphs = page.locator('#qwebr-output-graph-area-3')
  await expect(graphs.locator('canvas')).toHaveCount(1)
  // The code draws first, so its text is below the plot.
  await expect(graphs).toHaveText(/1 seconds[\s\S]*Execution interrupted\./)
  await runCell(page, 4)
  await expect(output(page, 4)).toHaveText('[1] 1 1')
})

test('R waits for an answer where Stop can interrupt it', async ({ page }) => {
  await open(page, true)
  const box = page.getByRole('textbox', { name: 'What is your name?' })
  await page.locator('#qwebr-button-run-5').click()
  await expect(box).toBeFocused()
  await box.fill('Ada')
  await box.press('Enter')
  await expect(output(page, 5)).toHaveText('What is your name? Ada\nHi, Ada')

  await page.locator('#qwebr-button-run-5').click()
  await expect(box).toBeFocused()
  await page.locator('#qwebr-button-stop-5').click()
  await expect(status(page, 5)).toHaveText('Stopped')
  await runCell(page, 2)
})

// Without a service worker, a page on such a host stays as it is.
test('on any other page, Stop restarts R and runs the setup cells again', async ({ browser }) => {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await open(page, false)
  await runCell(page, 2)
  await page.locator('#qwebr-button-run-3').click()
  await page.locator('#qwebr-button-stop-3').click()
  await expect(output(page, 3)).toHaveText(/^Stopped\. R was restarted/)
  await runCell(page, 4)
  await expect(output(page, 4)).toHaveText('[1] 0 1')
  await runCell(page, 5)
  await expect(output(page, 5)).toContainText("Questions can't be answered here")
})

test('Stop all ends the running cell, and nothing after it runs', async ({ page }) => {
  await open(page, true)
  await page.getByRole('button', { name: 'Run all cells' }).click()
  await expect(status(page, 2)).toHaveText(/^Done/)
  await page.getByRole('button', { name: 'Stop all cells' }).click()
  await expect(status(page, 3)).toHaveText('Stopped', { timeout: 3000 })
  await expect(status(page, 4)).toHaveText('Not run')
  await expect(page.getByRole('button', { name: 'Run all cells' })).toBeEnabled()

  await page.getByRole('button', { name: 'Restart' }).click()
  await expect(page.locator('.qwebr-panel-status')).toHaveText('Restarting R…')
  await expect(page.locator('.qwebr-button-run').first()).toBeEnabled()
  await runCell(page, 4)
  await expect(output(page, 4)).toHaveText('[1] 0 1')
})
