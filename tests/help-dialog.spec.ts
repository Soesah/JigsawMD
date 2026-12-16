import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('opens a complete toolbar guide by keyboard and restores focus', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Selected text' })
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  const helpItem = page.getByRole('menuitem', { name: 'Markdown help' })
  await expect(helpItem).toBeFocused()
  await expect(helpItem.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.press('Enter')
  const help = page.getByRole('dialog', { name: 'Markdown help' })
  await expect(help).toBeVisible()
  const close = help.getByRole('button', { name: 'Close dialog' })
  await expect(close).toBeFocused()
  await expect(close).toHaveAttribute('type', 'button')
  await expect(close.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(help.locator('dt > span:last-child')).toHaveText([
    'JigsawMD menu', 'Document info', 'Markdown source', 'Download HTML', 'Download Markdown', 'Bold', 'Italic', 'Underline', 'Strikethrough', 'Inline code', 'Edit link', 'Heading',
    'Bulleted list', 'Numbered list', 'Table', 'Insert image', 'Blockquote', 'Code block',
    'Undo', 'Redo', 'Find and replace', 'Save', 'Enter fullscreen',
  ])
  await expect(help.getByRole('button')).toHaveCount(1)
  await expect(help).toContainText('Ctrl/Cmd+B')
  await expect(help).toContainText('1–6')
  await expect(help).toContainText('Ctrl/Cmd+Enter')
  const region = help.getByRole('region', { name: 'Markdown guide' })
  await expect(region).toHaveAttribute('tabindex', '0')
  await region.focus()
  await page.keyboard.press('PageDown')
  await expect.poll(() => region.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('**Selected text**')
})

test('help follows themes, blocks save shortcuts while open, and survives reconnection', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.theme = 'dark'
    let submits = 0
    editor.addEventListener('submit', () => { submits++ })
    Object.assign(window, { helpSubmitCount: () => submits })
  })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Markdown help' }).click()
  const help = page.getByRole('dialog', { name: 'Markdown help' })
  await expect(help).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await help.getByRole('region', { name: 'Markdown guide' }).focus()
  await page.keyboard.press('ControlOrMeta+Enter')
  expect(await page.evaluate(() => (window as unknown as { helpSubmitCount(): number }).helpSubmitCount())).toBe(0)
  await help.getByRole('button', { name: 'Close dialog' }).click()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Markdown help' }).click()
  await host.evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(help).toBeHidden()
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Markdown help' }).click()
  await help.getByRole('button', { name: 'Close dialog' }).click()
  await expect(trigger).toBeFocused()
})

test('illustrates the real toolbar controls in order with readable shortcut syntax', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Markdown help' }).click()
  const help = page.getByRole('dialog', { name: 'Markdown help' })
  const pairs = [
    ['document-info', '[data-dialog-open="document-info"]'],
    ['source-view', '[data-source-view]'],
    ['download-html', '[data-download="html"]'], ['download-markdown', '[data-download="markdown"]'],
    ['bold', '[data-action="bold"]'], ['italic', '[data-action="italic"]'],
    ['strike', '[data-action="strike"]'], ['inline-code', '[data-action="inline-code"]'],
    ['heading', '[data-menu="heading"]'], ['bullet-list', '[data-action="bullet-list"]'],
    ['ordered-list', '[data-action="ordered-list"]'], ['table', '[data-menu="table"]'],
    ['image', '[data-action="image"]'], ['quote', '[data-action="quote"]'],
    ['code-block', '[data-menu="code-block"]'], ['link', '[data-action="link"]'],
    ['undo', '[data-action="undo"]'], ['redo', '[data-action="redo"]'], ['find-replace', '[data-find-open]'],
    ['fullscreen', '[data-fullscreen]'],
  ]
  const illustrations = await host.evaluate((element, mappings) => {
    const root = element.shadowRoot!
    return mappings.map(([name, selector]) => {
      const actual = root.querySelector(`.toolbar ${selector}`)!
      const illustration = root.querySelector(`#help-dialog [data-help-icon="${name}"]`)!
      return {
        name,
        hidden: illustration.getAttribute('aria-hidden'),
        actual: [...actual.querySelectorAll('svg')].map((svg) => svg.outerHTML),
        shown: [...illustration.querySelectorAll('svg')].map((svg) => svg.outerHTML),
      }
    })
  }, pairs)
  for (const { hidden, actual, shown } of illustrations) {
    expect(hidden).toBe('true')
    expect(actual.length).toBeGreaterThan(0)
    expect(shown).toEqual(actual)
  }
  await expect(help.locator('[data-help-icon="brand"] img')).toHaveAttribute('src',
    await page.locator('.brand-trigger img').getAttribute('src') ?? '')
  await expect(help.locator('[data-help-icon="submit"]')).toHaveText('Save')
  await expect(help.locator('.help-button')).toHaveCount(23)
  const shortcuts = await host.evaluate((element) =>
    [...element.shadowRoot!.querySelectorAll('#help-dialog code')].map((code) => code.textContent))
  for (const shortcut of [
    'Ctrl/Cmd+B', '**bold**', 'Ctrl/Cmd+I', '*italic*', '~~strikethrough~~', '`code`',
    '#', '-', '+', '*', '.', '>', '```', '~~~', 'Tab', 'Shift+Tab',
    'Ctrl/Cmd+Z', 'Ctrl/Cmd+Shift+Z', 'Ctrl+Y', 'Ctrl/Cmd+Enter', 'Home', 'End', 'Enter', 'Escape',
  ]) expect(shortcuts).toContain(shortcut)

  for (const theme of ['light', 'dark'] as const) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).theme = value }, theme)
    const codeStyle = await help.locator('code').first().evaluate((element) => {
      const style = getComputedStyle(element)
      const luminance = (color: string) => {
        const channels = color.match(/\d+/g)!.slice(0, 3).map((part) => {
          const value = Number(part) / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
      }
      const text = luminance(style.color)
      const background = luminance(style.backgroundColor)
      return { contrast: (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05), font: style.fontFamily }
    })
    expect(codeStyle.contrast).toBeGreaterThanOrEqual(4.5)
    expect(codeStyle.font).toContain('monospace')
    for (const width of [320, 180]) {
      await page.setViewportSize({ width, height: 720 })
      const overflow = await help.getByRole('region', { name: 'Markdown guide' }).evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)
    }
  }
})
