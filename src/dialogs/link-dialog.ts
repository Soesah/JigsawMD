import type { EditorEngine } from '../editor'
import { closeButton } from './close-button'
import { requestResponse } from './request-response'
import { localizeTree, Localization, LocalizedError, LocalizedTypeError, MessageSlot, type TranslationKey } from '../i18n'

export type CustomLink = { text: string; url: string }
export type LinkDialogOpenDetail = {
  respondWith: (available: boolean | PromiseLike<boolean>) => void
}
export type LinkSearchDetail = {
  query: string
  respondWith: (links: CustomLink[] | PromiseLike<CustomLink[]>) => void
}

export class LinkDialog {
  readonly element = document.createElement('dialog')
  private readonly url: HTMLInputElement
  private readonly text: HTMLInputElement
  private readonly error: MessageSlot
  private readonly remove: HTMLButtonElement
  private readonly tabs: HTMLElement
  private readonly tabButtons: HTMLButtonElement[]
  private readonly standard: HTMLElement
  private readonly specific: HTMLElement
  private readonly search: HTMLInputElement
  private readonly searchStatus: MessageSlot
  private readonly results: HTMLElement
  private session: object | null = null
  private searchRequest: object | null = null
  private selectedText = ''
  private requiredError = false

  constructor(private readonly getEngine: () => EditorEngine | null, private readonly localization: Localization) {
    this.element.id = 'link-dialog'
    this.element.setAttribute('aria-labelledby', 'link-title')
    this.element.innerHTML = `
      <form>
        <div class="dialog-header"><h3 id="link-title" data-i18n="link"></h3>${closeButton()}</div>
        <div class="link-tabs" role="tablist" data-i18n-aria="linkSource" hidden>
          <button type="button" id="link-standard-tab" role="tab" aria-selected="true"
            aria-controls="link-standard-panel" data-i18n="standard"></button>
          <button type="button" id="link-specific-tab" role="tab" aria-selected="false"
            aria-controls="link-specific-panel" tabindex="-1" data-i18n="specific"></button>
        </div>
        <div id="link-standard-panel" role="tabpanel" aria-labelledby="link-standard-tab" data-i18n="linkHint" hidden></div>
        <div id="link-specific-panel" role="tabpanel" aria-labelledby="link-specific-tab" hidden>
          <label for="link-search" data-i18n="searchLinks"></label>
          <input id="link-search" type="search" autocomplete="off">
          <p class="link-search-status" role="status"></p>
          <ul class="link-results" data-i18n-aria="foundLinks"></ul>
        </div>
        <label for="link-text" data-i18n="linkText"></label>
        <input id="link-text" type="text">
        <label for="link-url" data-i18n="linkUrl"></label>
        <input id="link-url" type="text" autocomplete="url" dir="ltr" required>
        <p class="error" role="alert"></p>
        <div class="buttons">
          <button type="submit" data-dialog="submit" data-i18n="insertLinkAction"></button>
          <button type="button" data-dialog="remove" data-i18n="removeLink"></button>
        </div>
      </form>`
    this.url = this.element.querySelector('#link-url')!
    this.text = this.element.querySelector('#link-text')!
    this.error = new MessageSlot(this.element.querySelector('.error')!, localization)
    this.remove = this.element.querySelector('[data-dialog="remove"]')!
    this.tabs = this.element.querySelector('.link-tabs')!
    this.tabButtons = [...this.tabs.querySelectorAll<HTMLButtonElement>('button')]
    this.standard = this.element.querySelector('#link-standard-panel')!
    this.specific = this.element.querySelector('#link-specific-panel')!
    this.search = this.element.querySelector('#link-search')!
    this.searchStatus = new MessageSlot(this.element.querySelector('.link-search-status')!, localization)
    this.results = this.element.querySelector('.link-results')!
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      try {
        this.getEngine()?.insertLink(this.url.value, this.text.value)
        this.close()
      } catch (error) {
        this.reportError(error, 'errorLinkInsert')
      }
    }, { signal })
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.url.addEventListener('invalid', () => {
      if (this.url.validity.valueMissing) {
        this.requiredError = true
        this.updateValidity()
      }
    }, { signal })
    this.url.addEventListener('input', () => this.updateValidity(), { signal })
    this.remove.addEventListener('click', () => {
      this.getEngine()?.removeLink()
      this.close()
    }, { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
    this.element.addEventListener('close', () => {
      if (!this.element.open) this.invalidate()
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
    this.search.addEventListener('input', () => { void this.searchLinks() }, { signal })
    this.search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.close()
        return
      }
      if (event.key !== 'Enter') return
      event.preventDefault()
      void this.searchLinks()
    }, { signal })
  }

  open(): void {
    const engine = this.getEngine()
    if (!engine) return
    const range = engine.captureInsertionRange()
    this.selectedText = range.toString()
    this.url.value = engine.linkUrl()
    this.requiredError = false
    this.url.setCustomValidity('')
    this.text.value = engine.linkText()
    this.error.clear()
    this.remove.disabled = !this.url.value
    const submit = this.element.querySelector<HTMLElement>('[data-dialog="submit"]')!
    submit.setAttribute('data-i18n', this.url.value ? 'editLinkAction' : 'insertLinkAction')
    localizeTree(submit, this.localization)
    const session = {}
    this.session = session
    this.searchRequest = null
    this.tabs.hidden = true
    this.selectTab(0)
    this.standard.hidden = true
    this.search.value = ''
    this.results.replaceChildren()
    this.searchStatus.clear()
    this.element.showModal()
    this.url.focus()
    void this.checkAvailability(session)
  }

  close(): void {
    this.invalidate()
    if (this.element.open) this.element.close()
  }

  updateLocalization(): void {
    this.error.refresh()
    this.searchStatus.refresh()
    this.updateValidity()
  }

  private updateValidity(): void {
    if (!this.url.validity.valueMissing) this.requiredError = false
    this.url.setCustomValidity(this.requiredError ? this.localization.text('errorLinkRequired') : '')
  }

  private invalidate(): void {
    this.session = null
    this.searchRequest = null
  }

  private selectTab(index: number): void {
    this.tabButtons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index))
      button.tabIndex = i === index ? 0 : -1
    })
    this.standard.hidden = index !== 0
    this.specific.hidden = index !== 1
    this.searchRequest = null
    if (index === 1) void this.searchLinks()
  }

  private async checkAvailability(session: object): Promise<void> {
    try {
      const available = await requestResponse<boolean>(this.element, 'link-dialog-open')
      if (this.session !== session || !this.element.open) return
      if (available !== undefined && typeof available !== 'boolean') {
        throw new LocalizedTypeError('errorLinkAvailability')
      }
      this.tabs.hidden = available !== true
      this.standard.hidden = available !== true
    } catch (cause) {
      if (this.session === session) this.reportError(cause, 'errorLinkLoad')
    }
  }

  private async searchLinks(): Promise<void> {
    if (!this.element.open || this.specific.hidden) return
    const request = {}
    this.searchRequest = request
    this.results.replaceChildren()
    this.error.clear()
    this.searchStatus.set('searchingLinks')
    try {
      const links = await requestResponse<CustomLink[]>(this.element, 'link-search', { query: this.search.value })
      if (this.searchRequest !== request || !this.element.open) return
      if (links === undefined) throw new LocalizedError('errorLinkNoProvider')
      if (!Array.isArray(links) || links.some((link) =>
        !link || typeof link.text !== 'string' || typeof link.url !== 'string')) {
        throw new LocalizedTypeError('errorLinkResponse')
      }
      this.searchStatus.set(links.length === 1 ? 'oneLink' : links.length ? 'manyLinks' : 'noLinks', { count: links.length })
      for (const link of links) {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.tabIndex = 0
        button.dir = 'auto'
        button.textContent = `${link.text} (${link.url})`
        button.addEventListener('click', () => {
          this.url.value = link.url
          this.updateValidity()
          this.text.value = this.selectedText || link.text
          this.error.clear()
          this.text.focus()
        })
        item.append(button)
        this.results.append(item)
      }
    } catch (cause) {
      if (this.searchRequest === request) {
        this.searchStatus.clear()
        this.reportError(cause, 'errorLinkSearch')
      }
    }
  }

  private reportError(cause: unknown, fallback: TranslationKey): void {
    this.error.setError(cause instanceof Error ? cause : new LocalizedError(fallback, { cause }))
  }
}
