import { expect, test, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function setDocument(page: Page, markdown: string): Promise<void> {
  await page.locator('jigsaw-md').evaluate((element, value) => {
    (element as JigsawMdElement).value = value
  }, markdown)
}

async function openInfo(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Document info' }).click()
}

test('counts document text, code, and image descriptions without markup or URLs', async ({ page }) => {
  let requests = 0
  await page.route('https://example.test/**', (route) => {
    requests++
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg==', 'base64'),
    })

  })
  await page.goto('/')
  await setDocument(page, [
    '# Hel**lo** world',
    'A [friendly link](https://example.test/hidden) and `inline code`.',
    '',
    '![cute cat](https://example.test/count-image.png "not counted")',
    '',
    '- [x] One task',
    '- Two',
    '',
    '| Name | Qty |',
    '| --- | --- |',
    '| Apples | 42 |',
    '',
    '```markdown',
    '# not a heading',
    'foo bar',
    '```',
  ].join('\n'))
  await expect.poll(() => requests).toBe(1)
  const before = await page.locator('jigsaw-md').evaluate((element) => (element as JigsawMdElement).getMarkdown())
  await openInfo(page)
  const dialog = page.getByRole('dialog', { name: 'Document info' })
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 22')
  await expect(dialog.locator('.document-headings li')).toHaveText(['H1: Hello world'])
  await expect(dialog.locator('.document-no-guidance')).toBeVisible()
  expect(requests).toBe(1)
  expect(await page.locator('jigsaw-md').evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe(before)
})

test('shows an optional live count using document info semantics in both modes', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const count = host.locator('.live-word-count')
  await expect(count).toBeHidden()
  await setDocument(page, '# Hello **world**\n\n![cute cat](/cat.png)')
  await host.evaluate((element) => { (element as JigsawMdElement).showWordCount = true })
  await expect(count).toHaveText('Word count: 4')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.locator('h1').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' again')
  await expect(count).toHaveText('Word count: 5')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(count).toHaveText('Word count: 4')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  await expect(page.locator('jigsaw-md').nth(1).locator('.live-word-count')).toBeHidden()
  await page.locator('jigsaw-md').nth(1).evaluate((element) => element.remove())
  await openInfo(page)
  await expect(page.locator('.document-word-count')).toHaveText(await count.textContent() ?? '')
  await page.getByRole('dialog', { name: 'Document info' }).getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Markdown source' }).click()
  await page.getByRole('textbox', { name: 'Markdown source editor' }).fill('# One two three')
  await expect(count).toHaveText('Word count: 3')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(count).toHaveText('Aantal woorden: 3')
  await host.evaluate((element) => { (element as JigsawMdElement).showWordCount = false })
  await expect(count).toBeHidden()
})

test('settings toggles the per-instance live word count and emits only user changes', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md').first()
  await setDocument(page, 'one two')
  await host.evaluate((element) => {
    const events: unknown[] = []
    element.addEventListener('settings-change', (event) => {
      if (event instanceof CustomEvent) events.push({ detail: event.detail, bubbles: event.bubbles, composed: event.composed })
    })
    Object.assign(window, { wordCountSettingsEvents: events })
  })
  await host.getByRole('button', { name: 'JigsawMD menu' }).click()
  await host.getByRole('menuitem', { name: 'Settings' }).click()
  const toggle = host.getByRole('checkbox', { name: 'Show word count' })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await expect(host.locator('.live-word-count')).toHaveText('Word count: 2')
  expect(await host.evaluate((element) => ({
    property: (element as JigsawMdElement).showWordCount, settings: (element as JigsawMdElement).settings.showWordCount,
  }))).toEqual({ property: true, settings: true })
  await host.evaluate((element) => { (element as JigsawMdElement).showWordCount = false })
  await expect(toggle).not.toBeChecked()
  await expect(host.locator('.live-word-count')).toBeHidden()
  await host.evaluate((element) => { (element as JigsawMdElement).settings = { showWordCount: true, locale: 'nl' } })
  await expect(host.getByRole('checkbox', { name: 'Aantal woorden tonen' })).toBeChecked()
  await expect(host.locator('.live-word-count')).toHaveText('Aantal woorden: 2')
  await host.getByRole('checkbox', { name: 'Aantal woorden tonen' }).uncheck()
  const events = await page.evaluate(() => (window as unknown as { wordCountSettingsEvents: { detail: { showWordCount: boolean }; bubbles: boolean; composed: boolean }[] }).wordCountSettingsEvents)
  expect(events.map((event) => [event.detail.showWordCount, event.bubbles, event.composed])).toEqual([[true, true, true], [false, true, true]])
  const invalid = await host.evaluate((element) => {
    try { Reflect.set(element, 'settings', { showWordCount: 'yes', theme: 'dark' }); return false } catch { return true }
  })
  expect(invalid).toBe(true)
  expect(await host.evaluate((element) => (element as JigsawMdElement).settings.theme)).toBe('system')
})

test('reports only the requested heading checks using the actual H1–H6 structure', async ({ page }) => {
  await page.goto('/')
  const cases = [
    {
      markdown: '',
      headings: [],
      guidance: [],
    },
    {
      markdown: 'Prose `# inline`.\n\n```md\n# Not a heading\n## Neither\n```',
      headings: [],
      guidance: [],
    },
    {
      markdown: '## Beginning\n\n### Deeper\n\n## Returning\n\n# Final',
      headings: ['H2: Beginning', 'H3: Deeper', 'H2: Returning', 'H1: Final'],
      guidance: ['The first heading is H2, not H1.'],
    },
    {
      markdown: '# Start\n\n## Section\n\n### Detail\n\n## Return\n\n#### Leap\n\n###### Bottom\n\n# Another',
      headings: ['H1: Start', 'H2: Section', 'H3: Detail', 'H2: Return', 'H4: Leap', 'H6: Bottom', 'H1: Another'],
      guidance: [
        '2 H1 headings (headings 1, 7).',
        'Heading 5 jumps from H2 to H4, skipping a level.',
        'Heading 6 jumps from H4 to H6, skipping a level.',
      ],
    },
    {
      markdown: '##### Fifth\n\n###### Sixth',
      headings: ['H5: Fifth', 'H6: Sixth'],
      guidance: ['The first heading is H5, not H1.'],
    },
  ]
  for (const entry of cases) {
    await setDocument(page, entry.markdown)
    await openInfo(page)
    const dialog = page.getByRole('dialog', { name: 'Document info' })
    await expect(dialog.locator('.document-headings li')).toHaveText(entry.headings)
    await expect(dialog.locator('.document-guidance li')).toHaveText(entry.guidance)
    if (entry.headings.length) await expect(dialog.locator('.document-no-headings')).toBeHidden()
    else await expect(dialog.locator('.document-no-headings')).toBeVisible()
    if (entry.guidance.length) await expect(dialog.locator('.document-no-guidance')).toBeHidden()
    else await expect(dialog.locator('.document-no-guidance')).toBeVisible()
    await expect(dialog).toContainText('suggestions, not rules')
    await expect(dialog).toContainText('multiple H1 headings can be appropriate')
    if (!entry.markdown) await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 0')
    await dialog.getByRole('button', { name: 'Close dialog' }).click()
  }
})

test('uses multilingual word segmentation and labels its fallback as approximate', async ({ page }) => {
  await page.goto('/')
  await setDocument(page, 'Café mañana 世界 مرحبا بالعالم')
  await openInfo(page)
  const dialog = page.getByRole('dialog', { name: 'Document info' })
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 5')
  await expect(dialog.locator('.document-word-approximate')).toBeHidden()
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await setDocument(page, '你好世界 ภาษาไทย')
  await openInfo(page)
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 4')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await page.evaluate(() => { Reflect.deleteProperty(Intl, 'Segmenter') })
  await openInfo(page)
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 2')
  await expect(dialog.locator('.document-word-approximate')).toBeVisible()
})

test('refreshes current edits on opening without modifying selection, history, or dispatching events', async ({ page }) => {
  await page.goto('/')
  await setDocument(page, 'First')
  const host = page.locator('jigsaw-md')
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' second')
  await page.keyboard.press('ControlOrMeta+A')
  await host.evaluate((element) => {
    let inputs = 0
    let submits = 0
    element.addEventListener('input', () => { inputs++ })
    element.addEventListener('submit', () => { submits++ })
    Object.assign(window, { infoEvents: () => ({ inputs, submits }) })
  })
  const trigger = host.getByRole('button', { name: 'JigsawMD menu' })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const item = host.getByRole('menuitem', { name: 'Document info' })
  await expect(item).toBeFocused()
  await expect(item.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.press('Enter')
  const dialog = host.getByRole('dialog', { name: 'Document info' })
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 2')
  await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  expect(await page.evaluate(() => (window as unknown as { infoEvents(): unknown }).infoEvents())).toEqual({ inputs: 0, submits: 0 })
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('First second')
  await host.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('**First second**')
  await host.getByRole('button', { name: 'Undo' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('First second')
  await host.getByRole('button', { name: 'Undo' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown().trim())).toBe('First')
  await openInfo(page)
  await expect(dialog.locator('.document-word-count')).toHaveText('Word count: 1')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
})

test('updates localization and direction safely while open and preserves heading text', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.theme = 'dark'
    editor.value = '## &lt;img src=x onerror=alert(1)&gt;\n\n#### Detail'
  })
  await openInfo(page)
  const dialog = host.getByRole('dialog', { name: 'Document info' })
  await expect(dialog).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(dialog.locator('.document-headings li').first()).toHaveText('H2: <img src=x onerror=alert(1)>')
  await expect(dialog.locator('.document-headings img')).toHaveCount(0)
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.translations = {
      nl: { messages: { documentWordCount: '<em>{count}</em> woorden' } },
      ar: { direction: 'rtl', messages: { documentInfo: 'معلومات المستند' } },
    }
    editor.locale = 'nl'
  })
  const dutch = host.getByRole('dialog', { name: 'Documentinformatie' })
  await expect(dutch).toBeVisible()
  await expect(dutch.getByRole('button', { name: 'Dialoogvenster sluiten' })).toBeFocused()
  await expect(dutch.locator('.document-word-count')).toContainText('<em>')
  await expect(dutch.locator('.document-word-count em')).toHaveCount(0)
  await expect(dutch.locator('.document-guidance li')).toHaveText([
    'De eerste kop is H2, niet H1.',
    'Kop 2 springt van H2 naar H4 en slaat een niveau over.',
  ])
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'ar' })
  const rtl = host.getByRole('dialog', { name: 'معلومات المستند' })
  await expect(rtl).toHaveAttribute('dir', 'rtl')
  await expect(rtl.locator('.document-headings bdi').first()).toHaveAttribute('dir', 'auto')
  await expect(rtl.locator('.document-headings bdi').first()).toHaveAttribute('lang', 'en')
  await expect(rtl.locator('.document-guidance li').first()).toHaveAttribute('lang', 'en')
  await expect(rtl.getByRole('button', { name: 'Close dialog' })).toBeFocused()
})

test('keeps long outlines usable on narrow screens in both themes and after reconnection', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await setDocument(page, `# ${'LongHeadingWithoutSpaces'.repeat(12)}\n\n#### Detail`)
  for (const theme of ['light', 'dark'] as const) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).theme = value }, theme)
    for (const width of [320, 180]) {
      await page.setViewportSize({ width, height: 720 })
      await openInfo(page)
      const dialog = host.getByRole('dialog', { name: 'Document info' })
      const region = dialog.getByRole('region', { name: 'Document info' })
      await expect(region).toHaveAttribute('tabindex', '0')
      const overflow = await region.evaluate((element) => ({
        scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)
      await dialog.getByRole('button', { name: 'Close dialog' }).click()
    }
  }
  await openInfo(page)
  await host.evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(host.locator('#document-info-dialog')).toBeHidden()
  await setDocument(page, '# Changed\n\n## Fresh')
  await openInfo(page)
  await expect(host.locator('.document-headings li')).toHaveText(['H1: Changed', 'H2: Fresh'])
})
