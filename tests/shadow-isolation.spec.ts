import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('isolates chrome while applying host document styles and keeping task controls usable', async ({ page }) => {
  await page.goto('/')
  await page.addStyleTag({ content: `
    button, label { display: none !important; color: magenta !important; }
    input { width: 200px !important; height: 100px !important; opacity: 0 !important; }
    jigsaw-md h1 { color: rgb(123, 45, 67); }
    jigsaw-md p { font-style: italic; }
  ` })
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '# Title\n\nText\n\n- [ ] Task'
    editor.theme = 'dark'
  })
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  expect(await host.evaluate((element) => ({
    shadow: !!element.shadowRoot,
    documentInLightDom: !!element.querySelector('[contenteditable="true"]'),
    toolbarInShadow: !!element.shadowRoot?.querySelector('.toolbar'),
  }))).toEqual({ shadow: true, documentInLightDom: true, toolbarInShadow: true })
  await expect(editor.locator('h1')).toHaveCSS('color', 'rgb(123, 45, 67)')
  await expect(editor.locator('p')).toHaveCSS('font-style', 'italic')
  const checkbox = editor.getByRole('checkbox')
  await expect(checkbox).toBeVisible()
  await expect(checkbox).toHaveCSS('opacity', '1')
  await checkbox.check()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toContain('[x] Task')
  const bold = host.getByRole('button', { name: 'Bold', exact: true })
  await expect(bold).toBeVisible()
  await host.getByRole('button', { name: 'JigsawMD menu' }).click()
  await host.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(host.getByLabel('Appearance')).toBeVisible()
  await expect(host.getByRole('dialog', { name: 'Settings' }).locator('label').first()).toBeVisible()
})

test('preserves selection, input and submit events when embedded in another shadow root', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const wrapper = document.createElement('section')
    const outer = wrapper.attachShadow({ mode: 'open' })
    outer.innerHTML = '<style>jigsaw-md p { color: rgb(12, 34, 56) }</style><jigsaw-md></jigsaw-md>'
    document.body.append(wrapper)
    const host = outer.querySelector('jigsaw-md')!
    host.value = 'Selected'
    const events: { type: string; bubbles: boolean; composed: boolean }[] = []
    document.addEventListener('input', (event) => events.push({ type: event.type, bubbles: event.bubbles, composed: event.composed }))
    document.addEventListener('submit', (event) => events.push({ type: event.type, bubbles: event.bubbles, composed: event.composed }))
    Object.assign(window, { isolationEvents: events })
  })
  const host = page.locator('section').locator('jigsaw-md')
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  await expect(editor.locator('p')).toHaveCSS('color', 'rgb(12, 34, 56)')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await host.getByRole('button', { name: 'Bold', exact: true }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('**Selected**')
  await host.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await page.evaluate(() => (window as unknown as { isolationEvents: object[] }).isolationEvents)).toEqual([
    { type: 'input', bubbles: true, composed: true },
    { type: 'submit', bubbles: true, composed: true },
  ])
})
