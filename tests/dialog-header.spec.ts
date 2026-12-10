import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('all dialogs have named semantic titles and themed header dividers', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const theme of ['light', 'dark'] as const) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).theme = value }, theme)
    for (const name of ['Edit link', 'Edit image', 'Settings', 'Markdown help', 'Document info', 'About JigsawMD']) {
      await editor.focus()
      const trigger = name === 'Edit link' ? 'Edit link' : name === 'Edit image' ? 'Insert image' : 'JigsawMD menu'
      await page.getByRole('button', { name: trigger, exact: true }).click()
      if (trigger === 'JigsawMD menu') {
        await page.getByRole('menuitem', { name: name === 'About JigsawMD' ? 'About' : name, exact: true }).click()
      }
      const dialog = page.getByRole('dialog', { name, exact: true })
      const heading = dialog.getByRole('heading', { name, level: 3, exact: true })
      await expect(heading).toBeVisible()
      const id = await heading.getAttribute('id')
      await expect(dialog).toHaveAttribute('aria-labelledby', id!)
      if (name === 'About JigsawMD') {
        await expect(dialog.locator('.dialog-header')).toHaveCount(0)
        await dialog.getByRole('button', { name: 'Close dialog' }).click()
        await expect(dialog).toBeHidden()
        await expect(page.getByRole('button', { name: trigger })).toBeFocused()
        continue
      }
      const header = dialog.locator('.dialog-header')
      await expect(header).toHaveCSS('border-bottom-width', '1px')
      await expect(header).toHaveCSS('border-bottom-color', theme === 'light' ? 'rgb(213, 220, 227)' : 'rgb(72, 79, 88)')
      await expect(heading).toHaveCSS('margin-top', '0px')
      await expect(heading).toHaveCSS('margin-bottom', '0px')
      const layout = await header.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        const heading = element.querySelector('h3')!
        const title = heading.getBoundingClientRect()
        const close = element.querySelector('button')!.getBoundingClientRect()
        return {
          titleLeft: title.left, titleRight: title.right, closeLeft: close.left, closeRight: close.right,
          left: bounds.left, right: bounds.right, titleCenter: (title.top + title.bottom) / 2,
          closeCenter: (close.top + close.bottom) / 2,
          fontRatio: parseFloat(getComputedStyle(heading).fontSize) / parseFloat(getComputedStyle(element).fontSize),
        }
      })
      expect(layout.fontRatio).toBeCloseTo(1.17, 2)
      expect(layout.titleCenter).toBeCloseTo(layout.closeCenter, 0)
      expect(layout.titleLeft).toBeGreaterThanOrEqual(layout.left)
      expect(layout.titleRight).toBeLessThanOrEqual(layout.closeLeft)
      expect(layout.closeRight).toBeLessThanOrEqual(layout.right)
      await dialog.getByRole('button', { name: 'Close dialog' }).click()
      await expect(dialog).toBeHidden()
      if (trigger === 'JigsawMD menu') await expect(page.getByRole('button', { name: trigger })).toBeFocused()
      else await expect(editor).toBeFocused()
    }
  }
})
