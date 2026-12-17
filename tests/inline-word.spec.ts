import { expect, test, type Locator, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

const formats = [
  { name: 'Bold', tag: 'strong', shortcut: 'ControlOrMeta+B' },
  { name: 'Italic', tag: 'em', shortcut: 'ControlOrMeta+I' },
  { name: 'Underline', tag: 'u', shortcut: 'ControlOrMeta+U' },
  { name: 'Strikethrough', tag: 'del' },
  { name: 'Inline code', tag: 'code' },
]

async function setValue(page: Page, value: string): Promise<void> {
  await page.locator('jigsaw-md').evaluate((element, markdown) => {
    const host = element as JigsawMdElement
    host.value = ''
    host.value = markdown
  }, value)
}

async function caret(locator: Locator, offset: number): Promise<void> {
  await locator.evaluate((element, position) => {
    const text = element.firstChild!
    ;(element.closest('[contenteditable]') as HTMLElement).focus()
    document.getSelection()!.setBaseAndExtent(text, position, text, position)
  }, offset)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).settings = { enableUnderline: true }
  })
})

test('formats a whole word at its start, middle or end for every inline action', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const { name, tag, shortcut } of formats) {
    for (const offset of [0, 2, 5]) {
      await setValue(page, 'hello world')
      await caret(editor.locator('p'), offset)
      await page.getByRole('button', { name, exact: true }).click()
      await expect(editor.locator(tag)).toHaveText('hello')
      await expect(editor).toHaveText('hello world')
      expect(await editor.evaluate(() => {
        const selection = document.getSelection()!
        return { text: selection.anchorNode?.textContent, offset: selection.anchorOffset, collapsed: selection.isCollapsed }
      })).toEqual({ text: 'hello', offset, collapsed: true })
    }
    if (shortcut) {
      await setValue(page, 'hello world')
      await caret(editor.locator('p'), 2)
      await page.keyboard.press(shortcut)
      await expect(editor.locator(tag)).toHaveText('hello')
    }
  }
})

test('does nothing without a single adjacent word for toolbar and keyboard actions', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await host.evaluate((element) => {
    element.addEventListener('input', () => { element.dataset.inputCount = String(Number(element.dataset.inputCount ?? 0) + 1) })
  })
  for (const { name, shortcut } of formats) {
    for (const [value, offset] of [['foo  bar', 4], ['...', 1], ['hello世界', 5]] as const) {
      await setValue(page, value)
      await caret(editor.locator('p'), offset)
      const before = await editor.innerHTML()
      await page.getByRole('button', { name, exact: true }).click()
      expect(await editor.innerHTML()).toBe(before)
      if (shortcut) {
        await page.keyboard.press(shortcut)
        expect(await editor.innerHTML()).toBe(before)
      }
    }
    await setValue(page, '')
    await editor.click()
    const before = await editor.innerHTML()
    await page.getByRole('button', { name, exact: true }).click()
    expect(await editor.innerHTML()).toBe(before)
  }
  await expect(host).not.toHaveAttribute('data-input-count')
})

test('retains nested formats, links, Unicode words, caret and undo history', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const { name, tag } of formats) {
    const innerTag = tag === 'em' ? 'del' : 'em'
    await setValue(page, tag === 'em' ? 'un~~believ~~able [café](/friend) élan' : 'un*believ*able [café](/friend) élan')
    await caret(editor.locator(innerTag), 3)
    await page.getByRole('button', { name, exact: true }).click()
    await expect(editor).toHaveText('unbelievable café élan')
    await expect(editor.locator(innerTag)).toHaveText('believ')
    await expect(editor.locator('a')).toHaveAttribute('href', '/friend')
    await expect(editor.locator(tag).first()).toBeVisible()
    const caretState = await editor.evaluate(() => {
      const selection = document.getSelection()!
      return { text: selection.anchorNode?.textContent, offset: selection.anchorOffset }
    })
    expect(caretState).toEqual({ text: 'believ', offset: 3 })
    await page.keyboard.press('ControlOrMeta+Z')
    await expect(editor.locator(tag)).toHaveCount(0)
    await page.keyboard.press('ControlOrMeta+Shift+Z')
    await expect(editor.locator(tag).first()).toBeVisible()
    const markdown = await host.evaluate((element) => (element as JigsawMdElement).value)
    await setValue(page, markdown)
    await expect(editor).toHaveText('unbelievable café élan')
    await expect(editor.locator(innerTag)).toHaveText('believ')
    await expect(editor.locator('a')).toHaveAttribute('href', '/friend')
    expect(await editor.evaluate((element, mark) => {
      const walker = document.createTreeWalker(element.querySelector('p')!, NodeFilter.SHOW_TEXT)
      let remaining = 'unbelievable'.length
      while (remaining > 0 && walker.nextNode()) {
        const node = walker.currentNode
        if (!node.parentElement?.closest(mark)) return false
        remaining -= node.textContent?.length ?? 0
      }
      return remaining <= 0
    }, tag)).toBe(true)
  }
  for (const [selector, offset, expected] of [['a', 2, 'café'], ['p', 0, 'unbelievable']] as const) {
    await setValue(page, selector === 'a' ? '[café](/friend)' : 'unbelievable')
    await caret(editor.locator(selector), offset)
    await page.getByRole('button', { name: 'Bold', exact: true }).click()
    await expect(editor.locator('strong')).toHaveText(expected)
  }
  await setValue(page, 'élan')
  await caret(editor.locator('p'), 2)
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  await expect(editor.locator('strong')).toHaveText('élan')
})

test('preserves links across a word and never includes images in a word', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const { name } of formats) {
    await setValue(page, 'pre[fix](/friend)ed')
    await caret(editor.locator('a'), 1)
    await page.getByRole('button', { name, exact: true }).click()
    await expect(editor).toHaveText('prefixed')
    await expect(editor.locator('a')).toHaveAttribute('href', '/friend')
    const markdown = await host.evaluate((element) => (element as JigsawMdElement).value)
    await setValue(page, markdown)
    await expect(editor).toHaveText('prefixed')
    await expect(editor.locator('a')).toHaveAttribute('href', '/friend')
  }
  await setValue(page, 'foo![image](/image.png)bar')
  await caret(editor.locator('p'), 3)
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  await expect(editor.locator('strong')).toHaveText('foo')
  await expect(editor.locator('img')).toHaveAttribute('alt', 'image')
  await expect(editor).toHaveText('foobar')
})

test('falls back to Unicode letters and numbers without Intl.Segmenter', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await page.evaluate(() => { Reflect.deleteProperty(Intl, 'Segmenter') })
  await setValue(page, 'élan 42')
  await caret(editor.locator('p'), 2)
  await page.getByRole('button', { name: 'Italic', exact: true }).click()
  await expect(editor.locator('em')).toHaveText('élan')
})
