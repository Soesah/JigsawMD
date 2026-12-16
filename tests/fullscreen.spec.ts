import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('fills the viewport and restores layout, scrolling, and editing history', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const shell = host.locator('.shell')
  await page.evaluate(() => {
    const main = document.querySelector('main')!
    main.style.cssText = 'height: 450px; overflow: auto; transform: translateZ(0)'
    const before = document.createElement('div')
    before.style.height = '600px'
    const after = document.createElement('div')
    after.id = 'after-editor'
    after.style.height = '800px'
    main.prepend(before)
    main.append(after)
    main.scrollTop = 500
  })
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Hello' })
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' world')
  const enter = host.getByRole('button', { name: 'Enter fullscreen' })
  await enter.focus()
  await expect(enter).toBeFocused()
  await expect(enter).toHaveAttribute('aria-pressed', 'false')
  await expect(enter.locator('path')).toHaveAttribute('d', 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5')
  const layout = await page.evaluate(() => ({
    after: (document.querySelector('#after-editor') as HTMLElement).offsetTop,
  }))
  await enter.evaluate((element) => {
    element.addEventListener('click', () => {
      Object.assign(window, { viewportEntryScroll: document.querySelector('main')!.scrollTop })
    }, { capture: true, once: true })
  })
  await page.keyboard.press('Enter')
  await expect(shell).toHaveAttribute('popover', 'manual')
  const exit = host.getByRole('button', { name: 'Exit fullscreen' })
  await expect(exit).toHaveAttribute('aria-pressed', 'true')
  await expect(exit.locator('path')).toHaveAttribute('d', 'M4 9h5V4m6 0v5h5m0 6h-5v5M9 20v-5H4')
  expect(await shell.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return [rect.left, rect.top, rect.width, rect.height, innerWidth, innerHeight]
  })).toEqual([0, 0, page.viewportSize()!.width, page.viewportSize()!.height, page.viewportSize()!.width, page.viewportSize()!.height])
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull()
  expect(await page.evaluate(() => (document.querySelector('#after-editor') as HTMLElement).offsetTop)).toBe(layout.after)
  await page.locator('main').evaluate((element) => { element.scrollTop = 0 })
  await host.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.keyboard.press('Escape')
  await expect(shell).toHaveAttribute('popover', 'manual')
  await page.keyboard.press('Escape')
  await expect(shell).not.toHaveAttribute('popover', 'manual')
  expect(await page.locator('main').evaluate((element) => element.scrollTop))
    .toBe(await page.evaluate(() => (window as unknown as { viewportEntryScroll: number }).viewportEntryScroll))
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('Hello world')
  await host.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).not.toBe('Hello world')
  await host.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('Hello world')
})

test('localizes the action, keeps dialogs and source editing usable, and exits when hidden', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const shell = host.locator('.shell')
  await host.getByRole('button', { name: 'Enter fullscreen' }).click()
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(host.getByRole('button', { name: 'Volledig scherm sluiten' })).toBeVisible()
  await host.getByRole('button', { name: 'JigsawMD-menu' }).click()
  await host.getByRole('menuitem', { name: 'Instellingen' }).click()
  await expect(host.getByRole('dialog', { name: 'Instellingen' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shell).toHaveAttribute('popover', 'manual')
  await host.getByRole('button', { name: 'JigsawMD-menu' }).click()
  await host.getByRole('menuitemcheckbox', { name: 'Markdown-bron' }).click()
  const source = host.getByRole('textbox', { name: 'Markdown-bron' })
  await source.fill('# Source')
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('# Source')
  await host.getByRole('button', { name: 'Volledig scherm sluiten' }).click()
  await expect(source).toBeFocused()
  await host.getByRole('button', { name: 'Volledig scherm openen' }).click()
  await expect(source).toBeFocused()
  await shell.evaluate((element) => (element as HTMLElement).hidePopover())
  await expect(shell).not.toHaveAttribute('popover', 'manual')
  await expect(host.getByRole('button', { name: 'Volledig scherm openen' })).toBeVisible()
})

test('preserves a selected range across viewport changes without affecting another editor', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  const first = page.locator('jigsaw-md').first()
  const second = page.locator('jigsaw-md').last()
  await first.evaluate((element) => { (element as JigsawMdElement).value = 'Selected text' })
  const editor = first.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await first.getByRole('button', { name: 'Enter fullscreen' }).click()
  await expect(second.locator('.shell')).not.toHaveAttribute('popover', 'manual')
  await expect(editor).toBeFocused()
  await first.getByRole('button', { name: 'Exit fullscreen' }).click()
  await expect(editor).toBeFocused()
  await first.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await first.evaluate((element) => (element as JigsawMdElement).value)).toBe('**Selected text**')
  expect(await second.evaluate((element) => (element as JigsawMdElement).value)).toBe('')
})

test('keeps the fullscreen button beside Save in narrow LTR and RTL layouts', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const button = host.getByRole('button', { name: 'Enter fullscreen' })
  for (const locale of ['en', 'ar']) {
    if (locale === 'ar') await host.evaluate((element) => {
      const editor = element as JigsawMdElement
      editor.translations = { ar: { direction: 'rtl', messages: {} } }
      editor.locale = 'ar'
    })
    const bounds = await button.evaluate((element) => {
      const button = element.getBoundingClientRect()
      const toolbar = element.closest('.toolbar')!.getBoundingClientRect()
      const save = element.parentElement!.querySelector('.submit')!.getBoundingClientRect()
      return { buttonLeft: button.left, buttonRight: button.right, toolbarLeft: toolbar.left, toolbarRight: toolbar.right, saveLeft: save.left, saveRight: save.right }
    })
    expect(bounds.buttonLeft).toBeGreaterThanOrEqual(0)
    expect(bounds.buttonRight).toBeLessThanOrEqual(360)
    if (locale === 'en') {
      expect(bounds.toolbarRight - bounds.buttonRight).toBeLessThan(12)
      expect(bounds.buttonLeft).toBeGreaterThanOrEqual(bounds.saveRight)
    } else {
      expect(bounds.buttonLeft - bounds.toolbarLeft).toBeLessThan(12)
      expect(bounds.buttonRight).toBeLessThanOrEqual(bounds.saveLeft)
    }
  }
})

test('does not restore a different editor selection', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  const editors = page.locator('jigsaw-md')
  await editors.first().getByRole('textbox', { name: 'Markdown editor' }).click()
  await editors.last().getByRole('button', { name: 'Enter fullscreen' }).click()
  await expect(editors.last().getByRole('button', { name: 'Exit fullscreen' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(editors.last().locator('.shell')).not.toHaveAttribute('popover', 'manual')
})

test('reports unavailable or failed viewport mode and cleans up on disconnect', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const shell = host.locator('.shell')
  await shell.evaluate((element) => {
    Object.defineProperty(element, 'showPopover', { configurable: true, value: () => { throw new Error('Denied') } })
  })
  await host.getByRole('button', { name: 'Enter fullscreen' }).click()
  await expect(host.locator('.status')).toHaveText('Could not enter fullscreen. Denied')
  await expect(shell).not.toHaveAttribute('popover', 'manual')
  await shell.evaluate((element) => {
    Object.defineProperty(element, 'showPopover', { configurable: true, value: undefined })
  })
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  const unavailable = host.getByRole('button', { name: 'Volledig scherm openen' })
  await expect(unavailable).toBeDisabled()
  await expect(unavailable).toHaveAttribute('aria-description', 'Volledig scherm is niet beschikbaar in deze browser of ingebedde omgeving.')
  await shell.evaluate((element) => { delete (element as { showPopover?: unknown }).showPopover })
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await host.getByRole('button', { name: 'Enter fullscreen' }).click()
  await expect(shell).toHaveAttribute('popover', 'manual')
  await host.evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(shell).not.toHaveAttribute('popover', 'manual')
  await expect(host.getByRole('button', { name: 'Enter fullscreen' })).toBeVisible()
})
