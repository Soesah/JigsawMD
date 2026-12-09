import { expect, test, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function setValue(page: Page, value: string): Promise<void> {
  await page.locator('jigsaw-md').first().evaluate((element, markdown) => {
    ;(element as JigsawMdElement).value = markdown
  }, value)
}

async function markdown(page: Page): Promise<string> {
  return page.locator('jigsaw-md').first().evaluate((element) => (element as JigsawMdElement).getMarkdown())
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('round-trips supported GFM and does not emit input for host assignments', async ({ page }) => {
  await page.evaluate(() => {
    const editor = document.querySelector('jigsaw-md')!
    let count = 0
    editor.addEventListener('input', () => count++)
    Object.assign(window, { inputCount: () => count })
  })
  await setValue(page, [
    '### Heading',
    '',
    '**bold** and ~~deleted~~ and [link](https://example.com)',
    '',
    '- [x] done',
    '- [ ] todo',
    '',
    '| Name | Value |',
    '| :--- | ----: |',
    '| A | x \\| y |',
    '',
    '```js',
    'const n = 1',
    '```',
  ].join('\n'))
  const result = await markdown(page)
  expect(result).toContain('### Heading')
  expect(result).toContain('**bold**')
  expect(result).toContain('~~deleted~~')
  expect(result).toContain('[link](https://example.com)')
  expect(result).toContain('[x] done')
  expect(result).toContain('[ ] todo')
  expect(result).toContain('x \\| y')
  expect(result).toMatch(/\| *-+: *\|/)
  expect(result).toContain('```js\nconst n = 1\n```')
  expect(await page.evaluate(() => (window as unknown as { inputCount(): number }).inputCount())).toBe(0)
})

test('supports heading and list typing shortcuts and live input', async ({ page }) => {
  await setValue(page, '')
  const editable = page.getByRole('textbox', { name: 'Markdown editor' })
  await page.evaluate(() => {
    let count = 0
    document.querySelector('jigsaw-md')!.addEventListener('input', () => count++)
    Object.assign(window, { inputCount: () => count })
  })
  await editable.click()
  await page.keyboard.type('### Title')
  await expect(editable.locator('h3')).toHaveText('Title')
  expect(await markdown(page)).toContain('### Title')
  expect(await page.evaluate(() => (window as unknown as { inputCount(): number }).inputCount())).toBeGreaterThan(0)

  await setValue(page, '')
  await editable.click()
  await page.keyboard.type('- Item')
  await expect(editable.locator('ul > li')).toHaveText('Item')
  expect(await markdown(page)).toContain('- Item')
})

test('formats a selection, creates links, and supports undo and redo', async ({ page }) => {
  await setValue(page, 'hello world')
  const editable = page.getByRole('textbox', { name: 'Markdown editor' })
  await editable.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await markdown(page)).toContain('**hello world**')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('hello world')
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await markdown(page)).toContain('**hello world**')

  await editable.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link text').fill('Edited label')
  await page.getByLabel('Link URL').fill('https://example.com')
  await page.getByRole('button', { name: 'Apply link' }).click()
  expect(await markdown(page)).toContain('[Edited label](https://example.com)')
})

test('emits submit with current Markdown from button and keyboard', async ({ page }) => {
  await setValue(page, 'Draft')
  await page.evaluate(() => {
    const values: string[] = []
    document.querySelector('jigsaw-md')!.addEventListener('submit', (event) => {
      if (event instanceof CustomEvent) values.push(event.detail.markdown)
    })
    Object.assign(window, { submissions: values })
  })
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.keyboard.press('ControlOrMeta+Enter')
  expect(await page.evaluate(() => (window as unknown as { submissions: string[] }).submissions)).toEqual(['Draft', 'Draft'])
})

test('inserts and edits tables', async ({ page }) => {
  await setValue(page, '')
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true })
  await trigger.click()
  await item('Insert table').click()
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await expect(editor.locator('table tr')).toHaveCount(3)
  await trigger.click()
  await item('Add table row').click()
  await expect(editor.locator('table tr')).toHaveCount(4)
  await trigger.click()
  await item('Add table column').click()
  await expect(editor.locator('table tr').first().locator('th')).toHaveCount(4)
  expect(await markdown(page)).toContain('|')
  await trigger.click()
  await item('Delete table').click()
  await expect(editor.locator('table')).toHaveCount(0)
})

test('table menu gates row and column actions and is keyboard accessible', async ({ page }) => {
  await setValue(page, 'text')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  await expect(page.getByRole('menu', { name: 'Table' })).toBeHidden()
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('menuitem', { name: 'Insert table' })).toBeFocused()
  for (const name of ['Add table row', 'Delete table row', 'Add table column', 'Delete table column', 'Delete table']) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toBeDisabled()
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'Table' })).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(editor.locator('table')).toHaveCount(1)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(page.getByRole('menuitem', { name: 'Insert table' })).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: 'Add table row' })).toBeEnabled()
})

test('pastes common formatting and removes unsupported or unsafe content', async ({ page }) => {
  await setValue(page, '')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await editor.evaluate((element) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/html', '<p><strong>Bold</strong> <em>italic</em> <a href="javascript:alert(1)">bad</a><script>alert(1)</script></p>')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: clipboard })
    element.dispatchEvent(event)
  })
  const result = await markdown(page)
  expect(result).toContain('**Bold**')
  expect(result).toContain('*italic*')
  expect(result).toContain('bad')
  expect(result).not.toContain('javascript:')
  expect(result).not.toContain('alert')
})

test('uses the host image callback and reports failures', async ({ page }) => {
  await setValue(page, 'hello')
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = async () => 'https://example.com/image.png'
  })
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByLabel('Alt text').fill('A landscape')
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByLabel('Image URL')).toHaveValue('https://example.com/image.png')
  await page.getByRole('button', { name: 'Apply image' }).click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')).toHaveAttribute('src', 'https://example.com/image.png')
  expect(await markdown(page)).toContain('![A landscape](https://example.com/image.png)')

  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('img').click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByLabel('Alt text')).toHaveValue('A landscape')
  await page.getByLabel('Alt text').fill('Updated description')
  await page.getByRole('button', { name: 'Apply image' }).click()
  expect(await markdown(page)).toContain('![Updated description](https://example.com/image.png)')

  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = async () => { throw new Error('Upload failed') }
    editor.addEventListener('image-error', (event) => {
      if (event instanceof CustomEvent) Object.assign(window, { imageError: event.detail.error.message })
    })
  })
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.locator('#image-dialog .error')).toHaveText('Upload failed')
  expect(await page.evaluate(() => (window as unknown as { imageError: string }).imageError)).toBe('Upload failed')
})

test('keeps instances independent and preserves content on reconnection', async ({ page }) => {
  await setValue(page, 'first')
  await page.evaluate(() => {
    const other = document.createElement('jigsaw-md')
    other.value = 'second'
    document.body.append(other)
    const first = document.querySelector('jigsaw-md')!
    first.remove()
    document.body.prepend(first)
  })
  const editors = page.locator('jigsaw-md')
  expect(await editors.nth(0).evaluate((element) => (element as JigsawMdElement).value)).toBe('first')
  expect(await editors.nth(1).evaluate((element) => (element as JigsawMdElement).value)).toBe('second')
})

test('upgrades properties supplied before the component is registered', async ({ page }) => {
  await page.route('**/pre-upgrade', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<jigsaw-md></jigsaw-md>
      <script>
        const editor = document.querySelector('jigsaw-md')
        editor.value = 'Before registration'
        editor.selectImage = () => 'https://example.com/image.png'
      </script>
      <script type="module" src="/src/index.ts"></script>`,
  }))
  await page.goto('/pre-upgrade')
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toContainText('Before registration')
  await expect(page.getByRole('button', { name: 'Insert image' })).toBeEnabled()
})

test('external replacement clears history and does not emit an input event', async ({ page }) => {
  await setValue(page, 'old')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.type('!')
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled()
  await page.evaluate(() => {
    let count = 0
    document.querySelector('jigsaw-md')!.addEventListener('input', () => count++)
    Object.assign(window, { inputCount: () => count })
  })
  await setValue(page, 'new')
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  expect(await markdown(page)).toBe('new')
  expect(await page.evaluate(() => (window as unknown as { inputCount(): number }).inputCount())).toBe(0)
})

test('updates GFM task items and supports undo', async ({ page }) => {
  await setValue(page, '- [ ] task')
  await page.getByRole('checkbox', { name: 'Task complete' }).check()
  expect(await markdown(page)).toContain('[x] task')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toContain('[ ] task')
})

test('handles image cancellation and rejects stale uploads', async ({ page }) => {
  await setValue(page, 'initial')
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = () => null
  })
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByRole('button', { name: 'Apply image' })).toBeDisabled()
  await page.locator('#image-dialog').getByRole('button', { name: 'Cancel' }).click()
  expect(await markdown(page)).toBe('initial')
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = () => new Promise((resolve) => Object.assign(window, { resolveImage: resolve }))
  })
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByRole('button', { name: 'Choose or upload image' })).toBeDisabled()
  await setValue(page, 'replacement')
  await page.evaluate(() => (window as unknown as { resolveImage(url: string): void }).resolveImage('https://example.com/image.png'))
  await expect(page.locator('#image-dialog .error')).toHaveText('The document changed before the image was ready.')
  expect(await markdown(page)).toBe('replacement')
})

test('cancelling an image dialog does not interfere with a later selection', async ({ page }) => {
  await setValue(page, 'initial')
  await page.locator('jigsaw-md').evaluate((element) => {
    let calls = 0
    ;(element as JigsawMdElement).selectImage = () => new Promise((resolve) => {
      Object.assign(window, { [++calls === 1 ? 'resolveFirstImage' : 'resolveSecondImage']: resolve })
    })
  })
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#image-dialog')).not.toBeVisible()

  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await page.evaluate(() => (window as unknown as { resolveFirstImage(url: string): void }).resolveFirstImage('https://example.com/old.png'))
  await expect(page.getByRole('button', { name: 'Choose or upload image' })).toBeDisabled()
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await page.evaluate(() => (window as unknown as { resolveSecondImage(url: string): void }).resolveSecondImage('https://example.com/new.png'))
  await expect(page.getByLabel('Image URL')).toHaveValue('https://example.com/new.png')
  await page.getByLabel('Alt text').fill('New image')
  await page.getByRole('button', { name: 'Apply image' }).click()
  expect(await markdown(page)).toContain('![New image](https://example.com/new.png)')
})

test('link dialog validation and handlers survive reconnection', async ({ page }) => {
  await setValue(page, 'link text')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link URL').fill('javascript:alert(1)')
  await page.getByRole('button', { name: 'Apply link' }).click()
  await expect(page.locator('#link-dialog .error')).toContainText('valid')
  expect(await markdown(page)).toBe('link text')
  await page.locator('#link-dialog').getByRole('button', { name: 'Cancel' }).click()

  await page.locator('jigsaw-md').evaluate((element) => {
    element.remove()
    document.body.append(element)
  })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link URL').fill('https://example.com')
  await page.getByRole('button', { name: 'Apply link' }).click()
  expect(await markdown(page)).toBe('[link text](https://example.com)')
})

test('formats multiple blocks from the keyboard with labelled, decorative toolbar icons', async ({ page }) => {
  await setValue(page, 'first\n\nsecond')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  const bold = page.getByRole('button', { name: 'Bold', exact: true })
  await bold.focus()
  await page.keyboard.press('Enter')
  await expect(editor.locator('p strong')).toHaveCount(2)
  expect(await markdown(page)).toContain('**first**')
  expect(await markdown(page)).toContain('**second**')
  await expect(bold.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByRole('button', { name: 'Save' }).locator('svg')).toHaveCount(0)
})

test('edits existing link text and URL without losing unchanged formatting', async ({ page }) => {
  await setValue(page, '[**Old label**](https://old.example)')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.locator('a').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByLabel('Link text')).toHaveValue('Old label')
  await expect(page.getByLabel('Link URL')).toHaveValue('https://old.example')
  await page.getByLabel('Link URL').fill('https://new.example')
  await page.getByRole('button', { name: 'Apply link' }).click()
  expect(await markdown(page)).toContain('[**Old label**](https://new.example)')
  await editor.locator('a').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link text').fill('New label')
  await page.getByRole('button', { name: 'Apply link' }).click()
  expect(await markdown(page)).toContain('[New label](https://new.example)')
})

test('pastes multiple blocks at the caret and preserves common styled text', async ({ page }) => {
  await setValue(page, 'hello world')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.evaluate((element) => {
    element.focus()
    const text = element.querySelector('p')!.firstChild!
    document.getSelection()!.setBaseAndExtent(text, 5, text, 5)
    const clipboard = new DataTransfer()
    clipboard.setData('text/html', '<p>A <span style="font-weight: bold">bold</span></p><p>C</p>')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: clipboard })
    element.dispatchEvent(event)
  })
  expect(await markdown(page)).toBe('hello\n\nA **bold**\n\nC\n\nworld')
  await expect(editor.locator('p p')).toHaveCount(0)
})

test('groups composition edits into a single undo step', async ({ page }) => {
  await setValue(page, '')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await editor.evaluate((element) => {
    const update = (value: string, composing: boolean) => {
      element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertCompositionText', data: value, isComposing: composing }))
      const paragraph = element.querySelector('p')!
      paragraph.textContent = value
      const text = paragraph.firstChild!
      document.getSelection()!.setBaseAndExtent(text, value.length, text, value.length)
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: value, isComposing: composing }))
    }
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    update('a', true)
    update('ab', true)
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    update('abc', false)
  })
  expect(await markdown(page)).toBe('abc')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('')
})

test('emits one composed input event per document edit, not for dialog fields', async ({ page }) => {
  await setValue(page, 'link')
  await page.evaluate(() => {
    const events: { target: boolean; composed: boolean }[] = []
    document.addEventListener('input', (event) => events.push({
      target: event.target === document.querySelector('jigsaw-md'),
      composed: event.composed,
    }))
    Object.assign(window, { inputEvents: events })
  })
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link text').fill('label')
  await page.getByLabel('Link URL').fill('https://example.com')
  expect(await page.evaluate(() => (window as unknown as { inputEvents: unknown[] }).inputEvents)).toEqual([])
  await page.getByRole('button', { name: 'Apply link' }).click()
  expect(await page.evaluate(() => (window as unknown as { inputEvents: unknown[] }).inputEvents)).toEqual([
    { target: true, composed: true },
  ])
})

test('recognizes the documented block shortcuts', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const [prefix, selector] of [
    ['#', 'h1'], ['##', 'h2'], ['####', 'h4'], ['#####', 'h5'], ['######', 'h6'],
    ['+', 'ul li'], ['*', 'ul li'], ['1.', 'ol li'], ['2.', 'ol[start="2"] li'], ['>', 'blockquote'],
    ['```', 'pre code'], ['~~~', 'pre code'],
  ]) {
    await setValue(page, '')
    await editor.click()
    await page.keyboard.type(`${prefix} text`)
    await expect(editor.locator(selector)).toContainText('text')
  }
})

test('turns documented inline Markdown markers into formatting', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const [source, selector, text] of [
    ['**bold**', 'strong', 'bold'],
    ['*italic*', 'em', 'italic'],
    ['~~deleted~~', 'del', 'deleted'],
    ['`code`', 'code', 'code'],
  ]) {
    await setValue(page, '')
    await editor.click()
    await page.keyboard.type(`${source} next`)
    await expect(editor.locator(selector)).toHaveText(text)
    await expect(editor).toContainText(`${text} next`)
  }
  await setValue(page, '')
  await editor.click()
  await page.keyboard.type('\\*literal*')
  await expect(editor.locator('em')).toHaveCount(0)
})
