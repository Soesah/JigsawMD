import { closeButton } from './close-button'
import type { EditorSettings } from '../settings'

type SettingsPreferences = Pick<EditorSettings, 'theme' | 'spellcheck' | 'locale' | 'showWordCount'>

export class SettingsDialog {
  readonly element = document.createElement('dialog')
  private readonly theme: HTMLSelectElement
  private readonly locale: HTMLSelectElement
  private readonly spellcheck: HTMLInputElement
  private readonly wordCount: HTMLInputElement

  constructor(private readonly onChange: (settings: SettingsPreferences) => void) {
    this.element.id = 'settings-dialog'
    this.element.setAttribute('aria-labelledby', 'settings-title')
    this.element.innerHTML = `
      <form>
        <div class="dialog-header"><h3 id="settings-title" data-i18n="settings"></h3>${closeButton()}</div>
        <label for="settings-theme" data-i18n="appearance"></label>
        <select id="settings-theme">
          <option value="system" data-i18n="system"></option>
          <option value="light" data-i18n="light"></option>
          <option value="dark" data-i18n="dark"></option>
        </select>
        <label for="settings-language" data-i18n="language"></label>
        <select id="settings-language"></select>
        <label class="checkbox-label"><input id="settings-spellcheck" type="checkbox"><span data-i18n="spellcheck"></span></label>
        <label class="checkbox-label"><input id="settings-word-count" type="checkbox"><span data-i18n="showWordCount"></span></label>
      </form>`
    this.theme = this.element.querySelector('#settings-theme')!
    this.locale = this.element.querySelector('#settings-language')!
    this.spellcheck = this.element.querySelector('#settings-spellcheck')!
    this.wordCount = this.element.querySelector('#settings-word-count')!
  }

  connect(signal: AbortSignal): void {
    this.theme.addEventListener('change', () => this.changed(), { signal })
    this.locale.addEventListener('change', () => this.changed(), { signal })
    this.spellcheck.addEventListener('change', () => this.changed(), { signal })
    this.wordCount.addEventListener('change', () => this.changed(), { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
    this.element.querySelector('form')!.addEventListener('submit', (event) => event.preventDefault(), { signal })
  }

  update(settings: SettingsPreferences, locales: readonly string[]): void {
    this.theme.value = settings.theme
    this.spellcheck.checked = settings.spellcheck
    this.wordCount.checked = settings.showWordCount
    if (locales.length !== this.locale.options.length ||
        locales.some((locale, index) => this.locale.options[index].value !== locale)) {
      const options = locales.map((tag) => {
        const option = this.element.ownerDocument.createElement('option')
        const language = new Intl.Locale(tag).language
        const name = language && typeof Intl.DisplayNames === 'function'
          ? new Intl.DisplayNames([tag], { type: 'language' }).of(language) : undefined
        option.value = tag
        option.lang = tag
        option.dir = 'auto'
        option.textContent = name && name !== tag ? `${name} (${tag})` : tag
        return option
      })
      this.locale.replaceChildren(...options)
    }
    this.locale.value = settings.locale
  }

  open(settings: SettingsPreferences, locales: readonly string[]): void {
    this.update(settings, locales)
    this.element.showModal()
    this.theme.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }

  private changed(): void {
    const theme = this.theme.value
    if (theme !== 'system' && theme !== 'light' && theme !== 'dark') return
    this.onChange({ theme, spellcheck: this.spellcheck.checked, locale: this.locale.value, showWordCount: this.wordCount.checked })
  }
}
