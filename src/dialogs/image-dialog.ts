import type { EditorEngine } from '../editor'
import { safeUrl } from '../markdown'

export type ImageSelector = () => string | null | Promise<string | null>

type ImageDialogOptions = {
  getEngine: () => EditorEngine | null
  getSelector: () => ImageSelector | null
  getGeneration: () => number
  onError: (error: Error) => void
  clearError: () => void
  onStateChange: () => void
}

export class ImageDialog {
  readonly element = document.createElement('dialog')
  private readonly url: HTMLInputElement
  private readonly alt: HTMLInputElement
  private readonly error: HTMLElement
  private readonly choose: HTMLButtonElement
  private readonly apply: HTMLButtonElement
  private range: Range | null = null
  private generation = 0
  private request: object | null = null

  constructor(private readonly options: ImageDialogOptions) {
    this.element.id = 'image-dialog'
    this.element.setAttribute('aria-labelledby', 'image-title')
    this.element.innerHTML = `
      <form>
        <strong id="image-title">Edit image</strong>
        <label for="image-alt">Alt text</label>
        <input id="image-alt" type="text">
        <label for="image-url">Image URL</label>
        <input id="image-url" type="text" readonly>
        <button type="button" data-image="choose">Choose or upload image</button>
        <p class="error" role="alert"></p>
        <div class="buttons">
          <button type="submit" data-image="apply">Apply image</button>
          <button type="button" data-image="cancel">Cancel</button>
        </div>
      </form>`
    this.url = this.element.querySelector('#image-url')!
    this.alt = this.element.querySelector('#image-alt')!
    this.error = this.element.querySelector('.error')!
    this.choose = this.element.querySelector('[data-image="choose"]')!
    this.apply = this.element.querySelector('[data-image="apply"]')!
  }

  get pending(): boolean { return this.request !== null }

  connect(signal: AbortSignal): void {
    this.choose.addEventListener('click', () => { void this.chooseImage() }, { signal })
    this.element.querySelector('[data-image="cancel"]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
    this.element.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      try {
        const engine = this.options.getEngine()
        if (!engine || !this.range || this.generation !== this.options.getGeneration()) {
          throw new Error('The document changed before the image was ready.')
        }
        engine.insertImage(this.url.value, this.alt.value, this.range)
        this.close()
      } catch (cause) {
        this.reportError(cause)
      }
    }, { signal })
  }

  open(): void {
    const engine = this.options.getEngine()
    if (!engine) return
    this.range = engine.captureInsertionRange()
    this.generation = this.options.getGeneration()
    const image = engine.selectedImage()
    this.url.value = image?.getAttribute('src') ?? ''
    this.alt.value = image?.getAttribute('alt') ?? ''
    this.error.textContent = ''
    this.options.clearError()
    this.updateControls()
    this.element.showModal()
    this.alt.focus()
  }

  close(): void {
    this.request = null
    this.range = null
    if (this.element.open) this.element.close()
    this.options.onStateChange()
  }

  updateControls(): void {
    this.choose.disabled = !this.options.getSelector() || this.pending
    this.apply.disabled = !this.url.value || this.pending
  }

  private async chooseImage(): Promise<void> {
    const callback = this.options.getSelector()
    const engine = this.options.getEngine()
    if (!callback || !engine || this.pending || !this.element.open) return
    const request = {}
    this.request = request
    this.options.clearError()
    this.error.textContent = ''
    this.options.onStateChange()
    try {
      const url = await callback()
      if (this.request !== request || !this.element.open) return
      if (url === null) return
      if (this.generation !== this.options.getGeneration() || this.options.getEngine() !== engine) {
        throw new Error('The document changed before the image was ready.')
      }
      if (typeof url !== 'string') throw new TypeError('The image callback must return a URL or null.')
      if (!safeUrl(url, true)) throw new Error('The image callback returned an invalid URL.')
      this.url.value = url.trim()
    } catch (cause) {
      if (this.request === request) this.reportError(cause)
    } finally {
      if (this.request === request) {
        this.request = null
        this.options.onStateChange()
      }
    }
  }

  private reportError(cause: unknown): void {
    const error = cause instanceof Error ? cause : new Error('Image selection failed.', { cause })
    this.error.textContent = error.message
    this.options.onError(error)
  }
}
