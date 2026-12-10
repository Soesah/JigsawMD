import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('confirmation buttons use accessible green states in both themes', async ({ page }) => {
  await page.goto('/')
  const editor = page.locator('jigsaw-md')
  await editor.evaluate((element) => { (element as JigsawMdElement).selectImage = () => '/image.png' })
  const contrast = async (selector: string) => (selector === 'Insert image' ? page.locator('#image-dialog [data-image="apply"]') : selector === 'Insert link' ? page.locator('#link-dialog [data-dialog="submit"]') : page.getByRole('button', { name: selector, exact: true })).evaluate((button) => {
    const style = getComputedStyle(button)
    const luminance = (color: string) => {
      const channels = color.match(/\d+/g)!.slice(0, 3).map((part) => {
        const value = Number(part) / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })

      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    }
    const foreground = luminance(style.color)
    const background = luminance(style.backgroundColor)
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
  })

  for (const theme of ['light', 'dark'] as const) {
    await editor.evaluate((element, value) => { (element as JigsawMdElement).theme = value }, theme)
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(save).toHaveCSS('background-color', 'rgb(59, 119, 24)')
    expect(await contrast('Save')).toBeGreaterThanOrEqual(4.5)
    await save.hover()
    await expect(save).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(save).toHaveCSS('background-color', 'rgb(48, 96, 17)')
    expect(await contrast('Save')).toBeGreaterThanOrEqual(4.5)
    await save.focus()
    await page.keyboard.press('Tab')
    await save.focus()
    await expect(save).toHaveCSS('outline-style', 'solid')
    await expect(save).toHaveCSS('color', 'rgb(255, 255, 255)')
    await page.getByRole('button', { name: 'Edit link' }).click()
    const applyLink = page.locator('#link-dialog [data-dialog="submit"]')
    await expect(applyLink).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(applyLink).toHaveCSS('background-color', 'rgb(59, 119, 24)')
    expect(await contrast('Insert link')).toBeGreaterThanOrEqual(4.5)
    await expect(page.getByRole('button', { name: 'Remove link' })).not.toHaveCSS('background-color', 'rgb(59, 119, 24)')
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'Insert image' }).click()
    const applyImage = page.locator('#image-dialog [data-image="apply"]')
    await expect(applyImage).toBeDisabled()
    await expect(applyImage).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(applyImage).toHaveCSS('background-color', 'rgb(80, 94, 73)')
    expect(await contrast('Insert image')).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button', { name: 'Choose or upload image' }).click()
    await expect(applyImage).toBeEnabled()
    await expect(applyImage).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(applyImage).toHaveCSS('background-color', 'rgb(59, 119, 24)')
    expect(await contrast('Insert image')).toBeGreaterThanOrEqual(4.5)
    await applyImage.hover()
    await expect(applyImage).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(applyImage).toHaveCSS('background-color', 'rgb(48, 96, 17)')
    expect(await contrast('Insert image')).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button', { name: 'Close dialog' }).click()
  }
})

test('input fields have readable pastel backgrounds and green focus in both themes', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  for (const theme of ['light', 'dark'] as const) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).theme = value }, theme)
    const editor = page.getByRole('textbox', { name: 'Markdown editor' })
    await editor.focus()
    await expect(editor).toHaveCSS('outline-color', 'rgb(76, 145, 31)')
    await page.getByRole('button', { name: 'Edit link' }).click()
    const input = page.getByLabel('Link URL')
    await input.focus()
    await expect(input).toHaveCSS('outline-style', 'solid')
    await expect(input).toHaveCSS('outline-color', 'rgb(76, 145, 31)')
    await expect(input).toHaveCSS('background-color', 'rgb(255, 248, 190)')
    const contrasts = await input.evaluate((element) => {
      const style = getComputedStyle(element)
      const placeholder = getComputedStyle(element, '::placeholder')
      const luminance = (color: string) => {
        const channels = color.match(/\d+/g)!.slice(0, 3).map((part) => {
          const value = Number(part) / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
      }
      const ratio = (a: string, b: string) => {
        const x = luminance(a)
        const y = luminance(b)
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      return {
        text: ratio(style.color, style.backgroundColor),
        placeholder: ratio(placeholder.color, style.backgroundColor),
        focus: ratio(style.outlineColor, style.backgroundColor),
        surrounding: ratio(style.outlineColor, getComputedStyle(element.closest('dialog')!).backgroundColor),
      }
    })
    expect(contrasts.text).toBeGreaterThanOrEqual(4.5)
    expect(contrasts.placeholder).toBeGreaterThanOrEqual(4.5)
    expect(contrasts.focus).toBeGreaterThanOrEqual(3)
    expect(contrasts.surrounding).toBeGreaterThanOrEqual(3)
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'JigsawMD menu' }).click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    const select = page.getByLabel('Appearance')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(select).toBeFocused()
    await expect(select).toHaveCSS('outline-color', 'rgb(76, 145, 31)')
    await expect(select).toHaveCSS('background-color', 'rgb(255, 248, 190)')
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'JigsawMD menu' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Markdown source' }).click()
    const source = page.getByRole('textbox', { name: 'Markdown source editor' })
    await expect(source).toHaveCSS('outline-color', 'rgb(76, 145, 31)')
    await expect(source).toHaveCSS('background-color', 'rgb(255, 248, 190)')
    await page.getByRole('button', { name: 'JigsawMD menu' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Markdown source' }).click()
  }
})
