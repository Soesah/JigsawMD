import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function downloadedText(download: Download): Promise<string> {
  expect(await download.failure()).toBeNull()
  const path = await download.path()
  if (!path) throw new Error('Download has no local path.')
  return readFile(path, 'utf8')
}

async function installUrlTracking(page: Page): Promise<void> {
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    const active = new Set<string>()
    const types: string[] = []
    URL.createObjectURL = (blob) => {
      types.push(blob instanceof Blob ? blob.type : 'media-source')
      const url = create(blob)
      active.add(url)
      return url
    }
    URL.revokeObjectURL = (url) => {
      active.delete(url)
      revoke(url)
    }
    Object.assign(window, { exportTracking: () => ({ active: active.size, types }) })
  })
}

test('downloads current Markdown and standalone safe HTML without changing editor state', async ({ page }) => {
  let imageRequests = 0
  await page.route('https://assets.example.test/diagram.png', (route) => {
    imageRequests++
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'cache-control': 'no-store' },
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=', 'base64'),
    })
  })
  await page.goto('/')
  await installUrlTracking(page)
  const host = page.locator('jigsaw-md')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  const source = [
    '# Hello 🌍', '',
    'Some **bold** and [link](https://example.test/path).', '',
    '![Diagram](https://assets.example.test/diagram.png) ![Local](/local.png)', '',
    '- [ ] draft', '- [x] done', '',
    '| One | Two |', '| --- | ---: |', '| A | B |', '',
    '```js', 'console.log("hello")', '```',
  ].join('\n')
  await host.evaluate((element, value) => { (element as JigsawMdElement).value = value }, source)
  await expect(editor.locator('img').first()).toHaveJSProperty('complete', true)
  await expect.poll(() => imageRequests).toBeGreaterThan(0)
  await page.getByRole('checkbox', { name: 'Task complete' }).first().check()
  await editor.locator('h1').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' café')
  const current = await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())
  expect(current).toContain('Hello 🌍 café')
  expect(current).toContain('[x] draft')
  const before = await editor.evaluate((element) => element.innerHTML)
  const requestsBeforeExport = imageRequests
  await host.evaluate((element) => {
    let inputs = 0
    let submits = 0
    element.addEventListener('input', () => { inputs++ })
    element.addEventListener('submit', () => { submits++ })
    Object.assign(window, { exportEvents: () => ({ inputs, submits }) })
  })
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const htmlItem = page.getByRole('menuitem', { name: 'Download HTML' })
  await expect(htmlItem).toBeFocused()
  await expect(htmlItem.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(htmlItem.locator('svg')).toHaveAttribute('focusable', 'false')
  const htmlPromise = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  const htmlDownload = await htmlPromise
  expect(htmlDownload.suggestedFilename()).toBe('document.html')
  const html = await downloadedText(htmlDownload)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')

  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  const markdownItem = page.getByRole('menuitem', { name: 'Download Markdown' })
  await expect(markdownItem).toBeFocused()
  await expect(markdownItem.locator('svg')).toHaveAttribute('aria-hidden', 'true')
  const markdownPromise = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  const markdownDownload = await markdownPromise
  expect(markdownDownload.suggestedFilename()).toBe('document.md')
  expect(await downloadedText(markdownDownload)).toBe(current)
  await expect(trigger).toBeFocused()
  expect(await editor.evaluate((element) => element.innerHTML)).toBe(before)
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe(current)
  expect(await page.evaluate(() => (window as unknown as { exportEvents(): object }).exportEvents())).toEqual({ inputs: 0, submits: 0 })
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { exportTracking(): { active: number } }).exportTracking().active)).toBe(0)
  expect(await page.evaluate(() =>
    (window as unknown as { exportTracking(): { types: string[] } }).exportTracking().types))
    .toEqual(['text/html;charset=utf-8', 'text/markdown;charset=utf-8'])
  expect(imageRequests).toBe(requestsBeforeExport)

  expect(html).toMatch(/^<!doctype html>/i)
  const documentContent = await page.evaluate((contents) => {
    const doc = new DOMParser().parseFromString(contents, 'text/html')
    return {
      charset: doc.querySelector('meta[charset]')?.getAttribute('charset'),
      heading: doc.querySelector('h1')?.textContent,
      bold: doc.querySelector('strong')?.textContent,
      link: doc.querySelector('a')?.getAttribute('href'),
      images: [...doc.querySelectorAll('img')].map((image) => [image.getAttribute('src'), image.getAttribute('alt')]),
      tasks: [...doc.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].map((input) => [input.checked, input.disabled]),
      table: doc.querySelector('table td')?.textContent,
      code: doc.querySelector('pre code')?.getAttribute('class'),
      toolbar: doc.querySelector('.toolbar'),
      editor: doc.querySelector('[contenteditable]'),
    }
  }, html)
  expect(documentContent).toEqual({
    charset: 'utf-8', heading: 'Hello 🌍 café', bold: 'bold', link: 'https://example.test/path',
    images: [['https://assets.example.test/diagram.png', 'Diagram'], ['/local.png', 'Local']],
    tasks: [[true, true], [true, true]],
    table: 'A', code: 'language-js', toolbar: null, editor: null,
  })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).not.toBe(current)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe(current)
})

test('preserves the editing selection after downloading', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Select me' })
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  expect(await downloadedText(await downloadPromise)).toBe('Select me')
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('**Select me**')
})

test('sanitizes unsafe URLs when generating HTML', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '[Unsafe link](https://example.test/)'
    editor.shadowRoot!.querySelector('a[href]')!.setAttribute('href', 'javascript:alert(1)')
  })
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download HTML' }).click()
  const html = await downloadedText(await downloadPromise)
  expect(html).toContain('Unsafe link')
  expect(html).not.toContain('javascript:')
  expect(html).not.toContain('<a ')
})

test('reports download errors and releases object URLs even when the download click fails', async ({ page }) => {
  await page.goto('/')
  await installUrlTracking(page)
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = 'Unchanged'
    const originalClick = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download')) throw new Error('Download blocked')
      originalClick.call(this)
    }
    editor.addEventListener('export-error', (event) => {
      Object.assign(window, { exportFailure: {
        format: event.detail.format, message: event.detail.error.message,
        bubbles: event.bubbles, composed: event.composed,
      } })
    })
    Object.assign(window, { restoreDownloadClick: () => { HTMLAnchorElement.prototype.click = originalClick } })
  })
  const trigger = page.getByRole('button', { name: 'JigsawMD menu' })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Download HTML' }).click()
  await expect(trigger).toBeFocused()
  await expect(host.locator('.status')).toHaveText('Unable to download HTML: Download blocked')
  expect(await page.evaluate(() => (window as unknown as { exportFailure: object }).exportFailure)).toEqual({
    format: 'html', message: 'Download blocked', bubbles: true, composed: true,
  })
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('Unchanged')
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { exportTracking(): { active: number } }).exportTracking().active)).toBe(0)
  await expect(host.locator('a[download]')).toHaveCount(0)

  await page.evaluate(() => (window as unknown as { restoreDownloadClick(): void }).restoreDownloadClick())
  await trigger.click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download Markdown' }).click()
  expect(await downloadedText(await downloadPromise)).toBe('Unchanged')
  await expect(host.locator('.status')).toBeEmpty()
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { exportTracking(): { active: number } }).exportTracking().active)).toBe(0)
})
