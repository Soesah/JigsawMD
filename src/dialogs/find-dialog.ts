import { closeButton } from './close-button'
import { MessageSlot, type Localization } from '../i18n'

export class FindDialog {
  readonly element = document.createElement('dialog')
  private readonly search: HTMLInputElement
  private readonly replacement: HTMLInputElement
  private readonly status: MessageSlot
  private index = 0

  constructor(localization: Localization, private readonly find: (search: string, index: number) => number,
    private readonly replace: (search: string, replacement: string) => number) {
    this.element.id = 'find-dialog'
    this.element.setAttribute('aria-labelledby', 'find-title')
    this.element.innerHTML = `
      <form>
        <div class="dialog-header"><h3 id="find-title" data-i18n="findReplace"></h3>${closeButton()}</div>
        <label for="find-text" data-i18n="findText"></label>
        <input id="find-text" type="text">
        <label for="replace-text" data-i18n="replaceText"></label>
        <input id="replace-text" type="text">
        <p role="status" aria-live="polite"></p>
        <div class="buttons">
          <button type="button" class="primary" data-find-next data-i18n="findNext"></button>
          <button type="button" data-replace-all data-i18n="replaceAll"></button>
        </div>
      </form>`
    this.search = this.element.querySelector('#find-text')!
    this.replacement = this.element.querySelector('#replace-text')!
    this.status = new MessageSlot(this.element.querySelector('[role="status"]')!, localization)
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('form')!.addEventListener('submit', (event) => event.preventDefault(), { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => { event.preventDefault(); this.close() }, { signal })
    this.search.addEventListener('input', () => { this.index = 0; this.status.clear() }, { signal })
    this.element.querySelector<HTMLButtonElement>('[data-find-next]')!.addEventListener('click', () => {
      const count = this.find(this.search.value, this.index)
      if (count) this.index = (this.index + 1) % count
      this.status.set('findMatches', { count })
    }, { signal })
    this.element.querySelector<HTMLButtonElement>('[data-replace-all]')!.addEventListener('click', (event) => {
      const count = this.replace(this.search.value, this.replacement.value)
      this.index = 0
      this.status.set('replaceCount', { count })
      ;(event.currentTarget as HTMLButtonElement).focus()
    }, { signal })
  }

  open(): void { this.index = 0; this.status.clear(); this.element.showModal(); this.search.focus() }
  close(): void { if (this.element.open) this.element.close() }
  updateLocalization(): void { this.status.refresh() }
}
