import { expect, test } from '@playwright/test'
import type { JigsawMdElement } from '../src/index'

test('upgrades locale markup and gives pre-upgrade properties precedence', async ({ page }) => {
  await page.route('**/locale-attribute-upgrade', (route) => route.fulfill({
    contentType: 'text/html',
    body: `
      <jigsaw-md id="markup" locale="NL-be"></jigsaw-md>
      <jigsaw-md id="property" locale="nl"></jigsaw-md>
      <jigsaw-md id="settings" locale="nl"></jigsaw-md>
      <script>
        const property = document.querySelector('#property')
        property.settings = { locale: 'nl', theme: 'dark' }
        property.locale = 'en-US'
        document.querySelector('#settings').settings = { locale: 'nl-BE' }
      </script>
      <script type="module" src="/src/index.ts"></script>`,
  }))
  await page.goto('/locale-attribute-upgrade')
  const markup = page.locator('#markup')
  const property = page.locator('#property')
  const settings = page.locator('#settings')
  await expect(markup.getByRole('button', { name: 'Vet', exact: true })).toBeVisible()
  await expect(property.getByRole('button', { name: 'Bold', exact: true })).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Vet', exact: true })).toBeVisible()
  for (const [host, locale] of [[markup, 'nl-BE'], [property, 'en-US'], [settings, 'nl-BE']] as const) {
    await expect(host).toHaveAttribute('locale', locale)
    expect(await host.evaluate((element) => {
      const editor = element as JigsawMdElement
      return { locale: editor.locale, settings: editor.settings.locale }
    })).toEqual({ locale, settings: locale })
  }
  await expect(property).toHaveAttribute('data-color-scheme', 'dark')
  await markup.evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(markup).toHaveAttribute('locale', 'nl-BE')
  await expect(markup.getByRole('button', { name: 'Vet', exact: true })).toBeVisible()
  await markup.evaluate((element) => {
    element.remove()
    element.setAttribute('locale', 'en')
    document.body.append(element)
  })
  await expect(markup).toHaveAttribute('locale', 'en')
  await expect(markup.getByRole('button', { name: 'Bold', exact: true })).toBeVisible()
})

test('updates and removes locale attributes without losing an open dialog or editor history', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Hello' })
  const editor = host.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await page.keyboard.press('ControlOrMeta+A')
  await host.getByRole('button', { name: 'Edit link' }).click()
  await host.getByLabel('Link text').fill('Adjusted')
  await host.getByLabel('Link URL').fill('/target')
  await host.getByLabel('Link URL').focus()
  await host.evaluate((element) => {
    let inputs = 0
    let settings = 0
    element.addEventListener('input', () => { inputs++ })
    element.addEventListener('settings-change', () => { settings++ })
    Object.assign(window, { attributeEvents: () => ({ inputs, settings }) })
    element.setAttribute('locale', 'NL-be')
  })
  await expect(host).toHaveAttribute('locale', 'nl-BE')
  await expect(host.getByRole('dialog', { name: 'Link bewerken' })).toBeVisible()
  await expect(host.getByLabel('Linktekst')).toHaveValue('Adjusted')
  await expect(host.getByLabel('Link-URL')).toHaveValue('/target')
  await expect(host.getByLabel('Link-URL')).toBeFocused()
  expect(await host.evaluate((element) => (element as JigsawMdElement).settings.locale)).toBe('nl-BE')
  await host.evaluate((element) => element.removeAttribute('locale'))
  await expect(host).not.toHaveAttribute('locale')
  await expect(host.getByRole('dialog', { name: 'Edit link' })).toBeVisible()
  await expect(host.getByLabel('Link URL')).toBeFocused()
  expect(await host.evaluate((element) => (element as JigsawMdElement).locale)).toBe('en')
  expect(await page.evaluate(() => (window as unknown as { attributeEvents(): unknown }).attributeEvents()))
    .toEqual({ inputs: 0, settings: 0 })
  await host.locator('#link-dialog [data-dialog="submit"]').click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('[Adjusted](/target)')
  await host.getByRole('button', { name: 'Undo' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('Hello!')
})

test('reflects properties and Settings while keeping instances and programmatic events independent', async ({ page }) => {
  await page.goto('/')
  const first = page.locator('jigsaw-md').first()
  await first.evaluate((element) => {
    const editor = element as JigsawMdElement
    const events: unknown[] = []
    editor.addEventListener('settings-change', (event) => events.push(event.detail))
    Object.assign(window, { localeSettingsEvents: events })
    editor.locale = 'NL-be'
    document.body.append(document.createElement('jigsaw-md'))
  })
  const second = page.locator('jigsaw-md').nth(1)
  await expect(first).toHaveAttribute('locale', 'nl-BE')
  await expect(second).not.toHaveAttribute('locale')
  await first.evaluate((element) => { (element as JigsawMdElement).settings = { locale: 'en-GB' } })
  await expect(first).toHaveAttribute('locale', 'en-GB')
  await first.getByRole('button', { name: 'JigsawMD menu' }).click()
  await first.getByRole('menuitem', { name: 'Settings' }).click()
  await first.getByLabel('Language', { exact: true }).focus()
  await first.getByLabel('Language', { exact: true }).selectOption('nl')
  await expect(first).toHaveAttribute('locale', 'nl')
  await expect(first.getByLabel('Taal', { exact: true })).toBeFocused()
  expect(await first.evaluate((element) => (element as JigsawMdElement).settings.locale)).toBe('nl')
  await first.evaluate((element) => element.setAttribute('locale', 'en'))
  await expect(first.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await expect(first.getByLabel('Language', { exact: true })).toHaveValue('en')
  await expect(first.getByLabel('Language', { exact: true })).toBeFocused()
  await first.evaluate((element) => {
    element.removeAttribute('locale')
    ;(element as JigsawMdElement).settings = { theme: 'dark' }
  })
  await expect(first).not.toHaveAttribute('locale')
  await first.getByLabel('Appearance').selectOption('light')
  await expect(first).not.toHaveAttribute('locale')
  expect(await page.evaluate(() => (window as unknown as { localeSettingsEvents: unknown[] }).localeSettingsEvents)).toEqual([
    { theme: 'system', spellcheck: true, disabledFeatures: [], locale: 'nl', enableUnderline: false, allowImgTag: false, showWordCount: false },
    { theme: 'light', spellcheck: true, disabledFeatures: [], locale: 'en', enableUnderline: false, allowImgTag: false, showWordCount: false },
  ])
  expect(await second.evaluate((element) => (element as JigsawMdElement).locale)).toBe('en')
  await first.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(first).toHaveAttribute('locale', 'en')
})

test('rejects invalid attributes, restores the prior value, and reports the error', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const result = await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    const errors: string[] = []
    window.addEventListener('error', (event) => {
      errors.push(event.message)
      event.preventDefault()
    })
    editor.locale = 'nl'
    editor.setAttribute('locale', 'bad_tag')
    editor.setAttribute('locale', '')
    let propertyError = false
    try { Reflect.set(editor, 'locale', 'bad_tag') } catch (error) { propertyError = error instanceof TypeError }
    let settingsError = false
    try { Reflect.set(editor, 'settings', { locale: 'bad_tag', theme: 'dark' }) } catch (error) { settingsError = error instanceof TypeError }
    return {
      errors, propertyError, settingsError, attribute: editor.getAttribute('locale'),
      locale: editor.locale, settings: editor.settings.locale, theme: editor.theme,
    }
  })
  expect(result.errors).toHaveLength(2)
  for (const error of result.errors) expect(error).toContain('locale must be a valid BCP 47 language tag.')
  expect(result).toMatchObject({ propertyError: true, settingsError: true, attribute: 'nl', locale: 'nl', settings: 'nl', theme: 'system' })
  await expect(host.getByRole('button', { name: 'Vet', exact: true })).toBeVisible()
})

test('rejects invalid initial markup and retains the default locale', async ({ page }) => {
  await page.route('**/invalid-locale-upgrade', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<script>
      window.localeErrors = []
      window.addEventListener('error', (event) => { window.localeErrors.push(event.message); event.preventDefault() })
    </script><jigsaw-md locale="bad_tag"></jigsaw-md><script type="module" src="/src/index.ts"></script>`,
  }))
  await page.goto('/invalid-locale-upgrade')
  const host = page.locator('jigsaw-md')
  await expect(host.getByRole('button', { name: 'Bold', exact: true })).toBeVisible()
  await expect(host).not.toHaveAttribute('locale')
  expect(await host.evaluate((element) => (element as JigsawMdElement).locale)).toBe('en')
  const errors = await page.evaluate(() => (window as unknown as { localeErrors: string[] }).localeErrors)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toContain('locale must be a valid BCP 47 language tag.')
})
