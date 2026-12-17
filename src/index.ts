import { EditorEngine, type EditorAction } from './editor'
import { LinkDialog, type LinkDialogOpenDetail, type LinkSearchDetail } from './dialogs/link-dialog'
import { ImageDialog, type ImageSelector, type ImageUploader, type ImageDialogOpenDetail, type ImageSearchDetail } from './dialogs/image-dialog'
import { SettingsDialog } from './dialogs/settings-dialog'
import { AboutDialog } from './dialogs/about-dialog'
import { HelpDialog } from './dialogs/help-dialog'
import { countDocumentWords, DocumentInfoDialog } from './dialogs/document-info-dialog'
import { FindDialog } from './dialogs/find-dialog'
import { TableGrid } from './dialogs/table-grid'
import { renderHtmlDocument, renderMarkdown, sourceWouldLoseContent } from './markdown'
import { Localization, LocalizedError, LocalizedTypeError, canonicalLocale, localizeTree, type TranslationCatalog, type TranslationKey } from './i18n'
import { features, type EditorFeature, type EditorSettings, type SettingsChangeDetail, type Theme } from './settings'
import styles from './style.css?inline'
import documentStyles from './document.css?inline'
import frontCrafterLogo from './front-crafter.svg?inline'
import ubuntuRegular from './fonts/ubuntu-regular.woff2?inline'

export type { ImageSelector, ImageUploader, CustomImage, ImageDialogOpenDetail, ImageSearchDetail } from './dialogs/image-dialog'
export type { CustomLink, LinkDialogOpenDetail, LinkSearchDetail } from './dialogs/link-dialog'
export type { EditorFeature, EditorSettings, Theme, SettingsChangeDetail } from './settings'
export type { TranslationCatalog, TranslationDictionary, TranslationKey } from './i18n'
export { englishTranslations, dutchTranslations, helpShortcutTokens } from './i18n'
export { markdownToHtml } from './markdown'
export type SubmitDetail = { markdown: string }
export type ImageErrorDetail = { error: Error }
export type ExportFormat = 'html' | 'markdown'
export type ExportErrorDetail = { format: ExportFormat; error: Error }
export type SaveStatus = 'saving' | 'saved' | 'error' | null

const fontDocuments = new WeakSet<Document>()
function registerInterfaceFont(doc: Document): void {
  if (fontDocuments.has(doc) || !doc.fonts || typeof FontFace === 'undefined') return
  doc.fonts.add(new FontFace('JigsawMD Ubuntu', `url("${ubuntuRegular}")`, {
    style: 'normal', weight: '400', display: 'swap',
  }))
  fontDocuments.add(doc)
}

const controls: { action: EditorAction; label: TranslationKey; toggle?: boolean }[] = [
  { action: 'bold', label: 'bold', toggle: true },
  { action: 'italic', label: 'italic', toggle: true },
  { action: 'underline', label: 'underline', toggle: true },
  { action: 'strike', label: 'strike', toggle: true },
  { action: 'inline-code', label: 'inlineCode', toggle: true },
  { action: 'bullet-list', label: 'bulletList', toggle: true },
  { action: 'ordered-list', label: 'orderedList', toggle: true },
  { action: 'quote', label: 'quote', toggle: true },
  { action: 'code-block', label: 'codeBlock', toggle: true },
]

const headingControls: { action: EditorAction; label: TranslationKey }[] = [
  { action: 'h1', label: 'heading1' },
  { action: 'h2', label: 'heading2' },
  { action: 'h3', label: 'heading3' },
  { action: 'h4', label: 'heading4' },
]

const alignControls: { action: EditorAction; label: TranslationKey }[] = [
  { action: 'align-default', label: 'alignDefault' },
  { action: 'align-left', label: 'alignLeft' },
  { action: 'align-center', label: 'alignCenter' },
  { action: 'align-right', label: 'alignRight' },
]

const tableControls: { action: EditorAction; label: TranslationKey }[] = [
  { action: 'table', label: 'insertTable' },
  { action: 'add-row-before', label: 'addRowBefore' },
  { action: 'add-column-before', label: 'addColumnBefore' },
  { action: 'add-row', label: 'addRow' },
  { action: 'delete-row', label: 'deleteRow' },
  { action: 'add-column', label: 'addColumn' },
  { action: 'delete-column', label: 'deleteColumn' },
  { action: 'delete-table', label: 'deleteTable' },
]

const contextTableControls = ['add-row-before', 'add-row', 'delete-row', 'add-column-before', 'add-column', 'delete-column', 'delete-table']
  .map((action) => tableControls.find((control) => control.action === action)!)

const icons: Record<string, string> = {
  bold: '<path d="M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z"/>',
  italic: '<path d="M10 4h8M6 20h8M14 4l-4 16"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
  strike: '<path d="M5 12h14M16 7c-.8-2-2.4-3-4.5-3-2.5 0-4 1.3-4 3.2 0 1.3.8 2.2 2.4 2.8M8 17c.7 2 2.4 3 4.7 3 2.3 0 3.8-1.2 3.8-3 0-1.2-.8-2-2.3-2.6"/>',
  'inline-code': '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14"/>',
  h1: '<path d="M4 5v14M13 5v14M4 12h9m4-4 2-2v13m-2 0h4"/>',
  h2: '<path d="M3 5v14M12 5v14M3 12h9m4-3c0-2 4-2 4 0 0 1-1 2-4 5v1h4"/>',
  h3: '<path d="M3 5v14M12 5v14M3 12h9m4-4h4l-2 3c3 0 3 4-2 4"/>',
  h4: '<path d="M3 5v14M12 5v14M3 12h9m7-5-3 5h5m-2-5v9"/>',
  heading: '<path d="M5 5v14M17 5v14M5 12h12"/>',
  'bullet-list': '<path d="M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1" stroke-width="2.5"/>',
  'ordered-list': '<path d="M10 6h10M10 12h10M10 18h10M3 5l1-1v4m-1 0h2M3 11c0-1 2-1 2 0s-2 2-2 3h2m-2 2h2l-1 1c2 0 2 2-1 2"/>',
  quote: '<path d="M5 10c0-3 1-5 4-6M5 10h5v7H4v-7zm10 0c0-3 1-5 4-6m-4 6h5v7h-6v-7z"/>',
  'code-block': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9-3 3 3 3m6-6 3 3-3 3"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>',
  'add-row': '<path d="M3 5h18M3 10h18M3 15h11M3 20h11m4-5v6m-3-3h6"/>',
  'add-row-before': '<path d="M3 5h11M3 10h11M3 15h18M3 20h18m-1-18v6m-3-3h6"/>',
  'delete-row': '<path d="M3 5h18M3 10h18M3 15h11M3 20h11m2-2h6"/>',
  'add-column': '<path d="M5 3v18M10 3v18M15 3v11M20 3v11m-2 1v6m-3-3h6"/>',
  'add-column-before': '<path d="M5 3v11M10 3v11M15 3v18M20 3v18m-15-1v6m-3-3h6"/>',
  'align-default': '<path d="M4 5h16M4 9h12M4 13h16M4 17h12"/>',
  'align-left': '<path d="M4 5h16M4 9h12M4 13h16M4 17h12"/>',
  'align-center': '<path d="M4 5h16M6 9h12M4 13h16M6 17h12"/>',
  'align-right': '<path d="M4 5h16M8 9h12M4 13h16M8 17h12"/>',
  'delete-column': '<path d="M5 3v18M10 3v18M15 3v11M20 3v11m-4 4h6"/>',
  'delete-table': '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M9 4v16m5-5 5 5m0-5-5 5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  settings: '<path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  fullscreen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  'fullscreen-exit': '<path d="M4 9h5V4m6 0v5h5m0 6h-5v5M9 20v-5H4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 4m0 3h.01"/>',
  'document-info': '<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 14h8M8 17h5"/>',
  'source-view': '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14"/>',
  'find-replace': '<circle cx="10" cy="10" r="6"/><path d="m14 14 6 6M7 10h6"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  'download-html': '<path d="M5 3h10l4 4v14H5zM15 3v4h4m-9 4-2 2 2 2m4-4 2 2-2 2"/>',
  'download-markdown': '<path d="M5 3h10l4 4v14H5zM15 3v4h4M7 16v-5l2 2 2-2v5m3-5v5m-2-2 2 2 2-2"/>',
  link: '<path d="M10 14 14 10m-5.5 7H7a4 4 0 0 1 0-8h3m4 6h3a4 4 0 0 0 0-8h-1.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 3-4 5 6"/>',
  undo: '<path d="M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5"/>',
  redo: '<path d="m15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5"/>',
}

function icon(name: string): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`
}

function positionMenu(wrap: HTMLElement, menu: HTMLElement): void {
  const view = wrap.ownerDocument.defaultView!
  const bounds = { top: 0, left: 0, right: view.innerWidth, bottom: view.innerHeight }
  let node: Element | null = wrap.parentElement
  while (node) {
    const style = view.getComputedStyle(node)
    const rect = node.getBoundingClientRect()
    if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
      bounds.left = Math.max(bounds.left, rect.left + node.clientLeft)
      bounds.right = Math.min(bounds.right, rect.left + node.clientLeft + node.clientWidth)
    }
    if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
      bounds.top = Math.max(bounds.top, rect.top + node.clientTop)
      bounds.bottom = Math.min(bounds.bottom, rect.top + node.clientTop + node.clientHeight)
    }
    const root: Node = node.getRootNode()
    node = node.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }
  const anchor = wrap.getBoundingClientRect()
  const width = Math.max(0, bounds.right - bounds.left)
  menu.style.minWidth = `${Math.min(190, width)}px`
  menu.style.maxWidth = `${width}px`
  const desiredHeight = Math.min(menu.scrollHeight + menu.offsetHeight - menu.clientHeight, 512)
  const below = Math.max(0, bounds.bottom - anchor.bottom - 2)
  const above = Math.max(0, anchor.top - bounds.top - 2)
  const upwards = below < desiredHeight && above > below
  menu.style.maxHeight = `${Math.min(512, upwards ? above : below)}px`
  const rect = menu.getBoundingClientRect()
  const desiredLeft = view.getComputedStyle(wrap).direction === 'rtl' ? anchor.right - rect.width : anchor.left
  const left = Math.max(bounds.left, Math.min(desiredLeft, bounds.right - rect.width))
  menu.style.left = `${left - anchor.left}px`
  menu.style.right = 'auto'
  menu.style.top = `${upwards ? -rect.height - 2 : anchor.height + 2}px`
  const active = (menu.getRootNode() as ShadowRoot).activeElement
  if (active && menu.contains(active)) {
    const menuRect = menu.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    const top = menuRect.top + menu.clientTop
    const bottom = top + menu.clientHeight
    if (activeRect.top < top) menu.scrollTop -= top - activeRect.top
    else if (activeRect.bottom > bottom) menu.scrollTop += activeRect.bottom - bottom
  }
}

function positionFlyout(wrap: HTMLElement, menu: HTMLElement, item: HTMLElement, panel: HTMLElement): void {
  const view = wrap.ownerDocument.defaultView!
  const bounds = { top: 0, left: 0, right: view.innerWidth, bottom: view.innerHeight }
  let node: Element | null = wrap.parentElement
  while (node) {
    const style = view.getComputedStyle(node)
    const rect = node.getBoundingClientRect()
    if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
      bounds.left = Math.max(bounds.left, rect.left + node.clientLeft)
      bounds.right = Math.min(bounds.right, rect.left + node.clientLeft + node.clientWidth)
    }
    if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
      bounds.top = Math.max(bounds.top, rect.top + node.clientTop)
      bounds.bottom = Math.min(bounds.bottom, rect.top + node.clientTop + node.clientHeight)
    }
    const root: Node = node.getRootNode()
    node = node.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }
  const anchor = wrap.getBoundingClientRect()
  const menuRect = menu.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  panel.style.maxHeight = `${Math.max(0, bounds.bottom - bounds.top)}px`
  panel.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`
  const rect = panel.getBoundingClientRect()
  const rtl = view.getComputedStyle(wrap).direction === 'rtl'
  let left = rtl ? menuRect.left - rect.width : menuRect.right
  if (left < bounds.left || left + rect.width > bounds.right) {
    const flipped = rtl ? menuRect.right : menuRect.left - rect.width
    if (flipped >= bounds.left && flipped + rect.width <= bounds.right) left = flipped
  }
  left = Math.max(bounds.left, Math.min(left, bounds.right - rect.width))
  const top = Math.max(bounds.top, Math.min(itemRect.top, bounds.bottom - rect.height))
  panel.style.left = `${left - anchor.left}px`
  panel.style.top = `${top - anchor.top}px`
}

export class JigsawMdElement extends HTMLElement {
  static readonly observedAttributes = ['locale']

  private readonly localization = new Localization()
  private readonly editorNode: HTMLElement
  private readonly documentStyle: HTMLStyleElement
  private readonly sourceNode: HTMLTextAreaElement
  private readonly sourceWarning: HTMLDialogElement
  private tableGrid: TableGrid | null = null
  private readonly toolbar: HTMLElement
  private readonly shell: HTMLElement
  private readonly contextMenu: HTMLElement
  private contextListAction: 'bullet-list' | 'ordered-list' | null = null
  private contextPoint: { x: number; y: number } | null = null
  private readonly codeLanguageBar: HTMLElement
  private readonly codeLanguageSelect: HTMLSelectElement
  private readonly status: HTMLElement
  private readonly wordCount: HTMLElement
  private readonly saveStatusNode: HTMLElement
  private readonly linkDialog: LinkDialog
  private readonly imageDialog: ImageDialog
  private readonly settingsDialog: SettingsDialog
  private readonly aboutDialog: AboutDialog
  private readonly helpDialog: HelpDialog
  private readonly documentInfoDialog: DocumentInfoDialog
  private readonly findDialog: FindDialog
  private themeValue: Theme = 'system'
  private spellcheckValue = true
  private disabledFeatures = new Set<EditorFeature>()
  private underlineEnabled = false
  private imgTagAcknowledged = false
  private showWordCountValue = false
  private saveStatusValue: SaveStatus = null
  private colorPreference: MediaQueryList | null = null
  private engine: EditorEngine | null = null
  private listeners: AbortController | null = null
  private pendingValue = ''
  private sourceView = false
  private sourceInitial = ''
  private sourceHasFocus = false
  private viewportPlaceholder: HTMLElement | null = null
  private viewportScroll: { x: number; y: number } | null = null
  private viewportAncestorScroll: { element: Element; x: number; y: number }[] = []
  private imageSelector: ImageSelector | null = null
  private imageUploader: ImageUploader | null = null
  private generation = 0
  private reflectingLocale = false
  private statusError: { kind: 'image'; error: Error } | { kind: 'export'; format: ExportFormat; error: Error } |
    { kind: 'fullscreen'; error: Error | null } | null = null

  constructor() {
    super()
    const shadow = this.attachShadow({ mode: 'open' })
    shadow.innerHTML = `
      <style>${styles}</style>
      <div class="shell">
        <div class="toolbar" part="toolbar" role="group" data-i18n-aria="formattingToolbar">
          <div class="menu-wrap brand-wrap">
            <button type="button" class="menu-trigger brand-trigger" data-menu="brand" data-i18n-aria="menu"
              data-i18n-title="menu" aria-haspopup="menu" aria-expanded="false">
              <img class="brand" src="${frontCrafterLogo}" alt="" width="28" height="28" draggable="false">
            </button>
            <div class="menu" role="menu" data-i18n-aria="brandName" hidden>
              <button type="button" role="menuitem" tabindex="-1" data-dialog-open="settings">${icon('settings')}<span data-i18n="settings"></span></button>
              <button type="button" role="menuitem" tabindex="-1" data-dialog-open="help">${icon('help')}<span data-i18n="markdownHelp"></span></button>
              <button type="button" role="menuitem" tabindex="-1" data-dialog-open="document-info">${icon('document-info')}<span data-i18n="documentInfo"></span></button>
              <button type="button" role="menuitemcheckbox" aria-checked="false" tabindex="-1" data-source-view>${icon('source-view')}<span data-i18n="sourceView"></span></button>
              <button type="button" role="menuitem" tabindex="-1" data-download="html">${icon('download-html')}<span data-i18n="downloadHtml"></span></button>
              <button type="button" role="menuitem" tabindex="-1" data-download="markdown">${icon('download-markdown')}<span data-i18n="downloadMarkdown"></span></button>
              <button type="button" role="menuitem" tabindex="-1" data-dialog-open="about">${icon('about')}<span data-i18n="about"></span></button>
            </div>
          </div>
          <div class="toolbar-group" role="group" data-i18n-aria="inlineGroup">
            ${controls.slice(0, 5).map(({ action, label, toggle }) =>
              `<button type="button" data-action="${action}" data-i18n-aria="${label}" data-i18n-title="${label}"${toggle ? ' aria-pressed="false"' : ''}${action === 'underline' ? ' hidden' : ''}>${icon(action)}</button>`).join('')}
            <button type="button" data-action="link" data-i18n-aria="link" data-i18n-title="link">${icon('link')}</button>
            <div class="menu-wrap">
              <button type="button" class="menu-trigger" data-menu="heading" data-i18n-aria="heading" data-i18n-title="heading"
                aria-haspopup="menu" aria-expanded="false">${icon('heading')}${icon('chevron')}</button>
              <div class="menu" role="menu" data-i18n-aria="heading" hidden>
                ${headingControls.map(({ action, label }) =>
                  `<button type="button" role="menuitemcheckbox" tabindex="-1" data-action="${action}" data-i18n-aria="${label}" aria-checked="false">${icon(action)}<span data-i18n="${label}"></span></button>`).join('')}
              </div>
            </div>
          </div>
          <div class="toolbar-group" role="group" data-i18n-aria="listsGroup">
            ${controls.slice(5, 7).map(({ action, label, toggle }) =>
              `<button type="button" data-action="${action}" data-i18n-aria="${label}" data-i18n-title="${label}"${toggle ? ' aria-pressed="false"' : ''}>${icon(action)}</button>`).join('')}
            <div class="menu-wrap">
              <button type="button" class="menu-trigger" data-menu="table" data-i18n-aria="table" data-i18n-title="table"
                aria-haspopup="menu" aria-expanded="false">${icon('table')}${icon('chevron')}</button>
              <div class="menu" role="menu" data-i18n-aria="table" hidden>
                ${tableControls.map(({ action, label }) => action === 'table'
                  ? `<button type="button" role="menuitem" tabindex="-1" data-table-size data-i18n-aria="${label}" aria-haspopup="true" aria-expanded="false" aria-controls="table-grid-panel">${icon('table')}<span data-i18n="${label}"></span>${icon('chevron-right')}</button>`
                  : `<button type="button" role="menuitem" tabindex="-1" data-action="${action}" data-i18n-aria="${label}">${icon(action)}<span data-i18n="${label}"></span></button>`
                    + (action === 'add-column-before' ? `<button type="button" role="menuitem" tabindex="-1" data-align-menu data-i18n-aria="alignMenu" aria-haspopup="menu" aria-expanded="false" aria-controls="align-panel">${icon('align-left')}<span data-i18n="alignMenu"></span>${icon('chevron-right')}</button>` : '')).join('')}
              </div>
              <div class="align-panel" id="align-panel" role="menu" data-i18n-aria="alignMenu" hidden>
                ${alignControls.map(({ action, label }) =>
                  `<button type="button" role="menuitem" tabindex="-1" data-action="${action}" data-i18n-aria="${label}">${icon(action)}<span data-i18n="${label}"></span></button>`).join('')}
              </div>
              <div class="table-grid-panel" id="table-grid-panel" hidden>
                <p class="table-grid-label" id="table-grid-label" role="status"></p>
                <div class="table-grid" role="group" tabindex="0" data-i18n-aria="tableGrid" aria-describedby="table-grid-label"></div>
              </div>
            </div>
            <button type="button" data-action="image" data-i18n-aria="image" data-i18n-title="image">${icon('image')}</button>
          </div>
          <div class="toolbar-group" role="group" data-i18n-aria="blocksGroup">
            ${controls.slice(7, 8).map(({ action, label, toggle }) =>
              `<button type="button" data-action="${action}" data-i18n-aria="${label}" data-i18n-title="${label}"${toggle ? ' aria-pressed="false"' : ''}>${icon(action)}</button>`).join('')}
            <div class="menu-wrap">
              <button type="button" class="menu-trigger" data-menu="code-block" data-i18n-aria="codeBlock" data-i18n-title="codeBlock"
                aria-haspopup="dialog" aria-expanded="false">${icon('code-block')}${icon('chevron')}</button>
              <div class="menu code-language" role="dialog" data-i18n-aria="codeBlock" hidden>
                <button type="button" data-action="code-block" data-i18n-aria="codeBlock" aria-pressed="false">${icon('code-block')}<span data-i18n="codeBlock"></span></button>
                <label for="code-language-select" data-i18n="codeLanguage"></label>
                <select id="code-language-select">
                  <option value="" data-i18n="noCodeLanguage"></option>
                  ${['bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'go', 'html', 'java', 'javascript', 'js', 'json', 'kotlin', 'markdown', 'php', 'python', 'ruby', 'rust', 'shell', 'sql', 'swift', 'ts', 'typescript', 'xml', 'yaml'].map((name) => `<option value="${name}">${name}</option>`).join('')}
                </select>
              </div>
            </div>
          </div>
          <div class="toolbar-group" role="group" data-i18n-aria="historyGroup">
            <button type="button" data-action="undo" data-i18n-aria="undo" data-i18n-title="undo">${icon('undo')}</button>
            <button type="button" data-action="redo" data-i18n-aria="redo" data-i18n-title="redo">${icon('redo')}</button>
            <button type="button" data-find-open data-i18n-aria="findReplace" data-i18n-title="findReplace">${icon('find-replace')}</button>
          </div>
          <div class="toolbar-end">
            <button type="button" class="submit" data-action="submit" data-i18n="save" data-i18n-title="save"></button>
            <button type="button" data-fullscreen aria-pressed="false" data-i18n-aria="enterFullscreen" data-i18n-title="enterFullscreen">${icon('fullscreen')}</button>
          </div>
        </div>
        <div class="editor-frame" part="editor"><slot name="jigsaw-md-editor"></slot></div>
        <textarea class="source-editor" part="source-editor" spellcheck="true" hidden></textarea>
        <dialog class="source-warning" aria-labelledby="source-warning-title" aria-describedby="source-warning-description">
          <form method="dialog">
            <div class="dialog-header"><h3 id="source-warning-title" data-i18n="sourceWarningTitle"></h3></div>
            <p id="source-warning-description" data-i18n="sourceWarningDescription"></p>
            <div class="buttons">
              <button type="button" class="primary" data-source-cancel data-i18n="sourceWarningCancel"></button>
              <button type="button" data-source-confirm data-i18n="sourceWarningConfirm"></button>
            </div>
          </form>
        </dialog>
        <p class="status" part="status" role="alert"></p>
        <p class="live-word-count" part="word-count" hidden></p>
        <p class="save-status" part="save-status" role="status" hidden></p>
        <div class="context-menu" role="menu" data-i18n-aria="contextMenu" hidden>
          <div role="group" data-context-group="list" data-i18n-aria="list" hidden>
            <p class="context-label" aria-hidden="true" data-i18n="list"></p>
            <button type="button" role="menuitem" tabindex="-1" data-context-action="list" data-i18n="removeFromList"></button>
          </div>
          <div role="group" data-context-group="table" data-i18n-aria="table" hidden>
            <p class="context-label" aria-hidden="true" data-i18n="table"></p>
            ${contextTableControls.map(({ action, label }) =>
              `<button type="button" role="menuitem" tabindex="-1" data-context-action="${action}" data-i18n="${label}"></button>`).join('')}
          </div>
          <div role="group" data-context-group="link" data-i18n-aria="link" hidden>
            <p class="context-label" aria-hidden="true" data-i18n="link"></p>
            <button type="button" role="menuitem" tabindex="-1" data-context-action="link" data-i18n="link"></button>
          </div>
        </div>
      </div>`
    this.editorNode = this.ownerDocument.createElement('div')
    this.editorNode.className = 'editor'
    this.editorNode.slot = 'jigsaw-md-editor'
    this.editorNode.setAttribute('contenteditable', 'true')
    this.editorNode.setAttribute('role', 'textbox')
    this.editorNode.setAttribute('aria-multiline', 'true')
    this.editorNode.spellcheck = true
    this.documentStyle = this.ownerDocument.createElement('style')
    this.documentStyle.textContent = documentStyles
    this.shell = shadow.querySelector('.shell')!
    this.contextMenu = shadow.querySelector('.context-menu')!
    this.sourceNode = shadow.querySelector('.source-editor')!
    this.sourceWarning = shadow.querySelector('.source-warning')!
    this.toolbar = shadow.querySelector('.toolbar')!
    this.codeLanguageBar = shadow.querySelector('.code-language')!
    this.codeLanguageSelect = shadow.querySelector('#code-language-select')!
    this.status = shadow.querySelector('.status')!
    this.wordCount = shadow.querySelector('.live-word-count')!
    this.saveStatusNode = shadow.querySelector('.save-status')!
    this.settingsDialog = new SettingsDialog((settings) => {
      if (this.themeValue === settings.theme && this.spellcheckValue === settings.spellcheck && this.locale === settings.locale &&
          this.showWordCountValue === settings.showWordCount) return
      this.settings = {
        theme: settings.theme,
        spellcheck: settings.spellcheck,
        showWordCount: settings.showWordCount,
        ...(this.locale === settings.locale ? {} : { locale: settings.locale }),
      }
      this.dispatchEvent(new CustomEvent<SettingsChangeDetail>('settings-change', {
        bubbles: true, composed: true, detail: this.settings,
      }))
    })
    this.aboutDialog = new AboutDialog()
    this.helpDialog = new HelpDialog(icon, frontCrafterLogo)
    this.documentInfoDialog = new DocumentInfoDialog(this.editorNode, this.localization)
    this.findDialog = new FindDialog(this.localization, (search, index) => this.findText(search, index),
      (search, replacement) => this.replaceAllText(search, replacement))
    this.linkDialog = new LinkDialog(() => this.engine, this.localization)
    this.imageDialog = new ImageDialog({
      localization: this.localization,
      getEngine: () => this.engine,
      getSelector: () => this.imageSelector,
      getUploader: () => this.imageUploader,
      getGeneration: () => this.generation,
      isDisabled: () => this.disabledFeatures.has('image'),
      allowImgTag: () => this.imgTagAcknowledged,
      clearError: () => this.clearStatus(),
      onStateChange: () => this.updateControls(),
      onError: (error) => {
        this.statusError = { kind: 'image', error }
        this.updateStatus()
        this.dispatchEvent(new CustomEvent<ImageErrorDetail>('image-error', {
          bubbles: true, composed: true, detail: { error },
        }))
      },
    })
    shadow.append(this.linkDialog.element, this.imageDialog.element, this.settingsDialog.element,
      this.helpDialog.element, this.documentInfoDialog.element, this.findDialog.element, this.aboutDialog.element)
    this.updateLocalization()
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    if (name !== 'locale' || this.reflectingLocale || previous === value) return
    let locale: string
    try {
      locale = value === null ? 'en' : canonicalLocale(value)
    } catch (error) {
      this.reflectLocaleAttribute(previous)
      throw error
    }
    this.applySettings({ locale }, false)
    if (value !== null) this.reflectLocaleAttribute(locale)
  }

  connectedCallback(): void {
    if (this.engine) return
    if (this.editorNode.parentNode !== this) this.append(this.documentStyle, this.editorNode)
    registerInterfaceFont(this.ownerDocument)
    this.upgradeProperty('translations')
    this.upgradeProperty('value')
    this.upgradeProperty('selectImage')
    this.upgradeProperty('uploadImage')
    this.upgradeProperty('settings')
    this.upgradeProperty('locale')
    this.upgradeProperty('theme')
    this.upgradeProperty('editorSpellcheck')
    this.upgradeProperty('showWordCount')
    this.upgradeProperty('saveStatus')
    this.listeners = new AbortController()
    const signal = this.listeners.signal
    this.colorPreference = window.matchMedia('(prefers-color-scheme: dark)')
    this.colorPreference.addEventListener('change', this.onColorPreferenceChange, { signal })
    this.updateTheme()
    this.editorNode.spellcheck = this.spellcheckValue
    this.sourceNode.spellcheck = this.spellcheckValue
    this.engine = new EditorEngine(this.editorNode, () => {
      this.pendingValue = this.getMarkdown()
      this.updateWordCount()
      this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    }, () => this.updateControls(), (feature) =>
      this.disabledFeatures.has(feature) || (feature === 'underline' && !this.underlineEnabled))
    this.engine.setMarkdown(this.pendingValue)
    if (this.sourceView) {
      this.sourceNode.value = this.pendingValue
      this.sourceInitial = this.engine.getMarkdown()
    }
    this.updateWordCount()
    this.linkDialog.connect(signal)
    this.codeLanguageSelect.addEventListener('change', () => {
      if (this.engine?.codeLanguage() !== null) this.engine?.setCodeLanguage(this.codeLanguageSelect.value)
    }, { signal })
    this.imageDialog.connect(signal)
    this.settingsDialog.connect(signal)
    this.aboutDialog.connect(signal)
    this.helpDialog.connect(signal)
    this.documentInfoDialog.connect(signal)
    this.findDialog.connect(signal)
    this.toolbar.addEventListener('pointerdown', (event) => {
      if ((event.target as Element).closest('button')) event.preventDefault()
    }, { signal })
    const menus = [...this.toolbar.querySelectorAll<HTMLElement>('.menu-wrap')].map((wrap) => {
      const button = wrap.querySelector<HTMLButtonElement>('.menu-trigger')!
      const menu = wrap.querySelector<HTMLElement>('.menu')!
      return { wrap, button, menu }
    })
    const setMenu = (entry: typeof menus[number], open: boolean, focus?: 'first' | 'last' | 'trigger') => {
      if (open) {
        this.closeContextMenu()
        for (const other of menus) if (other !== entry) setMenu(other, false)
        this.updateControls()
      }
      if (!open && entry.wrap.contains(this.tableGrid?.element ?? null)) { this.closeTableGrid(); this.closeAlignMenu() }
      entry.menu.hidden = !open
      if (open) positionMenu(entry.wrap, entry.menu)
      entry.button.setAttribute('aria-expanded', String(open))
      const items = [...entry.menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      if (focus === 'trigger') entry.button.focus()
      else if (focus) (focus === 'first' ? items[0] : items.at(-1))?.focus()
    }
    const tableEntry = menus.find((entry) => entry.wrap.querySelector('.table-grid-panel'))!
    const codeEntry = menus.find((entry) => entry.menu === this.codeLanguageBar)!
    codeEntry.menu.addEventListener('focusout', (event) => {
      // Native suggestion popups may temporarily take focus without a related target.
      if (!event.relatedTarget || (event.relatedTarget instanceof Node && codeEntry.wrap.contains(event.relatedTarget))) return
      setTimeout(() => {
        if (this.isConnected && !codeEntry.wrap.contains(this.shadowRoot!.activeElement)) setMenu(codeEntry, false)
      }, 0)
    }, { signal })
    this.ownerDocument.addEventListener('pointerdown', (event) => {
      if (!codeEntry.menu.hidden && !event.composedPath().includes(codeEntry.wrap)) setMenu(codeEntry, false)
    }, { signal })
    this.tableGrid = new TableGrid(tableEntry.wrap.querySelector('.table-grid-panel')!, {
      localization: this.localization,
      onPick: (rows, columns) => {
        this.engine?.insertSizedTable(rows, columns)
        setMenu(tableEntry, false, 'trigger')
        this.updateControls()
      },
      onCancel: () => {
        this.closeTableGrid()
        tableEntry.menu.querySelector<HTMLButtonElement>('[data-table-size]')!.focus()
      },
      onResize: () => {
        positionFlyout(tableEntry.wrap, tableEntry.menu, tableEntry.menu.querySelector('[data-table-size]')!, this.tableGrid!.element)
      },
    }, signal)
    const tableItem = tableEntry.menu.querySelector<HTMLButtonElement>('[data-table-size]')!
    tableItem.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse' && !tableItem.disabled) this.openTableGrid()
    }, { signal })
    const alignItem = tableEntry.menu.querySelector<HTMLButtonElement>('[data-align-menu]')!
    const alignPanel = tableEntry.wrap.querySelector<HTMLElement>('.align-panel')!
    alignItem.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse' && !alignItem.disabled) { this.closeTableGrid(); this.openAlignMenu() }
    }, { signal })
    tableItem.addEventListener('pointerenter', () => this.closeAlignMenu(), { signal })
    tableEntry.menu.addEventListener('focusin', (event) => {
      if (event.target !== tableItem) this.closeTableGrid()
      if (event.target !== alignItem) this.closeAlignMenu()
    }, { signal })
    tableEntry.menu.addEventListener('pointerover', (event) => {
      const target = (event.target as Element).closest('[role="menuitem"]')
      if (!target || (event as PointerEvent).pointerType !== 'mouse') return
      if (target !== tableItem) this.closeTableGrid()
      if (target !== alignItem) this.closeAlignMenu()
    }, { signal })
    alignPanel.addEventListener('keydown', (event) => {
      const rtl = getComputedStyle(alignPanel).direction === 'rtl'
      const list = [...alignPanel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const index = list.indexOf(this.shadowRoot!.activeElement as HTMLButtonElement)
      const move = (to: number) => { event.preventDefault(); event.stopPropagation(); list[(to + list.length) % list.length]?.focus() }
      if (event.key === 'ArrowDown') move(index + 1)
      else if (event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1)
      else if (event.key === 'Home') move(0)
      else if (event.key === 'End') move(-1)
      else if (event.key === 'Escape' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) {
        event.preventDefault()
        event.stopPropagation()
        this.closeAlignMenu()
        alignItem.focus()
      } else if (event.key === 'Tab') setMenu(tableEntry, false, 'trigger')
    }, { signal })
    this.tableGrid.element.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') setMenu(tableEntry, false, 'trigger')
    }, { signal })
    const repositionMenus = () => {
      for (const entry of menus) if (!entry.menu.hidden) positionMenu(entry.wrap, entry.menu)
      if (this.tableGrid?.open) positionFlyout(tableEntry.wrap, tableEntry.menu, tableEntry.menu.querySelector('[data-table-size]')!, this.tableGrid.element)
      if (!alignPanel.hidden) positionFlyout(tableEntry.wrap, tableEntry.menu, alignItem, alignPanel)
    }
    const observer = new ResizeObserver(repositionMenus)
    observer.observe(this.shadowRoot!.querySelector('.shell')!)
    observer.observe(this.toolbar)
    let ancestor: Element | null = this
    while (ancestor) {
      observer.observe(ancestor)
      ancestor.addEventListener('scroll', repositionMenus, { signal })
      const root: Node = ancestor.getRootNode()
      ancestor = ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }
    signal.addEventListener('abort', () => observer.disconnect(), { once: true })
    window.addEventListener('resize', repositionMenus, { signal })
    window.addEventListener('scroll', repositionMenus, { signal, capture: true })
    for (const entry of menus) {
      entry.button.addEventListener('click', (event) => {
        const opening = Boolean(entry.menu.hidden)
        setMenu(entry, opening, opening ? 'first' : event.detail === 0 ? 'trigger' : undefined)
      }, { signal })
      entry.button.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setMenu(entry, true, event.key === 'ArrowDown' ? 'first' : 'last')
        }
      }, { signal })
      entry.menu.addEventListener('keydown', (event) => {
        if (entry === codeEntry && event.key === 'Tab') return
        if (entry === codeEntry && event.target === this.codeLanguageSelect && event.key !== 'Escape') return
        const rtl = getComputedStyle(entry.menu).direction === 'rtl'
        if ((event.target as Element).closest('[data-align-menu]') && event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') && !(event.target as HTMLButtonElement).disabled) {
          event.preventDefault()
          this.openAlignMenu()
          alignPanel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
          return
        }
        if ((event.target as Element).closest('[data-table-size]') && event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') && !(event.target as HTMLButtonElement).disabled) {
          event.preventDefault()
          this.openTableGrid()
          this.tableGrid!.focus()
          return
        }
        const list = [...entry.menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const index = list.indexOf(this.shadowRoot!.activeElement as HTMLButtonElement)
        const move = (to: number) => { event.preventDefault(); list[(to + list.length) % list.length]?.focus() }
        if (event.key === 'ArrowDown') move(index + 1)
        else if (event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1)
        else if (event.key === 'Home') move(0)
        else if (event.key === 'End') move(-1)
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMenu(entry, false, 'trigger') }
        else if (event.key === 'Tab') setMenu(entry, false, 'trigger')
      }, { signal })
    }
    const openContextMenu = (event: MouseEvent | KeyboardEvent): boolean => {
      if (!this.engine) return false
      if (event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)) {
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>('a,td,th,li') : null
        if (!target || !this.editorNode.contains(target)) return false
        if (target.matches('li') && (target.parentElement?.parentElement !== this.editorNode ||
            target.querySelector('ul,ol,input,p,pre,blockquote,table,h1,h2,h3,h4,h5,h6'))) return false
        this.engine.selectContextAt(target, event.clientX, event.clientY)
      }
      const context = this.engine.contextSelection()
      if (!context || (!context.list && !context.table && !context.link)) return false
      for (const entry of menus) if (!entry.menu.hidden) setMenu(entry, false)
      this.contextListAction = context.list
      for (const group of this.contextMenu.querySelectorAll<HTMLElement>('[data-context-group]')) {
        group.hidden = !context[group.dataset.contextGroup as 'list' | 'table' | 'link']
      }
      for (const button of this.contextMenu.querySelectorAll<HTMLButtonElement>('[data-context-action]')) {
        const action = button.dataset.contextAction === 'list' ? context.list : button.dataset.contextAction
        button.disabled = !action || this.actionDisabled(action)
      }
      this.contextMenu.hidden = false
      const editorRect = this.editorNode.getBoundingClientRect()
      const rect = context.rect
      const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)
      const x = pointer ? event.clientX : rect.width || rect.height ? rect.left : editorRect.left
      const y = pointer ? event.clientY : rect.width || rect.height ? rect.bottom : editorRect.top
      this.contextPoint = { x, y }
      this.positionContextMenu(x, y)
      this.contextItems()[0]?.focus({ preventScroll: true })
      return true
    }
    this.editorNode.addEventListener('contextmenu', (event) => {
      if (openContextMenu(event)) event.preventDefault()
    }, { signal })
    this.editorNode.addEventListener('keydown', (event) => {
      if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && openContextMenu(event)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }, { signal })
    this.contextMenu.addEventListener('keydown', (event) => {
      const items = this.contextItems()
      const index = items.indexOf(this.shadowRoot!.activeElement as HTMLButtonElement)
      const move = (to: number) => { event.preventDefault(); if (items.length) items[(to + items.length) % items.length].focus() }
      if (event.key === 'ArrowDown') move(index + 1)
      else if (event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1)
      else if (event.key === 'Home') move(0)
      else if (event.key === 'End') move(-1)
      else if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        this.closeContextMenu(true)
      }
    }, { signal })
    this.contextMenu.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-context-action]')
      if (!button || button.disabled) return
      const action = button.dataset.contextAction === 'list' ? this.contextListAction : button.dataset.contextAction
      this.closeContextMenu(true)
      if (action === 'link') this.linkDialog.open()
      else if (action) this.engine?.action(action as EditorAction)
      this.updateControls()
    }, { signal })
    this.ownerDocument.addEventListener('pointerdown', (event) => {
      if (!this.contextMenu.hidden && !event.composedPath().includes(this.contextMenu)) this.closeContextMenu()
    }, { signal, capture: true })
    this.ownerDocument.addEventListener('scroll', (event) => {
      if (!event.composedPath().includes(this.contextMenu)) this.closeContextMenu()
    }, { signal, capture: true })
    window.addEventListener('resize', () => this.closeContextMenu(), { signal })
    this.shadowRoot!.addEventListener('pointerdown', (event) => {
      for (const entry of menus) {
        if (!entry.menu.hidden && !entry.wrap.contains(event.target as Node)) setMenu(entry, false)
      }
    }, { signal })
    this.toolbar.addEventListener('click', (event) => {
      if ((event.target as Element).closest('.menu-trigger')) return
      const fullscreenButton = (event.target as Element).closest<HTMLButtonElement>('button[data-fullscreen]')
      if (fullscreenButton) {
        if (fullscreenButton.disabled) return
        if (this.viewportPlaceholder) this.leaveViewport()
        else this.enterViewport()
        const restored = this.sourceView
          ? this.sourceHasFocus
          : this.engine?.restoreSelection() ?? false
        if (this.sourceView && restored) this.sourceNode.focus({ preventScroll: true })
        else if (!restored) fullscreenButton.focus({ preventScroll: true })
        return
      }
      const sourceButton = (event.target as Element).closest<HTMLButtonElement>('button[data-source-view]')
      if (sourceButton && !sourceButton.disabled) {
        const entry = menus.find((item) => item.menu.contains(sourceButton))!
        setMenu(entry, false)
        if (this.sourceView && sourceWouldLoseContent(this.sourceNode.value)) {
          this.sourceWarning.showModal()
          this.sourceWarning.querySelector<HTMLButtonElement>('[data-source-cancel]')!.focus()
        } else this.setSourceView(!this.sourceView)
        return
      }
      const downloadButton = (event.target as Element).closest<HTMLButtonElement>('button[data-download]')
      if (downloadButton) {
        const format = downloadButton.dataset.download
        if (format !== 'html' && format !== 'markdown') throw new TypeError('Unknown download format.')
        const entry = menus.find((item) => item.menu.contains(downloadButton))!
        setMenu(entry, false, 'trigger')
        this.download(format)
        return
      }
      const alignButton = (event.target as Element).closest<HTMLButtonElement>('button[data-align-menu]')
      if (alignButton) {
        if (alignButton.disabled) return
        this.closeTableGrid()
        this.openAlignMenu()
        alignPanel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
        return
      }
      const tableSizeButton = (event.target as Element).closest<HTMLButtonElement>('button[data-table-size]')
      if (tableSizeButton) {
        if (tableSizeButton.disabled) return
        const entry = menus.find((item) => item.menu.contains(tableSizeButton))!
        if ((event as PointerEvent).pointerType === 'touch' && !this.tableGrid!.open) {
          this.openTableGrid()
          return
        }
        this.engine?.insertSizedTable(3, 3)
        setMenu(entry, false, 'trigger')
        this.updateControls()
        return
      }
      if ((event.target as Element).closest('button[data-find-open]')) {
        this.findDialog.open()
        return
      }
      const dialogButton = (event.target as Element).closest<HTMLButtonElement>('button[data-dialog-open]')
      if (dialogButton) {
        const entry = menus.find((item) => item.menu.contains(dialogButton))!
        setMenu(entry, false, 'trigger')
        if (dialogButton.dataset.dialogOpen === 'settings') this.settingsDialog.open(this.settings, this.localization.availableLocales)
        else if (dialogButton.dataset.dialogOpen === 'help') this.helpDialog.open()
        else if (dialogButton.dataset.dialogOpen === 'document-info') {
          if (this.sourceView) {
            const preview = this.ownerDocument.createElement('div')
            preview.append(renderMarkdown(this.sourceNode.value))
            this.documentInfoDialog.open(preview)
          } else this.documentInfoDialog.open()
        }
        else this.aboutDialog.open()
        return
      }
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]')
      if (!button || button.disabled) return
      const action = button.dataset.action!
      if (action === 'undo') this.engine?.undo()
      else if (action === 'redo') this.engine?.redo()
      else if (action === 'link') this.linkDialog.open()
      else if (action === 'image') this.imageDialog.open()
      else if (action === 'submit') this.submit()
      else {
        const entry = menus.find((item) => item.wrap.contains(button))
        const keyboard = !!entry && this.shadowRoot!.activeElement === button
        this.engine?.action(action as EditorAction, action === 'code-block' ? this.codeLanguageSelect.value : '')
        if (entry) setMenu(entry, false, keyboard ? 'trigger' : undefined)
      }
      this.updateControls()
    }, { signal })
    this.sourceNode.addEventListener('input', () => {
      this.pendingValue = this.sourceNode.value
      this.updateWordCount()
      this.generation++
      this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    }, { signal })
    this.sourceNode.addEventListener('focus', () => { this.sourceHasFocus = true }, { signal })
    this.editorNode.addEventListener('keydown', (event) => {
      if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      this.engine?.refreshSelection()
      if (this.engine?.canPerform('link')) this.linkDialog.open()
    }, { signal })
    const closeSourceWarning = () => { this.sourceWarning.close(); this.sourceNode.focus() }
    this.sourceWarning.querySelector('[data-source-cancel]')!.addEventListener('click', closeSourceWarning, { signal })
    this.sourceWarning.querySelector('[data-source-confirm]')!.addEventListener('click', () => {
      this.sourceWarning.close()
      this.setSourceView(false)
    }, { signal })
    this.sourceWarning.addEventListener('cancel', (event) => {
      event.preventDefault()
      closeSourceWarning()
    }, { signal })
    this.shadowRoot!.addEventListener('input', (event) => event.stopPropagation(), { signal })
    this.shadowRoot!.addEventListener('keydown', (event) => {
      const keyEvent = event as KeyboardEvent
      if (keyEvent.key === 'Escape' && !keyEvent.defaultPrevented && this.viewportPlaceholder &&
          !this.shadowRoot!.querySelector('dialog[open], .menu:not([hidden]), .table-grid-panel:not([hidden]), .align-panel:not([hidden])')) {
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        this.leaveViewport()
        return
      }
      if ((keyEvent.ctrlKey || keyEvent.metaKey) && keyEvent.key === 'Enter' &&
          !this.linkDialog.element.open && !this.imageDialog.element.open &&
          !this.settingsDialog.element.open && !this.helpDialog.element.open &&
          !this.documentInfoDialog.element.open && !this.findDialog.element.open && !this.aboutDialog.element.open && !this.sourceWarning.open) {
        keyEvent.preventDefault()
        this.submit()
      }
    }, { signal })
    this.shell.addEventListener('toggle', () => {
      if (this.viewportPlaceholder && !this.shell.matches(':popover-open')) this.leaveViewport()
    }, { signal })
    this.updateControls()
  }

  disconnectedCallback(): void {
    if (!this.engine) return
    this.closeContextMenu()
    this.leaveViewport()
    this.pendingValue = this.getMarkdown()
    this.generation++
    this.linkDialog.close()
    this.imageDialog.close()
    this.settingsDialog.close()
    this.helpDialog.close()
    this.documentInfoDialog.close()
    this.findDialog.close()
    if (this.sourceWarning.open) this.sourceWarning.close()
    this.closeTableGrid()
    this.aboutDialog.close()
    for (const menu of this.toolbar.querySelectorAll<HTMLElement>('.menu')) menu.hidden = true
    for (const trigger of this.toolbar.querySelectorAll<HTMLElement>('.menu-trigger')) trigger.setAttribute('aria-expanded', 'false')
    this.listeners?.abort()
    this.listeners = null
    this.sourceHasFocus = false
    this.colorPreference = null
    this.engine.destroy()
    this.engine = null
  }

  private closeContextMenu(restore = false): void {
    if (this.contextMenu.hidden) return
    this.contextMenu.hidden = true
    this.contextListAction = null
    this.contextPoint = null
    if (restore) this.engine?.restoreSelection()
  }

  private contextItems(): HTMLButtonElement[] {
    return [...this.contextMenu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      .filter((button) => !button.closest<HTMLElement>('[data-context-group]')!.hidden)
  }

  private positionContextMenu(x: number, y: number): void {
    const shell = this.shell.getBoundingClientRect()
    let left = Math.max(shell.left, 0)
    let top = Math.max(shell.top, 0)
    let right = Math.min(shell.right, this.ownerDocument.defaultView!.innerWidth)
    let bottom = Math.min(shell.bottom, this.ownerDocument.defaultView!.innerHeight)
    let ancestor: Element | null = this
    while (ancestor) {
      const style = getComputedStyle(ancestor)
      const rect = ancestor.getBoundingClientRect()
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
        left = Math.max(left, rect.left + ancestor.clientLeft)
        right = Math.min(right, rect.left + ancestor.clientLeft + ancestor.clientWidth)
      }
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
        top = Math.max(top, rect.top + ancestor.clientTop)
        bottom = Math.min(bottom, rect.top + ancestor.clientTop + ancestor.clientHeight)
      }
      const root: Node = ancestor.getRootNode()
      ancestor = ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }
    this.contextMenu.style.minWidth = `${Math.min(190, Math.max(0, right - left))}px`
    this.contextMenu.style.maxWidth = `${Math.max(0, right - left)}px`
    this.contextMenu.style.maxHeight = `${Math.max(0, bottom - top)}px`
    const rect = this.contextMenu.getBoundingClientRect()
    const desiredLeft = this.localization.direction === 'rtl' ? x - rect.width : x
    const desiredTop = y + rect.height <= bottom ? y : y - rect.height
    this.contextMenu.style.left = `${Math.max(left, Math.min(desiredLeft, right - rect.width)) - shell.left - this.shell.clientLeft}px`
    this.contextMenu.style.top = `${Math.max(top, Math.min(desiredTop, bottom - rect.height)) - shell.top - this.shell.clientTop}px`
  }

  private enterViewport(): void {
    if (this.viewportPlaceholder) return
    if (typeof this.shell.showPopover !== 'function') {
      this.statusError = { kind: 'fullscreen', error: null }
      this.updateStatus()
      return
    }
    const placeholder = this.ownerDocument.createElement('div')
    placeholder.setAttribute('aria-hidden', 'true')
    placeholder.style.height = `${this.shell.getBoundingClientRect().height}px`
    const view = this.ownerDocument.defaultView
    this.viewportScroll = view ? { x: view.scrollX, y: view.scrollY } : null
    this.viewportAncestorScroll = []
    let ancestor: Element | null = this
    while (ancestor) {
      if (ancestor !== this && ancestor !== this.ownerDocument.body && ancestor !== this.ownerDocument.documentElement) {
        this.viewportAncestorScroll.push({ element: ancestor, x: ancestor.scrollLeft, y: ancestor.scrollTop })
      }
      const root: Node = ancestor.getRootNode()
      ancestor = ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }
    this.shell.before(placeholder)
    this.viewportPlaceholder = placeholder
    this.shell.setAttribute('popover', 'manual')
    try {
      this.shell.showPopover()
      if (this.statusError?.kind === 'fullscreen') this.clearStatus()
      this.updateViewportControl()
    } catch (cause) {
      this.leaveViewport()
      this.statusError = { kind: 'fullscreen', error: cause instanceof Error ? cause : new Error(String(cause)) }
      this.updateStatus()
    }
  }

  private leaveViewport(): void {
    if (!this.viewportPlaceholder) return
    const placeholder = this.viewportPlaceholder
    this.viewportPlaceholder = null
    this.shell.removeAttribute('popover')
    placeholder.remove()
    if (this.isConnected) {
      for (const { element, x, y } of this.viewportAncestorScroll) {
        element.scrollLeft = x
        element.scrollTop = y
      }
      if (this.viewportScroll) this.ownerDocument.defaultView?.scrollTo(this.viewportScroll.x, this.viewportScroll.y)
    }
    this.viewportScroll = null
    this.viewportAncestorScroll = []
    this.updateViewportControl()
  }

  private updateViewportControl(): void {
    const button = this.toolbar.querySelector<HTMLButtonElement>('[data-fullscreen]')!
    const active = !!this.viewportPlaceholder
    const unavailable = !active && typeof this.shell.showPopover !== 'function'
    const label = active ? 'exitFullscreen' : 'enterFullscreen'
    button.dataset.i18nAria = label
    button.dataset.i18nTitle = unavailable ? 'fullscreenUnavailable' : label
    button.disabled = unavailable
    button.setAttribute('aria-pressed', String(active))
    button.innerHTML = icon(active ? 'fullscreen-exit' : 'fullscreen')
    if (unavailable) button.setAttribute('aria-description', this.localization.text('fullscreenUnavailable'))
    else button.removeAttribute('aria-description')
    localizeTree(button, this.localization)
  }

  private upgradeProperty(name: 'value' | 'selectImage' | 'uploadImage' | 'settings' | 'theme' | 'editorSpellcheck' | 'locale' | 'translations' | 'showWordCount' | 'saveStatus'): void {
    if (!Object.prototype.hasOwnProperty.call(this, name)) return
    if (name === 'translations') {
      const value = this.translations
      Reflect.deleteProperty(this, name)
      this.translations = value
    } else if (name === 'locale') {
      const value = this.locale
      Reflect.deleteProperty(this, name)
      this.locale = value
    } else if (name === 'value') {
      const value = this.value
      Reflect.deleteProperty(this, name)
      this.value = value
    } else if (name === 'selectImage') {
      const callback = this.selectImage
      Reflect.deleteProperty(this, name)
      this.selectImage = callback
    } else if (name === 'uploadImage') {
      const callback = this.uploadImage
      Reflect.deleteProperty(this, name)
      this.uploadImage = callback
    } else if (name === 'settings') {
      const value = this.settings
      Reflect.deleteProperty(this, name)
      this.settings = value
    } else if (name === 'theme') {
      const value = this.theme
      Reflect.deleteProperty(this, name)
      this.theme = value
    } else if (name === 'saveStatus') {
      const value = this.saveStatus
      Reflect.deleteProperty(this, name)
      this.saveStatus = value
    } else if (name === 'showWordCount') {
      const value = this.showWordCount
      Reflect.deleteProperty(this, name)
      this.showWordCount = value
    } else {
      const value = this.editorSpellcheck
      Reflect.deleteProperty(this, name)
      this.editorSpellcheck = value
    }
  }

  get value(): string { return this.getMarkdown() }

  get locale(): string { return this.localization.locale }
  set locale(value: string) {
    this.applySettings({ locale: value })
  }

  get translations(): TranslationCatalog { return this.localization.translations }
  set translations(value: TranslationCatalog) {
    this.localization.translations = value
    this.updateLocalization()
  }

  set value(markdown: string) {
    if (typeof markdown !== 'string') throw new TypeError('JigsawMD value must be a string.')
    if (markdown === this.getMarkdown()) return
    this.closeContextMenu()
    this.imageDialog.cancelDroppedUpload()
    this.pendingValue = markdown
    if (this.sourceView) this.sourceNode.value = markdown
    this.generation++
    this.linkDialog.close()
    this.engine?.setMarkdown(markdown)
    if (this.sourceView) this.sourceInitial = this.engine?.getMarkdown() ?? markdown
    this.updateControls()
    this.updateWordCount()
  }

  get showWordCount(): boolean { return this.showWordCountValue }
  set showWordCount(value: boolean) {
    this.settings = { showWordCount: value }
  }

  get saveStatus(): SaveStatus { return this.saveStatusValue }
  set saveStatus(value: SaveStatus) {
    if (value !== null && value !== 'saving' && value !== 'saved' && value !== 'error') {
      throw new TypeError('saveStatus must be saving, saved, error, or null.')
    }
    this.saveStatusValue = value
    this.updateSaveStatus()
  }

  get selectImage(): ImageSelector | null { return this.imageSelector }

  get uploadImage(): ImageUploader | null { return this.imageUploader }
  set uploadImage(callback: ImageUploader | null) {
    if (callback !== null && typeof callback !== 'function') throw new TypeError('uploadImage must be a function or null.')
    if (callback !== this.imageUploader) this.imageDialog.cancelDroppedUpload()
    this.imageUploader = callback
    this.updateControls()
  }

  set selectImage(callback: ImageSelector | null) {
    if (callback !== null && typeof callback !== 'function') throw new TypeError('selectImage must be a function or null.')
    this.imageSelector = callback
    this.updateControls()
  }

  get theme(): Theme { return this.themeValue }
  set theme(value: Theme) {
    this.settings = { theme: value }
  }

  get editorSpellcheck(): boolean { return this.spellcheckValue }
  set editorSpellcheck(value: boolean) {
    this.settings = { spellcheck: value }
  }

  get settings(): EditorSettings {
    return this.currentSettings()
  }

  private currentSettings(): EditorSettings {
    return { theme: this.themeValue, spellcheck: this.spellcheckValue, disabledFeatures: [...this.disabledFeatures], locale: this.localization.locale, enableUnderline: this.underlineEnabled, allowImgTag: this.imgTagAcknowledged, showWordCount: this.showWordCountValue }
  }

  set settings(value: Partial<EditorSettings>) {
    this.applySettings(value)
  }

  private applySettings(value: Partial<EditorSettings>, reflectLocale = true): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('settings must be an object.')
    if (Object.keys(value).some((key) => !['theme', 'spellcheck', 'disabledFeatures', 'locale', 'enableUnderline', 'allowImgTag', 'showWordCount'].includes(key))) {
      throw new TypeError('settings contains an unknown property.')
    }
    if ('theme' in value && value.theme !== 'system' && value.theme !== 'light' && value.theme !== 'dark') {
      throw new TypeError('theme must be system, light, or dark.')
    }
    if ('spellcheck' in value && typeof value.spellcheck !== 'boolean') throw new TypeError('spellcheck must be a boolean.')
    if ('enableUnderline' in value && typeof value.enableUnderline !== 'boolean') throw new TypeError('enableUnderline must be a boolean.')
    if ('allowImgTag' in value && typeof value.allowImgTag !== 'boolean') throw new TypeError('allowImgTag must be a boolean.')
    if ('showWordCount' in value && typeof value.showWordCount !== 'boolean') throw new TypeError('showWordCount must be a boolean.')
    if ('disabledFeatures' in value && (!Array.isArray(value.disabledFeatures) ||
        Array.from(value.disabledFeatures).some((feature) => !features.includes(feature)))) {
      throw new TypeError('disabledFeatures must be an array of supported feature identifiers.')
    }
    const locale = 'locale' in value ? canonicalLocale(value.locale) : this.localization.locale
    const localeChanged = locale !== this.localization.locale
    const disabled = 'disabledFeatures' in value ? new Set(value.disabledFeatures) : this.disabledFeatures
    if (this.sourceView && disabled.size > 0) {
      if (sourceWouldLoseContent(this.sourceNode.value)) {
        throw new TypeError('Switch to the visual editor before disabling features.')
      }
      this.setSourceView(false)
    }
    if (disabled.has('link') && !this.disabledFeatures.has('link')) this.linkDialog.close()
    if (disabled.has('image') && !this.disabledFeatures.has('image')) this.imageDialog.close()
    this.themeValue = value.theme ?? this.themeValue
    this.spellcheckValue = value.spellcheck ?? this.spellcheckValue
    this.underlineEnabled = value.enableUnderline ?? this.underlineEnabled
    this.imgTagAcknowledged = value.allowImgTag ?? this.imgTagAcknowledged
    this.showWordCountValue = value.showWordCount ?? this.showWordCountValue
    const underline = this.toolbar.querySelector<HTMLButtonElement>('[data-action="underline"]')!
    if (!this.underlineEnabled && this.shadowRoot?.activeElement === underline) this.editorNode.focus()
    underline.hidden = !this.underlineEnabled
    this.disabledFeatures = disabled
    this.localization.locale = locale
    this.editorNode.spellcheck = this.spellcheckValue
    this.sourceNode.spellcheck = this.spellcheckValue
    if (this.isConnected) this.updateTheme()
    if (localeChanged) this.updateLocalization()
    else this.settingsDialog.update(this.currentSettings(), this.localization.availableLocales)
    if (reflectLocale && 'locale' in value) this.reflectLocaleAttribute(locale)
    this.updateControls()
    if (!localeChanged) this.updateWordCount()
  }

  private reflectLocaleAttribute(value: string | null): void {
    if (this.getAttribute('locale') === value) return
    this.reflectingLocale = true
    try {
      if (value === null) this.removeAttribute('locale')
      else this.setAttribute('locale', value)
    } finally {
      this.reflectingLocale = false
    }
  }

  private readonly onColorPreferenceChange = (): void => {
    if (this.themeValue === 'system') this.updateTheme()
  }

  private updateTheme(): void {
    const dark = this.themeValue === 'dark' || (this.themeValue === 'system' && !!this.colorPreference?.matches)
    this.setAttribute('data-color-scheme', dark ? 'dark' : 'light')
  }

  getMarkdown(): string { return this.sourceView ? this.sourceNode.value : this.engine?.getMarkdown() ?? this.pendingValue }

  private setSourceView(enabled: boolean): void {
    if (enabled === this.sourceView) return
    this.closeContextMenu()
    if (enabled) {
      this.sourceInitial = this.getMarkdown()
      this.sourceNode.value = this.sourceInitial
      this.linkDialog.close()
      this.imageDialog.close()
    } else if (this.engine && this.sourceNode.value !== this.sourceInitial) {
      this.engine.applySource(this.sourceNode.value)
    }
    this.sourceView = enabled
    this.editorNode.hidden = enabled
    this.sourceNode.hidden = !enabled
    this.pendingValue = this.getMarkdown()
    this.updateControls()
    this.updateWordCount()
    ;(enabled ? this.sourceNode : this.editorNode).focus()
  }

  private findText(search: string, index: number): number {
    if (!search) return 0
    if (!this.sourceView) return this.engine?.findText(search, index) ?? 0
    const matches: number[] = []
    let position = 0
    while ((position = this.sourceNode.value.indexOf(search, position)) !== -1) {
      matches.push(position)
      position += search.length
    }
    if (matches.length) {
      const start = matches[index % matches.length]
      this.sourceNode.setSelectionRange(start, start + search.length)
    }
    return matches.length
  }

  private replaceAllText(search: string, replacement: string): number {
    if (!search) return 0
    if (!this.sourceView) return this.engine?.replaceAllText(search, replacement) ?? 0
    const parts = this.sourceNode.value.split(search)
    if (parts.length === 1) return 0
    this.sourceNode.setRangeText(parts.join(replacement), 0, this.sourceNode.value.length, 'end')
    this.sourceNode.dispatchEvent(new Event('input', { bubbles: true }))
    return parts.length - 1
  }

  private updateControls(): void {
    if (!this.engine) return
    this.updateTaskLabels()
    for (const button of this.toolbar.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
      const action = button.dataset.action!
      if (button.hasAttribute('aria-pressed')) {
        button.setAttribute('aria-pressed', String(this.engine.isActive(action as EditorAction)))
      }
      if (button.hasAttribute('aria-checked')) {
        button.setAttribute('aria-checked', String(this.engine.isActive(action as EditorAction)))
      }
      button.disabled = this.actionDisabled(action)
    }
    if (!this.contextMenu.hidden) {
      const focused = this.shadowRoot!.activeElement
      for (const button of this.contextMenu.querySelectorAll<HTMLButtonElement>('[data-context-action]')) {
        const action = button.dataset.contextAction === 'list' ? this.contextListAction : button.dataset.contextAction
        button.disabled = !action || this.actionDisabled(action)
      }
      if (focused instanceof HTMLButtonElement && focused.disabled && this.contextMenu.contains(focused)) {
        this.contextItems()[0]?.focus({ preventScroll: true })
      }
    }
    const heading = this.toolbar.querySelector<HTMLButtonElement>('[data-menu="heading"]')!
    heading.disabled = this.sourceView || this.engine.inTable() || !headingControls.some(({ action }) => this.engine!.canPerform(action))
    heading.classList.toggle('active', headingControls.some(({ action }) => this.engine!.isActive(action)))
    const alignMenuItem = this.toolbar.querySelector<HTMLButtonElement>('[data-align-menu]')!
    alignMenuItem.disabled = [...this.toolbar.querySelectorAll<HTMLButtonElement>('.align-panel button')].every((item) => item.disabled)
    if (alignMenuItem.disabled) this.closeAlignMenu()
    const table = this.toolbar.querySelector<HTMLButtonElement>('[data-menu="table"]')!
    table.disabled = this.sourceView || (this.disabledFeatures.has('table') && !this.engine.inTable())
    this.toolbar.querySelector<HTMLButtonElement>('[data-table-size]')!.disabled = this.sourceView || this.engine.inTable() || !this.engine.canPerform('table')
    const sourceButton = this.toolbar.querySelector<HTMLButtonElement>('[data-source-view]')!
    sourceButton.disabled = !this.sourceView && this.disabledFeatures.size > 0
    sourceButton.setAttribute('aria-checked', String(this.sourceView))
    const code = this.toolbar.querySelector<HTMLButtonElement>('[data-menu="code-block"]')!
    code.disabled = this.sourceView || this.engine.inTable() || !this.engine.canPerform('code-block')
    code.classList.toggle('active', this.engine.isActive('code-block'))
    for (const trigger of [heading, table, code]) {
      if (trigger.disabled) {
        trigger.setAttribute('aria-expanded', 'false')
        trigger.nextElementSibling?.setAttribute('hidden', '')
      }
    }
    this.imageDialog.updateControls()
    this.updateCodeLanguage()
  }

  private actionDisabled(action: string): boolean {
    const engine = this.engine
    if (!engine) return true
    let disabled = false
    if (action === 'undo') disabled = !engine.canUndo
    else if (action === 'redo') disabled = !engine.canRedo
    else if (action === 'image') disabled = this.imageDialog.pending
    else if (action === 'delete-row') disabled = !engine.canDeleteRow()
    else if (action === 'add-row-before') disabled = !engine.canInsertRowBefore()
    else if (action === 'delete-column') disabled = !engine.canDeleteColumn()
    else if (['add-row', 'add-column', 'add-column-before', 'delete-table', 'align-default', 'align-left', 'align-center', 'align-right'].includes(action)) {
      disabled = !engine.inTable()
    } else if (['h1', 'h2', 'h3', 'h4', 'bullet-list', 'ordered-list', 'quote', 'code-block', 'table'].includes(action)) {
      disabled = engine.inTable()
    }
    if (!['undo', 'redo', 'submit'].includes(action)) {
      disabled ||= !engine.canPerform(action as EditorAction | 'link' | 'image')
    }
    return disabled || (this.sourceView && action !== 'submit')
  }

  private updateCodeLanguage(): void {
    const language = !this.sourceView && this.engine ? this.engine.codeLanguage() : null
    this.codeLanguageSelect.disabled = this.sourceView || this.disabledFeatures.has('code-block')
    if (language !== null) {
      if (![...this.codeLanguageSelect.options].some((option) => option.value === language)) {
        this.codeLanguageSelect.add(new Option(language, language))
      }
      this.codeLanguageSelect.value = language
    }
  }

  private submit(): void {
    this.dispatchEvent(new CustomEvent<SubmitDetail>('submit', {
      bubbles: true, composed: true, detail: { markdown: this.getMarkdown() },
    }))
  }

  private download(format: ExportFormat): void {
    this.clearStatus()
    try {
      const markdown = this.getMarkdown()
      const contents = format === 'html' ? renderHtmlDocument(markdown, this.ownerDocument, {
        title: this.localization.text('documentTitle'),
        taskLabel: this.localization.resolve('taskComplete'),
      }) : markdown
      const mime = format === 'html' ? 'text/html' : 'text/markdown'
      const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }))
      try {
        const link = this.ownerDocument.createElement('a')
        link.href = url
        link.download = format === 'html' ? 'document.html' : 'document.md'
        link.hidden = true
        this.shadowRoot!.append(link)
        try { link.click() } finally { link.remove() }
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (cause) {
      const error = cause instanceof Error ? cause : new LocalizedError('errorDownloadPrepare', { cause })
      this.statusError = { kind: 'export', format, error }
      this.updateStatus()
      this.dispatchEvent(new CustomEvent<ExportErrorDetail>('export-error', {
        bubbles: true, composed: true, detail: { format, error },
      }))
    }
  }

  private clearStatus(): void {
    this.statusError = null
    this.updateStatus()
  }

  private updateStatus(): void {
    if (!this.statusError) {
      this.status.textContent = ''
      this.status.lang = this.localization.locale
      return
    }
    if (this.statusError.kind === 'fullscreen') {
      const { error } = this.statusError
      const key = error ? 'fullscreenFailed' : 'fullscreenUnavailable'
      this.status.lang = this.localization.resolve(key).language
      this.status.textContent = this.localization.text(key) + (error?.message ? ` ${error.message}` : '')
    } else if (this.statusError.kind === 'image') {
      const { error } = this.statusError
      this.status.lang = error instanceof LocalizedError || error instanceof LocalizedTypeError
        ? this.localization.resolve(error.key).language : this.localization.locale
      this.status.textContent = this.localization.error(error)
    } else {
      const { error } = this.statusError
      const key = this.statusError.format === 'html' ? 'errorDownloadHtml' : 'errorDownloadMarkdown'
      this.status.lang = this.localization.resolve(key).language
      this.status.textContent = this.localization.text(key, { detail: this.localization.error(error) })
    }
  }

  private updateTaskLabels(): void {
    const label = this.localization.resolve('taskComplete')
    for (const input of this.editorNode.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      if (input.getAttribute('aria-label') !== label.text) input.setAttribute('aria-label', label.text)
      if (input.lang !== label.language) input.lang = label.language
    }
  }

  private openTableGrid(): void {
    this.tableGrid?.show()
    this.toolbar.querySelector('[data-table-size]')?.setAttribute('aria-expanded', 'true')
  }

  private openAlignMenu(): void {
    const panel = this.toolbar.querySelector<HTMLElement>('.align-panel')!
    const item = this.toolbar.querySelector<HTMLElement>('[data-align-menu]')!
    if (!panel.hidden) return
    panel.hidden = false
    item.setAttribute('aria-expanded', 'true')
    positionFlyout(panel.parentElement!, item.closest<HTMLElement>('.menu')!, item, panel)
  }

  private closeAlignMenu(): void {
    this.toolbar.querySelector('.align-panel')?.setAttribute('hidden', '')
    this.toolbar.querySelector('[data-align-menu]')?.setAttribute('aria-expanded', 'false')
  }

  private closeTableGrid(): void {
    this.tableGrid?.hide()
    this.toolbar.querySelector('[data-table-size]')?.setAttribute('aria-expanded', 'false')
  }

  private updateLocalization(): void {
    for (const element of [this.toolbar, this.contextMenu, this.codeLanguageBar, this.status, this.sourceWarning, this.findDialog.element, this.linkDialog.element, this.imageDialog.element,
      this.settingsDialog.element, this.helpDialog.element, this.documentInfoDialog.element, this.aboutDialog.element]) {
      element.lang = this.localization.locale
      element.dir = this.localization.direction
      localizeTree(element, this.localization)
    }
    this.editorNode.setAttribute('aria-label', this.localization.text('markdownEditor'))
    this.sourceNode.setAttribute('aria-label', this.localization.text('markdownSource'))
    this.updateTaskLabels()
    this.updateViewportControl()
    this.linkDialog.updateLocalization()
    this.imageDialog.updateLocalization()
    this.documentInfoDialog.updateLocalization()
    this.findDialog.updateLocalization()
    this.tableGrid?.updateLocalization()
    this.settingsDialog.update(this.currentSettings(), this.localization.availableLocales)
    this.updateStatus()
    this.updateWordCount()
    this.updateSaveStatus()
    if (this.contextPoint && !this.contextMenu.hidden) this.positionContextMenu(this.contextPoint.x, this.contextPoint.y)
  }

  private updateSaveStatus(): void {
    this.saveStatusNode.hidden = this.saveStatusValue === null
    if (this.saveStatusValue === null) {
      this.saveStatusNode.textContent = ''
      return
    }
    const key = this.saveStatusValue === 'saving' ? 'saveStatusSaving' : this.saveStatusValue === 'saved' ? 'saveStatusSaved' : 'saveStatusError'
    this.saveStatusNode.lang = this.localization.resolve(key).language
    this.saveStatusNode.dir = this.localization.direction
    this.saveStatusNode.textContent = this.localization.text(key)
  }

  private updateWordCount(): void {
    this.wordCount.hidden = !this.showWordCountValue
    if (!this.showWordCountValue) return
    let root = this.editorNode
    if (this.sourceView || !this.engine) {
      root = this.ownerDocument.createElement('div')
      root.append(renderMarkdown(this.getMarkdown()))
    }
    const { words, approximate } = countDocumentWords(root)
    this.wordCount.lang = this.localization.resolve('documentWordCount').language
    this.wordCount.dir = this.localization.direction
    this.wordCount.textContent = this.localization.text('documentWordCount', { count: new Intl.NumberFormat(this.localization.locale).format(words) })
    if (approximate) this.wordCount.textContent += ` ${this.localization.text('wordCountApproximate')}`
  }
}

export interface JigsawMdElement {
  addEventListener(type: 'settings-change', listener: (event: CustomEvent<SettingsChangeDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'link-dialog-open', listener: (event: CustomEvent<LinkDialogOpenDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'link-search', listener: (event: CustomEvent<LinkSearchDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'image-dialog-open', listener: (event: CustomEvent<ImageDialogOpenDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'image-search', listener: (event: CustomEvent<ImageSearchDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'submit', listener: (event: CustomEvent<SubmitDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'image-error', listener: (event: CustomEvent<ImageErrorDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: 'export-error', listener: (event: CustomEvent<ExportErrorDetail>) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (this: HTMLElement, event: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void
}

declare global {
  interface HTMLElementTagNameMap {
    'jigsaw-md': JigsawMdElement
  }
}

if (!customElements.get('jigsaw-md')) customElements.define('jigsaw-md', JigsawMdElement)
