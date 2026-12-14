import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('groups dialog labels with their fields and enlarges form checkboxes without changing tasks', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const gap = async (label: string, field: string) => {
    const labelBox = (await page.locator(label).boundingBox())!
    const fieldBox = (await page.locator(field).boundingBox())!
    return fieldBox.y - labelBox.y - labelBox.height
  }
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  const labelGap = await gap('#settings-dialog label[for="settings-language"]', '#settings-language')
  const preceding = (await page.locator('#settings-theme').boundingBox())!
  const label = (await page.locator('#settings-dialog label[for="settings-language"]').boundingBox())!
  expect(labelGap).toBeGreaterThanOrEqual(0)
  expect(labelGap).toBeLessThan(label.y - (preceding.y + preceding.height))
  const checkbox = page.getByRole('checkbox', { name: 'Show word count' })
  const firstCheckbox = page.getByRole('checkbox', { name: 'Enable spellcheck' })
  await expect(firstCheckbox).toHaveCSS('margin-left', '0px')
  const languageField = (await page.locator('#settings-language').boundingBox())!
  const firstBox = (await firstCheckbox.boundingBox())!
  expect(firstBox.y - (languageField.y + languageField.height)).toBeGreaterThanOrEqual(14)
  const checkboxSize = (await checkbox.boundingBox())!.width
  expect(checkboxSize).toBeGreaterThanOrEqual(20)
  await checkbox.focus()
  await expect(checkbox).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Space')
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toHaveCSS('background-color', 'rgb(59, 119, 24)')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  expect(await gap('#link-dialog label[for="link-url"]', '#link-url')).toBeLessThan(10)
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  expect(await gap('#image-dialog label[for="image-url"]', '#image-url')).toBeLessThan(10)
  expect((await page.getByRole('checkbox', { name: 'Keep aspect ratio' }).boundingBox())!.width).toBeGreaterThanOrEqual(20)
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await host.evaluate((element) => { (element as JigsawMdElement).value = '- [x] task' })
  expect((await host.locator('.editor input[type="checkbox"]').boundingBox())!.width).toBeLessThan(checkboxSize)
})

test('keeps form checkboxes usable in forced colors and narrow RTL dialogs', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { element.setAttribute('dir', 'rtl'); (element as JigsawMdElement).theme = 'dark' })
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  const checkbox = page.getByRole('checkbox', { name: 'Show word count' })
  await expect(checkbox).toHaveCSS('appearance', 'auto')
  await expect(checkbox).toHaveCSS('margin-left', '0px')
  const bounds = (await checkbox.boundingBox())!
  expect(bounds.width).toBeGreaterThanOrEqual(20)
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
  await checkbox.check()
  await expect(checkbox).toBeChecked()
})
