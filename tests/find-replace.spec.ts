import { expect, test, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function openFind(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Find and replace' }).click()
}

test('opens from the toolbar by keyboard and restores focus', async ({ page }) => {
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Find and replace' })
  await expect(trigger.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Find and replace' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('finds and replaces literal text across inline formatting with undo', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Hel**lo** world. Hello world.' })
  await openFind(page)
  const dialog = page.getByRole('dialog', { name: 'Find and replace' })
  await expect(dialog.getByRole('button', { name: 'Find next' })).toHaveCSS('background-color', 'rgb(59, 119, 24)')
  await dialog.getByLabel('Find', { exact: true }).fill('Hello')
  await dialog.getByLabel('Replace with').fill('<safe>')
  await dialog.getByRole('button', { name: 'Find next' }).click()
  await expect(dialog.getByRole('status')).toHaveText('2 matches.')
  await dialog.getByRole('button', { name: 'Replace all' }).click()
  await expect(dialog.getByRole('status')).toHaveText('2 replacements.')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await expect(editor).toHaveText('<safe> world. <safe> world.')
  await expect(editor.locator('safe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(editor).toHaveText('Hello world. Hello world.')
})

test('replaces source literally and leaves empty searches unchanged', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Markdown source' }).click()
  const source = page.getByRole('textbox', { name: 'Markdown source editor' })
  await source.fill('a.a a.a')
  await openFind(page)
  const dialog = page.getByRole('dialog', { name: 'Find and replace' })
  await dialog.getByLabel('Find', { exact: true }).fill('a.a')
  await dialog.getByLabel('Replace with').fill('$&')
  await dialog.getByRole('button', { name: 'Replace all' }).click()
  await expect(dialog.getByRole('status')).toHaveText('2 replacements.')
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('$& $&')
  await dialog.getByLabel('Find', { exact: true }).fill('')
  await dialog.getByRole('button', { name: 'Replace all' }).click()
  await expect(dialog.getByRole('status')).toHaveText('0 replacements.')
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('$& $&')
})

test('does not replace across breaks, images, or intervening blocks', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'a  \nb\n\nc ![image](/image.png) d' })
  await openFind(page)
  const dialog = page.getByRole('dialog', { name: 'Find and replace' })
  await dialog.getByLabel('Replace with').fill('changed')
  for (const search of ['ab', 'c  d', 'bc']) {
    await dialog.getByLabel('Find', { exact: true }).fill(search)
    await dialog.getByRole('button', { name: 'Replace all' }).click()
    await expect(dialog.getByRole('status')).toHaveText('0 replacements.')
  }
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')).toHaveCount(1)
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toContain('![image](/image.png)')
})
