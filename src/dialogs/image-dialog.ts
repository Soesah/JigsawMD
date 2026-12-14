import type { EditorEngine } from '../editor'
import { imageLayout, parseImageDimension, safeUrl, type ImageAlignment, type ImageLayout } from '../markdown'
import { closeButton } from './close-button'
import { requestResponse } from './request-response'
import { localizeTree, Localization, LocalizedError, LocalizedTypeError, MessageSlot, type TranslationKey } from '../i18n'

export type ImageSelector = () => string | null | Promise<string | null>
export type ImageUploader = (file: File, signal: AbortSignal) => string | null | Promise<string | null>
export type CustomImage = { alt: string; url: string }
export type ImageDialogOpenDetail = {
  respondWith: (available: boolean | PromiseLike<boolean>) => void
}
export type ImageSearchDetail = {
  query: string
  respondWith: (images: CustomImage[] | PromiseLike<CustomImage[]>) => void
}

type ImageDialogOptions = {
  localization: Localization
  getEngine: () => EditorEngine | null
  getSelector: () => ImageSelector | null
  getUploader: () => ImageUploader | null
  getGeneration: () => number
  isDisabled: () => boolean
  allowImgTag: () => boolean
  onError: (error: Error) => void
  clearError: () => void
  onStateChange: () => void
}

export class ImageDialog {
  readonly element = document.createElement('dialog')
  private readonly url: HTMLInputElement
  private readonly alt: HTMLInputElement
  private readonly error: MessageSlot
  private readonly uploadFailure: HTMLElement
  private readonly choose: HTMLButtonElement
  private readonly fileInput: HTMLInputElement
  private readonly apply: HTMLButtonElement
  private readonly tabs: HTMLElement
  private readonly tabButtons: HTMLButtonElement[]
  private readonly standard: HTMLElement
  private readonly specific: HTMLElement
  private readonly search: HTMLInputElement
  private readonly searchStatus: MessageSlot
  private readonly results: HTMLElement
  private readonly uploadHint: HTMLElement
  private readonly preview: HTMLImageElement
  private readonly dropZone: HTMLElement
  private readonly dropHint: HTMLElement
  private readonly uploadStatus: MessageSlot
  private readonly previewStatus: MessageSlot
  private readonly width: HTMLInputElement
  private readonly height: HTMLInputElement
  private readonly ratio: HTMLInputElement
  private readonly align: HTMLSelectElement
  private readonly htmlNotice: HTMLElement
  private naturalRatio = 0
  private range: Range | null = null
  private generation = 0
  private originalUrl = ''
  private request: object | null = null
  private session: object | null = null
  private searchRequest: object | null = null
  private fileChooserSession: object | null = null
  private uploadController: AbortController | null = null
  private objectUrl: string | null = null

  constructor(private readonly options: ImageDialogOptions) {
    this.element.id = 'image-dialog'
    this.element.setAttribute('aria-labelledby', 'image-title')
    this.element.innerHTML = `
      <form novalidate>
        <div class="dialog-header"><h3 id="image-title" data-i18n="editImage"></h3>${closeButton()}</div>
        <div class="image-tabs" role="tablist" data-i18n-aria="imageSource" hidden>
          <button type="button" id="image-standard-tab" role="tab" aria-selected="true"
            aria-controls="image-standard-panel" data-i18n="standard"></button>
          <button type="button" id="image-specific-tab" role="tab" aria-selected="false"
            aria-controls="image-specific-panel" tabindex="-1" data-i18n="specific"></button>
        </div>
        <div id="image-specific-panel" role="tabpanel" aria-labelledby="image-specific-tab" hidden>
          <label for="image-search" data-i18n="searchImages"></label>
          <input id="image-search" type="search" autocomplete="off">
          <p class="image-search-status" role="status"></p>
          <ul class="image-results" data-i18n-aria="foundImages"></ul>
        </div>
        <label for="image-url" data-i18n="imageUrl"></label>
        <input id="image-url" type="text" dir="ltr" readonly>
        <div class="image-preview" role="group" data-i18n-aria="imagePreview">
          <img data-i18n-alt="imagePreview" hidden>
          <p class="image-preview-status" role="status"></p>
        </div>
        <div id="image-standard-panel" role="tabpanel" aria-labelledby="image-standard-tab">
          <button type="button" data-image="choose" data-i18n="chooseImage"></button>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp" hidden tabindex="-1">
          <p class="image-upload-hint" data-i18n="uploadHint" hidden></p>
        </div>
        <p id="image-drop-hint" class="image-drop-hint" data-i18n="imageDropHint" hidden></p>
        <p class="image-upload-status" role="status"></p>
        <div class="image-size-row">
          <div><label for="image-width" data-i18n="imageWidth"></label>
            <input id="image-width" type="number" min="1" max="10000" step="1" inputmode="numeric" dir="ltr"></div>
          <div><label for="image-height" data-i18n="imageHeight"></label>
            <input id="image-height" type="number" min="1" max="10000" step="1" inputmode="numeric" dir="ltr"></div>
        </div>
        <label class="checkbox-label"><input id="image-ratio" type="checkbox" checked><span data-i18n="keepAspectRatio"></span></label>
        <label for="image-alt" data-i18n="altText"></label>
        <input id="image-alt" type="text">
        <label for="image-align" data-i18n="imageAlign"></label>
        <select id="image-align">
          <option value="" data-i18n="imageAlignDefault"></option>
          <option value="left" data-i18n="imageAlignLeft"></option>
          <option value="center" data-i18n="imageAlignCenter"></option>
          <option value="right" data-i18n="imageAlignRight"></option>
        </select>
        <div class="image-html-notice-slot">
          <p class="image-html-notice-placeholder" data-i18n="imageHtmlNotice" aria-hidden="true"></p>
          <p class="image-html-notice" role="status" data-i18n="imageHtmlNotice" hidden></p>
        </div>
        <div role="alert">
          <p class="error"></p>
          <p class="image-upload-failure" data-i18n="imageUploadRetry" hidden></p>
        </div>
        <div class="buttons">
          <button type="submit" data-image="apply" data-i18n="insertImageAction"></button>
        </div>
      </form>`
    this.url = this.element.querySelector('#image-url')!
    this.alt = this.element.querySelector('#image-alt')!
    this.error = new MessageSlot(this.element.querySelector('.error')!, options.localization)
    this.uploadFailure = this.element.querySelector('.image-upload-failure')!
    this.choose = this.element.querySelector('[data-image="choose"]')!
    this.fileInput = this.element.querySelector('input[type="file"]')!
    this.apply = this.element.querySelector('[data-image="apply"]')!
    this.tabs = this.element.querySelector('.image-tabs')!
    this.tabButtons = [...this.tabs.querySelectorAll<HTMLButtonElement>('button')]
    this.standard = this.element.querySelector('#image-standard-panel')!
    this.specific = this.element.querySelector('#image-specific-panel')!
    this.search = this.element.querySelector('#image-search')!
    this.searchStatus = new MessageSlot(this.element.querySelector('.image-search-status')!, options.localization)
    this.results = this.element.querySelector('.image-results')!
    this.uploadHint = this.element.querySelector('.image-upload-hint')!
    this.preview = this.element.querySelector('.image-preview img')!
    this.dropZone = this.element.querySelector('.image-preview')!
    this.dropHint = this.element.querySelector('.image-drop-hint')!
    this.uploadStatus = new MessageSlot(this.element.querySelector('.image-upload-status')!, options.localization)
    this.previewStatus = new MessageSlot(this.element.querySelector('.image-preview-status')!, options.localization)
    this.width = this.element.querySelector('#image-width')!
    this.height = this.element.querySelector('#image-height')!
    this.ratio = this.element.querySelector('#image-ratio')!
    this.align = this.element.querySelector('#image-align')!
    this.htmlNotice = this.element.querySelector('.image-html-notice')!
  }

  get pending(): boolean { return this.request !== null }

  connect(signal: AbortSignal): void {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    this.element.ownerDocument.addEventListener('dragover', (event) => {
      if (this.element.open && hasFiles(event)) event.preventDefault()
    }, { signal })
    this.element.ownerDocument.addEventListener('drop', (event) => {
      if (this.element.open && hasFiles(event)) event.preventDefault()
    }, { signal })
    this.dropZone.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = this.options.getUploader() && !this.options.isDisabled() ? 'copy' : 'none'
    }, { signal })
    this.dropZone.addEventListener('drop', (event) => {
      event.preventDefault()
      event.stopPropagation()
      if (!this.element.open || this.options.isDisabled()) return
      const files = event.dataTransfer?.files
      if (!files || files.length !== 1) {
        this.reportError(new LocalizedError('errorImageDropFile'))
        return
      }
      void this.uploadDroppedFile(files[0])
    }, { signal })
    this.choose.addEventListener('click', () => {
      if (this.options.getSelector()) void this.chooseImage()
      else if (this.options.getUploader()) {
        this.fileChooserSession = this.session
        this.fileInput.click()
      }
    }, { signal })
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0]
      this.fileInput.value = ''
      const session = this.fileChooserSession
      this.fileChooserSession = null
      if (file && session && session === this.session) void this.uploadDroppedFile(file)
    }, { signal })
    this.fileInput.addEventListener('cancel', () => { this.fileChooserSession = null }, { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      if (event.target !== this.element) return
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
    this.preview.addEventListener('load', () => {
      this.naturalRatio = this.preview.naturalWidth && this.preview.naturalHeight ? this.preview.naturalWidth / this.preview.naturalHeight : 0
      this.preview.hidden = false
      this.previewStatus.clear()
    }, { signal })
    this.preview.addEventListener('error', () => {
      this.naturalRatio = 0
      this.preview.hidden = true
      this.previewStatus.set('previewError')
    }, { signal })
    this.width.addEventListener('input', () => { this.keepRatio(this.width, this.height); this.updateHtmlNotice() }, { signal })
    this.height.addEventListener('input', () => { this.keepRatio(this.height, this.width); this.updateHtmlNotice() }, { signal })
    this.align.addEventListener('change', () => this.updateHtmlNotice(), { signal })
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
        if (this.pending) return
        const engine = this.options.getEngine()
        if (!engine || !this.range || this.generation !== this.options.getGeneration()) {
          throw new LocalizedError('errorImageStale')
        }
        const layout = this.readLayout()
        engine.insertImage(this.url.value, this.alt.value, this.range, layout)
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
    const layout = image ? imageLayout(image) : {}
    this.width.value = layout.width ? String(layout.width) : ''
    this.height.value = layout.height ? String(layout.height) : ''
    this.align.value = layout.align ?? ''
    this.updateHtmlNotice()
    this.ratio.checked = true
    this.naturalRatio = layout.width && layout.height ? layout.width / layout.height : 0
    const apply = this.element.querySelector<HTMLElement>('[data-image="apply"]')!
    apply.setAttribute('data-i18n', image ? 'updateImageAction' : 'insertImageAction')
    localizeTree(apply, this.options.localization)
    this.updatePreview()
    this.error.clear()
    this.uploadFailure.hidden = true
    this.options.clearError()
    const session = {}
    this.session = session
    this.searchRequest = null
    this.tabs.hidden = true
    this.selectTab(0)
    this.search.value = ''
    this.results.replaceChildren()
    this.searchStatus.clear()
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

  updateLocalization(): void {
    this.error.refresh()
    this.searchStatus.refresh()
    this.previewStatus.refresh()
    this.uploadStatus.refresh()
  }

  private updatePreview(): void {
    this.releaseObjectUrl()
    const url = this.url.value.trim()
    this.naturalRatio = 0
    this.preview.removeAttribute('src')
    this.preview.hidden = true
    if (!url || !safeUrl(url, true)) {
      this.previewStatus.set('previewEmpty')
      return
    }
    this.previewStatus.set('previewLoading')
    this.preview.src = url
  }

  private updateHtmlNotice(): void {
    this.htmlNotice.hidden = this.options.allowImgTag() || (!this.width.value && !this.height.value && !this.align.value)
  }

  private keepRatio(source: HTMLInputElement, target: HTMLInputElement): void {
    if (!this.ratio.checked || !this.naturalRatio) return
    const value = parseImageDimension(source.value)
    if (!value) {
      if (!source.value.trim()) target.value = ''
      return
    }
    const computed = Math.round(source === this.width ? value / this.naturalRatio : value * this.naturalRatio)
    target.value = computed >= 1 && computed <= 10000 ? String(computed) : ''
  }

  private readLayout(): ImageLayout {
    const layout: ImageLayout = {}
    for (const [key, input] of [['width', this.width], ['height', this.height]] as const) {
      if (!input.value.trim()) continue
      const value = parseImageDimension(input.value)
      if (!value) {
        input.focus()
        throw new LocalizedError('errorImageSize')
      }
      layout[key] = value
    }
    if (this.align.value) layout.align = this.align.value as ImageAlignment
    return layout
  }

  updateControls(): void {
    this.updateHtmlNotice()
    const stale = this.generation !== this.options.getGeneration()
    const disabled = this.options.isDisabled()
    this.choose.disabled = (!this.options.getSelector() && !this.options.getUploader()) || this.pending || stale || disabled
    this.apply.disabled = !this.url.value || this.pending || stale || (disabled && this.url.value !== this.originalUrl)
    this.search.disabled = this.pending || stale || disabled
    this.uploadHint.hidden = !!this.options.getSelector() || !!this.options.getUploader()
    this.dropHint.hidden = !this.options.getUploader() || disabled || stale
    for (const element of [this.dropZone, this.choose]) {
      if (this.dropHint.hidden) element.removeAttribute('aria-describedby')
      else element.setAttribute('aria-describedby', this.dropHint.id)
    }
    this.tabButtons.forEach((button) => { button.disabled = this.pending || stale || disabled })
    this.results.querySelectorAll<HTMLButtonElement>('button').forEach((button) => { button.disabled = this.pending || stale || disabled })
    for (const field of [this.width, this.height, this.ratio, this.align]) field.disabled = this.pending || stale
  }

  private invalidate(): void {
    this.session = null
    this.fileChooserSession = null
    this.searchRequest = null
    this.request = null
    this.uploadController?.abort()
    this.uploadController = null
    this.releaseObjectUrl()
    this.uploadStatus.clear()
    this.range = null
    this.preview.removeAttribute('src')
  }

  private releaseObjectUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl)
    this.objectUrl = null
  }

  cancelDroppedUpload(): void {
    this.fileChooserSession = null
    if (!this.uploadController) return
    this.uploadController.abort()
    this.uploadController = null
    this.request = null
    this.uploadStatus.clear()
    this.updatePreview()
    this.options.onStateChange()
  }

  private async uploadDroppedFile(file: File): Promise<void> {
    if (!this.element.open || this.options.isDisabled() || this.generation !== this.options.getGeneration()) return
    const callback = this.options.getUploader()
    if (!callback) {
      this.reportError(new LocalizedError('errorImageDropProvider'))
      return
    }
    if (!/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i.test(file.type) || !file.size) {
      this.reportError(new LocalizedError('errorImageDropFile'))
      return
    }
    this.cancelDroppedUpload()
    if (this.pending) return
    const engine = this.options.getEngine()
    if (!engine) return
    const request = {}
    const controller = new AbortController()
    this.uploadController = controller
    this.request = request
    this.searchRequest = null
    this.options.clearError()
    this.error.clear()
    this.uploadFailure.hidden = true
    this.uploadStatus.set('imageUploading')
    this.preview.hidden = true
    this.previewStatus.set('previewLoading')
    this.options.onStateChange()
    try {
      this.objectUrl = URL.createObjectURL(file)
      await new Promise<void>((resolve, reject) => {
        const image = this.preview
        const cleanup = () => {
          image.removeEventListener('load', loaded)
          image.removeEventListener('error', failed)
          controller.signal.removeEventListener('abort', aborted)
        }
        const loaded = () => { cleanup(); resolve() }
        const failed = () => { cleanup(); reject(new LocalizedError('errorImageDropFile')) }
        const aborted = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')) }
        image.addEventListener('load', loaded, { once: true })
        image.addEventListener('error', failed, { once: true })
        controller.signal.addEventListener('abort', aborted, { once: true })
        image.src = this.objectUrl!
      })
      if (controller.signal.aborted || this.request !== request) return
      const url = await callback(file, controller.signal)
      if (controller.signal.aborted || this.request !== request || !this.element.open) return
      if (this.generation !== this.options.getGeneration() || this.options.getEngine() !== engine) throw new LocalizedError('errorImageStale')
      if (url !== null && typeof url !== 'string') throw new LocalizedTypeError('errorImageCallback')
      if (url !== null && !safeUrl(url, true)) throw new LocalizedError('errorImageUrl')
      if (url !== null) this.url.value = url.trim()
      this.updatePreview()
    } catch (cause) {
      if (this.request === request && !controller.signal.aborted) {
        this.updatePreview()
        this.uploadFailure.hidden = false
        this.reportError(cause)
      }
    } finally {
      if (this.request === request) {
        this.request = null
        this.uploadController = null
        this.uploadStatus.clear()
        this.options.onStateChange()
      }
    }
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
      throw new LocalizedError('errorImageStale')
    }
  }

  private async checkAvailability(session: object): Promise<void> {
    try {
      const available = await requestResponse<boolean>(this.element, 'image-dialog-open')
      if (this.session !== session || !this.element.open) return
      this.assertDocument()
      if (available !== undefined && typeof available !== 'boolean') {
        throw new LocalizedTypeError('errorImageAvailability')
      }
      this.tabs.hidden = available !== true
    } catch (cause) {
      if (this.session === session) this.reportError(cause, 'errorImageLoad')
    }
  }

  private async searchImages(): Promise<void> {
    if (!this.element.open || this.specific.hidden || this.search.disabled) return
    const request = {}
    this.searchRequest = request
    this.results.replaceChildren()
    this.options.clearError()
    this.error.clear()
    this.uploadFailure.hidden = true
    this.searchStatus.set('searchingImages')
    try {
      const images = await requestResponse<CustomImage[]>(this.element, 'image-search', { query: this.search.value })
      if (this.searchRequest !== request || !this.element.open) return
      this.assertDocument()
      if (images === undefined) throw new LocalizedError('errorImageNoProvider')
      if (!Array.isArray(images) || images.some((image) =>
        !image || typeof image.alt !== 'string' || typeof image.url !== 'string')) {
        throw new LocalizedTypeError('errorImageResponse')
      }
      this.searchStatus.set(images.length === 1 ? 'oneImage' : images.length ? 'manyImages' : 'noImages', { count: images.length })
      for (const image of images) {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.tabIndex = 0
        button.dir = 'auto'
        button.textContent = `${image.alt} (${image.url})`
        button.addEventListener('click', () => {
          try {
            this.assertDocument()
            if (!safeUrl(image.url, true)) throw new LocalizedError('errorImageSearchUrl')
            this.url.value = image.url.trim()
            this.updatePreview()
            this.alt.value = image.alt
            this.options.clearError()
            this.error.clear()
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
        this.searchStatus.clear()
        this.reportError(cause, 'errorImageSearch')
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
    this.error.clear()
    this.uploadFailure.hidden = true
    this.options.onStateChange()
    try {
      const url = await callback()
      if (this.request !== request || !this.element.open) return
      if (url === null) return
      if (this.generation !== this.options.getGeneration() || this.options.getEngine() !== engine) {
        throw new LocalizedError('errorImageStale')
      }
      if (typeof url !== 'string') throw new LocalizedTypeError('errorImageCallback')
      if (!safeUrl(url, true)) throw new LocalizedError('errorImageUrl')
      this.url.value = url.trim()
      this.updatePreview()
    } catch (cause) {
      if (this.request === request) {
        this.uploadFailure.hidden = false
        this.reportError(cause)
      }
    } finally {
      if (this.request === request) {
        this.request = null
        this.options.onStateChange()
      }
    }
  }

  private reportError(cause: unknown, fallback: TranslationKey = 'errorImageSelection'): void {
    const error = cause instanceof Error ? cause : new LocalizedError(fallback, { cause })
    this.error.setError(error)
    this.options.onError(error)
  }
}
