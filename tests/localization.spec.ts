import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { JigsawMdElement, CustomImage, CustomLink, TranslationCatalog } from '../src/index'

test('localizes the toolbar, dialogs, help, and task labels in Dutch', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '- [x] task\n\nDocument'
    editor.locale = 'nl'
    let inputs = 0
    editor.addEventListener('input', () => { inputs++ })
    Object.assign(window, { localizationInputs: () => inputs })
  })
  await expect(page.getByRole('group', { name: 'Opmaakwerkbalk' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Markdown-editor' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Vet', exact: true })).toHaveAttribute('title', 'Vet')
  await expect(page.getByRole('checkbox', { name: 'Taak voltooid' })).toBeChecked()
  const menu = page.getByRole('button', { name: 'JigsawMD-menu' })
  await menu.click()
  await expect(page.getByRole('menuitem', { name: 'HTML downloaden' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Markdown downloaden' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Instellingen' }).click()
  const settings = page.getByRole('dialog', { name: 'Instellingen' })
  await expect(settings.getByLabel('Weergave')).toHaveValue('system')
  await expect(settings.getByLabel('Taal', { exact: true })).toHaveValue('nl')
  await expect(settings.getByRole('option', { name: 'Donker' })).toBeAttached()
  await expect(settings.getByLabel('Spellingcontrole inschakelen')).toBeChecked()
  await settings.getByRole('button', { name: 'Dialoogvenster sluiten' }).click()

  await menu.click()
  await page.getByRole('menuitem', { name: 'Markdown-hulp' }).click()
  const help = page.getByRole('dialog', { name: 'Markdown-hulp' })
  await expect(help.getByRole('region', { name: 'Markdown-handleiding' })).toContainText('HTML downloaden')
  await expect(help.locator('[data-help-icon="bold"]').locator('svg')).toHaveAttribute('aria-hidden', 'true')
  const shortcuts = await host.evaluate((element) =>
    [...element.shadowRoot!.querySelectorAll('#help-dialog code')].map((code) => code.textContent))
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  const englishShortcuts = await host.evaluate((element) =>
    [...element.shadowRoot!.querySelectorAll('#help-dialog code')].map((code) => code.textContent))
  expect(shortcuts).toEqual(englishShortcuts)
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await help.getByRole('button', { name: 'Dialoogvenster sluiten' }).click()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Over', exact: true }).click()
  const about = page.getByRole('dialog', { name: 'Over JigsawMD' })
  await expect(about).toContainText('Gemaakt door Front Crafter')
  await about.getByRole('button', { name: 'Dialoogvenster sluiten' }).click()

  await page.getByRole('button', { name: 'Kop', exact: true }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Kop 4' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Tabel', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Tabel invoegen' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => (window as unknown as { localizationInputs(): number }).localizationInputs())).toBe(0)
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toContain('[x] task')
})

test('preserves settings controls and focus when locale and overrides change', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Unchanged' })
  await page.getByRole('button', { name: 'JigsawMD menu' }).click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByLabel('Appearance').selectOption('dark')
  const spellcheck = settings.getByLabel('Enable spellcheck')
  await spellcheck.uncheck()
  await spellcheck.focus()
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.translations = { nl: { messages: { settings: 'Voorkeuren', appearance: 'Thema' } } }
    editor.locale = 'nl'
  })
  const translated = page.getByRole('dialog', { name: 'Voorkeuren' })
  await expect(translated).toBeVisible()
  await expect(translated.getByLabel('Thema')).toHaveValue('dark')
  await expect(translated.getByLabel('Spellingcontrole inschakelen')).not.toBeChecked()
  await expect(translated.getByLabel('Spellingcontrole inschakelen')).toBeFocused()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('Unchanged')
})

test('changes the language from Settings without losing focus, content, or instance isolation', async ({ page }) => {
  await page.goto('/')
  const first = page.locator('jigsaw-md').first()
  await first.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = 'Document'
    editor.settings = { theme: 'dark', disabledFeatures: ['image'] }
    editor.translations = {
      'fr-CA': { messages: { language: 'Langue', settings: 'Paramètres', save: 'Enregistrer' } },
      zz: {},
    }
    const events: unknown[] = []
    let inputs = 0
    editor.addEventListener('settings-change', (event) => {
      events.push({ ...event.detail, bubbles: event.bubbles, composed: event.composed })
    })
    editor.addEventListener('input', () => { inputs++ })
    Object.assign(window, { languageEvents: events, languageInputs: () => inputs })
    document.body.append(document.createElement('jigsaw-md'))
  })
  const second = page.locator('jigsaw-md').nth(1)
  await first.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await first.getByRole('button', { name: 'JigsawMD menu' }).click()
  await first.getByRole('menuitem', { name: 'Settings' }).click()
  const language = first.getByLabel('Language', { exact: true })
  await expect(language.locator('option')).toHaveCount(4)
  await expect(language.locator('option[value="en"]')).toContainText('en')
  await expect(language.locator('option[value="nl"]')).toContainText('nl')
  await expect(language.locator('option[value="fr-CA"]')).toHaveAttribute('lang', 'fr-CA')
  await expect(language.locator('option[value="fr-CA"]')).toContainText('fr-CA')
  await expect(language.locator('option[value="zz"]')).toHaveText('zz')
  await language.focus()
  await language.selectOption('nl')
  const dutch = first.getByLabel('Taal', { exact: true })
  await expect(dutch).toBeFocused()
  await expect(first.getByRole('dialog', { name: 'Instellingen' })).toBeVisible()
  await expect(first.getByRole('button', { name: 'Opslaan' })).toBeVisible()
  await dutch.selectOption('fr-CA')
  await expect(first.getByLabel('Langue')).toBeFocused()
  await expect(first.getByRole('dialog', { name: 'Paramètres' })).toBeVisible()
  await expect(first.getByRole('button', { name: 'Enregistrer' })).toBeVisible()
  expect(await first.evaluate((element) => {
    const editor = element as JigsawMdElement
    return { locale: editor.locale, settings: editor.settings, markdown: editor.getMarkdown() }
  })).toEqual({
    locale: 'fr-CA',
    settings: { theme: 'dark', spellcheck: true, disabledFeatures: ['image'], locale: 'fr-CA', enableUnderline: false, allowImgTag: false, showWordCount: false },
    markdown: 'Document!',
  })
  expect(await second.evaluate((element) => {
    const editor = element as JigsawMdElement
    return { locale: editor.locale, settings: editor.settings.locale }
  }))
    .toEqual({ locale: 'en', settings: 'en' })
  expect(await page.evaluate(() => (window as unknown as { languageEvents: unknown[] }).languageEvents)).toEqual([
    { theme: 'dark', spellcheck: true, disabledFeatures: ['image'], locale: 'nl', enableUnderline: false, allowImgTag: false, showWordCount: false, bubbles: true, composed: true },
    { theme: 'dark', spellcheck: true, disabledFeatures: ['image'], locale: 'fr-CA', enableUnderline: false, allowImgTag: false, showWordCount: false, bubbles: true, composed: true },
  ])
  expect(await page.evaluate(() => (window as unknown as { languageInputs(): number }).languageInputs())).toBe(1)
  await first.getByRole('button', { name: 'Close dialog' }).click()
  await first.getByRole('button', { name: 'Undo' }).click()
  expect(await first.evaluate((element) => (element as JigsawMdElement).getMarkdown())).toBe('Document')
})

test('synchronizes the language selector with programmatic locale and catalog changes', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    let count = 0
    editor.addEventListener('settings-change', () => { count++ })
    Object.assign(window, { programmaticLanguageEvents: () => count })
    editor.settings = { locale: 'NL-be', spellcheck: false }
  })
  await host.getByRole('button', { name: 'JigsawMD-menu' }).click()
  await host.getByRole('menuitem', { name: 'Instellingen' }).click()
  const language = host.getByLabel('Taal', { exact: true })
  await expect(language).toHaveValue('nl-BE')
  await expect(language.locator('option[value="nl-BE"]')).toContainText('nl-BE')
  await language.focus()
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.translations = { 'fr-FR': { messages: { language: 'Langue' } } }
    editor.locale = 'fr-FR'
  })
  await expect(host.getByLabel('Langue')).toHaveValue('fr-FR')
  await expect(host.getByLabel('Langue')).toBeFocused()
  await expect(host.getByLabel('Enable spellcheck')).not.toBeChecked()
  await host.evaluate((element) => { (element as JigsawMdElement).translations = {} })
  await expect(host.getByLabel('Language', { exact: true })).toHaveValue('fr-FR')
  await expect(host.getByLabel('Language', { exact: true })).toBeFocused()
  expect(await page.evaluate(() => (window as unknown as { programmaticLanguageEvents(): number }).programmaticLanguageEvents())).toBe(0)
  await host.getByLabel('Language', { exact: true }).selectOption('en')
  await expect(host.getByLabel('Language', { exact: true }).locator('option[value="fr-FR"]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { programmaticLanguageEvents(): number }).programmaticLanguageEvents())).toBe(1)
})

test('changes locale while a link dialog and its error are open without losing input or focus', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = 'Selected text' })
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.getByRole('button', { name: 'Edit link' }).click()
  await page.getByLabel('Link text').fill('Adjusted')
  const url = page.locator('#link-url')
  await url.fill('javascript:alert(1)')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  await expect(page.locator('#link-dialog .error')).toHaveText('Enter a valid http, https, mailto, tel, or relative URL.')
  await url.focus()
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  const dialog = page.getByRole('dialog', { name: 'Link bewerken' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Linktekst')).toHaveValue('Adjusted')
  await expect(dialog.getByLabel('Link-URL')).toHaveValue('javascript:alert(1)')
  await expect(dialog.getByLabel('Link-URL')).toBeFocused()
  await expect(dialog.locator('.error')).toHaveText('Voer een geldige http-, https-, mailto-, tel- of relatieve URL in.')
  await dialog.getByLabel('Link-URL').fill('/target')
  await dialog.getByRole('button', { name: 'Link invoegen' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('[Adjusted](/target)')
})

test('localizes the required link URL validation message', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => { (element as JigsawMdElement).value = '' })
  await page.getByRole('textbox', { name: 'Markdown editor' }).click()
  await page.getByRole('button', { name: 'Edit link' }).click()
  const url = page.locator('#link-url')
  await page.locator('#link-dialog [data-dialog="submit"]').click()
  await expect.poll(() => url.evaluate((element: HTMLInputElement) => element.validationMessage)).toBe('Enter a link URL.')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect.poll(() => url.evaluate((element: HTMLInputElement) => element.validationMessage)).toBe('Voer een link-URL in.')
  await url.fill('/valid')
  await expect.poll(() => url.evaluate((element: HTMLInputElement) => element.validationMessage)).toBe('')
  await page.getByRole('button', { name: 'Link invoegen' }).click()
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('[/valid](/valid)')
})

test('updates async search messages but leaves provider content and errors unchanged', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.locale = 'nl'
    editor.addEventListener('link-dialog-open', (event) => event.detail.respondWith(true))
    editor.addEventListener('link-search', (event) => {
      event.detail.respondWith(new Promise<CustomLink[]>((resolve, reject) => {
        Object.assign(window, { resolveLocalizedLinks: resolve, rejectLocalizedLinks: reject })
      }))
    })
  })
  await page.getByRole('textbox', { name: 'Markdown-editor' }).click()
  await page.getByRole('button', { name: 'Link bewerken' }).click()
  await page.getByRole('tab', { name: 'Specifiek' }).click()
  const status = page.locator('.link-search-status')
  await expect(status).toHaveText('Links zoeken...')
  const search = page.getByLabel('Specifieke links zoeken')
  await search.fill('query')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(page.getByRole('dialog', { name: 'Edit link' })).toBeVisible()
  await expect(page.getByLabel('Search specific links')).toHaveValue('query')
  await expect(status).toHaveText('Searching links...')
  await page.evaluate(() => (window as unknown as { resolveLocalizedLinks(links: CustomLink[]): void }).resolveLocalizedLinks([
    { text: 'Provider <b>literal</b>', url: '/one' }, { text: 'Second', url: '/two' },
  ]))
  await expect(status).toHaveText('2 links found.')
  await expect(page.getByRole('button', { name: 'Provider <b>literal</b> (/one)' })).toBeVisible()
  await expect(page.locator('.link-results b')).toHaveCount(0)
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(status).toHaveText('2 links gevonden.')
  await page.getByLabel('Specifieke links zoeken').fill('other')
  await page.evaluate(() => (window as unknown as { rejectLocalizedLinks(error: Error): void }).rejectLocalizedLinks(new Error('Provider failure')))
  await expect(page.locator('#link-dialog .error')).toHaveText('Provider failure')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(page.locator('#link-dialog .error')).toHaveText('Provider failure')
})

test('updates image search status without losing pending requests or provider text', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.locale = 'nl'
    editor.addEventListener('image-dialog-open', (event) => event.detail.respondWith(true))
    editor.addEventListener('image-search', (event) => {
      event.detail.respondWith(new Promise<CustomImage[]>((resolve) => {
        Object.assign(window, { resolveLocalizedImages: resolve })
      }))
    })
  })
  await page.getByRole('textbox', { name: 'Markdown-editor' }).click()
  await page.getByRole('button', { name: 'Afbeelding invoegen' }).click()
  await page.getByRole('tab', { name: 'Specifiek' }).click()
  const status = page.locator('.image-search-status')
  await expect(status).toHaveText('Afbeeldingen zoeken...')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(status).toHaveText('Searching images...')
  await page.evaluate(() => (window as unknown as { resolveLocalizedImages(images: CustomImage[]): void }).resolveLocalizedImages([
    { alt: 'Provider image', url: '/provider.png' },
  ]))
  await expect(status).toHaveText('1 image found.')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await expect(status).toHaveText('1 afbeelding gevonden.')
  await page.getByRole('button', { name: 'Provider image (/provider.png)' }).click()
  await expect(page.getByLabel('Alt-tekst')).toHaveValue('Provider image')
  await expect(page.getByLabel('Afbeeldings-URL')).toHaveValue('/provider.png')
})

test('localizes image and download errors while preserving original provider errors', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.locale = 'nl'
    editor.selectImage = () => 'javascript:bad'
    editor.addEventListener('image-error', (event) => {
      Object.assign(window, { originalImageError: event.detail.error.message })
    })
  })
  await page.getByRole('textbox', { name: 'Markdown-editor' }).click()
  await page.getByRole('button', { name: 'Afbeelding invoegen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Afbeelding bewerken' })
  await dialog.getByLabel('Alt-tekst').fill('Ongewijzigd')
  await dialog.getByRole('button', { name: 'Afbeelding kiezen of uploaden' }).click()
  await expect(dialog.locator('.error')).toHaveText('De afbeeldingscallback heeft een ongeldige URL opgegeven.')
  await expect(host.locator('.status')).toHaveText('De afbeeldingscallback heeft een ongeldige URL opgegeven.')
  expect(await page.evaluate(() => (window as unknown as { originalImageError: string }).originalImageError))
    .toBe('The image callback returned an invalid URL.')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(page.getByRole('dialog', { name: 'Edit image' }).getByLabel('Alt text')).toHaveValue('Ongewijzigd')
  await expect(host.locator('.status')).toHaveText('The image callback returned an invalid URL.')
  await page.getByRole('button', { name: 'Close dialog' }).click()

  await page.evaluate(() => {
    const original = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download')) throw new Error('Host error <literal>')
      original.call(this)
    }
  })
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'nl' })
  await page.getByRole('button', { name: 'JigsawMD-menu' }).click()
  await page.getByRole('menuitem', { name: 'HTML downloaden' }).click()
  await expect(host.locator('.status')).toHaveText('HTML downloaden is mislukt: Host error <literal>')
  await expect(host.locator('.status literal')).toHaveCount(0)
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'en' })
  await expect(host.locator('.status')).toHaveText('Unable to download HTML: Host error <literal>')
})

test('merges overrides safely, validates configuration, and supports RTL fallback', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const result = await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    const catalog: TranslationCatalog = {
      nl: { messages: { bold: '<img src=x onerror=alert(1)>', helpBold: '<b>literal</b> {1} {0}' } },
      'nl-BE': { messages: { save: 'Bewaren' } },
      en: { messages: { undo: 'Reverse' } },
      ar: { direction: 'rtl', messages: { bold: 'عريض', downloadMarkdown: 'تنزيل مستند ماركداون طويل جدًا جدًا جدًا' } },
    }
    editor.translations = catalog
    catalog['nl-BE'].messages!.save = 'mutated'
    const copy = editor.translations
    copy['nl-BE'].messages!.save = 'also mutated'
    editor.locale = 'NL-be'
    const before = editor.translations
    const invalid: unknown[] = [
      null, { nl: { messages: null } }, { nl: { messages: { unknown: 'x' } } },
      { nl: { direction: 'sideways' } }, { nl: { messages: { helpBold: 'No placeholders' } } },
      { nl: { messages: { manyLinks: '{count} {extra}' } } }, { 'not_a_locale': {} },
      new Date(), { nl: { messages: new Map() } },
    ]
    const errors = invalid.map((value) => {
      try { Reflect.set(editor, 'translations', value); return false } catch (error) { return error instanceof TypeError }
    })
    let localeError = false
    try { Reflect.set(editor, 'locale', 'not_a_locale') } catch (error) { localeError = error instanceof TypeError }
    return { locale: editor.locale, errors, localeError, unchanged: JSON.stringify(editor.translations) === JSON.stringify(before) }
  })
  expect(result).toEqual({ locale: 'nl-BE', errors: Array(9).fill(true), localeError: true, unchanged: true })
  await expect(page.getByRole('button', { name: 'Bewaren' })).toBeVisible()
  const bold = host.locator('[data-action="bold"]')
  await expect(bold).toHaveAttribute('aria-label', '<img src=x onerror=alert(1)>')
  await expect(bold).toHaveAttribute('lang', 'nl')
  await expect(bold.locator('img')).toHaveCount(0)
  await page.getByRole('button', { name: 'JigsawMD-menu' }).click()
  await page.getByRole('menuitem', { name: 'Markdown-hulp' }).click()
  const helpBold = host.locator('#help-dialog [data-i18n-code="helpBold"]')
  await expect(helpBold).toContainText('<b>literal</b>')
  await expect(helpBold.locator('b')).toHaveCount(0)
  await expect(helpBold.locator('code')).toHaveCount(2)
  await page.getByRole('button', { name: 'Dialoogvenster sluiten' }).click()
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'fr-CA' })
  await expect(page.getByRole('button', { name: 'Reverse' })).toBeVisible()
  await expect(bold).toHaveAttribute('aria-label', 'Bold')
  await expect(bold).toHaveAttribute('lang', 'en')
  await host.evaluate((element) => { (element as JigsawMdElement).locale = 'ar' })
  const toolbar = host.locator('.toolbar')
  await expect(toolbar).toHaveAttribute('dir', 'rtl')
  await expect(bold).toHaveAttribute('aria-label', 'عريض')
  await expect(bold).toHaveAttribute('lang', 'ar')
  await expect(host.locator('[data-action="italic"]')).toHaveAttribute('lang', 'en')
  for (const width of [320, 180]) {
    await page.setViewportSize({ width, height: 720 })
    await page.getByRole('button', { name: 'JigsawMD menu' }).click()
    const menu = page.getByRole('menu', { name: 'JigsawMD' })
    const menuBounds = await menu.boundingBox()
    expect(menuBounds!.x).toBeGreaterThanOrEqual(0)
    expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(width)
    const dimensions = await menu.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }))
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client)
    if (width === 320) await page.keyboard.press('Escape')
  }
  await page.getByRole('menuitem', { name: 'Markdown help' }).click()
  const help = page.getByRole('dialog', { name: 'Markdown help' })
  await expect(help).toHaveAttribute('dir', 'rtl')
  await expect(help.locator('code').first()).toHaveAttribute('dir', 'ltr')
  await expect(host.locator('.editor')).not.toHaveAttribute('dir', /.+/)
})

test('keeps task labels localized across undo and in exported HTML', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.value = '- [ ] task'
    editor.translations = { nl: { messages: { taskComplete: 'Voltooid', documentTitle: 'Uitvoer' } } }
    editor.locale = 'nl'
  })
  await page.getByRole('checkbox', { name: 'Voltooid' }).check()
  await page.getByRole('button', { name: 'Ongedaan maken' }).click()
  await expect(page.getByRole('checkbox', { name: 'Voltooid' })).not.toBeChecked()
  await page.getByRole('button', { name: 'Opnieuw', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Voltooid' })).toBeChecked()
  await page.getByRole('button', { name: 'JigsawMD-menu' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'HTML downloaden' }).click()
  const download = await downloadPromise
  const path = await download.path()
  if (!path) throw new Error('Download has no local path.')
  const html = await readFile(path, 'utf8')
  expect(html).toContain('<title>Uitvoer</title>')
  expect(html).toContain('aria-label="Voltooid"')
  expect(html).toContain('lang="nl"')
})

test('exports immutable dictionaries and complete shortcut placeholders', async ({ page }) => {
  await page.goto('/')
  const values = await page.evaluate(async () => {
    const modulePath = '/src/index.ts'
    const api = await import(modulePath) as typeof import('../src/index')
    const editor = document.querySelector('jigsaw-md')!
    editor.translations = { nl: { messages: api.dutchTranslations } }
    return {
      englishFrozen: Object.isFrozen(api.englishTranslations),
      dutchFrozen: Object.isFrozen(api.dutchTranslations),
      shortcutsFrozen: Object.isFrozen(api.helpShortcutTokens) &&
        Object.values(api.helpShortcutTokens).every((tokens) => Object.isFrozen(tokens)),
      sameKeys: JSON.stringify(Object.keys(api.englishTranslations).sort()) === JSON.stringify(Object.keys(api.dutchTranslations).sort()),
    }
  })
  expect(values).toEqual({ englishFrozen: true, dutchFrozen: true, shortcutsFrozen: true, sameKeys: true })
})

test('preserves editing selection, undo, and per-instance isolation across locale changes', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.body.append(document.createElement('jigsaw-md')))
  const first = page.locator('jigsaw-md').first()
  const second = page.locator('jigsaw-md').last()
  await first.evaluate((element) => { (element as JigsawMdElement).value = 'Hello' })
  const editor = first.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await page.keyboard.press('ControlOrMeta+A')
  await first.evaluate((element) => {
    let inputs = 0
    element.addEventListener('input', () => { inputs++ })
    Object.assign(window, { localizedInputCount: () => inputs })
    ;(element as JigsawMdElement).locale = 'nl'
  })
  expect(await page.evaluate(() => (window as unknown as { localizedInputCount(): number }).localizedInputCount())).toBe(0)
  expect(await first.evaluate((element) => (element as JigsawMdElement).value)).toBe('Hello!')
  await expect(second.getByRole('button', { name: 'Bold', exact: true })).toBeVisible()
  await first.getByRole('button', { name: 'Vet', exact: true }).click()
  expect(await first.evaluate((element) => (element as JigsawMdElement).value)).toBe('**Hello!**')
  await first.getByRole('button', { name: 'Ongedaan maken' }).click()
  expect(await first.evaluate((element) => (element as JigsawMdElement).value)).toBe('Hello!')
  await first.getByRole('button', { name: 'Opnieuw', exact: true }).click()
  expect(await first.evaluate((element) => (element as JigsawMdElement).value)).toBe('**Hello!**')
})

test('infers UI direction from the locale and permits an explicit override', async ({ page }) => {
  await page.goto('/')
  const host = page.locator('jigsaw-md')
  const toolbar = host.locator('.toolbar')
  for (const locale of ['ar', 'he', 'az-Arab', 'az-IR', 'pa-PK', 'und-Arab']) {
    await host.evaluate((element, value) => { (element as JigsawMdElement).locale = value }, locale)
    await expect(toolbar).toHaveAttribute('dir', 'rtl')
  }
  await host.evaluate((element) => {
    const editor = element as JigsawMdElement
    editor.locale = 'az-Arab'
    editor.translations = { az: { direction: 'ltr' } }
  })
  await expect(toolbar).toHaveAttribute('dir', 'ltr')
  await host.evaluate((element) => { (element as JigsawMdElement).translations = {} })
  await expect(toolbar).toHaveAttribute('dir', 'rtl')
})

test('honors pre-upgrade locale and dictionaries across reconnection', async ({ page }) => {
  await page.route('**/localized-pre-upgrade', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<jigsaw-md></jigsaw-md><script>
      const editor = document.querySelector('jigsaw-md')
      editor.settings = { locale: 'en', theme: 'dark' }
      editor.locale = 'nl'
      editor.translations = { nl: { messages: { save: 'Bewaren' } } }
      editor.value = 'Voor registratie'
    </script><script type="module" src="/src/index.ts"></script>`,
  }))
  await page.goto('/localized-pre-upgrade')
  const host = page.locator('jigsaw-md')
  await expect(page.getByRole('button', { name: 'Bewaren' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Markdown-editor' })).toHaveText('Voor registratie')
  await host.evaluate((element) => { element.remove(); document.body.append(element) })
  await expect(page.getByRole('button', { name: 'Bewaren' })).toBeVisible()
  expect(await host.evaluate((element) => (element as JigsawMdElement).locale)).toBe('nl')
  expect(await host.evaluate((element) => (element as JigsawMdElement).settings.locale)).toBe('nl')
  expect(await host.evaluate((element) => (element as JigsawMdElement).value)).toBe('Voor registratie')
})
