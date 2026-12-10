import { expect, test } from '@playwright/test'

test('all dialogs have a viewport-bounded minimum width without horizontal overflow', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const host = document.querySelector('jigsaw-md')!
    host.addEventListener('link-dialog-open', (event) => event.detail.respondWith(true))
    host.addEventListener('image-dialog-open', (event) => event.detail.respondWith(true))
    host.addEventListener('link-search', (event) => event.detail.respondWith([{ text: 'Long link', url: '/a-very-long-link-without-spaces-to-check-wrapping' }]))
    host.addEventListener('image-search', (event) => event.detail.respondWith([{ alt: 'Long image', url: '/a-very-long-image-without-spaces-to-check-wrapping.png' }]))
  })

  for (const width of [1280, 320, 240, 180]) {
    await page.setViewportSize({ width, height: 720 })
    for (const name of ['Edit link', 'Edit image', 'Settings', 'Markdown help', 'Document info', 'About JigsawMD']) {
      if (name === 'Edit link' || name === 'Edit image') {
        await page.getByRole('button', { name: name === 'Edit link' ? 'Edit link' : 'Insert image', exact: true }).click()
        await page.getByRole('tab', { name: 'Specific' }).click()
        await expect(page.getByRole('button', { name: /^Long (link|image)/ })).toBeVisible()
      } else {
        await page.getByRole('button', { name: 'JigsawMD menu' }).click()
        await page.getByRole('menuitem', { name: name === 'About JigsawMD' ? 'About' : name }).click()
      }
      const dialog = page.getByRole('dialog', { name })
      const geometry = await dialog.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        const controls = [...element.querySelectorAll<HTMLElement>('button,input,select,.dialog-header h3,.help-body,.document-info-body,.link-results,.image-results')]
          .filter((child) => child.getClientRects().length > 0)
        return {
          width: bounds.width, left: bounds.left, right: bounds.right,
          scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
          overflow: controls.flatMap((child) => {
            const box = child.getBoundingClientRect()
            return box.left >= bounds.left && box.right <= bounds.right && child.scrollWidth <= child.clientWidth + 1
              ? [] : [{ tag: child.tagName, name: child.getAttribute('aria-label') ?? child.textContent, left: box.left, right: box.right, scroll: child.scrollWidth, client: child.clientWidth }]
          }),
        }
      })
      expect(geometry.width).toBeGreaterThanOrEqual(Math.min(320, width - 32) - 0.1)
      expect(geometry.width).toBeLessThanOrEqual(Math.min(448, width - 32) + 0.1)
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(width)
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth)
      expect(geometry.overflow, `${name} at ${width}px`).toEqual([])
      await dialog.getByRole('button', { name: 'Close dialog' }).click()
    }
  }
})

test('dialog actions share available space and wrap without overflowing', async ({ page }) => {
  await page.goto('/')
  for (const width of [1280, 180]) {
    await page.setViewportSize({ width, height: 720 })
    await page.getByRole('button', { name: 'Find and replace' }).click()
    const dialog = page.getByRole('dialog', { name: 'Find and replace' })
    const positions = await dialog.locator('.buttons').evaluate((row) => {
      const bounds = row.getBoundingClientRect()
      return [...row.querySelectorAll('button')].map((button) => {
        const box = button.getBoundingClientRect()
        return { left: box.left - bounds.left, right: box.right - bounds.right, top: box.top, width: box.width, scroll: button.scrollWidth, client: button.clientWidth }
      })
    })
    expect(positions).toHaveLength(2)
    for (const button of positions) {
      expect(button.left).toBeGreaterThanOrEqual(-1)
      expect(button.right).toBeLessThanOrEqual(1)
      expect(button.scroll).toBeLessThanOrEqual(button.client + 1)
    }
    if (width === 1280) {
      expect(positions[0].top).toBe(positions[1].top)
      expect(positions[0].width).toBeCloseTo(positions[1].width, 0)
    } else {
      expect(positions[1].top).toBeGreaterThan(positions[0].top)
    }
    await page.keyboard.press('Escape')
  }
})
