import { closeButton } from './close-button'
import type { Localization, TranslationKey } from '../i18n'

type Heading = { level: number; text: string }
type DocumentInfo = { words: number; approximate: boolean; headings: Heading[] }

const blockElements = new Set([
  'p', 'div', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr',
])

function readableText(root: Node): string {
  const parts: string[] = []
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.nodeValue ?? '').replaceAll('\u200b', ''))
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const element = node as Element
    const tag = element.localName
    if (tag === 'img') {
      parts.push(' ', element.getAttribute('alt') ?? '', ' ')
      return
    }
    if (tag === 'input') return
    const block = blockElements.has(tag)
    if (block) parts.push(' ')
    for (const child of element.childNodes) visit(child)
    if (block) parts.push(' ')
  }
  visit(root)
  return parts.join('')
}

export function countDocumentWords(root: HTMLElement): { words: number; approximate: boolean } {
  const text = readableText(root)
  const approximate = typeof Intl.Segmenter !== 'function'
  let words = 0
  if (approximate) {
    words = text.match(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu)?.length ?? 0
  } else {
    for (const segment of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) {
      // Some browsers mark ideographic segments as non-word-like.
      if (segment.isWordLike || /[\p{L}\p{N}]/u.test(segment.segment)) words++
    }
  }
  return { words, approximate }
}

function inspectDocument(root: HTMLElement): DocumentInfo {
  const { words, approximate } = countDocumentWords(root)
  const headings = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((heading) => ({
    level: Number(heading.localName[1]),
    text: readableText(heading).trim().replace(/\s+/gu, ' '),
  }))
  return { words, approximate, headings }
}

export class DocumentInfoDialog {
  readonly element = document.createElement('dialog')
  private readonly wordCount: HTMLElement
  private readonly approximate: HTMLElement
  private readonly guidance: HTMLElement
  private readonly noGuidance: HTMLElement
  private readonly outline: HTMLOListElement
  private readonly noHeadings: HTMLElement
  private info: DocumentInfo = { words: 0, approximate: false, headings: [] }

  constructor(private readonly editor: HTMLElement, private readonly localization: Localization) {
    this.element.id = 'document-info-dialog'
    this.element.setAttribute('aria-labelledby', 'document-info-title')
    this.element.innerHTML = `
      <div class="document-info-content">
        <div class="dialog-header"><h3 id="document-info-title" data-i18n="documentInfo"></h3>${closeButton()}</div>
        <div class="document-info-body" role="region" data-i18n-aria="documentInfo" tabindex="0">
          <p class="document-word-count"></p>
          <p class="document-word-approximate" data-i18n="wordCountApproximate" hidden></p>
          <section>
            <h4 data-i18n="headingGuidance"></h4>
            <p data-i18n="headingAdvisory"></p>
            <p class="document-no-guidance" data-i18n="noHeadingGuidance"></p>
            <ul class="document-guidance"></ul>
          </section>
          <section>
            <h4 data-i18n="headingOutline"></h4>
            <p class="document-no-headings" data-i18n="noHeadings"></p>
            <ol class="document-headings"></ol>
          </section>
        </div>
      </div>`
    this.wordCount = this.element.querySelector('.document-word-count')!
    this.approximate = this.element.querySelector('.document-word-approximate')!
    this.guidance = this.element.querySelector('.document-guidance')!
    this.noGuidance = this.element.querySelector('.document-no-guidance')!
    this.outline = this.element.querySelector('.document-headings')!
    this.noHeadings = this.element.querySelector('.document-no-headings')!
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
  }

  open(root: HTMLElement = this.editor): void {
    this.info = inspectDocument(root)
    this.updateLocalization()
    this.element.querySelector<HTMLElement>('.document-info-body')!.scrollTop = 0
    this.element.showModal()
    this.element.querySelector<HTMLButtonElement>('[data-close]')!.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }

  updateLocalization(): void {
    const format = new Intl.NumberFormat(this.localization.locale)
    this.setText(this.wordCount, 'documentWordCount', { count: format.format(this.info.words) })
    this.approximate.hidden = !this.info.approximate
    const items: HTMLElement[] = []
    const addGuidance = (key: TranslationKey, values: Record<string, string | number>) => {
      const item = this.element.ownerDocument.createElement('li')
      this.setText(item, key, values)
      items.push(item)
    }
    const h1Positions = this.info.headings.flatMap((heading, index) => heading.level === 1 ? [format.format(index + 1)] : [])
    if (h1Positions.length > 1) {
      addGuidance('multipleH1', { count: format.format(h1Positions.length), positions: h1Positions.join(', ') })
    }
    if (this.info.headings.length && this.info.headings[0].level !== 1) {
      addGuidance('firstHeadingNotH1', { level: format.format(this.info.headings[0].level) })
    }
    this.info.headings.forEach((heading, index) => {
      const previous = this.info.headings[index - 1]
      if (previous && heading.level > previous.level + 1) {
        addGuidance('skippedHeadingLevel', {
          position: format.format(index + 1), previous: format.format(previous.level), level: format.format(heading.level),
        })
      }
    })
    this.guidance.replaceChildren(...items)
    this.guidance.hidden = items.length === 0
    this.noGuidance.hidden = items.length !== 0
    const root = this.editor.getRootNode()
    const host = root instanceof ShadowRoot ? root.host : this.editor
    const documentLanguage = host.closest('[lang]')?.getAttribute('lang')
    const headings = this.info.headings.map((heading) => {
      const item = this.element.ownerDocument.createElement('li')
      const title = this.element.ownerDocument.createElement('bdi')
      title.dir = 'auto'
      if (heading.text) {
        title.textContent = heading.text
        title.lang = documentLanguage ?? ''
      } else {
        this.setText(title, 'untitledHeading', {})
      }
      item.append(`H${format.format(heading.level)}: `, title)
      return item
    })
    this.outline.replaceChildren(...headings)
    this.outline.hidden = headings.length === 0
    this.noHeadings.hidden = headings.length !== 0
  }

  private setText(element: HTMLElement, key: TranslationKey, values: Record<string, string | number>): void {
    element.lang = this.localization.resolve(key).language
    element.textContent = this.localization.text(key, values)
  }
}
