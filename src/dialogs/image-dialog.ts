import type { EditorEngine } from '../editor'
import { safeUrl } from '../markdown'
import { closeButton } from './close-button'
import { requestResponse } from './request-response'

export type ImageSelector = () => string | null | Promise<string | null>
export type CustomImage = { alt: string; url: string }
export type ImageDialogOpenDetail = {
  respondWith: (available: boolean | PromiseLike<boolean>) => void
}
export type ImageSearchDetail = {
  query: string
  respondWith: (images: CustomImage[] | PromiseLike<CustomImage[]>) => void
}

type ImageDialogOptions = {
  getEngine: () => EditorEngine | null
  getSelector: () => ImageSelector | null
  getGeneration: () => number
  isDisabled: () => boolean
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
  private readonly tabs: HTMLElement
  private readonly tabButtons: HTMLButtonElement[]
  private readonly standard: HTMLElement
  private readonly specific: HTMLElement
  private readonly search: HTMLInputElement
  private readonly searchStatus: HTMLElement
  private readonly results: HTMLElement
  private readonly uploadHint: HTMLElement
  private range: Range | null = null
  private generation = 0
  private originalUrl = ''
  private request: object | null = null
  private session: object | null = null
  private searchRequest: object | null = null

  constructor(private readonly options: ImageDialogOptions) {
    this.element.id = 'image-dialog'
    this.element.setAttribute('aria-labelledby', 'image-title')
    this.element.innerHTML = `
      <form>
        <div class="dialog-header"><strong id="image-title">Edit image</strong>${closeButton()}</div>
        <div class="image-tabs" role="tablist" aria-label="Image source" hidden>
          <button type="button" id="image-standard-tab" role="tab" aria-selected="true"
            aria-controls="image-standard-panel">Standard</button>
          <button type="button" id="image-specific-tab" role="tab" aria-selected="false"
            aria-controls="image-specific-panel" tabindex="-1">Specific</button>
        </div>
        <div id="image-standard-panel" role="tabpanel" aria-labelledby="image-standard-tab">
          <button type="button" data-image="choose">Choose or upload image</button>
          <p class="image-upload-hint" hidden>Image upload is not configured.</p>
        </div>
        <div id="image-specific-panel" role="tabpanel" aria-labelledby="image-specific-tab" hidden>
          <label for="image-search">Search specific images</label>
          <input id="image-search" type="search" autocomplete="off">
          <p class="image-search-status" role="status"></p>
          <ul class="image-results" aria-label="Found images"></ul>
        </div>
        <label for="image-alt">Alt text</label>
        <input id="image-alt" type="text">
        <label for="image-url">Image URL</label>
        <input id="image-url" type="text" readonly>
        <p class="error" role="alert"></p>
        <div class="buttons">
          <button type="submit" data-image="apply">Apply image</button>
        </div>
      </form>`
    this.url = this.element.querySelector('#image-url')!
    this.alt = this.element.querySelector('#image-alt')!
    this.error = this.element.querySelector('.error')!
    this.choose = this.element.querySelector('[data-image="choose"]')!
    this.apply = this.element.querySelector('[data-image="apply"]')!
    this.tabs = this.element.querySelector('.image-tabs')!
    this.tabButtons = [...this.tabs.querySelectorAll<HTMLButtonElement>('button')]
    this.standard = this.element.querySelector('#image-standard-panel')!
    this.specific = this.element.querySelector('#image-specific-panel')!
    this.search = this.element.querySelector('#image-search')!
    this.searchStatus = this.element.querySelector('.image-search-status')!
    this.results = this.element.querySelector('.image-results')!
    this.uploadHint = this.element.querySelector('.image-upload-hint')!
  }

  get pending(): boolean { return this.request !== null }

  connect(signal: AbortSignal): void {
    this.choose.addEventListener('click', () => { void this.chooseImage() }, { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
    this.element.addEventListener('close', () => {
      if (!this.element.open) {
        this.invalidate()
        this.options.onStateChange()
      }
    }, { signal })
    this.tabButtons.forEach((button, index) => {
      button.addEventListener('click', () => this.selectTab(index), { signal })
      button.addEventListener('keydown', (event) => {
        let next: number
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = 1 - index
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = 1
        else return
        event.preventDefault()
        this.selectTab(next)
        this.tabButtons[next].focus()
      }, { signal })
    })
    this.search.addEventListener('input', () => { void this.searchImages() }, { signal })
    this.search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.close()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        void this.searchImages()
      }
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
    this.originalUrl = this.url.value
    this.alt.value = image?.getAttribute('alt') ?? ''
    this.error.textContent = ''
    this.options.clearError()
    const session = {}
    this.session = session
    this.searchRequest = null
    this.tabs.hidden = true
    this.selectTab(0)
    this.search.value = ''
    this.results.replaceChildren()
    this.searchStatus.textContent = ''
    this.updateControls()
    this.element.showModal()
    this.alt.focus()
    void this.checkAvailability(session)
  }

  close(): void {
    this.invalidate()
    if (this.element.open) this.element.close()
    this.options.onStateChange()
  }

  updateControls(): void {
    const stale = this.generation !== this.options.getGeneration()
    const disabled = this.options.isDisabled()
    this.choose.disabled = !this.options.getSelector() || this.pending || stale || disabled
    this.apply.disabled = !this.url.value || this.pending || stale || (disabled && this.url.value !== this.originalUrl)
    this.search.disabled = this.pending || stale || disabled
    this.uploadHint.hidden = !!this.options.getSelector()
    this.tabButtons.forEach((button) => { button.disabled = this.pending || stale || disabled })
  }

  private invalidate(): void {
    this.session = null
    this.searchRequest = null
    this.request = null
    this.range = null
  }

  private selectTab(index: number): void {
    this.tabButtons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index))
      button.tabIndex = i === index ? 0 : -1
    })
    this.standard.hidden = index !== 0
    this.specific.hidden = index !== 1
    this.searchRequest = null
    if (index === 1) void this.searchImages()
  }

  private assertDocument(): void {
    if (!this.options.getEngine() || this.generation !== this.options.getGeneration()) {
      throw new Error('The document changed before the image was ready.')
    }
  }

  private async checkAvailability(session: object): Promise<void> {
    try {
      const available = await requestResponse<boolean>(this.element, 'image-dialog-open')
      if (this.session !== session || !this.element.open) return
      this.assertDocument()
      if (available !== undefined && typeof available !== 'boolean') {
        throw new TypeError('The image availability response must be a boolean.')
      }
      this.tabs.hidden = available !== true
    } catch (cause) {
      if (this.session === session) this.reportError(cause, 'Unable to load specific images.')
    }
  }

  private async searchImages(): Promise<void> {
    if (!this.element.open || this.specific.hidden || this.search.disabled) return
    const request = {}
    this.searchRequest = request
    this.results.replaceChildren()
    this.options.clearError()
    this.error.textContent = ''
    this.searchStatus.textContent = 'Searching images...'
    try {
      const images = await requestResponse<CustomImage[]>(this.element, 'image-search', { query: this.search.value })
      if (this.searchRequest !== request || !this.element.open) return
      this.assertDocument()
      if (images === undefined) throw new Error('No specific image search provider responded.')
      if (!Array.isArray(images) || images.some((image) =>
        !image || typeof image.alt !== 'string' || typeof image.url !== 'string')) {
        throw new TypeError('The image search response must be a list of images with alt and url strings.')
      }
      this.searchStatus.textContent = images.length === 1 ? '1 image found.' : images.length ? `${images.length} images found.` : 'No images found.'
      for (const image of images) {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.tabIndex = 0
        button.textContent = `${image.alt} (${image.url})`
        button.addEventListener('click', () => {
          try {
            this.assertDocument()
            if (!safeUrl(image.url, true)) throw new Error('The image search provider returned an invalid URL.')
            this.url.value = image.url.trim()
            this.alt.value = image.alt
            this.options.clearError()
            this.error.textContent = ''
            this.updateControls()
            this.alt.focus()
          } catch (cause) {
            this.reportError(cause)
          }
        })
        item.append(button)
        this.results.append(item)
      }
    } catch (cause) {
      if (this.searchRequest === request) {
        this.searchStatus.textContent = ''
        this.reportError(cause, 'Unable to search specific images.')
      }
    }
  }

  private async chooseImage(): Promise<void> {
    const callback = this.options.getSelector()
    const engine = this.options.getEngine()
    if (!callback || !engine || this.pending || !this.element.open) return
    const request = {}
    this.request = request
    this.searchRequest = null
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

  private reportError(cause: unknown, fallback = 'Image selection failed.'): void {
    const error = cause instanceof Error ? cause : new Error(fallback, { cause })
    this.error.textContent = error.message
    this.options.onError(error)
  }
}
