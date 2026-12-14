import { expect, test, type Page } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

async function drop(page: Page, type = 'image/png', data = 'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg=='): Promise<boolean> {
  return page.locator('#image-dialog .image-preview').evaluate((element, payload) => {
    const bytes = Uint8Array.from(atob(payload.data), (character) => character.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'image', { type: payload.type }))
    return element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer }))
  }, { type, data })
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).value = 'hello' })
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.getByRole('button', { name: 'Insert image' }).click()
})

test('orders image fields and the upload button visually and for keyboard use', async ({ page, browserName }) => {
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).uploadImage = () => null })
  const url = page.getByLabel('Image URL')
  const preview = page.locator('.image-preview')
  const choose = page.getByRole('button', { name: 'Choose or upload image' })
  const alt = page.getByLabel('Alt text')
  const align = page.locator('#image-align')
  const [urlBox, previewBox, chooseBox, altBox, alignBox] = await Promise.all(
    [url, preview, choose, alt, align].map((element) => element.boundingBox()),
  )
  expect(urlBox!.y + urlBox!.height).toBeLessThanOrEqual(previewBox!.y)
  expect(previewBox!.y + previewBox!.height).toBeLessThanOrEqual(chooseBox!.y)
  expect(altBox!.y + altBox!.height).toBeLessThanOrEqual(alignBox!.y)
  await url.focus()
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
  await expect(choose).toBeFocused()
  await alt.focus()
  await page.keyboard.press('Tab')
  await expect(align).toBeFocused()
})

test('shows a localized and accessible drop instruction only when uploading is available', async ({ page }) => {
  const hint = page.locator('.image-drop-hint')
  const preview = page.getByRole('group', { name: 'Image preview' })
  const choose = page.getByRole('button', { name: 'Choose or upload image' })
  await expect(hint).toBeHidden()
  await expect(preview).not.toHaveAttribute('aria-describedby')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).uploadImage = () => null })
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText('Drop an image onto the preview to upload it.')
  await expect(preview).toHaveAccessibleDescription('Drop an image onto the preview to upload it.')
  await expect(choose).toHaveAccessibleDescription('Drop an image onto the preview to upload it.')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(hint).toHaveText('Sleep een afbeelding naar het voorbeeld om deze te uploaden.')
  await expect(page.getByRole('group', { name: 'Voorbeeld van afbeelding' })).toHaveAccessibleDescription('Sleep een afbeelding naar het voorbeeld om deze te uploaden.')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).uploadImage = null })
  await expect(hint).toBeHidden()
  await expect(page.locator('.image-preview')).not.toHaveAttribute('aria-describedby')
})

test('previews and uploads a dropped image without inserting the local URL', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.uploadImage = (file, signal) => {
      Object.assign(window, { droppedFile: { type: file.type, size: file.size }, uploadSignal: signal })
      return new Promise((resolve) => Object.assign(window, { finishUpload: resolve }))
    }
  })
  await page.getByLabel('Alt text').fill('Landscape')
  expect(await drop(page)).toBe(false)
  await expect(page.locator('.image-upload-status')).toHaveText('Uploading image…')
  await expect(page.locator('.image-preview img')).toHaveAttribute('src', /^blob:/)
  await expect(page.locator('#image-dialog [data-image="apply"]')).toBeDisabled()
  await expect.poll(() => page.evaluate(() => (window as unknown as { droppedFile?: { type: string } }).droppedFile?.type)).toBe('image/png')
  await page.evaluate(() => (window as unknown as { finishUpload: (url: string) => void }).finishUpload('/uploaded.png'))
  await expect(page.getByLabel('Image URL')).toHaveValue('/uploaded.png')
  await expect(page.locator('.image-upload-status')).toBeEmpty()
  await page.locator('#image-dialog [data-image="apply"]').click()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' }).locator('img')).toHaveAttribute('src', '/uploaded.png')
  expect(await page.locator('jigsaw-md').evaluate((element) => (element as JigsawMdElement).value)).toContain('![Landscape](/uploaded.png)')
})

test('rejects invalid files and reports provider errors while keeping retry usable', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.uploadImage = () => { throw new Error('upload unavailable') }
    editor.addEventListener('image-error', (event) => {
      if (event instanceof CustomEvent) Object.assign(window, { lastImageError: event.detail.error.message })
    })
  })
  await page.getByLabel('Alt text').fill('Kept')
  await drop(page, 'text/plain')
  await expect(page.locator('#image-dialog .error')).toContainText('Drop one valid')
  await drop(page, 'image/png', 'bm90IGFuIGltYWdl')
  await expect(page.locator('#image-dialog .error')).toContainText('Drop one valid')
  await drop(page)
  await expect(page.locator('#image-dialog .error')).toHaveText('upload unavailable')
  await expect(page.getByLabel('Alt text')).toHaveValue('Kept')
  expect(await page.evaluate(() => (window as unknown as { lastImageError: string }).lastImageError)).toBe('upload unavailable')
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).uploadImage = () => 'javascript:bad' })
  await drop(page)
  await expect(page.locator('#image-dialog .error')).toContainText('invalid URL')
  await expect(page.getByLabel('Image URL')).toHaveValue('')
})

test('aborts superseded and cancelled uploads and revokes local previews', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    const created: string[] = []
    const revoked: string[] = []
    URL.createObjectURL = (blob) => { const url = create(blob); created.push(url); return url }
    URL.revokeObjectURL = (url) => { revoked.push(url); revoke(url) }
    const uploads: { signal: AbortSignal; resolve: (value: string | null) => void }[] = []
    ;(element as JigsawMdElement).uploadImage = (_file, signal) => new Promise((resolve) => uploads.push({ signal, resolve }))
    Object.assign(window, { uploads, created, revoked })
  })
  await drop(page)
  await expect.poll(() => page.evaluate(() => (window as unknown as { uploads: unknown[] }).uploads.length)).toBe(1)
  await drop(page)
  await expect.poll(() => page.evaluate(() => (window as unknown as { uploads: unknown[] }).uploads.length)).toBe(2)
  expect(await page.evaluate(() => (window as unknown as { uploads: { signal: AbortSignal }[] }).uploads[0].signal.aborted)).toBe(true)
  await page.evaluate(() => (window as unknown as { uploads: { resolve: (value: string | null) => void }[] }).uploads[0].resolve('/stale.png'))
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  expect(await page.evaluate(() => {
    const state = window as unknown as { uploads: { signal: AbortSignal }[]; created: string[]; revoked: string[] }
    return { aborted: state.uploads[1].signal.aborted, created: state.created, revoked: state.revoked }
  })).toEqual(expect.objectContaining({ aborted: true, created: expect.any(Array), revoked: expect.any(Array) }))
  const counts = await page.evaluate(() => {
    const state = window as unknown as { created: string[]; revoked: string[] }
    return [state.created.length, state.revoked.length, state.created.every((url) => state.revoked.includes(url))]
  })
  expect(counts).toEqual([2, 2, true])
})

test('cancels a pending upload when the host replaces the document', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).uploadImage = (_file, signal) => {
      Object.assign(window, { dropSignal: signal })
      return new Promise(() => {})
    }
  })
  await drop(page)
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { dropSignal?: AbortSignal }).dropSignal)).toBe(true)
  await page.locator('jigsaw-md').evaluate((element) => { (element as JigsawMdElement).value = 'replacement' })
  expect(await page.evaluate(() => (window as unknown as { dropSignal: AbortSignal }).dropSignal.aborted)).toBe(true)
  await expect(page.locator('.image-upload-status')).toBeEmpty()
})

test('cancels uploads on callback replacement and disconnect', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).uploadImage = (_file, signal) => {
      Object.assign(window, { dropSignal: signal })
      return new Promise(() => {})
    }
  })
  await drop(page)
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { dropSignal?: AbortSignal }).dropSignal)).toBe(true)
  await page.locator('jigsaw-md').evaluate((element) => {
    ;(element as JigsawMdElement).uploadImage = (_file, signal) => {
      Object.assign(window, { nextSignal: signal })
      return new Promise(() => {})
    }
  })
  expect(await page.evaluate(() => (window as unknown as { dropSignal: AbortSignal }).dropSignal.aborted)).toBe(true)
  await drop(page)
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { nextSignal?: AbortSignal }).nextSignal)).toBe(true)
  await page.locator('jigsaw-md').evaluate((element) => element.remove())
  expect(await page.evaluate(() => (window as unknown as { nextSignal: AbortSignal }).nextSignal.aborted)).toBe(true)
})

test('keeps the existing image selector as the button action', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = () => '/selected.png'
    editor.uploadImage = () => { throw new Error('unexpected upload') }
  })
  await page.getByRole('button', { name: 'Choose or upload image' }).click()
  await expect(page.getByLabel('Image URL')).toHaveValue('/selected.png')
})

test('supports the file chooser without a selector and honors cancellation', async ({ page }) => {
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.selectImage = null
    editor.uploadImage = () => null
  })
  const chooser = page.getByRole('button', { name: 'Choose or upload image' })
  await expect(chooser).toBeEnabled()
  const fileChooser = page.waitForEvent('filechooser')
  await chooser.press('Enter')
  const chooserEvent = await fileChooser
  await expect(page.locator('.image-upload-status')).toBeEmpty()
  await chooserEvent.setFiles({
    name: 'image.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg==', 'base64'),
  })
  await expect(page.locator('.image-upload-status')).toBeEmpty()
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await page.locator('#image-dialog input[type="file"]').evaluate((input) => input.dispatchEvent(new Event('cancel', { bubbles: true })))
  await expect(chooser).toBeEnabled()
})

test('prevents file navigation and disables drops when image editing is restricted', async ({ page }) => {
  const accepted = await page.locator('#image-dialog').evaluate((element) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['x'], 'image.png', { type: 'image/png' }))
    return element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer }))
  })
  expect(accepted).toBe(false)
  await page.locator('jigsaw-md').evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.uploadImage = () => { throw new Error('must not run') }
    editor.settings = { disabledFeatures: ['image'] }
  })
  await expect(page.locator('#image-dialog')).toBeHidden()
})
