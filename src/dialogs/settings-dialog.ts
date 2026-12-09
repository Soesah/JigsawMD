import { closeButton } from './close-button'

export type Theme = 'system' | 'light' | 'dark'
export type SettingsChangeDetail = { theme: Theme; spellcheck: boolean }

export class SettingsDialog {
  readonly element = document.createElement('dialog')
  private readonly theme: HTMLSelectElement
  private readonly spellcheck: HTMLInputElement

  constructor(private readonly onChange: (settings: SettingsChangeDetail) => void) {
    this.element.id = 'settings-dialog'
    this.element.setAttribute('aria-labelledby', 'settings-title')
    this.element.innerHTML = `
      <form>
        <div class="dialog-header"><strong id="settings-title">Settings</strong>${closeButton()}</div>
        <label for="settings-theme">Appearance</label>
        <select id="settings-theme">
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
        <label class="checkbox-label"><input id="settings-spellcheck" type="checkbox"> Enable spellcheck</label>
      </form>`
    this.theme = this.element.querySelector('#settings-theme')!
    this.spellcheck = this.element.querySelector('#settings-spellcheck')!
  }

  connect(signal: AbortSignal): void {
    this.theme.addEventListener('change', () => this.changed(), { signal })
    this.spellcheck.addEventListener('change', () => this.changed(), { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
    this.element.querySelector('form')!.addEventListener('submit', (event) => event.preventDefault(), { signal })
  }

  update(settings: SettingsChangeDetail): void {
    this.theme.value = settings.theme
    this.spellcheck.checked = settings.spellcheck
  }

  open(settings: SettingsChangeDetail): void {
    this.update(settings)
    this.element.showModal()
    this.theme.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }

  private changed(): void {
    const theme = this.theme.value
    if (theme !== 'system' && theme !== 'light' && theme !== 'dark') return
    this.onChange({ theme, spellcheck: this.spellcheck.checked })
  }
}
