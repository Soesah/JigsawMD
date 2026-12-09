import { expect, test, type Locator } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function contrast(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const luminance = (color: string) => {
      const channels = color.match(/\d+/g)!.slice(0, 3).map((part) => {
        const value = Number(part) / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    }
    const style = getComputedStyle(element)
    let background = style.backgroundColor
    let parent = element.parentElement
    while (background === 'rgba(0, 0, 0, 0)' && parent) {
      background = getComputedStyle(parent).backgroundColor
      parent = parent.parentElement
    }
    const text = luminance(style.color)
    const surface = luminance(background)
    return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05)
  })
}

test('removal actions have distinct accessible danger states in both themes', async ({ page, browserName }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const table = page.getByRole('button', { name: 'Table', exact: true })
  for (const theme of ['light', 'dark'] as const) {
    await host.evaluate((element, value) => {
      const instance = element as JigsawMdElement
      instance.theme = value
      instance.value = 'Plain'
    }, theme)
    const muted = theme === 'light' ? 'rgb(87, 96, 106)' : 'rgb(177, 186, 196)'
    const danger = theme === 'light' ? 'rgb(180, 35, 24)' : 'rgb(255, 171, 168)'
    const hover = theme === 'light' ? 'rgb(255, 235, 233)' : 'rgb(61, 28, 28)'
    await editor.click()
    await page.getByRole('button', { name: 'Edit link' }).click()
    const remove = page.getByRole('button', { name: 'Remove link' })
    await expect(remove).toBeDisabled()
    await expect(remove).toHaveCSS('color', muted)
    await expect(remove).toHaveCSS('opacity', '1')
    expect(await contrast(remove)).toBeGreaterThanOrEqual(4.5)
    await expect(page.getByRole('button', { name: 'Close dialog' })).not.toHaveCSS('color', danger)
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await host.evaluate((element) => { (element as JigsawMdElement).value = '[Existing](/link)' })
    await editor.locator('a').click()
    await page.getByRole('button', { name: 'Edit link' }).click()
    await expect(remove).toBeEnabled()
    await expect(remove).toHaveCSS('color', danger)
    expect(await contrast(remove)).toBeGreaterThanOrEqual(4.5)
    await remove.hover()
    await expect(remove).toHaveCSS('background-color', hover)
    expect(await contrast(remove)).toBeGreaterThanOrEqual(4.5)
    await page.locator('#link-url').focus()
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    await page.keyboard.press(tab)
    await page.keyboard.press(tab)
    await expect(remove).toBeFocused()
    await expect(remove).toHaveCSS('outline-style', 'solid')
    await remove.click()
    expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('Existing')

    await editor.click()
    await table.click()
    for (const name of ['Delete table row', 'Delete table column', 'Delete table']) {
      const item = page.getByRole('menuitem', { name, exact: true })
      await expect(item).toBeDisabled()
      await expect(item).toHaveCSS('color', muted)
      await expect(item).toHaveCSS('opacity', '1')
      expect(await contrast(item)).toBeGreaterThanOrEqual(4.5)
    }
    await page.getByRole('menuitem', { name: 'Insert table', exact: true }).click()
    await editor.locator('tbody td').first().click()
    await table.click()
    await expect(page.getByRole('menuitem', { name: 'Add table row' })).not.toHaveCSS('color', danger)
    for (const name of ['Delete table row', 'Delete table column', 'Delete table']) {
      const item = page.getByRole('menuitem', { name, exact: true })
      await expect(item).toBeEnabled()
      await expect(item).toHaveCSS('color', danger)
      expect(await contrast(item)).toBeGreaterThanOrEqual(4.5)
      await item.hover()
      await expect(item).toHaveCSS('background-color', hover)
      expect(await contrast(item)).toBeGreaterThanOrEqual(4.5)
    }
    await page.keyboard.press('End')
    await expect(page.getByRole('menuitem', { name: 'Delete table', exact: true })).toBeFocused()
    await expect(page.getByRole('menuitem', { name: 'Delete table', exact: true })).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('menuitem', { name: 'Delete table column' })).toBeFocused()
    await expect(page.getByRole('menuitem', { name: 'Delete table column' })).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('menuitem', { name: 'Delete table row' })).toBeFocused()
    await expect(page.getByRole('menuitem', { name: 'Delete table row' })).toHaveCSS('outline-style', 'solid')
    await page.getByRole('menuitem', { name: 'Delete table row', exact: true }).click()
    await expect(editor.locator('table tr')).toHaveCount(2)
    await table.click()
    await page.getByRole('menuitem', { name: 'Delete table column', exact: true }).click()
    await expect(editor.locator('table tr').first().locator('th')).toHaveCount(2)
    await table.click()
    await page.getByRole('menuitem', { name: 'Delete table', exact: true }).click()
    await expect(editor.locator('table')).toHaveCount(0)
  }
})
