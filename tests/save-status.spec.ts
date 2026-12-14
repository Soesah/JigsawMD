import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('displays only host-supplied save status per instance and localizes it', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md').first()
  const status = host.locator('.save-status')
  await expect(status).toBeHidden()
  await host.evaluate((element) => { (element as JigsawMdElement).saveStatus = 'saving' })
  await expect(status).toHaveText('Saving…')
  await expect(status).toHaveAttribute('role', 'status')
  await host.evaluate((element) => { (element as JigsawMdElement).saveStatus = 'saved' })
  await expect(status).toHaveText('Saved')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(status).toHaveText('Opgeslagen')
  await host.evaluate((element) => { (element as JigsawMdElement).saveStatus = 'error' })
  await expect(status).toHaveText('Opslaan mislukt')
  const rejected = await host.evaluate((element) => {
    try { Reflect.set(element, 'saveStatus', 'unknown'); return false } catch { return true }
  })
  expect(rejected).toBe(true)
  await expect(status).toHaveText('Opslaan mislukt')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  await expect(page.locator('jigsaw-md').nth(1).locator('.save-status')).toBeHidden()
  await host.evaluate((element) => { (element as JigsawMdElement).saveStatus = null })
  await expect(status).toBeHidden()
})
