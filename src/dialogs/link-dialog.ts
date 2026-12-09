import type { EditorEngine } from '../editor'

export type SpecificLink = { text: string; url: string }
export type LinkDialogOpenDetail = {
  respondWith: (available: boolean | PromiseLike<boolean>) => void
}
export type LinkSearchDetail = {
  query: string
  respondWith: (links: SpecificLink[] | PromiseLike<SpecificLink[]>) => void
}

function requestResponse<T>(target: HTMLElement, name: string, detail: object = {}): Promise<T | undefined> {
  let response: Promise<T> | undefined
  let dispatching = true
  target.dispatchEvent(new CustomEvent(name, {
    bubbles: true, composed: true,
    detail: {
      ...detail,
      respondWith(value: T | PromiseLike<T>) {
        if (!dispatching || response) throw new DOMException('Call respondWith once, during event dispatch.', 'InvalidStateError')
        response = Promise.resolve(value)
      },
    },
  }))
  dispatching = false
  return response ?? Promise.resolve(undefined)
}

export class LinkDialog {
  readonly element = document.createElement('dialog')
  private readonly url: HTMLInputElement
  private readonly text: HTMLInputElement
  private readonly error: HTMLElement
  private readonly remove: HTMLButtonElement
  private readonly tabs: HTMLElement
  private readonly tabButtons: HTMLButtonElement[]
  private readonly standard: HTMLElement
  private readonly specific: HTMLElement
  private readonly search: HTMLInputElement
  private readonly searchStatus: HTMLElement
  private readonly results: HTMLElement
  private session: object | null = null
  private searchRequest: object | null = null
  private selectedText = ''

  constructor(private readonly getEngine: () => EditorEngine | null) {
    this.element.id = 'link-dialog'
    this.element.setAttribute('aria-labelledby', 'link-title')
    this.element.innerHTML = `
      <form>
        <strong id="link-title">Edit link</strong>
        <div class="link-tabs" role="tablist" aria-label="Link source" hidden>
          <button type="button" id="link-standard-tab" role="tab" aria-selected="true"
            aria-controls="link-standard-panel">Standard</button>
          <button type="button" id="link-specific-tab" role="tab" aria-selected="false"
            aria-controls="link-specific-panel" tabindex="-1">Specific</button>
        </div>
        <div id="link-standard-panel" role="tabpanel" aria-labelledby="link-standard-tab" hidden>
          Enter a link below.
        </div>
        <div id="link-specific-panel" role="tabpanel" aria-labelledby="link-specific-tab" hidden>
          <label for="link-search">Search specific links</label>
          <input id="link-search" type="search" autocomplete="off">
          <p class="link-search-status" role="status"></p>
          <ul class="link-results" aria-label="Found links"></ul>
        </div>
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
    this.tabs = this.element.querySelector('.link-tabs')!
    this.tabButtons = [...this.tabs.querySelectorAll<HTMLButtonElement>('button')]
    this.standard = this.element.querySelector('#link-standard-panel')!
    this.specific = this.element.querySelector('#link-specific-panel')!
    this.search = this.element.querySelector('#link-search')!
    this.searchStatus = this.element.querySelector('.link-search-status')!
    this.results = this.element.querySelector('.link-results')!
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
    this.text.value = engine.linkText()
    this.error.textContent = ''
    this.remove.disabled = !this.url.value
    const session = {}
    this.session = session
    this.searchRequest = null
    this.tabs.hidden = true
    this.selectTab(0)
    this.standard.hidden = true
    this.search.value = ''
    this.results.replaceChildren()
    this.searchStatus.textContent = ''
    this.element.showModal()
    this.url.focus()
    void this.checkAvailability(session)
  }

  close(): void {
    this.invalidate()
    if (this.element.open) this.element.close()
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
        throw new TypeError('The link availability response must be a boolean.')
      }
      this.tabs.hidden = available !== true
      this.standard.hidden = available !== true
    } catch (cause) {
      if (this.session === session) this.reportError(cause, 'Unable to load specific links.')
    }
  }

  private async searchLinks(): Promise<void> {
    if (!this.element.open || this.specific.hidden) return
    const request = {}
    this.searchRequest = request
    this.results.replaceChildren()
    this.error.textContent = ''
    this.searchStatus.textContent = 'Searching links...'
    try {
      const links = await requestResponse<SpecificLink[]>(this.element, 'link-search', { query: this.search.value })
      if (this.searchRequest !== request || !this.element.open) return
      if (links === undefined) throw new Error('No specific link search provider responded.')
      if (!Array.isArray(links) || links.some((link) =>
        !link || typeof link.text !== 'string' || typeof link.url !== 'string')) {
        throw new TypeError('The link search response must be a list of links with text and url strings.')
      }
      this.searchStatus.textContent = links.length === 1 ? '1 link found.' : links.length ? `${links.length} links found.` : 'No links found.'
      for (const link of links) {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.tabIndex = 0
        button.textContent = `${link.text} (${link.url})`
        button.addEventListener('click', () => {
          this.url.value = link.url
          this.text.value = this.selectedText || link.text
          this.error.textContent = ''
          this.text.focus()
        })
        item.append(button)
        this.results.append(item)
      }
    } catch (cause) {
      if (this.searchRequest === request) {
        this.searchStatus.textContent = ''
        this.reportError(cause, 'Unable to search specific links.')
      }
    }
  }

  private reportError(cause: unknown, fallback: string): void {
    this.error.textContent = cause instanceof Error ? cause.message : fallback
  }
}
