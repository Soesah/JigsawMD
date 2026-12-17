import { expect, test, type Page } from '@playwright/test'
import type { JigsawMdElement, CustomLink, CustomImage } from '../src/index'
import { readFileSync } from 'node:fs'

const version: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

declare global {
  interface Window {
    linkAvailability: (available: boolean) => void
    failLinkAvailability: (error: Error) => void
    linkRequests: {
      query: string
      resolve: (links: CustomLink[]) => void
      reject: (error: Error) => void
    }[]
    linkEvents: { name: string; bubbles: boolean; composed: boolean }[]
    imageAvailability: (available: boolean) => void
    failImageAvailability: (error: Error) => void
    oldImageAvailability: (available: boolean) => void
    imageRequests: {
      query: string
      resolve: (images: CustomImage[]) => void
      reject: (error: Error) => void
    }[]
    imagePickerEvents: { name: string; bubbles: boolean; composed: boolean }[]
    imagePickerErrors: string[]
  }
}

async function installLinkProvider(page: Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector('jigsaw-md')!
    window.linkRequests = []
    window.linkEvents = []
    editor.addEventListener('link-dialog-open', (event) => {
      event.detail.respondWith(new Promise<boolean>((resolve, reject) => {
        window.linkAvailability = resolve
        window.failLinkAvailability = reject
      }))
    })
    editor.addEventListener('link-search', (event) => {
      event.detail.respondWith(new Promise<CustomLink[]>((resolve, reject) => {
        window.linkRequests.push({ query: event.detail.query, resolve, reject })
      }))
    })
    for (const name of ['link-dialog-open', 'link-search']) {
      document.addEventListener(name, (event) => {
        window.linkEvents.push({ name, bubbles: event.bubbles, composed: event.composed })
      })
    }
  })
}

async function openSpecificLinks(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.evaluate(() => window.linkAvailability(true))
  await page.getByRole('tab', { name: 'Specific', exact: true }).click()
}

async function installImageProvider(page: Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector('jigsaw-md')!
    editor.selectImage = null
    window.imageRequests = []
    window.imagePickerEvents = []
    window.imagePickerErrors = []
    editor.addEventListener('image-dialog-open', (event) => {
      event.detail.respondWith(new Promise<boolean>((resolve, reject) => {
        window.imageAvailability = resolve
        window.failImageAvailability = reject
      }))
    })
    editor.addEventListener('image-search', (event) => {
      event.detail.respondWith(new Promise<CustomImage[]>((resolve, reject) => {
        window.imageRequests.push({ query: event.detail.query, resolve, reject })
      }))
    })
    editor.addEventListener('image-error', (event) => {
      window.imagePickerErrors.push(event.detail.error.message)
    })
    for (const name of ['image-dialog-open', 'image-search']) {
      document.addEventListener(name, (event) => {
        window.imagePickerEvents.push({ name, bubbles: event.bubbles, composed: event.composed })
      })
    }
  })
}

async function openSpecificImages(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.evaluate(() => window.imageAvailability(true))
  await page.getByRole('tab', { name: 'Specific', exact: true }).click()
}

async function setValue(page: Page, value: string): Promise<void> {
  await page.locator('jigsaw-md').first().evaluate((element, markdown) => {
    ;(element as JigsawMdElement).value = markdown
  }, value)
}

async function markdown(page: Page): Promise<string> {
  return page.locator('jigsaw-md').first().evaluate((element) => (element as JigsawMdElement).getMarkdown())
}

async function mockImages(page: Page, pattern: RegExp): Promise<void> {
  await page.route(pattern, (route) => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg==', 'base64'),
  }))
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
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByLabel('Link text').fill('Edited label')
  await page.getByLabel('Link URL').fill('https://example.com')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toContain('[Edited label](https://example.com)')
})

test('prefills the standard link dialog from the selected formatted text', async ({ page }) => {
  await setValue(page, 'hello **world**')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByLabel('Link text')).toHaveValue('hello world')
  await page.getByLabel('Link URL').fill('/greeting')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('[hello **world**](/greeting)')
})

test('opens links with Ctrl/Cmd+K while respecting link restrictions', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, 'selected text')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('ControlOrMeta+K')
  const dialog = page.locator('#link-dialog')
  await expect(dialog.getByLabel('Link text')).toHaveValue('selected text')
  await dialog.getByLabel('Link URL').fill('/test')
  await dialog.locator('[data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('[selected text](/test)')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['link'] } })
  await setValue(page, 'plain')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+K')
  await expect(dialog).toBeHidden()
  await setValue(page, '[existing](/old)')
  await editor.locator('a').click()
  await page.keyboard.press('ControlOrMeta+K')
  await expect(dialog).toBeVisible()
})

test('prefills link text after double-clicking a word and clicking the toolbar', async ({ page }) => {
  await setValue(page, 'before selected after')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const point = await editor.evaluate((element) => {
    const text = element.querySelector('p')!.firstChild!
    const range = document.createRange()
    range.setStart(text, 7)
    range.setEnd(text, 15)
    const rect = range.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })
  await page.mouse.dblclick(point.x, point.y)
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit link' })).toBeVisible()
  await expect(page.getByLabel('Link text')).toHaveValue('selected')
  await page.getByLabel('Link URL').fill('/selected')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('before [selected](/selected) after')
})

test('prefills link text after mouse selection and keyboard toolbar activation', async ({ page }) => {
  await setValue(page, 'before selected words after')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const points = await editor.evaluate((element) => {
    const text = element.querySelector('p')!.firstChild!
    const bounds = (start: number, end: number) => {
      const range = document.createRange()
      range.setStart(text, start)
      range.setEnd(text, end)
      const rect = range.getBoundingClientRect()
      return { x: rect.x, y: rect.y + rect.height / 2, right: rect.right }
    }
    return { start: bounds(7, 8), end: bounds(20, 21) }
  })
  await page.mouse.move(points.start.x + 1, points.start.y)
  await page.mouse.down()
  await page.mouse.move(points.end.right - 1, points.end.y, { steps: 10 })
  await page.mouse.up()
  const button = page.getByRole('button', { name: 'Edit link' })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Link text')).toHaveValue('selected words')
  await page.getByLabel('Link URL').fill('/selected')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('before [selected words](/selected) after')
})

test('prefills a new link from a selection extending beyond an existing link', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  for (const label of ['', 'replacement']) {
    await setValue(page, '[he**llo**](/old) world')
    const points = await editor.evaluate((element) => {
      const text = element.querySelector('a strong')!.firstChild!
      const after = element.querySelector('p')!.lastChild!
      const bounds = (node: Node, start: number, end: number) => {
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, end)
        const rect = range.getBoundingClientRect()
        return { x: rect.x, y: rect.y + rect.height / 2, right: rect.right }
      }
      return { start: bounds(text, 0, 1), end: bounds(after, 5, 6) }
    })
    await page.mouse.move(points.start.x + 1, points.start.y)
    await page.mouse.down()
    await page.mouse.move(points.end.right - 1, points.end.y, { steps: 10 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Edit link' }).click()
    await expect(page.getByLabel('Link text')).toHaveValue('llo world')
    await expect(page.getByLabel('Link URL')).toHaveValue('')
    if (label) await page.getByLabel('Link text').fill(label)
    await page.getByLabel('Link URL').fill('/new')
    await page.locator('#link-dialog [data-dialog="submit"]').click()
    await expect(editor.locator('a a')).toHaveCount(0)
    expect(await markdown(page)).toBe(label ? '[he](/old)[replacement](/new)' : '[he](/old)[**llo** world](/new)')
  }
})

test('discovers specific links asynchronously without blocking the standard flow', async ({ page }) => {
  await installLinkProvider(page)
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByLabel('Link URL').fill('/manual')
  await page.evaluate(() => window.linkAvailability(false))
  await expect(page.getByRole('tablist')).toBeHidden()
  await expect(page.getByLabel('Link URL')).toHaveValue('/manual')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toContain('[/manual](/manual)')

  await openSpecificLinks(page)
  await expect(page.getByRole('status')).toHaveText('Searching links...')
  await page.evaluate(() => window.linkRequests[0].resolve([]))
  await expect(page.getByRole('status')).toHaveText('No links found.')
  expect(await page.evaluate(() => window.linkEvents)).toEqual([
    { name: 'link-dialog-open', bubbles: true, composed: true },
    { name: 'link-dialog-open', bubbles: true, composed: true },
    { name: 'link-search', bubbles: true, composed: true },
  ])
})

test('selects specific links and keeps their text and URL editable', async ({ page }) => {
  await setValue(page, '')
  await installLinkProvider(page)
  await openSpecificLinks(page)
  await page.getByLabel('Search specific links').fill('guide')
  expect(await page.evaluate(() => window.linkRequests.map(({ query }) => query))).toEqual(['', 'guide'])
  await page.evaluate(() => window.linkRequests[1].resolve([{ text: 'Guide', url: '/guide' }]))
  await expect(page.getByRole('status')).toHaveText('1 link found.')
  await page.getByRole('button', { name: 'Guide (/guide)', exact: true }).click()
  await expect(page.getByLabel('Link text')).toHaveValue('Guide')
  await expect(page.getByLabel('Link text')).toBeFocused()
  await expect(page.getByLabel('Link URL')).toHaveValue('/guide')
  await page.getByLabel('Link text').fill('My guide')
  await page.getByLabel('Link URL').fill('/guide/intro')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('[My guide](/guide/intro)')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('')
})

test('selected editor text takes precedence over specific link labels', async ({ page }) => {
  await setValue(page, 'Selected words')
  await installLinkProvider(page)
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.keyboard.press('ControlOrMeta+A')
  await openSpecificLinks(page)
  await expect(page.getByLabel('Link text')).toHaveValue('Selected words')
  await page.evaluate(() => window.linkRequests[0].resolve([{ text: 'Provider label', url: '/selected' }]))
  await page.getByRole('button', { name: 'Provider label (/selected)', exact: true }).click()
  await expect(page.getByLabel('Link text')).toHaveValue('Selected words')
  await page.getByLabel('Link text').fill('Adjusted words')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('[Adjusted words](/selected)')
})

test('updates existing links using specific results and rejects unsafe provider URLs', async ({ page }) => {
  await setValue(page, '[Old](/old)')
  await installLinkProvider(page)
  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('a').click()
  await openSpecificLinks(page)
  await page.evaluate(() => window.linkRequests[0].resolve([
    { text: 'Unsafe', url: 'javascript:alert(1)' },
    { text: 'New', url: '/new' },
  ]))
  await page.getByRole('button', { name: 'Unsafe (javascript:alert(1))', exact: true }).click()
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  await expect(page.locator('#link-dialog .error')).toContainText('valid')
  expect(await markdown(page)).toBe('[Old](/old)')
  await page.getByRole('button', { name: 'New (/new)', exact: true }).click()
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toBe('[New](/new)')
})

test('reports provider failures and malformed results instead of showing an empty success', async ({ page }) => {
  await installLinkProvider(page)
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.evaluate(() => window.failLinkAvailability(new Error('Availability failed')))
  await expect(page.locator('#link-dialog .error')).toHaveText('Availability failed')
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await openSpecificLinks(page)
  await page.evaluate(() => window.linkRequests[0].reject(new Error('Search failed')))
  await expect(page.locator('#link-dialog .error')).toHaveText('Search failed')
  await expect(page.getByRole('status')).toBeEmpty()
  await page.getByLabel('Search specific links').fill('retry')
  await page.evaluate(() => window.linkRequests[1].resolve([{ text: 'Missing URL' }] as CustomLink[]))
  await expect(page.locator('#link-dialog .error')).toContainText('text and url strings')
  await page.getByLabel('Search specific links').press('Enter')
  await page.evaluate(() => window.linkRequests[2].resolve([]))
  await expect(page.locator('#link-dialog .error')).toBeEmpty()
  await expect(page.getByRole('status')).toHaveText('No links found.')
})

test('ignores stale search results and errors, including across dialog sessions', async ({ page }) => {
  await installLinkProvider(page)
  await openSpecificLinks(page)
  await page.getByLabel('Search specific links').fill('new')
  await page.evaluate(() => {
    window.linkRequests[1].resolve([{ text: 'Current', url: '/current' }])
    window.linkRequests[0].reject(new Error('Stale failure'))
  })
  await expect(page.getByRole('button', { name: 'Current (/current)', exact: true })).toBeVisible()
  await expect(page.locator('#link-dialog .error')).toBeEmpty()
  await page.getByLabel('Search specific links').fill('old session')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.locator('#link-dialog')).toBeHidden()
  await openSpecificLinks(page)
  await page.evaluate(() => {
    window.linkRequests[2].resolve([{ text: 'Stale', url: '/stale' }])
    window.linkRequests[3].resolve([{ text: 'Fresh', url: '/fresh' }])
  })
  await expect(page.getByRole('button', { name: 'Fresh (/fresh)', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stale (/stale)', exact: true })).toHaveCount(0)
})

test('operates link tabs and results with the keyboard', async ({ page }) => {
  await installLinkProvider(page)
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.evaluate(() => window.linkAvailability(true))
  await page.getByRole('tab', { name: 'Standard', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toBeFocused()
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Search specific links')).toBeFocused()
  await page.evaluate(() => window.linkRequests[0].resolve([{ text: 'Keyboard', url: '/keys' }]))
  await expect(page.getByRole('button', { name: 'Keyboard (/keys)', exact: true })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Keyboard (/keys)', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Link text')).toHaveValue('Keyboard')
  await page.getByRole('tab', { name: 'Specific', exact: true }).focus()
  await page.keyboard.press('Home')
  await expect(page.getByRole('tab', { name: 'Standard', exact: true })).toBeFocused()
  await expect(page.getByLabel('Search specific links')).toBeHidden()
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toContain('[Keyboard](/keys)')
})

test('ignores late availability and closes link lookups when the host replaces the document', async ({ page }) => {
  await installLinkProvider(page)
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.evaluate(() => window.linkAvailability(true))
  await expect(page.locator('#link-dialog')).toBeHidden()
  await openSpecificLinks(page)
  await setValue(page, 'Replacement')
  await page.evaluate(() => window.linkRequests[0].resolve([{ text: 'Old', url: '/old' }]))
  await expect(page.locator('#link-dialog')).toBeHidden()
  expect(await markdown(page)).toBe('Replacement')
})

test('reports a missing search provider while keeping manual link entry available', async ({ page }) => {
  await page.evaluate(() => {
    document.querySelector('jigsaw-md')!.addEventListener('link-dialog-open', (event) => {
      event.detail.respondWith(true)
    })
  })
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByRole('tab', { name: 'Specific', exact: true }).click()
  await expect(page.locator('#link-dialog .error')).toHaveText('No specific link search provider responded.')
  await page.getByRole('tab', { name: 'Standard', exact: true }).click()
  await page.getByLabel('Link text').fill('Manual')
  await page.getByLabel('Link URL').fill('/manual')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toContain('[Manual](/manual)')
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

test('creates sized tables and edits rows, columns, and alignment', async ({ page }) => {
  await setValue(page, 'Before')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true })
  const command = async (name: string) => { await trigger.click(); await item(name).click() }
  const align = async (name: string) => { await trigger.click(); await item('Align').hover(); await item(name).click() }
  await editor.click()
  await trigger.click()
  await item('Insert table').focus()
  await page.keyboard.press('ArrowRight')
  const grid = page.getByRole('group', { name: 'Table size' })
  await expect(grid).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: '3 rows × 3 columns' })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('status').filter({ hasText: '4 rows × 2 columns' })).toBeVisible()
  await page.keyboard.press('Enter')
  const table = editor.locator('table')
  await expect(table.locator('tr')).toHaveCount(4)
  await expect(table.locator('tr').first().locator('th')).toHaveCount(2)
  await trigger.click()
  await expect(item('Insert row before')).toBeDisabled()
  await page.keyboard.press('Escape')
  await table.locator('tbody tr').nth(1).locator('td').first().click()
  await page.keyboard.type('middle')
  await command('Insert row before')
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await expect(table.locator('tbody tr').nth(2)).toContainText('middle')
  await command('Insert column before')
  await expect(table.locator('thead th')).toHaveCount(3)
  await align('Align column center')
  await expect(table.locator('tr').first().locator('th').first()).toHaveAttribute('align', 'center')
  await expect(table.locator('tbody tr').first().locator('td').first()).toHaveAttribute('align', 'center')
  expect(await markdown(page)).toMatch(/: *-+ *:/)
  await command('Add table row')
  await expect(table.locator('tbody tr').nth(2).locator('td').first()).toHaveAttribute('align', 'center')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await align('Default column alignment')
  await expect(table.locator('thead th').first()).not.toHaveAttribute('align')
})

test('table size flyout opens beside the single Insert table item and expands to 12 by 12', async ({ page }) => {
  await setValue(page, '')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Table', exact: true })
  await expect(page.getByRole('menuitem', { name: /Custom/ })).toHaveCount(0)
  const item = page.getByRole('menuitem', { name: 'Insert table', exact: true })
  await expect(item).toHaveCount(1)
  await item.hover()
  await expect(item).toHaveAttribute('aria-expanded', 'true')
  const grid = page.getByRole('group', { name: 'Table size' })
  await expect(grid).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '3 rows × 3 columns' })).toBeVisible()
  const cells = grid.locator('span')
  await expect(cells).toHaveCount(36)
  await expect(grid.locator('span.selected')).toHaveCount(9)
  const placement = await grid.evaluate((element, menuBox) => {
    const panel = element.closest('.table-grid-panel')!.getBoundingClientRect()
    return { sideBySide: panel.left >= menuBox.right - 1, topDelta: panel.top }
  }, await menu.boundingBox().then((box) => ({ right: box!.x + box!.width })))
  expect(placement.sideBySide).toBe(true)
  const box = (await grid.boundingBox())!
  const cell = box.width / 6
  await page.mouse.move(box.x + cell * 5.5, box.y + cell * 2.5)
  await expect(cells).toHaveCount(42)
  await page.mouse.move(box.x + cell * 2.5, box.y + cell * 2.5)
  await expect(cells).toHaveCount(36)
  await page.mouse.move(box.x + cell * 5.5, box.y + cell * 5.5)
  await expect(cells).toHaveCount(49)
  await page.mouse.move(box.x + cell * 6.5, box.y + cell * 6.5)
  await expect(cells).toHaveCount(64)
  await page.mouse.move(box.x + cell * 3.5, box.y + cell * 3.5)
  await expect(cells).toHaveCount(36)
  await expect(page.getByRole('status').filter({ hasText: '4 rows × 4 columns' })).toBeVisible()
  await page.mouse.move(box.x + cell * 2.5, box.y + cell * 2.5)
  await page.mouse.move(box.x + cell * 2.5, box.y + cell * 2.5)
  await page.mouse.down()
  await page.mouse.move(box.x + cell * 14, box.y + cell * 14, { steps: 12 })
  await expect(page.getByRole('status').filter({ hasText: '12 rows × 12 columns' })).toBeVisible()
  await expect(cells).toHaveCount(144)
  await page.mouse.up()
  await expect(editor.locator('table tr')).toHaveCount(12)
  await expect(editor.locator('table tr').first().locator('th')).toHaveCount(12)
  await expect(menu).toBeHidden()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await trigger.click()
  await item.hover()
  await expect(page.getByRole('status').filter({ hasText: '3 rows × 3 columns' })).toBeVisible()
  await expect(cells).toHaveCount(36)
  await expect(grid.locator('span.selected')).toHaveCount(9)
  const background = (index: number) => cells.nth(index).evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(await background(0)).not.toBe(await background(35))
  expect(await background(0)).toBe(await background(8))
  expect(await background(35)).toBe(await background(30))
})

test('table size flyout supports keyboard, Escape, limits, localization and disabled tables', async ({ page }) => {
  await setValue(page, '')
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  await trigger.click()
  const item = page.getByRole('menuitem', { name: 'Insert table', exact: true })
  await expect(item).toBeFocused()
  await page.keyboard.press('ArrowRight')
  const grid = page.getByRole('group', { name: 'Table size' })
  await expect(grid).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('status').filter({ hasText: '2 rows × 3 columns' })).toBeVisible()
  await page.keyboard.press('End')
  await expect(page.getByRole('status').filter({ hasText: '2 rows × 12 columns' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(item).toBeFocused()
  await expect(item).toHaveAttribute('aria-expanded', 'false')
  await expect(grid).toBeHidden()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('status').filter({ hasText: '3 rows × 3 columns' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await page.getByRole('button', { name: 'Tabel', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Tabel invoegen' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('group', { name: 'Tabelgrootte' })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: '3 rijen × 3 kolommen' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).locale = 'en'; (element as JigsawMdElement).settings = { disabledFeatures: ['table'] } })
  await expect(trigger).toBeDisabled()
})

test('table size flyout stays inside a small editor', async ({ page }) => {
  await page.locator('jigsaw-md').first().evaluate((element) => { Object.assign((element as HTMLElement).style, { height: '260px', overflow: 'hidden' }) })
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Insert table' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('End')
  for (let count = 0; count < 19; count++) await page.keyboard.press('ArrowDown')
  const result = await page.getByRole('group', { name: 'Table size' }).evaluate((element) => {
    const panel = element.closest('.table-grid-panel') as HTMLElement
    const rect = panel.getBoundingClientRect()
    const clip = (element.getRootNode() as ShadowRoot).host.getBoundingClientRect()
    return { top: rect.top - clip.top, bottom: rect.bottom - clip.bottom, left: rect.left - clip.left, right: rect.right - clip.right }
  })
  expect(result.top).toBeGreaterThanOrEqual(-1)
  expect(result.bottom).toBeLessThanOrEqual(1)
  expect(result.left).toBeGreaterThanOrEqual(-1)
  expect(result.right).toBeLessThanOrEqual(1)
})

test('heading dropdown applies, marks, and toggles heading levels including H4', async ({ page }) => {
  await setValue(page, 'Selected heading')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const trigger = page.getByRole('button', { name: 'Heading', exact: true })
  const item = (level: number) => page.getByRole('menuitemcheckbox', { name: `Heading ${level}` })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(item(1)).toBeFocused()
  await page.keyboard.press('End')
  await expect(item(4)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  await expect(editor.locator('h4')).toHaveText('Selected heading')
  expect(await markdown(page)).toBe('#### Selected heading')
  await expect(trigger).toHaveClass(/active/)
  await trigger.click()
  await expect(item(4)).toHaveAttribute('aria-checked', 'true')
  await expect(item(3)).toHaveAttribute('aria-checked', 'false')
  await item(2).click()
  await expect(editor.locator('h2')).toHaveText('Selected heading')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await trigger.click()
  await expect(item(2)).toHaveAttribute('aria-checked', 'true')
  await item(2).click()
  await expect(editor.locator('p')).toHaveText('Selected heading')
  await expect(trigger).not.toHaveClass(/active/)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(editor.locator('h2')).toHaveText('Selected heading')
})

test('heading menu preserves selection and is unavailable inside tables', async ({ page }) => {
  await setValue(page, 'Heading text')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const trigger = page.getByRole('button', { name: 'Heading', exact: true })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await trigger.click()
  await page.getByRole('menuitemcheckbox', { name: 'Heading 1' }).click()
  await expect(editor.locator('h1')).toHaveText('Heading text')
  await trigger.click()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Insert table' }).click()
  await expect(trigger).toBeDisabled()
  await expect(editor.locator('table')).toHaveCount(1)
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
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('group', { name: 'Table size' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.locator('table')).toHaveCount(1)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(page.getByRole('menuitem', { name: 'Insert table' })).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: 'Add table row' })).toBeEnabled()
})

test('keeps every dropdown scrollable and keyboard-accessible in a constrained editor', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 })
  const host = page.locator('jigsaw-md').first()
  await host.evaluate((element) => {
    Object.assign((element as HTMLElement).style, { width: '850px', height: '160px', overflow: 'hidden' })
  })
  for (const [triggerName, menuName, lastItem] of [
    ['JigsawMD menu', 'JigsawMD', 'About'],
    ['Heading', 'Heading', 'Heading 4'],
    ['Table', 'Table', 'Insert table'],
  ]) {
    const trigger = page.getByRole('button', { name: triggerName, exact: true })
    await trigger.focus()
    await page.keyboard.press('ArrowDown')
    const menu = page.getByRole('menu', { name: menuName, exact: true })
    const dimensions = await menu.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      const host = element.getRootNode() as ShadowRoot
      const clip = host.host.getBoundingClientRect()
      return {
        top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right,
        clipTop: clip.top, clipBottom: clip.bottom, clipLeft: clip.left, clipRight: clip.right,
        scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
      }
    })
    expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight)
    expect(dimensions.top).toBeGreaterThanOrEqual(dimensions.clipTop - 1)
    expect(dimensions.bottom).toBeLessThanOrEqual(dimensions.clipBottom + 1)
    expect(dimensions.left).toBeGreaterThanOrEqual(dimensions.clipLeft - 1)
    expect(dimensions.right).toBeLessThanOrEqual(dimensions.clipRight + 1)
    if (triggerName === 'Table') {
      await expect(menu.locator('[role="menuitem"]')).toHaveCount(9)
      await expect(menu.locator('[role="menuitem"]').first()).toHaveAttribute('aria-haspopup', 'true')
      await expect(page.getByRole('menuitem', { name: 'Insert table', exact: true })).toBeFocused()
      await expect(menu.locator('[role="menuitem"]:not([disabled])')).toHaveCount(1)
    } else {
      await page.keyboard.press('End')
      await expect(menu.getByRole(triggerName === 'Heading' ? 'menuitemcheckbox' : 'menuitem', { name: lastItem, exact: true })).toBeFocused()
      await expect.poll(() => menu.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      if (triggerName === 'JigsawMD menu') {
        await host.evaluate((element) => { (element as HTMLElement).style.height = '230px' })
        await expect.poll(() => menu.evaluate((element) => element.clientHeight)).toBeGreaterThan(dimensions.clientHeight)
        await host.evaluate((element) => { (element as HTMLElement).style.height = '160px' })
        await expect.poll(() => menu.evaluate((element) => element.clientHeight)).toBe(dimensions.clientHeight)
        const focused = menu.getByRole('menuitem', { name: 'About', exact: true })
        await expect(focused).toBeFocused()
        await expect.poll(() => focused.evaluate((element) => {
          const item = element.getBoundingClientRect()
          const bounds = element.parentElement!.getBoundingClientRect()
          return item.top >= bounds.top && item.bottom <= bounds.bottom
        })).toBe(true)
      }
    }
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  }
})

test('keeps dropdowns inside a narrow RTL editor', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const host = page.locator('jigsaw-md').first()
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.locale = 'ar'
    Object.assign(editor.style, { width: '240px', height: '230px', overflow: 'hidden' })
  })
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'Table', exact: true })
  const bounds = await menu.evaluate((element) => {
    const menuBox = element.getBoundingClientRect()
    const clip = (element.getRootNode() as ShadowRoot).host.getBoundingClientRect()
    return { top: menuBox.top - clip.top, bottom: menuBox.bottom - clip.bottom, left: menuBox.left - clip.left, right: menuBox.right - clip.right }
  })
  expect(bounds.top).toBeGreaterThanOrEqual(-1)
  expect(bounds.bottom).toBeLessThanOrEqual(1)
  expect(bounds.left).toBeGreaterThanOrEqual(-1)
  expect(bounds.right).toBeLessThanOrEqual(1)
  await expect(page.getByRole('menuitem', { name: 'Insert table' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  const panel = page.getByRole('group', { name: 'Table size' })
  await expect(panel).toBeFocused()
  const box = await panel.evaluate((element) => {
    const item = element.getRootNode() as ShadowRoot
    const menuBox = item.querySelector('.menu:not([hidden])')!.getBoundingClientRect()
    const rect = element.closest('.table-grid-panel')!.getBoundingClientRect()
    const clip = item.host.getBoundingClientRect()
    return { gap: menuBox.left - rect.right, left: rect.left - clip.left, right: rect.right - clip.right }
  })
  expect(box.left).toBeGreaterThanOrEqual(-1)
  expect(box.right).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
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
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByLabel('Alt text').fill('A landscape')
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByLabel('Image URL')).toHaveValue('https://example.com/image.png')
  await page.locator('#image-dialog [data-image="apply"]').click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')).toHaveAttribute('src', 'https://example.com/image.png')
  expect(await markdown(page)).toContain('![A landscape](https://example.com/image.png)')

  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('img').click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByLabel('Alt text')).toHaveValue('A landscape')
  await page.getByLabel('Alt text').fill('Updated description')
  await page.locator('#image-dialog [data-image="apply"]').click()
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
  await expect(page.locator('#image-dialog [role="alert"]')).toContainText('Try choosing the image again.')
  expect(await page.evaluate(() => (window as unknown as { imageError: string }).imageError)).toBe('Upload failed')
  await page.getByLabel('Alt text').fill('Kept on retry')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).selectImage = () => '/retry.png' })
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByLabel('Image URL')).toHaveValue('/retry.png')
  await expect(page.getByLabel('Alt text')).toHaveValue('Kept on retry')
  await expect(page.locator('#image-dialog .image-upload-failure')).toBeHidden()
})

test('opens the image dialog without providers and retains the standard upload flow', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).selectImage = null })
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByRole('tablist')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Choose or upload image' })).toBeDisabled()
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await expect(page.locator('.image-upload-hint')).toHaveText('Image upload is not configured.')
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).selectImage = () => '/upload.png'
  })
  await expect(page.locator('.image-upload-hint')).toBeHidden()
  await page.getByLabel('Alt text').fill('Uploaded')
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![Uploaded](/upload.png)')
})

test('discovers specific images asynchronously and announces loading and empty results', async ({ page }) => {
  await installImageProvider(page)
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByLabel('Alt text').fill('Still editable')
  await page.evaluate(() => window.imageAvailability(false))
  await expect(page.getByRole('tablist')).toBeHidden()
  await expect(page.getByLabel('Alt text')).toHaveValue('Still editable')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await openSpecificImages(page)
  await expect(page.locator('.image-search-status')).toHaveText('Searching images...')
  await page.evaluate(() => window.imageRequests[0].resolve([]))
  await expect(page.locator('.image-search-status')).toHaveText('No images found.')
  expect(await page.evaluate(() => window.imagePickerEvents)).toEqual([
    { name: 'image-dialog-open', bubbles: true, composed: true },
    { name: 'image-dialog-open', bubbles: true, composed: true },
    { name: 'image-search', bubbles: true, composed: true },
  ])
})

test('searches and inserts specific images at the saved selection with editable alt text', async ({ page }) => {
  await setValue(page, 'before after')
  await installImageProvider(page)
  await page.getByRole('textbox', { name: 'Markdown editor' }).evaluate((element) => {
    element.focus()
    const text = element.querySelector('p')!.firstChild!
    document.getSelection()!.setBaseAndExtent(text, 7, text, 7)
  })
  await openSpecificImages(page)
  await page.getByLabel('Search specific images').fill('landscape')
  expect(await page.evaluate(() => window.imageRequests.map(({ query }) => query))).toEqual(['', 'landscape'])
  await page.evaluate(() => window.imageRequests[1].resolve([{ alt: 'Landscape', url: '/landscape.png' }]))
  await expect(page.locator('.image-search-status')).toHaveText('1 image found.')
  await page.getByRole('button', { name: 'Landscape (/landscape.png)', exact: true }).click()
  await expect(page.getByLabel('Image URL')).toHaveValue('/landscape.png')
  await expect(page.getByLabel('Image URL')).toHaveAttribute('readonly', '')
  await expect(page.getByLabel('Alt text')).toHaveValue('Landscape')
  await expect(page.getByLabel('Alt text')).toBeFocused()
  await page.getByLabel('Alt text').fill('Adjusted landscape')
  expect(await markdown(page)).toBe('before after')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toBe('before ![Adjusted landscape](/landscape.png)after')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('before after')
})

test('replaces an existing image with a specific result without inserting a second image', async ({ page }) => {
  await mockImages(page, /\/(?:old|new)\.png$/)
  await setValue(page, '![Old description](/old.png)')
  await installImageProvider(page)
  const image = page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')
  await image.click()
  await openSpecificImages(page)
  await expect(page.getByLabel('Alt text')).toHaveValue('Old description')
  await page.evaluate(() => window.imageRequests[0].resolve([{ alt: 'New description', url: '/new.png' }]))
  await page.getByRole('button', { name: 'New description (/new.png)', exact: true }).click()
  await page.getByLabel('Alt text').fill('Edited description')
  await page.locator('#image-dialog [data-image="apply"]').click()
  await expect(image).toHaveCount(1)
  expect(await markdown(page)).toBe('![Edited description](/new.png)')
  await image.click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByLabel('Alt text').fill('Alt-only edit')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toBe('![Alt-only edit](/new.png)')
})

test('reports image availability and search failures, validates results, and supports retry', async ({ page }) => {
  await installImageProvider(page)
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.evaluate(() => window.failImageAvailability(new Error('Image availability failed')))
  await expect(page.locator('#image-dialog .error')).toHaveText('Image availability failed')
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await openSpecificImages(page)
  await page.evaluate(() => window.imageRequests[0].reject(new Error('Image search failed')))
  await expect(page.locator('#image-dialog .error')).toHaveText('Image search failed')
  await expect(page.locator('.image-search-status')).toBeEmpty()
  await page.getByLabel('Search specific images').fill('retry')
  await page.evaluate(() => window.imageRequests[1].resolve([{ url: '/missing-alt.png' }] as CustomImage[]))
  await expect(page.locator('#image-dialog .error')).toContainText('alt and url strings')
  await page.getByLabel('Search specific images').press('Enter')
  await page.evaluate(() => window.imageRequests[2].resolve([]))
  await expect(page.locator('.image-search-status')).toHaveText('No images found.')
  await expect(page.locator('#image-dialog .error')).toBeEmpty()
  await expect(page.locator('.shell > .status')).toBeEmpty()
  expect(await page.evaluate(() => window.imagePickerErrors)).toEqual([
    'Image availability failed',
    'Image search failed',
    'The image search response must be a list of images with alt and url strings.',
  ])
})

test('reports a missing image search provider', async ({ page }) => {
  await page.evaluate(() => {
    document.querySelector('jigsaw-md')!.addEventListener('image-dialog-open', (event) => {
      event.detail.respondWith(true)
    })
  })
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('tab', { name: 'Specific', exact: true }).click()
  await expect(page.locator('#image-dialog .error')).toHaveText('No specific image search provider responded.')
  await expect(page.locator('.image-search-status')).toBeEmpty()
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
})

test('rejects unsafe specific image URLs and allows decorative images with empty alt text', async ({ page }) => {
  await setValue(page, '')
  await installImageProvider(page)
  await openSpecificImages(page)
  await page.evaluate(() => window.imageRequests[0].resolve([
    { alt: 'Unsafe', url: 'javascript:alert(1)' },
    { alt: '', url: '/decorative.png' },
  ]))
  await page.getByRole('button', { name: 'Unsafe (javascript:alert(1))', exact: true }).click()
  await expect(page.locator('#image-dialog .error')).toHaveText('The image search provider returned an invalid URL.')
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await page.getByRole('button', { name: '(/decorative.png)', exact: true }).click()
  await expect(page.getByLabel('Alt text')).toHaveValue('')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toBe('![](/decorative.png)')
})

test('ignores stale image results and failures, including across cancelled dialog sessions', async ({ page }) => {
  await installImageProvider(page)
  await openSpecificImages(page)
  await page.getByLabel('Search specific images').fill('new')
  await page.evaluate(() => {
    window.imageRequests[1].resolve([{ alt: 'Current', url: '/current.png' }])
    window.imageRequests[0].reject(new Error('Stale failure'))
  })
  await expect(page.getByRole('button', { name: 'Current (/current.png)', exact: true })).toBeVisible()
  await expect(page.locator('#image-dialog .error')).toBeEmpty()
  await page.getByLabel('Search specific images').fill('old session')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.locator('#image-dialog')).toBeHidden()
  await openSpecificImages(page)
  await page.evaluate(() => {
    window.imageRequests[2].resolve([{ alt: 'Stale', url: '/stale.png' }])
    window.imageRequests[3].resolve([{ alt: 'Fresh', url: '/fresh.png' }])
  })
  await expect(page.getByRole('button', { name: 'Fresh (/fresh.png)', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stale (/stale.png)', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => window.imagePickerErrors)).toEqual([])
})

test('operates image tabs, search retries, and results using the keyboard', async ({ page }) => {
  await installImageProvider(page)
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.evaluate(() => window.imageAvailability(true))
  await page.getByRole('tab', { name: 'Standard', exact: true }).focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toBeFocused()
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Search specific images')).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.imageRequests.map(({ query }) => query))).toEqual(['', ''])
  await page.evaluate(() => window.imageRequests[1].resolve([{ alt: 'Keyboard', url: '/keys.png' }]))
  await expect(page.getByRole('button', { name: 'Keyboard (/keys.png)', exact: true })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Keyboard (/keys.png)', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Alt text')).toBeFocused()
  await page.getByRole('tab', { name: 'Specific', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('tab', { name: 'Standard', exact: true })).toBeFocused()
  await expect(page.getByLabel('Search specific images')).toBeHidden()
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![Keyboard](/keys.png)')
})

test('protects image lookup across late availability, document replacement, and reconnection', async ({ page }) => {
  await installImageProvider(page)
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.evaluate(() => { window.oldImageAvailability = window.imageAvailability })
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.evaluate(() => window.oldImageAvailability(true))
  await expect(page.getByRole('tablist')).toBeHidden()
  await page.evaluate(() => window.imageAvailability(true))
  await page.getByRole('tab', { name: 'Specific', exact: true }).click()
  await setValue(page, 'Replacement')
  await page.evaluate(() => window.imageRequests[0].resolve([{ alt: 'Old', url: '/old.png' }]))
  await expect(page.locator('#image-dialog .error')).toHaveText('The document changed before the image was ready.')
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  expect(await markdown(page)).toBe('Replacement')
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await openSpecificImages(page)
  await page.locator('jigsaw-md').evaluate((element) => {
    element.remove()
    document.body.append(element)
  })
  await expect(page.locator('#image-dialog')).toBeHidden()
  await openSpecificImages(page)
  await page.evaluate(() => {
    window.imageRequests[1].reject(new Error('Disconnected'))
    window.imageRequests[2].resolve([{ alt: 'Reconnected', url: '/reconnected.png' }])
  })
  await page.getByRole('button', { name: 'Reconnected (/reconnected.png)', exact: true }).click()
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![Reconnected](/reconnected.png)')
  expect(await page.evaluate(() => window.imagePickerErrors)).toEqual(['The document changed before the image was ready.'])
})

test('keeps the standard upload independent of superseded specific image searches', async ({ page }) => {
  await installImageProvider(page)
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).selectImage = () => new Promise((resolve) => {
      Object.assign(window, { resolveImage: resolve })
    })
  })
  await openSpecificImages(page)
  await page.getByRole('tab', { name: 'Standard', exact: true }).click()
  await page.getByLabel('Alt text').fill('Uploaded image')
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toBeDisabled()
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await page.evaluate(() => {
    window.imageRequests[0].resolve([{ alt: 'Outdated result', url: '/outdated.png' }])
    ;(window as unknown as { resolveImage(url: string): void }).resolveImage('/upload.png')
  })
  await expect(page.getByLabel('Image URL')).toHaveValue('/upload.png')
  await expect(page.getByLabel('Alt text')).toHaveValue('Uploaded image')
  await expect(page.getByRole('tab', { name: 'Specific', exact: true })).toBeEnabled()
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![Uploaded image](/upload.png)')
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
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await page.locator('#image-dialog').getByRole('button', { name: 'Close dialog' }).click()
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
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.locator('#image-dialog')).not.toBeVisible()

  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await page.evaluate(() => (window as unknown as { resolveFirstImage(url: string): void }).resolveFirstImage('https://example.com/old.png'))
  await expect(page.getByRole('button', { name: 'Choose or upload image' })).toBeDisabled()
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await page.evaluate(() => (window as unknown as { resolveSecondImage(url: string): void }).resolveSecondImage('https://example.com/new.png'))
  await expect(page.getByLabel('Image URL')).toHaveValue('https://example.com/new.png')
  await page.getByLabel('Alt text').fill('New image')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![New image](https://example.com/new.png)')
})

test('link dialog validation and handlers survive reconnection', async ({ page }) => {
  await setValue(page, 'link text')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link URL').fill('javascript:alert(1)')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  await expect(page.locator('#link-dialog .error')).toContainText('valid')
  expect(await markdown(page)).toBe('link text')
  await page.locator('#link-dialog').getByRole('button', { name: 'Close dialog' }).click()

  await page.locator('jigsaw-md').evaluate((element) => {
    element.remove()
    document.body.append(element)
  })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link URL').fill('https://example.com')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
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

test('starts the toolbar with a compact, keyboard-accessible logo menu', async ({ page }) => {
  const toolbar = page.getByRole('group', { name: 'Formatting toolbar' })
  const trigger = toolbar.getByRole('button', { name: 'JigsawMD menu' })
  const brand = trigger.locator('img')
  await expect(brand).toBeVisible()
  await expect(brand).toHaveAttribute('src', /^data:image\/svg\+xml/)
  await expect(trigger.locator('svg')).toHaveCount(0)
  expect(await brand.evaluate((element) => ({
    first: element.closest('.menu-wrap') === element.closest('.toolbar')!.firstElementChild,
    loaded: (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0,
  }))).toEqual({ first: true, loaded: true })
  const brandBox = (await brand.boundingBox())!
  const bold = page.getByRole('button', { name: 'Bold', exact: true })
  const boldBox = (await bold.boundingBox())!
  expect(brandBox.width).toBe(28)
  expect(brandBox.height).toBe(28)
  expect(brandBox.x + brandBox.width).toBeLessThanOrEqual(boldBox.x)
  expect(Math.abs(brandBox.y + brandBox.height / 2 - boldBox.y - boldBox.height / 2)).toBeLessThan(1)
  await setValue(page, 'Keyboard formatting')
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.keyboard.press('ControlOrMeta+A')
  await bold.focus()
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await bold.focus()
  await page.keyboard.press('Enter')
  expect(await markdown(page)).toBe('**Keyboard formatting**')
})

test('keeps branded toolbars within narrow layouts and isolates logos across instances', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  const toolbars = page.getByRole('group', { name: 'Formatting toolbar' })
  await expect(toolbars).toHaveCount(2)
  for (const toolbar of await toolbars.all()) {
    const brand = toolbar.getByRole('button', { name: 'JigsawMD menu' }).locator('img')
    await expect(brand).toBeVisible()
    await expect(brand).toHaveAttribute('src', /^data:image\/svg\+xml/)
    const box = (await toolbar.boundingBox())!
    const brandBox = (await brand.boundingBox())!
    expect(brandBox.x).toBeGreaterThanOrEqual(box.x)
    expect(brandBox.y).toBeGreaterThanOrEqual(box.y)
    expect(brandBox.height).toBe(28)
    const outside = await toolbar.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return [...element.querySelectorAll('button, img')].filter((child) => {
        const rect = child.getBoundingClientRect()
        return rect.width > 0 && (rect.left < bounds.left || rect.right > bounds.right || rect.bottom > bounds.bottom)
      }).length
    })
    expect(outside).toBe(0)
    const saveBox = (await toolbar.getByRole('button', { name: 'Save' }).boundingBox())!
    expect(saveBox.y).toBeGreaterThan(brandBox.y)
  }
})

test('separates toolbar groups in the requested order and wraps without clipping', async ({ page }) => {
  const toolbar = page.getByRole('group', { name: 'Formatting toolbar' })
  const groups = toolbar.locator('.toolbar-group')
  await expect(groups).toHaveCount(4)
  const details = await groups.evaluateAll((elements) => elements.map((element) => ({
    label: element.getAttribute('aria-label'),
    buttons: [...element.querySelectorAll(':scope > button, :scope > .menu-wrap > button')]
      .map((button) => button.getAttribute('aria-label')),
    border: getComputedStyle(element).borderLeftWidth,
  })))
  expect(details).toEqual([
    { label: 'Inline formatting, links, and headings', buttons: ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Inline code', 'Edit link', 'Heading'], border: '0px' },
    { label: 'Lists, tables, and images', buttons: ['Bulleted list', 'Numbered list', 'Table', 'Insert image'], border: '1px' },
    { label: 'Blockquotes and code blocks', buttons: ['Blockquote', 'Code block'], border: '1px' },
    { label: 'History', buttons: ['Undo', 'Redo', 'Find and replace'], border: '1px' },
  ])
  expect(await groups.last().evaluate((element) =>
    [...element.nextElementSibling!.querySelectorAll('button')].map((button) => button.dataset.action ?? (button.hasAttribute('data-fullscreen') ? 'fullscreen' : ''))))
    .toEqual(['submit', 'fullscreen'])
  const separators = await groups.evaluateAll((elements) => elements.slice(1).map((element) => {
    const style = getComputedStyle(element)
    return [style.borderLeftColor, style.marginLeft, style.paddingLeft]
  }))
  expect(separators[2]).toEqual(separators[0])
  expect(separators[2]).toEqual(separators[1])
  for (const width of [320, 180]) {
    await page.setViewportSize({ width, height: 720 })
    const layout = await toolbar.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return [...element.querySelectorAll<HTMLButtonElement>('.toolbar-group > button, .toolbar-group > .menu-wrap > button')]
        .filter((button) => !button.hidden)
        .map((button) => {
          const box = button.getBoundingClientRect()
          return box.left >= bounds.left && box.right <= bounds.right && box.bottom <= bounds.bottom
        })
    })
    expect(layout.every(Boolean)).toBe(true)
    const firstBox = (await groups.first().boundingBox())!
    const lastBox = (await groups.last().boundingBox())!
    expect(lastBox.y).toBeGreaterThan(firstBox.y)
  }
})

test('navigates the logo menu and restores focus from Settings and About', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused()
  await expect(page.getByRole('menuitem', { name: 'Settings' }).locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByRole('menuitem', { name: 'About' }).locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(trigger.locator('svg')).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(page.getByRole('menuitem', { name: 'About' })).toBeFocused()
  await page.keyboard.press('Enter')
  const about = page.getByRole('dialog', { name: 'About JigsawMD' })
  await expect(about).toBeVisible()
  await expect(about.getByRole('img', { name: 'Front Crafter' })).toBeVisible()
  await expect(about).toContainText('Created by Front Crafter · Carl Giesberts')
  await expect(about).toContainText(`Version ${version}`)
  const [logoBox, versionBox] = await Promise.all([about.getByRole('img', { name: 'Front Crafter' }).boundingBox(), about.locator('.about-version').boundingBox()])
  expect(versionBox!.x).toBeGreaterThan(logoBox!.x + logoBox!.width - 1)
  expect(Math.abs((versionBox!.y + versionBox!.height / 2) - (logoBox!.y + logoBox!.height / 2))).toBeLessThan(logoBox!.height)
  await expect(about.getByRole('link', { name: 'JigsawMD on GitHub' })).toHaveAttribute('href', 'https://github.com/Soesah/JigsawMD')
  await expect(about.getByRole('button', { name: 'Close dialog' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(about).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByLabel('Appearance')).toBeFocused()
  await settings.getByRole('button', { name: 'Close dialog' }).click()
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
})

test('closes every dialog with an accessible non-submitting X in both themes', async ({ page }) => {
  await setValue(page, 'Unchanged')
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).selectImage = () => '/image.png'
  })
  for (const theme of ['light', 'dark'] as const) {
    await page.locator('jigsaw-md').evaluate((element, value) => {
      ;(element as JigsawMdElement).theme = value
    }, theme)
    for (const name of ['Edit link', 'Edit image', 'Settings', 'About JigsawMD']) {
      const trigger = name === 'Edit link' ? 'Edit link' : name === 'Edit image' ? 'Insert image' : 'JigsawMD menu'
      await page.getByRole('textbox', { name: 'Markdown editor' }).focus()
      await page.getByRole('button', { name: trigger, exact: true }).click()
      if (name === 'Settings' || name === 'About JigsawMD') {
        await page.getByRole('menuitem', { name: name === 'Settings' ? 'Settings' : 'About' }).click()
      }
      const dialog = page.getByRole('dialog', { name })
      const close = dialog.getByRole('button', { name: 'Close dialog' })
      await expect(close).toHaveAttribute('type', 'button')
      await expect(close.locator('svg')).toHaveAttribute('aria-hidden', 'true')
      await expect(dialog.getByRole('button', { name: /^(Cancel|Close)$/ })).toHaveCount(0)
      const position = await close.evaluate((button) => {
        const bounds = button.getBoundingClientRect()
        const dialogBounds = button.closest('dialog')!.getBoundingClientRect()
        return { top: bounds.top - dialogBounds.top, right: dialogBounds.right - bounds.right }
      })
      expect(position.top).toBeGreaterThanOrEqual(20)
      expect(position.top).toBeLessThanOrEqual(22)
      expect(position.right).toBeGreaterThanOrEqual(20)
      expect(position.right).toBeLessThanOrEqual(22)
      await close.hover()
      await expect(close).toHaveCSS('background-color', theme === 'light' ? 'rgb(230, 235, 240)' : 'rgb(48, 54, 61)')
      if (name === 'Edit link') {
        await page.getByLabel('Link text').fill('Changed')
        await page.getByLabel('Link URL').fill('/changed')
      } else if (name === 'Edit image') {
        await page.getByRole('button', { name: 'Choose or upload image' }).click()
        await page.getByLabel('Alt text').fill('Changed')
        await expect(page.locator('#image-dialog [data-image="apply"]')).toBeEnabled()
      }
      await close.focus()
      await page.keyboard.press('Tab')
      await close.focus()
      await expect(close).toBeFocused()
      await expect(close).toHaveCSS('outline-style', 'solid')
      await page.keyboard.press('Enter')
      await expect(dialog).toBeHidden()
      if (name === 'Edit link' || name === 'Edit image') {
        await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toBeFocused()
      } else {
        await expect(page.getByRole('button', { name: trigger, exact: true })).toBeFocused()
      }
      expect(await markdown(page)).toBe('Unchanged')
      await page.getByRole('button', { name: trigger, exact: true }).click()
      if (name === 'Settings' || name === 'About JigsawMD') {
        await page.getByRole('menuitem', { name: name === 'Settings' ? 'Settings' : 'About' }).click()
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  }
})

test('keeps logo and table menus exclusive and closes them on outside interaction or reconnect', async ({ page }) => {
  const logo = page.getByRole('button', { name: 'JigsawMD menu' })
  const table = page.getByRole('button', { name: 'Table', exact: true })
  await logo.click()
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeHidden()
  await expect(logo).toBeFocused()
  await logo.click()
  await table.click()
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeHidden()
  await expect(page.getByRole('menu', { name: 'Table' })).toBeVisible()
  await logo.click()
  await expect(page.getByRole('menu', { name: 'Table' })).toBeHidden()
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeHidden()
  await logo.click()
  await page.locator('jigsaw-md').evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(logo).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeHidden()
  await logo.click()
  await expect(page.getByRole('menu', { name: 'JigsawMD' })).toBeVisible()
})

test('applies system, dark and light appearance to the editor, menus, and dialogs', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  const host = page.locator('jigsaw-md')
  await expect(host).toHaveAttribute('data-color-scheme', 'light')
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  const appearance = page.getByLabel('Appearance')
  await expect(appearance).toHaveValue('system')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(host).toHaveAttribute('data-color-scheme', 'dark')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(appearance).toHaveCSS('color', 'rgb(36, 41, 47)')
  await appearance.selectOption('light')
  await expect(host).toHaveAttribute('data-color-scheme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(host).toHaveAttribute('data-color-scheme', 'light')
  await appearance.selectOption('dark')
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toHaveCSS('color', 'rgb(230, 237, 243)')
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(page.getByRole('menu', { name: 'Table' })).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit link' })).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(page.getByLabel('Link URL')).toHaveCSS('background-color', 'rgb(255, 248, 190)')
  await page.getByRole('dialog', { name: 'Edit link' }).getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit image' })).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await page.getByRole('dialog', { name: 'Edit image' }).getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'About' }).click()
  await expect(page.getByRole('dialog', { name: 'About JigsawMD' })).toHaveCSS('background-color', 'rgb(13, 17, 23)')
})

test('loads bundled Ubuntu for interface controls while document text inherits its font', async ({ page }) => {
  await setValue(page, 'Document with `code`')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const loaded = await page.evaluate(async () => {
    const faces = await document.fonts.load('14px "JigsawMD Ubuntu"')
    return faces.map((face) => ({ family: face.family.replaceAll('"', ''), status: face.status, weight: face.weight }))
  })
  expect(loaded).toEqual([{ family: 'JigsawMD Ubuntu', status: 'loaded', weight: '400' }])
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toHaveCSS('font-family', /JigsawMD Ubuntu/)
  const inheritedFamily = await page.locator('jigsaw-md').evaluate((element) => getComputedStyle(element).fontFamily)
  await expect(editor).toHaveCSS('font-family', inheritedFamily)
  await expect(editor.locator('code')).toHaveCSS('font-family', /ui-monospace/)
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toHaveCSS('font-family', /JigsawMD Ubuntu/)
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(page.getByLabel('Appearance')).toHaveCSS('font-family', /JigsawMD Ubuntu/)
  const count = await page.evaluate(() => {
    const another = document.createElement('jigsaw-md')
    document.body.append(another)
    another.remove()
    document.body.append(another)
    return [...document.fonts].filter((face) => face.family.replaceAll('"', '') === 'JigsawMD Ubuntu').length
  })
  expect(count).toBe(1)
})

test('inherits live page typography per editor while keeping interface and code fonts', async ({ page }) => {
  await page.evaluate(() => {
    const first = document.querySelector('jigsaw-md')!
    const parent = first.parentElement!
    Object.assign(parent.style, {
      fontFamily: 'Georgia, serif', fontSize: '19px', fontWeight: '600', lineHeight: '1.8',
      fontStyle: 'italic', fontStretch: 'condensed', letterSpacing: '1.2px', wordSpacing: '2px',
    })
    first.value = '# Heading\n\nText with `code`'
    const wrapper = document.createElement('section')
    Object.assign(wrapper.style, { fontFamily: 'Verdana, sans-serif', fontSize: '17px', lineHeight: '1.4' })
    const second = document.createElement('jigsaw-md')
    second.value = 'Second'
    wrapper.append(second)
    document.body.append(wrapper)
  })
  const first = page.locator('jigsaw-md').first()
  const second = page.locator('jigsaw-md').nth(1)
  const textProperties = ['font-family', 'font-size', 'font-weight', 'line-height', 'font-style', 'font-stretch', 'letter-spacing', 'word-spacing']
  const styles = async (target: typeof first, selector: string | null) => target.evaluate((element, args) => {
    const node = args.selector ? element.querySelector(args.selector)! : element
    const computed = getComputedStyle(node)
    return Object.fromEntries(args.properties.map((property) => [property, computed.getPropertyValue(property)]))
  }, { selector, properties: textProperties })
  const firstEditor = first.getByRole('textbox', { name: 'Markdown editor' })
  const secondEditor = second.getByRole('textbox', { name: 'Markdown editor' })
  expect(await styles(first, '.editor')).toEqual(await styles(first, null))
  expect(await styles(second, '.editor')).toEqual(await styles(second, null))
  await expect(firstEditor).toHaveCSS('font-size', '19px')
  await expect(secondEditor).toHaveCSS('font-size', '17px')
  await expect(firstEditor.locator('h1')).toHaveCSS('font-size', '38px')
  await expect(firstEditor.locator('code')).toHaveCSS('font-family', /ui-monospace/)
  await expect(first.getByRole('button', { name: 'Bold', exact: true })).toHaveCSS('font-family', /JigsawMD Ubuntu/)
  await expect(first.getByRole('button', { name: 'Bold', exact: true })).toHaveCSS('font-size', '14px')
  await expect(first.getByRole('button', { name: 'Bold', exact: true })).toHaveCSS('font-style', 'normal')
  await first.evaluate((element) => {
    element.parentElement!.style.fontSize = '23px'
    element.parentElement!.style.fontFamily = 'Tahoma, sans-serif'
    ;(element as HTMLElement).style.lineHeight = '2'
  })
  expect(await styles(first, '.editor')).toEqual(await styles(first, null))
  await expect(firstEditor).toHaveCSS('font-size', '23px')
  await expect(firstEditor).toHaveCSS('line-height', '46px')
  await expect(secondEditor).toHaveCSS('font-size', '17px')
  await first.getByRole('button', { name: 'JigsawMD menu' }).click()
  await first.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(first.getByRole('dialog', { name: 'Settings' })).toHaveCSS('font-family', /JigsawMD Ubuntu/)
  await expect(first.getByLabel('Language', { exact: true })).toHaveCSS('font-size', '14px')
  await first.getByRole('button', { name: 'Close dialog' }).click()
  await first.evaluate((element) => {
    element.classList.add('typography-override')
    const style = document.createElement('style')
    style.textContent = 'jigsaw-md.typography-override::part(editor) { font-size: 25px; }'
    document.head.append(style)
  })
  await expect(firstEditor).toHaveCSS('font-size', '25px')
  await expect(secondEditor).toHaveCSS('font-size', '17px')
})

test('emits typed user settings changes, preserves host semantics, and isolates instances', async ({ page }) => {
  await page.evaluate(() => {
    const first = document.querySelector('jigsaw-md')!
    const second = document.createElement('jigsaw-md')
    document.body.append(second)
    const events: { theme: string; spellcheck: boolean; bubbles: boolean; composed: boolean }[] = []
    document.addEventListener('settings-change', (event) => {
      if (event instanceof CustomEvent) events.push({ ...event.detail, bubbles: event.bubbles, composed: event.composed })
    })
    Object.assign(window, { settingsEvents: events })
    first.theme = 'dark'
    first.editorSpellcheck = false
    first.settings = { disabledFeatures: ['image'] }
  })
  const first = page.locator('jigsaw-md').first()
  const second = page.locator('jigsaw-md').nth(1)
  await expect(first).toHaveAttribute('data-color-scheme', 'dark')
  await expect(first.getByRole('textbox', { name: 'Markdown editor' })).toHaveAttribute('spellcheck', 'false')
  expect(await second.evaluate((element) => ({ theme: (element as JigsawMdElement).theme, spellcheck: (element as JigsawMdElement).editorSpellcheck }))).toEqual({ theme: 'system', spellcheck: true })
  expect(await page.evaluate(() => (window as unknown as { settingsEvents: unknown[] }).settingsEvents)).toEqual([])
  await first.getByRole('button', { name: 'JigsawMD menu' }).click()
  await first.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(first.getByLabel('Appearance')).toHaveValue('dark')
  await expect(first.getByLabel('Enable spellcheck')).not.toBeChecked()
  await first.getByLabel('Appearance').selectOption('light')
  await first.getByLabel('Enable spellcheck').check()
  expect(await page.evaluate(() => (window as unknown as { settingsEvents: unknown[] }).settingsEvents)).toEqual([
    { theme: 'light', spellcheck: false, disabledFeatures: ['image'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false, bubbles: true, composed: true },
    { theme: 'light', spellcheck: true, disabledFeatures: ['image'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false, bubbles: true, composed: true },
  ])
  expect(await first.evaluate((element) => ({ theme: (element as JigsawMdElement).theme, spellcheck: (element as JigsawMdElement).editorSpellcheck }))).toEqual({ theme: 'light', spellcheck: true })
  await expect(first.getByRole('textbox', { name: 'Markdown editor' })).toHaveAttribute('spellcheck', 'true')
  await first.evaluate((element) => {
    ;(element as JigsawMdElement).theme = 'system'
    ;(element as JigsawMdElement).editorSpellcheck = false
    element.remove()
    document.body.prepend(element)
  })
  expect(await first.evaluate((element) => ({ theme: (element as JigsawMdElement).theme, spellcheck: (element as JigsawMdElement).editorSpellcheck }))).toEqual({ theme: 'system', spellcheck: false })
  expect(await page.evaluate(() => (window as unknown as { settingsEvents: unknown[] }).settingsEvents)).toHaveLength(2)
})

test('supports settings assigned before registration and rejects invalid preferences', async ({ page }) => {
  await page.route('**/settings-pre-upgrade', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<jigsaw-md></jigsaw-md>
      <script>const e = document.querySelector('jigsaw-md'); e.settings = {theme: 'light', disabledFeatures: ['image'], enableUnderline: true, allowImgTag: true}; e.theme = 'dark'; e.editorSpellcheck = false</script>
      <script type="module" src="/src/index.ts"></script>`,
  }))
  await page.goto('/settings-pre-upgrade')
  const editor = page.locator('jigsaw-md')
  await expect(editor).toHaveAttribute('data-color-scheme', 'dark')
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toHaveAttribute('spellcheck', 'false')
  expect(await editor.evaluate((element) => ({
    enableUnderline: (element as JigsawMdElement).settings.enableUnderline,
    allowImgTag: (element as JigsawMdElement).settings.allowImgTag,
  }))).toEqual({ enableUnderline: true, allowImgTag: true })
  const errors = await editor.evaluate((element) => {
    const results: boolean[] = []
    try { Reflect.set(element, 'theme', 'sepia') } catch (error) { results.push(error instanceof TypeError) }
    try { Reflect.set(element, 'editorSpellcheck', 'yes') } catch (error) { results.push(error instanceof TypeError) }
    return results
  })
  expect(errors).toEqual([true, true])
})

test('merges and validates settings atomically without exposing mutable state', async ({ page }) => {
  const result = await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    let inputs = 0
    let events = 0
    editor.addEventListener('input', () => inputs++)
    editor.addEventListener('settings-change', () => events++)
    editor.settings = { theme: 'dark', disabledFeatures: ['image', 'table', 'image'] }
    editor.settings = { spellcheck: false }
    const copy = editor.settings
    copy.disabledFeatures.push('bold')
    const errors: boolean[] = []
    for (const invalid of [null, { theme: 'light', disabledFeatures: ['unknown'] }, { spellcheck: 1 }, { extra: true }, { theme: undefined }, { disabledFeatures: Array(1) }, { theme: 'light', locale: 'bad_tag' }, { enableUnderline: 'yes' }, { allowImgTag: null }]) {
      try { Reflect.set(editor, 'settings', invalid) } catch (error) { errors.push(error instanceof TypeError) }
    }
    const saved = editor.settings
    editor.theme = 'light'
    editor.editorSpellcheck = true
    return { saved, current: editor.settings, errors, inputs, events }
  })
  expect(result).toEqual({
    saved: { theme: 'dark', spellcheck: false, disabledFeatures: ['image', 'table'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false },
    current: { theme: 'light', spellcheck: true, disabledFeatures: ['image', 'table'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false },
    errors: [true, true, true, true, true, true, true, true, true], inputs: 0, events: 0,
  })
  const second = await page.evaluate(() => {
    const editor = document.createElement('jigsaw-md')
    editor.settings = { disabledFeatures: ['bold'] }
    document.body.append(editor)
    const settings = editor.settings
    editor.remove()
    document.body.append(editor)
    return { settings, reconnected: editor.settings }
  })
  expect(second).toEqual({
    settings: { theme: 'system', spellcheck: true, disabledFeatures: ['bold'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false },
    reconnected: { theme: 'system', spellcheck: true, disabledFeatures: ['bold'], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false },
  })
  await expect(page.locator('jigsaw-md').nth(1).getByRole('button', { name: 'Bold', exact: true })).toBeDisabled()
  await expect(page.locator('jigsaw-md').first().getByRole('button', { name: 'Bold', exact: true })).toBeEnabled()
})

test('blocks disabled controls and typing shortcuts while allowing removal and undo', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, 'keep')
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await host.evaluate((element) => {
    ;(element as JigsawMdElement).settings = { enableUnderline: true, disabledFeatures: [
      'bold', 'italic', 'underline', 'strike', 'inline-code', 'heading', 'bullet-list', 'ordered-list',
      'blockquote', 'code-block', 'link', 'image', 'table',
    ] }
  })
  for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Inline code', 'Heading', 'Bulleted list', 'Numbered list', 'Blockquote', 'Code block', 'Edit link', 'Insert image', 'Table']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
  }
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('keep')
  for (const text of ['# heading', '- list', '1. list', '> quote', '``` code', '**bold**', '*italic*', '~~strike~~', '`code`']) {
    await setValue(page, '')
    await editor.click()
    await page.keyboard.type(text)
    await expect(editor.locator('h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,strong,em,del,code')).toHaveCount(0)
    await expect(editor).toHaveText(text)
  }
  await setValue(page, 'plain')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('ControlOrMeta+B')
  await page.keyboard.press('ControlOrMeta+I')
  await expect(editor.locator('strong,em')).toHaveCount(0)
  await setValue(page, '**existing**')
  await editor.locator('strong').click()
  await page.keyboard.press('ControlOrMeta+A')
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+B')
  expect(await markdown(page)).toBe('existing')
  await setValue(page, '> existing quote')
  await editor.locator('blockquote').click()
  await expect(page.getByRole('button', { name: 'Blockquote' })).toBeEnabled()
  await page.getByRole('button', { name: 'Blockquote' }).click()
  expect(await markdown(page)).toBe('existing quote')
})

test('removes each active inline element at the caret without moving the caret', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: true } })
  const formats = [
    { name: 'Bold', tag: 'strong', source: '**hello**', other: '**other**' },
    { name: 'Italic', tag: 'em', source: '*hello*', other: '*other*' },
    { name: 'Underline', tag: 'u', source: '<u>hello</u>', other: '<u>other</u>' },
    { name: 'Strikethrough', tag: 'del', source: '~~hello~~', other: '~~other~~' },
    { name: 'Inline code', tag: 'code', source: '`hello`', other: '`other`' },
  ]
  for (const { name, tag, source, other } of formats) {
    for (const offset of [0, 2, 5]) {
      await setValue(page, `before ${source} after ${other}`)
      await editor.locator(tag).first().evaluate((mark, position) => {
        const text = mark.firstChild!
        ;(mark.closest('[contenteditable]') as HTMLElement).focus()
        document.getSelection()!.setBaseAndExtent(text, position, text, position)
      }, offset)
      const button = page.getByRole('button', { name, exact: true })
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await button.click()
      await expect(editor.locator(tag)).toHaveCount(1)
      await expect(editor.locator(tag)).toHaveText('other')
      await expect(editor).toHaveText('before hello after other')
      expect(await editor.evaluate(() => {
        const selection = document.getSelection()!
        return { text: selection.anchorNode?.textContent, offset: selection.anchorOffset, collapsed: selection.isCollapsed }
      })).toEqual({ text: 'hello', offset, collapsed: true })
    }
  }
})

test('retains nested formatting, history, disabled-feature removal and shortcut behavior at the caret', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['bold'] } })
  await setValue(page, '**before *nested* after** and **other**')
  await editor.locator('strong em').evaluate((mark) => {
    const text = mark.firstChild!
    ;(mark.closest('[contenteditable]') as HTMLElement).focus()
    document.getSelection()!.setBaseAndExtent(text, 3, text, 3)
  })
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+B')
  await expect(editor.locator('strong')).toHaveCount(1)
  await expect(editor.locator('em')).toHaveText('nested')
  await page.keyboard.type('X')
  await expect(editor.locator('em')).toHaveText('nesXted')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(editor.locator('em')).toHaveText('nested')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(editor.locator('strong')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect(editor.locator('strong')).toHaveCount(1)
})

test('keeps element-boundary carets and partial-range formatting behavior', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, '**before *nested* after**')
  await editor.locator('strong').evaluate((mark) => {
    ;(mark.closest('[contenteditable]') as HTMLElement).focus()
    document.getSelection()!.setBaseAndExtent(mark, 1, mark, 1)
  })
  const bold = page.getByRole('button', { name: 'Bold', exact: true })
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await bold.click()
  expect(await editor.evaluate(() => {
    const selection = document.getSelection()!
    return {
      tag: (selection.anchorNode as Element).localName,
      offset: selection.anchorOffset,
      next: selection.anchorNode?.childNodes[selection.anchorOffset]?.nodeName,
    }
  })).toEqual({ tag: 'p', offset: 1, next: 'EM' })
  await setValue(page, '**hello**')
  await editor.locator('strong').evaluate((mark) => {
    const text = mark.firstChild!
    ;(mark.closest('[contenteditable]') as HTMLElement).focus()
    document.getSelection()!.setBaseAndExtent(text, 1, text, 4)
  })
  await bold.click()
  expect(await editor.locator('p').innerHTML()).toBe('<strong>h</strong>ell<strong>o</strong>')
  await setValue(page, 'plain')
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.press('ControlOrMeta+B')
  await expect(editor.locator('strong')).toHaveText('plain')
  await page.keyboard.type('X')
  await expect(editor.locator('strong')).toHaveText('plainX')
  await setValue(page, '```js\nconst value = 1\n```')
  await editor.locator('pre code').click()
  await page.getByRole('button', { name: 'Inline code', exact: true }).click()
  await expect(editor.locator('pre code')).toHaveText('const value = 1')
})

test('degrades disabled pasted features to text without altering loaded content', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const loaded = '# Loaded\n\n**Existing** [link](/old)\n\n![Old](/old.png)'
  await setValue(page, loaded)
  const before = await markdown(page)
  await host.evaluate((element) => {
    ;(element as JigsawMdElement).settings = { disabledFeatures: [
      'bold', 'italic', 'underline', 'strike', 'inline-code', 'heading', 'bullet-list', 'ordered-list',
      'blockquote', 'code-block', 'link', 'image', 'table',
    ] }
  })
  expect(await markdown(page)).toBe(before)
  await setValue(page, '')
  await editor.evaluate((element) => {
    element.focus()
    const clipboard = new DataTransfer()
    clipboard.setData('text/html', '<h1>Heading</h1><p><strong>Bold</strong> <em>Italic</em> <del>Strike</del> <code>Code</code> <a href="/x">Link</a> <img src="/x.png" alt="Image"> <img src="javascript:bad" alt="Unsafe image"></p><ul><li>Bullet</li></ul><ol><li>Number</li></ol><blockquote>Quote</blockquote><pre><code>Block</code></pre><table><tr><td>Cell A</td><td>Cell B</td></tr></table>')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: clipboard })
    element.dispatchEvent(event)
  })
  await expect(editor.locator('h1,strong,em,del,code,a,img,ul,ol,blockquote,pre,table')).toHaveCount(0)
  for (const text of ['Heading', 'Bold', 'Italic', 'Strike', 'Code', 'Link', 'Image', 'Unsafe image', 'Bullet', 'Number', 'Quote', 'Block', 'Cell A', 'Cell B']) {
    await expect(editor).toContainText(text)
  }
})

test('preserves allowed pasted formatting and the caret across settings changes', async ({ page }) => {
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, 'hello')
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['bold', 'image'] } })
  await page.keyboard.type('?')
  expect(await markdown(page)).toBe('hello!?')
  await editor.evaluate((element) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/html', '<strong>plain</strong> <em>kept</em> <a href="/target">link</a>')
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: clipboard })
    element.dispatchEvent(event)
  })
  await expect(editor.locator('strong')).toHaveCount(0)
  await expect(editor.locator('em')).toHaveText('kept')
  await expect(editor.locator('a')).toHaveAttribute('href', '/target')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('hello!?')
})

test('invalidates pending link and image lookups when their feature is disabled', async ({ page }) => {
  await installLinkProvider(page)
  await installImageProvider(page)
  await setValue(page, 'original')
  await openSpecificLinks(page)
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['link'] } })
  await page.evaluate(() => window.linkRequests[0].resolve([{ text: 'Late', url: '/late' }]))
  await expect(page.locator('#link-dialog')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Edit link' })).toBeDisabled()
  await openSpecificImages(page)
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['link', 'image'] } })
  await page.evaluate(() => window.imageRequests[0].resolve([{ alt: 'Late', url: '/late.png' }]))
  await expect(page.locator('#image-dialog')).toBeHidden()
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  expect(await markdown(page)).toBe('original')
})

test('cancels pending uploads on restriction and permits editing or removing existing content', async ({ page }) => {
  await mockImages(page, /\/image\.png$/)
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, 'original')
  await host.evaluate((element) => {
    ;(element as JigsawMdElement).selectImage = () => new Promise((resolve) => Object.assign(window, { pendingUpload: resolve }))
  })
  await editor.click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['image', 'link'] } })
  await page.evaluate(() => (window as unknown as { pendingUpload(url: string): void }).pendingUpload('/late.png'))
  await expect(page.locator('#image-dialog')).toBeHidden()
  expect(await markdown(page)).toBe('original')
  await setValue(page, '[Existing](/link)\n\n![Old](/image.png)')
  await editor.locator('a').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByRole('button', { name: 'Remove link' }).click()
  expect(await markdown(page)).not.toContain('](/link)')
  await editor.locator('img').click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  await expect(page.getByRole('button', { name: 'Choose or upload image' })).toBeDisabled()
  await page.getByLabel('Alt text').fill('Updated')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('![Updated](/image.png)')
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: [] } })
  await editor.click()
  await expect(page.getByRole('button', { name: 'Insert image' })).toBeEnabled()
})

test('edits existing link text and URL without losing unchanged formatting', async ({ page }) => {
  await setValue(page, '[**Old label**](https://old.example)')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.locator('a').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await expect(page.getByLabel('Link text')).toHaveValue('Old label')
  await expect(page.getByLabel('Link URL')).toHaveValue('https://old.example')
  await page.getByLabel('Link URL').fill('https://new.example')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await markdown(page)).toContain('[**Old label**](https://new.example)')
  await editor.locator('a').click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link text').fill('New label')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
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
  await page.locator('#link-dialog [data-dialog="submit"]').click()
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

test('table flyout opens on hover while clicking Insert table inserts 3 by 3', async ({ page }) => {
  await setValue(page, '')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  const item = page.getByRole('menuitem', { name: 'Insert table', exact: true })
  const grid = page.getByRole('group', { name: 'Table size' })
  await trigger.click()
  await expect(grid).toBeHidden()
  await item.hover()
  await expect(grid).toBeVisible()
  await expect(item).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('menuitem', { name: 'Add table row', exact: true }).hover({ force: true })
  await expect(grid).toBeHidden()
  await item.hover()
  await expect(grid).toBeVisible()
  await item.click()
  await expect(editor.locator('table tr')).toHaveCount(3)
  await expect(editor.locator('table tr').first().locator('th')).toHaveCount(3)
  await expect(page.getByRole('menu', { name: 'Table', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await trigger.click()
  await item.focus()
  await page.keyboard.press('Enter')
  await expect(editor.locator('table tr')).toHaveCount(3)
})

test('table Align submenu opens to the side, is keyboard accessible and gated', async ({ page }) => {
  await setValue(page, '')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  const trigger = page.getByRole('button', { name: 'Table', exact: true })
  const align = page.getByRole('menuitem', { name: 'Align', exact: true })
  const panel = page.getByRole('menu', { name: 'Align', exact: true })
  await trigger.click()
  await expect(align).toBeDisabled()
  await page.getByRole('menuitem', { name: 'Insert table', exact: true }).click()
  await trigger.click()
  await expect(align).toBeEnabled()
  await expect(page.getByRole('menuitem', { name: 'Align column left' })).toBeHidden()
  await align.hover()
  await expect(panel).toBeVisible()
  await expect(align).toHaveAttribute('aria-expanded', 'true')
  const menuBox = (await page.getByRole('menu', { name: 'Table', exact: true }).boundingBox())!
  expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(menuBox.x + menuBox.width - 1)
  await expect(panel.getByRole('menuitem')).toHaveCount(4)
  await page.getByRole('menuitem', { name: 'Add table column', exact: true }).hover()
  await expect(panel).toBeHidden()
  await align.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitem', { name: 'Default column alignment' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Align column left' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(align).toBeFocused()
  await expect(panel).toBeHidden()
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(editor.locator('thead th').first()).toHaveAttribute('align', 'right')
  await expect(page.getByRole('menu', { name: 'Table', exact: true })).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await page.getByRole('button', { name: 'Tabel', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Uitlijnen', exact: true })).toBeEnabled()
})

test('previews images and stores size and alignment as inline HTML only when set', async ({ page }) => {
  await mockImages(page, /\/pic\.png$/)
  await setValue(page, 'text')
  await installImageProvider(page)
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await openSpecificImages(page)
  await expect(page.locator('.image-preview-status')).toHaveText('No image selected.')
  await page.evaluate(() => window.imageRequests[0].resolve([{ alt: 'Pic', url: '/pic.png' }]))
  await page.getByRole('button', { name: 'Pic (/pic.png)', exact: true }).click()
  await expect(page.locator('.image-preview img')).toBeVisible()
  await page.getByLabel('Width (pixels)').fill('0')
  await page.locator('#image-dialog [data-image="apply"]').click()
  await expect(page.locator('#image-dialog .error')).toHaveText('Enter a whole number from 1 to 10000, or leave empty.')
  await page.getByLabel('Keep aspect ratio').uncheck()
  await page.getByLabel('Width (pixels)').fill('50')
  await page.getByLabel('Height (pixels)').fill('40')
  await page.getByLabel('Alignment', { exact: true }).selectOption('right')
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('<img src="/pic.png" alt="Pic" width="50" height="40" align="right">')
})

test('round-trips image size and alignment and rejects unsafe attributes', async ({ page }) => {
  await mockImages(page, /\/pic\.png$/)
  const html = '<img src="/pic.png" alt="Pic" width="120" height="80" align="center">'
  await setValue(page, html)
  const image = page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')
  await expect(image).toHaveAttribute('width', '120')
  await expect(image).toHaveAttribute('align', 'center')
  expect(await markdown(page)).toBe(html)
  await setValue(page, '![Plain](/pic.png)')
  expect(await markdown(page)).toBe('![Plain](/pic.png)')
  await setValue(page, '<img src="/pic.png" alt="x" style="width:1px" onerror="x()">')
  await expect(image).toHaveCount(0)
  await setValue(page, '<img src="/pic.png" alt="x" width="-5">')
  await expect(image).toHaveCount(0)
})

test('views and sets the code block language, round-tripping to fences and export', async ({ page }) => {
  await setValue(page, '```js\nconst a = 1\n```\n\nplain')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const language = page.getByLabel('Code language', { exact: true })
  await expect(language).toBeHidden()
  const toolbar = page.getByRole('group', { name: 'Formatting toolbar' })
  const height = (await toolbar.boundingBox())!.height
  await editor.locator('pre').click()
  expect((await toolbar.boundingBox())!.height).toBe(height)
  await expect(language).toBeHidden()
  await page.getByRole('button', { name: 'Code block', exact: true }).click()
  await expect(language).toBeVisible()
  await expect(language).toHaveValue('js')
  await language.selectOption('python')
  expect(await markdown(page)).toBe('```python\nconst a = 1\n```\n\nplain')
  await language.selectOption('')
  expect(await markdown(page)).toBe('```\nconst a = 1\n```\n\nplain')
  await page.keyboard.press('Escape')
  await editor.getByText('plain').click()
  await expect(language).toBeHidden()
})

test('does not allow changing the code language when code blocks are disabled', async ({ page }) => {
  await setValue(page, '```js\nx\n```')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['code-block'] } })
  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('pre').click()
  await page.getByRole('button', { name: 'Code block', exact: true }).click()
  await expect(page.getByLabel('Code language', { exact: true })).toBeDisabled()
  await page.getByRole('dialog', { name: 'Code block' }).getByRole('button', { name: 'Code block' }).click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' }).locator('pre')).toHaveCount(0)
  expect(await markdown(page)).toBe('`x`')
})

test('uses the code block dropdown with keyboard, undo, and language editing', async ({ page }) => {
  await setValue(page, 'sample')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const trigger = page.getByRole('button', { name: 'Code block', exact: true })
  await editor.click()
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  const dialog = page.getByRole('dialog', { name: 'Code block' })
  const toggle = dialog.getByRole('button', { name: 'Code block' })
  await expect(toggle).toBeFocused()
  const language = dialog.getByLabel('Code language')
  await expect(language).toBeEnabled()
  await language.selectOption('python')
  expect(await markdown(page)).toBe('sample')
  await expect(dialog.locator('input')).toHaveCount(0)
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(editor.locator('pre code')).toHaveText('sample')
  expect(await markdown(page)).toBe('```python\nsample\n```')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('sample')
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await markdown(page)).toBe('```python\nsample\n```')
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(language).toBeFocused()
  await language.selectOption('go')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(dialog).toBeHidden()
  expect(await markdown(page)).toBe('```go\nsample\n```')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('```python\nsample\n```')
})

test('keeps the code language dropdown open while using it with the mouse', async ({ page }) => {
  await setValue(page, '```js\nsample\n```')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.locator('pre').click()
  const trigger = page.getByRole('button', { name: 'Code block', exact: true })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: 'Code block' })
  const language = panel.getByLabel('Code language')
  await language.click()
  await expect(language.locator('option[value="python"]')).toHaveText('python')
  await language.selectOption('python')
  expect(await markdown(page)).toBe('```python\nsample\n```')
  await expect(language).toHaveValue('python')
  await language.selectOption('')
  expect(await markdown(page)).toBe('```\nsample\n```')
  const bounds = (await language.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width - 8, bounds.y + bounds.height / 2, { steps: 15 })
  await page.mouse.click(bounds.x + bounds.width - 8, bounds.y + bounds.height / 2)
  await expect(panel).toBeVisible()
  await expect(language).toBeFocused()
  await language.selectOption('go')
  expect(await markdown(page)).toBe('```go\nsample\n```')
  // Native select popups can temporarily take focus without a related target.
  await language.evaluate((element) => (element as HTMLSelectElement).blur())
  await page.waitForTimeout(50)
  await expect(panel).toBeVisible()
  await language.click()
  await page.locator('body').click({ position: { x: 1, y: 1 } })
  await expect(panel).toBeHidden()
})

test('positions the localized code block dropdown in a narrow RTL layout', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 })
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    element.setAttribute('dir', 'rtl')
    ;(element as JigsawMdElement).settings = { locale: 'nl' }
  })
  await setValue(page, '```\nvoorbeeld\n```')
  await page.getByRole('textbox').locator('pre').click()
  const trigger = host.locator('[data-menu="code-block"]')
  await trigger.click()
  const panel = host.locator('.code-language')
  await expect(panel).toBeVisible()
  await expect(panel.locator('label[for="code-language-select"]')).toHaveText('Codetaal')
  const bounds = await panel.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
  await page.keyboard.press('Tab')
  await expect(panel.locator('select')).toBeFocused()
})

test('preserves custom code languages in the select and isolates insertion preferences', async ({ page }) => {
  await setValue(page, '```custom-lang\nsample\n```')
  const host = page.locator('jigsaw-md')
  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('pre').click()
  await host.locator('[data-menu="code-block"]').click()
  await expect(host.getByLabel('Code language')).toHaveValue('custom-lang')
  await host.getByLabel('Code language').selectOption('rust')
  expect(await markdown(page)).toBe('```rust\nsample\n```')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  const second = page.locator('jigsaw-md').nth(1)
  await second.getByRole('textbox').click()
  await second.locator('[data-menu="code-block"]').click()
  await expect(second.getByLabel('Code language')).toHaveValue('')
  await expect(second.getByLabel('Code language')).toBeEnabled()
})

test('unsets inline code when the whole code paragraph is selected and keeps partial selections', async ({ page }) => {
  await setValue(page, '`code text`')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const button = page.getByRole('button', { name: 'Inline code' })
  await editor.locator('code').click()
  await page.keyboard.press('ControlOrMeta+A')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  expect(await markdown(page)).toBe('code text')
  await expect(editor.locator('p code')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await markdown(page)).toBe('`code text`')
  await editor.locator('code').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  const partial = await markdown(page)
  expect(partial.replaceAll('`', '')).toBe('code text')
  expect(partial).toMatch(/^`[^`]+`[^`]+`[^`]+`$/)
})

test('uses green for selected toolbar states', async ({ page }) => {
  await setValue(page, '**bold**')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.locator('strong').click()
  const bold = page.getByRole('button', { name: 'Bold', exact: true })
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  const [r, g, b] = (await bold.evaluate((element) => getComputedStyle(element).backgroundColor)).match(/\d+/g)!.map(Number)
  expect(g).toBeGreaterThan(b)
  expect(g).toBeGreaterThanOrEqual(r)
})

test('renders task-list checkboxes with a green SVG check that stays toggleable', async ({ page }) => {
  await setValue(page, '- [x] done\n- [ ] todo')
  const boxes = page.getByRole('textbox', { name: 'Markdown editor' }).locator('input[type="checkbox"]')
  const checked = await boxes.first().evaluate((element) => {
    const style = getComputedStyle(element)
    return { appearance: style.appearance, background: style.backgroundColor, image: style.backgroundImage, width: parseFloat(style.width) }
  })
  expect(checked.appearance).toBe('none')
  expect(checked.background).toBe('rgb(59, 119, 24)')
  expect(checked.image).toContain('svg')
  expect(checked.width).toBeGreaterThan(16)
  await boxes.nth(1).click()
  await expect(boxes.nth(1)).toBeChecked()
  expect(await markdown(page)).toContain('[x] todo')
})

test('shows a custom chevron on dialog selects while keeping them native and keyboard usable', async ({ page }) => {
  await page.getByRole('button', { name: 'Insert image' }).click()
  const select = page.locator('#image-dialog select')
  const style = await select.evaluate((element) => {
    const css = getComputedStyle(element)
    return { appearance: css.appearance, image: css.backgroundImage }
  })
  expect(style.appearance).toBe('none')
  expect(style.image).toContain('svg')
  await select.selectOption('center')
  await expect(select).toHaveValue('center')
})

test('underline is stored as inline HTML, toggles with the shortcut and a full selection, and can be disabled', async ({ page }) => {
  await page.locator('jigsaw-md').first().evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: true } })
  await setValue(page, 'plain <u>under</u> text')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await expect(editor.locator('u')).toHaveText('under')
  expect(await markdown(page)).toBe('plain <u>under</u> text')
  await setValue(page, 'word')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('ControlOrMeta+U')
  expect(await markdown(page)).toBe('<u>word</u>')
  const button = page.getByRole('button', { name: 'Underline' })
  await page.keyboard.press('ControlOrMeta+A')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  expect(await markdown(page)).toBe('word')
  await page.locator('jigsaw-md').first().evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['underline'] } })
  await expect(button).toBeDisabled()
})

test('underline insertion is opt-in per instance while existing underlines remain removable', async ({ page, browserName }) => {
  const host = page.locator('jigsaw-md').first()
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  const button = host.locator('.toolbar [data-action="underline"]')
  await setValue(page, 'word')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await expect(button).toBeHidden()
  await page.keyboard.press('ControlOrMeta+U')
  expect(await markdown(page)).toBe('word')
  expect(await editor.evaluate((element) => element.dispatchEvent(new InputEvent('beforeinput', {
    bubbles: true, cancelable: true, inputType: 'formatUnderline',
  })))).toBe(false)
  expect(await markdown(page)).toBe('word')
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: true } })
  await expect(button).toBeVisible()
  await expect(button).toBeEnabled()
  await button.focus()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: false } })
  await expect(button).toBeHidden()
  await expect(editor).toBeFocused()
  await host.getByRole('button', { name: 'Italic', exact: true }).focus()
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(host.getByRole('button', { name: 'Strikethrough', exact: true })).toBeFocused()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: true } })
  expect(await page.evaluate(() => {
    const second = document.createElement('jigsaw-md')
    document.body.append(second)
    const value = second.settings.enableUnderline
    second.remove()
    return value
  })).toBe(false)
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['underline'] } })
  await expect(button).toBeDisabled()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: false, disabledFeatures: [] } })
  await expect(button).toBeHidden()
  await setValue(page, '<u>existing</u>')
  expect(await markdown(page)).toBe('<u>existing</u>')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ControlOrMeta+U')
  expect(await markdown(page)).toBe('existing')
  expect(await host.evaluate((element) => (element as JigsawMdElement).settings.enableUnderline)).toBe(false)
})

test('inline content placed directly in the editing surface serializes as one paragraph', async ({ page }) => {
  const host = page.locator('jigsaw-md').first()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { enableUnderline: true } })
  await host.getByRole('textbox', { name: 'Markdown editor' }).evaluate((editor) => {
    editor.innerHTML = '<u>under</u> <strong>bold</strong>'
  })
  expect(await markdown(page)).toBe('<u>under</u> **bold**')
})

test('Ctrl/Cmd+K sees the selection made immediately before the shortcut', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await setValue(page, '[existing](/old)')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).settings = { disabledFeatures: ['link'] } })
  await editor.click()
  await editor.evaluate((root) => {
    const range = document.createRange()
    range.selectNodeContents(root.querySelector('a')!)
    const selection = (root.getRootNode() as Document | ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.() ?? window.getSelection()
    selection!.removeAllRanges()
    selection!.addRange(range)
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('#link-dialog')).toBeVisible()
})

test('pasted underline follows the opt-in without stripping other formatting', async ({ page }) => {
  const host = page.locator('jigsaw-md').first()
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  for (const enabled of [false, true]) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).settings = { enableUnderline: value } }, enabled)
    await setValue(page, '')
    await editor.click()
    await editor.evaluate((element) => {
      const clipboard = new DataTransfer()
      clipboard.setData('text/html', '<p><u>under</u> <strong>bold</strong></p>')
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: clipboard })
      element.dispatchEvent(event)
    })
    expect(await markdown(page)).toBe(enabled ? '<u>under</u> **bold**' : 'under **bold**')
  }
})

test('image HTML notice follows dimensions and alignment, including existing images and locale changes', async ({ page }) => {
  await setValue(page, '<img src="/pic.png" alt="Pic" width="120" align="center">')
  await page.getByRole('textbox', { name: 'Markdown editor' }).locator('img').click()
  await page.getByRole('button', { name: 'Insert image' }).click()
  const notice = page.locator('#image-dialog .image-html-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('HTML tag')
  const host = page.locator('jigsaw-md').first()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { allowImgTag: true } })
  await expect(notice).toBeHidden()
  expect(await page.evaluate(() => {
    const second = document.createElement('jigsaw-md')
    document.body.append(second)
    const value = second.settings.allowImgTag
    second.remove()
    return value
  })).toBe(false)
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { allowImgTag: false } })
  await expect(notice).toBeVisible()
  await page.getByLabel('Keep aspect ratio').uncheck()
  await page.getByLabel('Width (pixels)').fill('')
  await expect(notice).toBeVisible()
  await page.getByLabel('Alignment', { exact: true }).selectOption('')
  await expect(notice).toBeHidden()
  await page.getByLabel('Height (pixels)').fill('10')
  await expect(notice).toBeVisible()
  await page.locator('jigsaw-md').first().evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(notice).toContainText('HTML-tag')
  await page.getByLabel('Hoogte (pixels)').fill('')
  await expect(notice).toBeHidden()
  await page.getByLabel('Breedte (pixels)').fill('60')
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { allowImgTag: true } })
  await expect(notice).toBeHidden()
  await page.locator('#image-dialog [data-image="apply"]').click()
  expect(await markdown(page)).toContain('width="60"')
})

test('image warning reserves its space at narrow widths in both themes and languages', async ({ page }) => {
  const host = page.locator('jigsaw-md').first()
  await page.setViewportSize({ width: 240, height: 1200 })
  await page.getByRole('button', { name: 'Insert image' }).click()
  const dialog = page.locator('#image-dialog')
  const notice = dialog.locator('.image-html-notice')
  for (const [theme, locale, widthLabel] of [['light', 'en', 'Width (pixels)'], ['dark', 'nl', 'Breedte (pixels)']] as const) {
    await host.evaluate((element, settings) => { (element as JigsawMdElement).settings = settings }, { theme, locale })
    const width = page.getByLabel(widthLabel)
    await width.fill('')
    const before = await dialog.evaluate((element) => ({ height: element.getBoundingClientRect().height, content: element.scrollHeight }))
    await width.fill('10')
    await expect(notice).toBeVisible()
    const after = await dialog.evaluate((element) => ({ height: element.getBoundingClientRect().height, content: element.scrollHeight }))
    expect(after).toEqual(before)
    const colors = await notice.evaluate((element) => ({
      foreground: getComputedStyle(element).color,
      background: getComputedStyle(element).backgroundColor,
    }))
    const luminance = (color: string) => {
      const channels = color.match(/\d+/g)!.slice(0, 3).map((value) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
    }
    const light = luminance(colors.foreground)
    const dark = luminance(colors.background)
    expect((Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05)).toBeGreaterThanOrEqual(4.5)
    await host.evaluate((element) => { (element as JigsawMdElement).settings = { allowImgTag: true } })
    expect(await dialog.evaluate((element) => ({ height: element.getBoundingClientRect().height, content: element.scrollHeight }))).toEqual(before)
    await host.evaluate((element) => { (element as JigsawMdElement).settings = { allowImgTag: false } })
  }
})
