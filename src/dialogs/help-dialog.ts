import { closeButton } from './close-button'
import type { TranslationKey } from '../i18n'

export class HelpDialog {
  readonly element = document.createElement('dialog')

  constructor(icon: (name: string) => string, logo: string) {
    const groups: { title: TranslationKey; items: { name: string; label: TranslationKey; description: TranslationKey; code?: boolean }[] }[] = [
      {
        title: 'helpMenu',
        items: [
          { name: 'brand', label: 'menu', description: 'helpBrand' },
          { name: 'document-info', label: 'documentInfo', description: 'helpDocumentInfo' },
          { name: 'source-view', label: 'sourceView', description: 'helpSourceView' },
          { name: 'download-html', label: 'downloadHtml', description: 'helpDownloadHtml' },
          { name: 'download-markdown', label: 'downloadMarkdown', description: 'helpDownloadMarkdown' },
        ],
      },
      {
        title: 'helpFormatting',
        items: [
          { name: 'bold', label: 'bold', description: 'helpBold', code: true },
          { name: 'italic', label: 'italic', description: 'helpItalic', code: true },
          { name: 'underline', label: 'underline', description: 'helpUnderline', code: true },
          { name: 'strike', label: 'strike', description: 'helpStrike', code: true },
          { name: 'inline-code', label: 'inlineCode', description: 'helpInlineCode', code: true },
          { name: 'link', label: 'link', description: 'helpLink' },
          { name: 'heading', label: 'heading', description: 'helpHeading', code: true },
        ],
      },
      {
        title: 'helpLists',
        items: [
          { name: 'bullet-list', label: 'bulletList', description: 'helpBulletList', code: true },
          { name: 'ordered-list', label: 'orderedList', description: 'helpOrderedList', code: true },
          { name: 'table', label: 'table', description: 'helpTable', code: true },
          { name: 'image', label: 'image', description: 'helpImage' },
        ],
      },
      {
        title: 'helpBlocks',
        items: [
          { name: 'quote', label: 'quote', description: 'helpQuote', code: true },
          { name: 'code-block', label: 'codeBlock', description: 'helpCodeBlock', code: true },
        ],
      },
      {
        title: 'helpHistory',
        items: [
          { name: 'undo', label: 'undo', description: 'helpUndo', code: true },
          { name: 'redo', label: 'redo', description: 'helpRedo', code: true },
          { name: 'find-replace', label: 'findReplace', description: 'helpFindReplace' },
          { name: 'submit', label: 'save', description: 'helpSave', code: true },
          { name: 'fullscreen', label: 'enterFullscreen', description: 'helpFullscreen' },
        ],
      },
    ]
    const button = (name: string): string => {
      if (name === 'brand') return `<img src="${logo}" alt="" width="28" height="28">`
      if (name === 'submit') return '<span data-i18n="save"></span>'
      return icon(name) + (name === 'heading' || name === 'table' || name === 'code-block' ? icon('chevron') : '')
    }
    this.element.id = 'help-dialog'
    this.element.setAttribute('aria-labelledby', 'help-title')
    this.element.innerHTML = `
      <div class="help-content">
        <div class="dialog-header"><h3 id="help-title" data-i18n="markdownHelp"></h3>${closeButton()}</div>
        <div class="help-body" role="region" data-i18n-aria="helpGuide" tabindex="0">
          <p data-i18n="helpIntro"></p>
          ${groups.map((group) => `
            <section class="help-section">
              <h4 data-i18n="${group.title}"></h4>
              <dl>${group.items.map((item) => `
                <div class="help-entry">
                  <dt><span class="help-button${item.name === 'submit' ? ' help-save' : ''}"
                    data-help-icon="${item.name}" aria-hidden="true">${button(item.name)}</span><span data-i18n="${item.label}"></span></dt>
                  <dd data-i18n${item.code ? '-code' : ''}="${item.description}"></dd>
                </div>`).join('')}</dl>
            </section>`).join('')}
          <p data-i18n-code="helpKeys"></p>
        </div>
      </div>`
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
  }

  open(): void {
    this.element.querySelector<HTMLElement>('.help-body')!.scrollTop = 0
    this.element.showModal()
    this.element.querySelector<HTMLButtonElement>('[data-close]')!.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }
}
