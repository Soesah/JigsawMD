import type { EditorEngine } from '../editor'

export class LinkDialog {
  readonly element = document.createElement('dialog')
  private readonly url: HTMLInputElement
  private readonly text: HTMLInputElement
  private readonly error: HTMLElement
  private readonly remove: HTMLButtonElement

  constructor(private readonly getEngine: () => EditorEngine | null) {
    this.element.id = 'link-dialog'
    this.element.setAttribute('aria-labelledby', 'link-title')
    this.element.innerHTML = `
      <form>
        <strong id="link-title">Edit link</strong>
        <label for="link-text">Link text</label>
        <input id="link-text" type="text">
        <label for="link-url">Link URL</label>
        <input id="link-url" type="text" autocomplete="url" required>
        <p class="error" role="alert"></p>
        <div class="buttons">
          <button type="submit">Apply link</button>
          <button type="button" data-dialog="remove">Remove link</button>
          <button type="button" data-dialog="cancel">Cancel</button>
        </div>
      </form>`
    this.url = this.element.querySelector('#link-url')!
    this.text = this.element.querySelector('#link-text')!
    this.error = this.element.querySelector('.error')!
    this.remove = this.element.querySelector('[data-dialog="remove"]')!
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      try {
        this.getEngine()?.insertLink(this.url.value, this.text.value)
        this.close()
      } catch (error) {
        this.error.textContent = error instanceof Error ? error.message : 'Unable to insert the link.'
      }
    }, { signal })
    this.element.querySelector('[data-dialog="cancel"]')!.addEventListener('click', () => this.close(), { signal })
    this.remove.addEventListener('click', () => {
      this.getEngine()?.removeLink()
      this.close()
    }, { signal })
  }

  open(): void {
    const engine = this.getEngine()
    if (!engine) return
    engine.captureInsertionRange()
    this.url.value = engine.linkUrl()
    this.text.value = engine.linkText()
    this.error.textContent = ''
    this.remove.disabled = !this.url.value
    this.element.showModal()
    this.url.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }
}
