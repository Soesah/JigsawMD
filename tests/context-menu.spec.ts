import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('right-click targets the clicked table cell and reuses table restrictions and undo', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '| A | B |\n| --- | --- |\n| first | one |\n| second | two |'
    editor.settings = { disabledFeatures: ['table'] }
  })
  const editor = host.locator('[contenteditable="true"]')
  await editor.locator('th').first().click()
  await editor.getByRole('cell', { name: 'second' }).click({ button: 'right' })
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await expect(menu.getByRole('menuitem', { name: 'Add table row', exact: true })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Delete table row', exact: true })).toBeEnabled()
  await menu.getByRole('menuitem', { name: 'Delete table row', exact: true }).click()
  await expect(editor.getByRole('cell', { name: 'second' })).toHaveCount(0)
  await expect(editor.getByRole('cell', { name: 'first' })).toBeVisible()
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(editor.getByRole('cell', { name: 'second' })).toBeVisible()
  await editor.locator('th').first().click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Insert row before' })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Delete table row' })).toBeDisabled()
})

test('keyboard menu preserves link selection and opens the existing editor even when insertion is disabled', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '[linked text](https://example.com)'
    editor.settings = { disabledFeatures: ['link'] }
    const surface = editor.querySelector<HTMLElement>('[contenteditable]')!
    const text = surface.querySelector('a')!.firstChild!
    surface.focus()
    const selection = document.getSelection()!
    selection.setBaseAndExtent(text, 0, text, 6)
  })
  await page.keyboard.press('Shift+F10')
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await expect(menu.getByRole('menuitem', { name: 'Edit link' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(host.getByRole('textbox', { name: 'Markdown editor' })).toBeFocused()
  expect(await page.evaluate(() => document.getSelection()!.toString())).toBe('linked')
  await page.keyboard.press('Shift+F10')
  await page.keyboard.press('Enter')
  const dialog = host.getByRole('dialog', { name: 'Edit link' })
  await expect(dialog.getByLabel('Link URL')).toHaveValue('https://example.com')
  await dialog.getByLabel('Link URL').fill('https://example.org')
  await dialog.getByRole('button', { name: 'Edit link' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toContain('https://example.org')
})

test('offers safe list removal, keeps native menu elsewhere and localizes an open menu', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    ;(element as JigsawMdElement).value = '- first\n- second\n\nParagraph'
  })
  const editor = host.locator('[contenteditable="true"]')
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await editor.getByText('second', { exact: true }).click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Remove from list' })).toBeFocused()
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  const localized = host.getByRole('menu', { name: 'Documentacties' })
  await expect(localized.getByRole('menuitem', { name: 'Uit lijst verwijderen' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.locator('p').filter({ hasText: 'second' })).toBeVisible()
  await expect(editor.locator('li').filter({ hasText: 'first' })).toBeVisible()
  await editor.getByText('Paragraph', { exact: true }).click({ button: 'right' })
  await expect(localized).toBeHidden()
})

test('menu stays isolated and usable in fullscreen and nested shadow hosts', async ({ page }) => {
  await page.addStyleTag({ content: 'button { display: none !important }' })
  await page.evaluate(() => {
    const wrapper = document.createElement('section')
    const root = wrapper.attachShadow({ mode: 'open' })
    root.innerHTML = '<jigsaw-md></jigsaw-md>'
    document.body.append(wrapper)
    root.querySelector('jigsaw-md')!.value = '| A | B |\n| --- | --- |\n| x | y |'
  })
  const host = page.locator('section').locator('jigsaw-md')
  await host.getByRole('button', { name: 'Enter fullscreen' }).click()
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  await editor.getByRole('cell', { name: 'x' }).click({ button: 'right' })
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Add table row', exact: true })).toBeVisible()
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: 'Delete table', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(host.getByRole('button', { name: 'Exit fullscreen' })).toBeVisible()
})

test('right-click edits the clicked link and unsupported list structures keep the native menu', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    ;(element as JigsawMdElement).value = '[first](https://first.example) and [second](https://second.example)\n\n- [ ] task'
  })
  const editor = host.locator('[contenteditable="true"]')
  await editor.getByRole('link', { name: 'first' }).click()
  await editor.getByRole('link', { name: 'second' }).click({ button: 'right' })
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await menu.getByRole('menuitem', { name: 'Edit link' }).click()
  const dialog = host.getByRole('dialog', { name: 'Edit link' })
  await expect(dialog.getByLabel('Link URL')).toHaveValue('https://second.example')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await editor.getByText('task').click({ button: 'right' })
  await expect(menu).toBeHidden()
})

test('keeps the menu within a clipped narrow editor and updates disabled actions live', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 600 })
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '| A | B |\n| --- | --- |\n| x | y |'
    const container = document.createElement('div')
    container.style.cssText = 'width: 210px; height: 300px; overflow: hidden'
    editor.before(container)
    container.append(editor)
  })
  const editor = host.locator('[contenteditable="true"]')
  await editor.getByRole('cell', { name: 'x' }).click({ button: 'right' })
  const menu = host.getByRole('menu', { name: 'Document actions' })
  await expect(menu).toBeVisible()
  const bounds = await menu.evaluate((element) => {
    const menuRect = element.getBoundingClientRect()
    const clip = element.getRootNode() instanceof ShadowRoot
      ? (element.getRootNode() as ShadowRoot).host.parentElement!.getBoundingClientRect() : menuRect
    return { left: menuRect.left, right: menuRect.right, top: menuRect.top, bottom: menuRect.bottom,
      clipLeft: clip.left, clipRight: clip.right, clipTop: clip.top, clipBottom: clip.bottom }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(bounds.clipLeft)
  expect(bounds.right).toBeLessThanOrEqual(bounds.clipRight)
  expect(bounds.top).toBeGreaterThanOrEqual(bounds.clipTop)
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.clipBottom)
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['table'] } })
  await expect(menu.getByRole('menuitem', { name: 'Add table row', exact: true })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Delete table row', exact: true })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: 'Delete table row', exact: true })).toBeFocused()
})
