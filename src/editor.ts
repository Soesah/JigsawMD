import { cleanHtml, renderMarkdown, safeUrl, serializeMarkdown, type ImageLayout } from './markdown'
import { LocalizedError } from './i18n'
import { actionFeature, type EditorFeature } from './settings'

type Point = { path: number[]; offset: number }
type Bookmark = { anchor: Point; focus: Point }
type Snapshot = { html: string; selection: Bookmark | null }
export type EditorAction =
  | 'bold' | 'italic' | 'underline' | 'strike' | 'inline-code'
  | 'h1' | 'h2' | 'h3' | 'h4' | 'bullet-list' | 'ordered-list' | 'quote' | 'code-block'
  | 'table' | 'add-row' | 'add-row-before' | 'delete-row' | 'add-column' | 'add-column-before' | 'delete-column' | 'delete-table'
  | 'align-left' | 'align-center' | 'align-right' | 'align-default'

const blockSelector = 'p,div,h1,h2,h3,h4,h5,h6,li,pre,blockquote,td,th'
const inlineTags: Partial<Record<EditorAction, string>> = {
  bold: 'strong', italic: 'em', underline: 'u', strike: 'del', 'inline-code': 'code',
}

function selectionFor(root: HTMLElement): Selection | null {
  const tree = root.getRootNode()
  if (tree instanceof ShadowRoot && 'getSelection' in tree) {
    return (tree as ShadowRoot & { getSelection(): Selection | null }).getSelection()
  }
  return root.ownerDocument.getSelection()
}

function point(root: Node, node: Node, offset: number): Point | null {
  const path: number[] = []
  while (node !== root) {
    const parent: Node | null = node.parentNode
    if (!parent) return null
    path.unshift([...parent.childNodes].indexOf(node as ChildNode))
    node = parent
  }
  return { path, offset }
}

function resolve(root: Node, location: Point): [Node, number] {
  let node = root
  for (const index of location.path) {
    if (!node.childNodes[index]) break
    node = node.childNodes[index]
  }
  const length = node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length
  return [node, Math.min(location.offset, length)]
}

function closest(node: Node | null, selector: string, root: HTMLElement): HTMLElement | null {
  const element = node instanceof Element ? node : node?.parentElement
  const found = element?.closest<HTMLElement>(selector) ?? null
  return found && root.contains(found) && found !== root ? found : null
}

function restrictPaste(fragment: DocumentFragment, disabled: (feature: EditorFeature) => boolean): void {
  const marks: [string, EditorFeature][] = [
    ['strong', 'bold'], ['em', 'italic'], ['del', 'strike'], ['u', 'underline'], ['a', 'link'],
  ]
  for (const [selector, feature] of marks) {
    if (disabled(feature)) {
      for (const element of fragment.querySelectorAll(selector)) element.replaceWith(...element.childNodes)
    }
  }
  if (disabled('inline-code')) {
    for (const code of fragment.querySelectorAll('code')) {
      if (!code.closest('pre')) code.replaceWith(...code.childNodes)
    }
  }
  if (disabled('table')) {
    for (const element of [...fragment.querySelectorAll('table,thead,tbody,tr,th,td')].reverse()) {
      if (element.matches('tr')) {
        const row = document.createElement('div')
        row.append(...element.childNodes)
        element.replaceWith(row)
      } else if (element.matches('th,td')) {
        element.replaceWith(...element.childNodes, document.createTextNode(' '))
      } else element.replaceWith(...element.childNodes)
    }
  }
  for (const list of [...fragment.querySelectorAll('ul,ol')].reverse()) {
    if (!disabled(list.localName === 'ul' ? 'bullet-list' : 'ordered-list')) continue
    const container = document.createElement('div')
    for (const child of [...list.childNodes]) {
      if (child instanceof HTMLElement && child.localName === 'li') {
        for (const checkbox of child.querySelectorAll<HTMLInputElement>(':scope > input[type="checkbox"]')) {
          checkbox.replaceWith(document.createTextNode(checkbox.checked ? '[x] ' : '[ ] '))
        }
        const item = document.createElement('div')
        item.append(...child.childNodes)
        container.append(item)
      } else container.append(child)
    }
    list.replaceWith(container)
  }
  const blocks: [string, EditorFeature][] = [
    ['h1,h2,h3,h4,h5,h6', 'heading'], ['blockquote', 'blockquote'], ['pre', 'code-block'],
  ]
  for (const [selector, feature] of blocks) {
    if (!disabled(feature)) continue
    for (const element of fragment.querySelectorAll(selector)) {
      if (element.localName === 'pre') {
        for (const code of element.querySelectorAll('code')) code.replaceWith(...code.childNodes)
      }
      const replacement = document.createElement('div')
      replacement.append(...element.childNodes)
      element.replaceWith(replacement)
    }
  }
}

export class EditorEngine {
  private history: Snapshot[] = []
  private historyIndex = 0
  private lastTyping = 0
  private lastTypingSelection = ''
  private savedRange: Range | null = null
  private composing = false
  private compositionStartIndex: number | null = null
  private beforeSelection = ''
  private listeners = new AbortController()

  constructor(
    readonly root: HTMLElement,
    private readonly changed: () => void,
    private readonly selectionChanged: () => void,
    private readonly disabled: (feature: EditorFeature) => boolean,
  ) {
    const signal = this.listeners.signal
    root.addEventListener('beforeinput', (event) => this.beforeInput(event as InputEvent), { signal })
    root.addEventListener('input', (event) => this.input(event as InputEvent), { signal })
    root.addEventListener('paste', (event) => this.paste(event), { signal })
    root.addEventListener('keydown', (event) => this.keydown(event), { signal })
    root.addEventListener('click', (event) => {
      if (event.target instanceof HTMLImageElement && root.contains(event.target)) {
        const range = document.createRange()
        range.selectNode(event.target)
        this.select(range)
        this.selectionChanged()
      }
    }, { signal })
    root.addEventListener('compositionstart', () => {
      this.composing = true
      this.compositionStartIndex = this.historyIndex
      this.lastTyping = 0
    }, { signal })
    root.addEventListener('compositionend', () => {
      this.composing = false
      this.lastTyping = 0
    }, { signal })
    root.addEventListener('change', (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') {
        event.target.toggleAttribute('checked', event.target.checked)
        this.commit(false)
      }
    }, { signal })
    root.ownerDocument.addEventListener('selectionchange', () => {
      const range = this.currentRange()
      if (range) {
        this.savedRange = range.cloneRange()
        this.selectionChanged()
      }
    }, { signal })
    this.setMarkdown('')
  }

  destroy(): void {
    this.listeners.abort()
    this.savedRange = null
  }

  getMarkdown(): string {
    return serializeMarkdown(this.root)
  }

  setMarkdown(markdown: string): void {
    if (this.history.length && markdown === this.getMarkdown()) return
    this.renderMarkdown(markdown)
    this.history = [this.snapshot()]
    this.historyIndex = 0
    this.lastTyping = 0
    this.selectionChanged()
  }

  applySource(markdown: string): void {
    this.renderMarkdown(markdown)
    this.commit(false, false, false)
    this.selectionChanged()
  }

  private renderMarkdown(markdown: string): void {
    this.root.replaceChildren(renderMarkdown(markdown))
    if (!this.root.textContent?.trim() && !this.root.querySelector('img,table,hr,input')) {
      this.root.replaceChildren(this.emptyParagraph())
    }
    this.savedRange = null
  }

  get canUndo(): boolean { return this.historyIndex > 0 }
  get canRedo(): boolean { return this.historyIndex < this.history.length - 1 }

  undo(): void { this.travel(-1) }
  redo(): void { this.travel(1) }

  private travel(direction: -1 | 1): void {
    const next = this.historyIndex + direction
    if (next < 0 || next >= this.history.length) return
    this.historyIndex = next
    const state = this.history[next]
    this.root.innerHTML = state.html
    this.restoreBookmark(state.selection)
    this.lastTyping = 0
    this.changed()
    this.selectionChanged()
  }

  private bookmark(): Bookmark | null {
    const selection = selectionFor(this.root)
    if (!selection) return null
    const range = this.currentRange()
    if (!range) return null
    const inside = selection.anchorNode && selection.focusNode &&
      this.root.contains(selection.anchorNode) && this.root.contains(selection.focusNode)
    const anchor = inside
      ? point(this.root, selection.anchorNode!, selection.anchorOffset)
      : point(this.root, range.startContainer, range.startOffset)
    const focus = inside
      ? point(this.root, selection.focusNode!, selection.focusOffset)
      : point(this.root, range.endContainer, range.endOffset)
    return anchor && focus ? { anchor, focus } : null
  }

  private restoreBookmark(bookmark: Bookmark | null): void {
    this.root.focus()
    if (!bookmark) {
      const range = document.createRange()
      range.selectNodeContents(this.root)
      range.collapse(false)
      this.select(range)
      return
    }
    const selection = selectionFor(this.root)
    if (!selection) return
    const [anchor, anchorOffset] = resolve(this.root, bookmark.anchor)
    const [focus, focusOffset] = resolve(this.root, bookmark.focus)
    selection.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset)
    this.savedRange = this.currentRange()?.cloneRange() ?? null
  }

  private snapshot(): Snapshot {
    return { html: this.root.innerHTML, selection: this.bookmark() }
  }

  private commit(group: boolean, composition = this.composing, notify = true): void {
    const now = Date.now()
    const current = this.snapshot()
    if (current.html === this.history[this.historyIndex]?.html) return
    this.history = this.history.slice(0, this.historyIndex + 1)
    if (composition && this.compositionStartIndex !== null && this.historyIndex > this.compositionStartIndex) {
      this.history[this.historyIndex] = current
    } else if (group && this.lastTyping && now - this.lastTyping < 900 &&
        this.beforeSelection === this.lastTypingSelection && this.historyIndex > 0) {
      this.history[this.historyIndex] = current
    } else {
      this.history.push(current)
      this.historyIndex++
    }
    this.lastTyping = group ? now : 0
    this.lastTypingSelection = JSON.stringify(current.selection)
    if (notify) this.changed()
    this.selectionChanged()
  }

  private beforeInput(event: InputEvent): void {
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault()
      if (event.inputType === 'historyUndo') this.undo()
      else this.redo()
      return
    }
    const formatActions: Record<string, EditorAction> = {
      formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike',
      insertUnorderedList: 'bullet-list', insertOrderedList: 'ordered-list',
    }
    const formatAction = formatActions[event.inputType]
    if (formatAction && this.disabled(actionFeature(formatAction))) {
      event.preventDefault()
      if (this.canPerform(formatAction)) this.action(formatAction)
      return
    }
    if ((event.inputType === 'insertLink' && this.disabled('link')) ||
        (event.inputType === 'insertImage' && this.disabled('image'))) {
      event.preventDefault()
      return
    }
    if (!this.composing && event.inputType !== 'insertCompositionText') this.compositionStartIndex = null
    this.beforeSelection = JSON.stringify(this.bookmark())
    if (this.history[this.historyIndex]) this.history[this.historyIndex] = this.snapshot()
    if (this.composing || event.isComposing) return
    if (event.inputType === 'insertParagraph' && closest(this.currentRange()?.startContainer ?? null, 'pre', this.root)) {
      event.preventDefault()
      this.insertText('\n')
      return
    }
    if (event.inputType === 'insertParagraph' && closest(this.currentRange()?.startContainer ?? null, 'td,th', this.root)) {
      event.preventDefault()
      this.nextCell(false)
      return
    }
    if (event.inputType === 'insertText' && event.data) {
      if (event.data === ' ' && this.applyShortcut()) event.preventDefault()
      else if (['*', '~', '`'].includes(event.data) && this.applyInlineShortcut(event.data)) event.preventDefault()
    }
  }

  private input(event: InputEvent): void {
    event.stopPropagation()
    const group = event.inputType === 'insertText' && event.data !== ' ' && !this.composing
    const composition = this.composing ||
      (event.inputType === 'insertCompositionText' && this.compositionStartIndex !== null)
    this.commit(group, composition)
    if (composition && !this.composing) this.compositionStartIndex = null
    const range = this.currentRange()
    if (range) this.savedRange = range.cloneRange()
  }

  private keydown(event: KeyboardEvent): void {
    if (event.isComposing) return
    const mod = event.metaKey || event.ctrlKey
    if (mod && !event.altKey) {
      const key = event.key.toLowerCase()
      if (key === 'z' || key === 'y') {
        event.preventDefault()
        if (key === 'y' || event.shiftKey) this.redo()
        else this.undo()
      } else if (['b', 'i', 'u'].includes(key) && !event.shiftKey) {
        event.preventDefault()
        this.action(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline')
      }
    } else if (event.key === 'Tab' && this.nextCell(event.shiftKey)) {
      event.preventDefault()
    }
  }

  private currentRange(): Range | null {
    const selection = selectionFor(this.root)
    if (!selection?.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (this.root.contains(range.commonAncestorContainer)) return range
    const roots: ShadowRoot[] = []
    let tree: Node = this.root
    while (tree.getRootNode() instanceof ShadowRoot) {
      const shadow = tree.getRootNode() as ShadowRoot
      roots.push(shadow)
      tree = shadow.host
    }
    const composed = selection.getComposedRanges?.({ shadowRoots: roots })[0]
    if (!composed || !this.root.contains(composed.startContainer) || !this.root.contains(composed.endContainer)) return null
    const result = document.createRange()
    result.setStart(composed.startContainer, composed.startOffset)
    result.setEnd(composed.endContainer, composed.endOffset)
    return result
  }

  private select(range: Range): void {
    const selection = selectionFor(this.root)
    if (!selection) return
    selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset)
    this.savedRange = range.cloneRange()
  }

  restoreSelection(): boolean {
    const range = this.currentRange() ?? this.savedRange
    if (!range || !this.root.contains(range.startContainer) || !this.root.contains(range.endContainer)) return false
    this.root.focus({ preventScroll: true })
    this.select(range)
    return true
  }

  selectContextAt(target: HTMLElement, x: number, y: number): void {
    const current = this.currentRange()
    if (current && !current.collapsed && target.contains(current.startContainer) && target.contains(current.endContainer) &&
        [...current.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) {
      this.savedRange = current.cloneRange()
      return
    }
    const roots: ShadowRoot[] = []
    let node: Node = this.root
    while (node.getRootNode() instanceof ShadowRoot) {
      const shadow = node.getRootNode() as ShadowRoot
      roots.push(shadow)
      node = shadow.host
    }
    const doc = this.root.ownerDocument
    const position = doc.caretPositionFromPoint?.(x, y, { shadowRoots: roots })
    let range = position ? doc.createRange() : doc.caretRangeFromPoint?.(x, y) ?? null
    if (position && range) {
      range.setStart(position.offsetNode, position.offset)
      range.collapse(true)
    }
    if (!range || !target.contains(range.startContainer)) {
      range = doc.createRange()
      range.selectNodeContents(target)
      range.collapse(true)
    }
    this.select(range)
  }

  contextSelection(): { list: 'bullet-list' | 'ordered-list' | null; table: boolean; link: boolean; rect: DOMRect } | null {
    const range = this.currentRange()
    if (!range) return null
    this.savedRange = range.cloneRange()
    const item = closest(range.startContainer, 'li', this.root)
    const list = item?.parentElement
    const listAction = list?.parentElement === this.root && list.matches('ul,ol') &&
      !item?.querySelector('ul,ol,input,p,pre,blockquote,table,h1,h2,h3,h4,h5,h6')
      ? (list.localName === 'ul' ? 'bullet-list' : 'ordered-list') : null
    return {
      list: listAction,
      table: this.inTable(),
      link: !!this.linkUrl(),
      rect: range.getBoundingClientRect(),
    }
  }

  private restoreRange(preferSaved = false): Range {
    const current = this.currentRange()
    if (current && !preferSaved) this.savedRange = current.cloneRange()
    this.root.focus()
    if (this.savedRange && this.root.contains(this.savedRange.commonAncestorContainer)) {
      this.select(this.savedRange)
      return this.savedRange.cloneRange()
    }
    const range = document.createRange()
    range.selectNodeContents(this.root)
    range.collapse(false)
    this.select(range)
    return range
  }

  private caret(node: Node, atEnd = false): void {
    const range = document.createRange()
    range.selectNodeContents(node)
    range.collapse(!atEnd)
    this.select(range)
  }

  private emptyParagraph(): HTMLParagraphElement {
    const paragraph = document.createElement('p')
    paragraph.append(document.createElement('br'))
    return paragraph
  }

  private transact(change: (range: Range) => void, preferSaved = false): void {
    const range = this.restoreRange(preferSaved)
    this.history[this.historyIndex] = this.snapshot()
    change(range)
    this.commit(false)
  }

  private applyShortcut(): boolean {
    const range = this.currentRange()
    if (!range?.collapsed) return false
    const block = closest(range.startContainer, blockSelector, this.root)
    if (!block || block.matches('pre,td,th,li,blockquote')) return false
    const prefixRange = range.cloneRange()
    prefixRange.selectNodeContents(block)
    prefixRange.setEnd(range.startContainer, range.startOffset)
    const prefix = prefixRange.toString()
    const heading = /^(#{1,6})$/.exec(prefix)
    const list = /^([-+*]|\d+\.)$/.test(prefix)
    if (!heading && !list && prefix !== '>' && prefix !== '```' && prefix !== '~~~') return false
    const feature: EditorFeature = heading ? 'heading' : list ? (/^\d/.test(prefix) ? 'ordered-list' : 'bullet-list')
      : prefix === '>' ? 'blockquote' : 'code-block'
    if (this.disabled(feature)) return false
    this.transact(() => {
      prefixRange.deleteContents()
      if (heading) this.replaceBlock(block, `h${heading[1].length}`)
      else if (list) {
        const ordered = /^\d/.test(prefix)
        this.makeList(block, ordered ? 'ol' : 'ul', ordered ? prefix.slice(0, -1) : undefined)
      }
      else if (prefix === '>') this.replaceBlock(block, 'blockquote')
      else this.replaceBlock(block, 'pre')
    })
    return true
  }

  private applyInlineShortcut(character: string): boolean {
    const range = this.currentRange()
    if (!range?.collapsed || range.startContainer.nodeType !== Node.TEXT_NODE ||
        closest(range.startContainer, 'code,pre', this.root)) return false
    const node = range.startContainer
    const prefix = (node.textContent ?? '').slice(0, range.startOffset) + character
    const rules: { pattern: RegExp; tag: string; delimiter: string; feature: EditorFeature }[] = [
      { pattern: /\*\*([^*\n]+)\*\*$/, tag: 'strong', delimiter: '*', feature: 'bold' },
      { pattern: /\*([^*\n]+)\*$/, tag: 'em', delimiter: '*', feature: 'italic' },
      { pattern: /~~([^~\n]+)~~$/, tag: 'del', delimiter: '~', feature: 'strike' },
      { pattern: /`([^`\n]+)`$/, tag: 'code', delimiter: '`', feature: 'inline-code' },
    ]
    for (const { pattern, tag, delimiter, feature } of rules) {
      const match = pattern.exec(prefix)
      if (!match || match[1] !== match[1].trim() ||
          prefix[match.index - 1] === delimiter || prefix[match.index - 1] === '\\' || this.disabled(feature)) continue
      this.transact((selection) => {
        selection.setStart(node, range.startOffset - (match[0].length - 1))
        selection.setEnd(node, range.startOffset)
        selection.deleteContents()
        const mark = document.createElement(tag)
        mark.textContent = match[1]
        selection.insertNode(mark)
        const boundary = document.createTextNode('\u200b')
        mark.after(boundary)
        selection.setStart(boundary, 1)
        selection.collapse(true)
        this.select(selection)
      })
      return true
    }
    return false
  }

  private replaceBlock(block: HTMLElement, tag: string, language = ''): void {
    const replacement = document.createElement(tag)
    if (tag === 'pre') {
      const code = document.createElement('code')
      if (language) code.classList.add(`language-${language}`)
      code.textContent = block.textContent ?? ''
      if (!code.hasChildNodes()) code.append(document.createElement('br'))
      replacement.append(code)
    } else replacement.append(...block.childNodes)
    if (!replacement.textContent && !replacement.querySelector('br,img,input')) {
      replacement.append(document.createElement('br'))
    }
    block.replaceWith(replacement)
    this.caret(tag === 'pre' ? replacement.firstChild! : replacement)
  }

  private makeList(block: HTMLElement, tag: 'ul' | 'ol', start?: string): void {
    const list = document.createElement(tag)
    if (tag === 'ol' && start && Number(start) !== 1) list.setAttribute('start', start)
    const item = document.createElement('li')
    item.append(...block.childNodes)
    if (!item.textContent && !item.querySelector('br,img,input')) item.append(document.createElement('br'))
    list.append(item)
    block.replaceWith(list)
    this.caret(item)
  }

  private toggleList(block: HTMLElement, tag: 'ul' | 'ol'): void {
    const item = block.closest('li')
    const list = item?.parentElement
    if (item && list && this.root.contains(list) && list.matches('ul,ol')) {
      if (list.localName !== tag) {
        const replacement = document.createElement(tag)
        replacement.append(...list.childNodes)
        list.replaceWith(replacement)
        this.caret(item, true)
      } else {
        const paragraph = this.liftListItem(item, list)
        this.caret(paragraph, true)
      }
    } else if (!block.matches('td,th,pre')) this.makeList(block, tag)
  }

  private liftListItem(item: HTMLElement, list: HTMLElement): HTMLElement {
    const after = list.cloneNode(false) as HTMLElement
    while (item.nextSibling) after.append(item.nextSibling)
    const paragraph = document.createElement('p')
    paragraph.append(...item.childNodes)
    list.after(paragraph)
    if (after.childNodes.length) paragraph.after(after)
    item.remove()
    if (!list.children.length) list.remove()
    return paragraph
  }

  private toggleInline(range: Range, tag: string): void {
    const mark = closest(range.commonAncestorContainer, tag, this.root)
    if (mark && mark.contains(range.startContainer) && mark.contains(range.endContainer)) {
      if (range.collapsed) {
        const container = range.startContainer
        const offset = range.startOffset
        const parent = mark.parentNode!
        const index = [...parent.childNodes].indexOf(mark)
        mark.replaceWith(...mark.childNodes)
        range.setStart(container === mark ? parent : container, container === mark ? index + offset : offset)
        range.collapse(true)
        this.select(range)
        return
      }
      const before = range.cloneRange()
      before.selectNodeContents(mark)
      before.setEnd(range.startContainer, range.startOffset)
      const after = range.cloneRange()
      after.selectNodeContents(mark)
      after.setStart(range.endContainer, range.endOffset)
      const beforeMark = mark.cloneNode(false) as HTMLElement
      const afterMark = mark.cloneNode(false) as HTMLElement
      beforeMark.append(before.cloneContents())
      afterMark.append(after.cloneContents())
      const selected = range.cloneContents()
      const start = document.createTextNode('')
      const end = document.createTextNode('')
      const replacement = document.createDocumentFragment()
      if (beforeMark.textContent) replacement.append(beforeMark)
      replacement.append(start, selected, end)
      if (afterMark.textContent) replacement.append(afterMark)
      mark.replaceWith(replacement)
      const selectedRange = document.createRange()
      selectedRange.setStartAfter(start)
      selectedRange.setEndBefore(end)
      this.select(selectedRange)
      return
    }
    const wrapper = document.createElement(tag)
    if (range.collapsed) wrapper.append(document.createTextNode('\u200b'))
    else wrapper.append(range.extractContents())
    range.insertNode(wrapper)
    this.caret(wrapper, true)
  }

  private textBlocks(range: Range): HTMLElement[] {
    const blocks: HTMLElement[] = []
    const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (!node.textContent || !range.intersectsNode(node)) continue
      const block = closest(node, blockSelector, this.root)
      if (block && !blocks.includes(block)) blocks.push(block)
    }
    return blocks
  }

  private rangeInBlock(range: Range, block: HTMLElement): Range {
    const part = document.createRange()
    part.selectNodeContents(block)
    if (block.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset)
    if (block.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset)
    return part
  }

  private fullyMarked(range: Range, tag: string): boolean {
    if (range.collapsed) return false
    const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT)
    let found = false
    while (walker.nextNode()) {
      const node = walker.currentNode
      const text = node.textContent?.replaceAll('\u200b', '')
      if (!text || !range.intersectsNode(node)) continue
      if (range.startContainer === node && range.startOffset >= node.textContent!.length) continue
      if (range.endContainer === node && range.endOffset === 0) continue
      found = true
      if (!closest(node, tag, this.root)) return false
    }
    return found
  }

  private formatWord(range: Range, tag: string): void {
    if (closest(range.startContainer, 'pre', this.root)) return
    const block = closest(range.startContainer, blockSelector, this.root) ?? this.root
    const nodes: { node: Text; start: number; end: number }[] = []
    let text = ''
    let caret = -1
    const collect = (node: Node): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        const value = node.textContent ?? ''
        if (node === range.startContainer) caret = text.length + range.startOffset
        nodes.push({ node: node as Text, start: text.length, end: text.length + value.length })
        text += value
        return
      }
      if (node instanceof Element && node !== block &&
          (node.matches(`${blockSelector},br,hr,img,input`) || node.getAttribute('contenteditable') === 'false')) {
        text += '\n'
        return
      }
      node.childNodes.forEach((child, index) => {
        if (node === range.startContainer && range.startOffset === index) caret = text.length
        collect(child)
      })
      if (node === range.startContainer && range.startOffset === node.childNodes.length) caret = text.length
    }
    collect(block)
    if (caret < 0) return

    const words: { start: number; end: number }[] = []
    if (typeof Intl.Segmenter === 'function') {
      for (const segment of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) {
        if (segment.isWordLike) words.push({ start: segment.index, end: segment.index + segment.segment.length })
      }
    } else {
      for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)) {
        words.push({ start: match.index, end: match.index + match[0].length })
      }
    }
    const candidates = words.filter(({ start, end }) => start <= caret && caret <= end)
    if (candidates.length !== 1) return
    const { start, end } = candidates[0]
    const first = nodes.find((entry) => entry.start <= start && start < entry.end)
    const last = nodes.find((entry) => entry.start < end && end <= entry.end)
    if (!first || !last) return

    // Markdown code spans contain plain text, so retain surrounding inline elements.
    if (tag === 'code') {
      let caretNode: Text | null = null
      let caretOffset = 0
      for (const entry of nodes.slice().reverse()) {
        const from = Math.max(start, entry.start) - entry.start
        const to = Math.min(end, entry.end) - entry.start
        if (from >= to) continue
        if (to < entry.node.length) entry.node.splitText(to)
        const selected = from ? entry.node.splitText(from) : entry.node
        if (!closest(selected, 'code', this.root)) {
          const wrapper = document.createElement('code')
          selected.before(wrapper)
          wrapper.append(selected)
        }
        if (entry.start + from <= caret && caret <= entry.start + to) {
          caretNode = selected
          caretOffset = caret - entry.start - from
        }
      }
      if (caretNode) {
        range.setStart(caretNode, caretOffset)
        range.collapse(true)
        this.select(range)
      }
      return
    }

    const word = document.createRange()
    word.setStart(first.node, start - first.start)
    word.setEnd(last.node, end - last.start)
    if (word.collapsed) return
    const wrapper = document.createElement(tag)
    wrapper.append(word.extractContents())
    word.insertNode(wrapper)
    const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT)
    let remaining = caret - start
    while (walker.nextNode()) {
      const node = walker.currentNode
      const length = node.textContent?.length ?? 0
      if (remaining <= length) {
        range.setStart(node, remaining)
        range.collapse(true)
        this.select(range)
        return
      }
      remaining -= length
    }
  }

  private formatInline(range: Range, tag: string, removingOnly: boolean): void {
    if (range.collapsed) {
      if (closest(range.startContainer, 'pre', this.root)) return
      if (!closest(range.startContainer, tag, this.root)) {
        if (!removingOnly) this.formatWord(range, tag)
        return
      }
      this.toggleInline(range, tag)
      return
    }
    if (removingOnly || this.fullyMarked(range, tag)) {
      const marks = [...this.root.querySelectorAll<HTMLElement>(tag)]
        .filter((mark) => range.intersectsNode(mark))
      for (const mark of marks.reverse()) this.toggleInline(this.rangeInBlock(range, mark), tag)
      return
    }
    const blocks = this.textBlocks(range)
    if (!blocks.length) {
      this.toggleInline(range, tag)
      return
    }
    const ranges = blocks.map((block) => this.rangeInBlock(range, block))
    for (const part of ranges.reverse()) {
      if (!part.collapsed) this.toggleInline(part, tag)
    }
  }

  action(action: EditorAction, codeLanguage = ''): void {
    if (!this.canPerform(action)) return
    if (action === 'code-block' && codeLanguage && !/^[\w+-]+$/.test(codeLanguage)) throw new LocalizedError('errorCodeLanguage')
    this.transact((range) => {
      const inline = inlineTags[action]
      if (inline) return this.formatInline(range, inline, this.disabled(actionFeature(action)))
      if (action === 'quote' && this.disabled('blockquote')) {
        const quote = closest(range.startContainer, 'blockquote', this.root)
        if (quote) {
          const children = [...quote.childNodes]
          quote.replaceWith(...children)
          if (children.length) this.caret(children[children.length - 1], true)
        }
        return
      }
      let block = closest(range.startContainer, blockSelector, this.root)
      if (!block && /^h[1-4]$/.test(action) && !range.collapsed) block = this.textBlocks(range)[0] ?? null
      if (action === 'table') return this.insertTable(range)
      if (action.includes('row') || action.includes('column') || action.startsWith('align-') || action === 'delete-table') {
        return this.editTable(range, action)
      }
      if (!block) return
      if (block.matches('td,th')) return
      if (action === 'bullet-list' || action === 'ordered-list') {
        this.toggleList(block, action === 'bullet-list' ? 'ul' : 'ol')
      } else if (/^h[1-4]$/.test(action)) {
        if (block.localName === 'li' && block.parentElement?.matches('ul,ol')) {
          block = this.liftListItem(block, block.parentElement)
        }
        this.replaceBlock(block, block.localName === action ? 'p' : action)
      } else if (action === 'quote' || action === 'code-block') {
        if (block.localName === 'li' && block.parentElement?.matches('ul,ol')) {
          block = this.liftListItem(block, block.parentElement)
        }
        const tag = action === 'quote' ? 'blockquote' : 'pre'
        if (tag === 'pre' && block.localName === 'pre' && this.disabled('inline-code')) {
          for (const code of block.querySelectorAll('code')) code.replaceWith(...code.childNodes)
        }
        this.replaceBlock(block, block.localName === tag ? 'p' : tag, action === 'code-block' ? codeLanguage : '')
      }
    })
  }

  canPerform(action: EditorAction | 'link' | 'image'): boolean {
    if (!this.disabled(actionFeature(action))) return true
    if (action === 'link') return !!this.linkUrl()
    if (action === 'image') return !!this.selectedImage()
    if (action === 'delete-row' || action === 'delete-column' || action === 'delete-table') return true
    const tag = inlineTags[action]
    const range = this.savedRange
    if (tag && range && !range.collapsed) {
      const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT)
      let found = false
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (!node.textContent || !range.intersectsNode(node)) continue
        found = true
        if (!closest(node, tag, this.root)) return false
      }
      return found
    }
    return this.isActive(action)
  }

  isActive(action: EditorAction): boolean {
    const range = this.savedRange
    const node = range?.startContainer ?? null
    const tag = inlineTags[action] ?? ({
      h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', 'bullet-list': 'ul', 'ordered-list': 'ol',
      quote: 'blockquote', 'code-block': 'pre',
    } as Partial<Record<EditorAction, string>>)[action]
    if (!tag) return false
    if (closest(node, tag, this.root)) return true
    if (range && inlineTags[action] && this.fullyMarked(range, tag)) return true
    return !!range && !range.collapsed && /^h[1-4]$/.test(action) &&
      this.textBlocks(range)[0]?.localName === tag
  }

  codeLanguage(): string | null {
    const code = closest(this.savedRange?.startContainer ?? null, 'pre', this.root)?.querySelector('code')
    if (!code) return null
    return [...code.classList].find((item) => /^language-[\w+-]+$/.test(item))?.slice('language-'.length) ?? ''
  }

  setCodeLanguage(language: string): void {
    const value = language.trim()
    if (this.disabled('code-block')) throw new LocalizedError('errorCodeDisabled')
    if (value && !/^[\w+-]+$/.test(value)) throw new LocalizedError('errorCodeLanguage')
    const code = closest(this.savedRange?.startContainer ?? null, 'pre', this.root)?.querySelector('code')
    if (!code) return
    for (const name of [...code.classList]) if (name.startsWith('language-')) code.classList.remove(name)
    if (value) code.classList.add(`language-${value}`)
    if (!code.classList.length) code.removeAttribute('class')
    this.commit(false)
  }

  inTable(): boolean {
    return !!closest(this.savedRange?.startContainer ?? null, 'td,th', this.root)
  }

  canDeleteRow(): boolean {
    const cell = closest(this.savedRange?.startContainer ?? null, 'td,th', this.root)
    return !!cell && !!cell.closest('tbody')
  }

  canInsertRowBefore(): boolean {
    return this.canDeleteRow()
  }

  insertSizedTable(rows: number, columns: number): void {
    if (!Number.isInteger(rows) || rows < 2 || rows > 20 || !Number.isInteger(columns) || columns < 1 || columns > 20) {
      throw new RangeError('Table size must be 2–20 rows and 1–20 columns.')
    }
    if (!this.canPerform('table') || this.inTable()) return
    this.transact((range) => this.insertTable(range, rows, columns))
  }

  canDeleteColumn(): boolean {
    const cell = closest(this.savedRange?.startContainer ?? null, 'td,th', this.root)
    return (cell?.closest('tr')?.cells.length ?? 0) > 1
  }

  private textMatches(search: string): Range[] {
    if (!search) return []
    const groups: Text[][] = []
    let group: Text[] = []
    const flush = () => {
      if (group.length) groups.push(group)
      group = []
    }
    const visit = (node: Node) => {
      if (node instanceof Text) {
        group.push(node)
        return
      }
      if (!(node instanceof HTMLElement)) return
      if (node.matches('br,img,hr,input,[contenteditable="false"]')) {
        flush()
        return
      }
      const block = node !== this.root && node.matches(blockSelector)
      if (block) flush()
      node.childNodes.forEach(visit)
      if (block) flush()
    }
    visit(this.root)
    const ranges: Range[] = []
    for (const nodes of groups) {
      const text = nodes.map((node) => node.data).join('')
      let index = 0
      while ((index = text.indexOf(search, index)) >= 0) {
        let offset = 0
        let start: [Text, number] | undefined
        let end: [Text, number] | undefined
        for (const node of nodes) {
          if (!start && index < offset + node.length) start = [node, index - offset]
          if (start && index + search.length <= offset + node.length) {
            end = [node, index + search.length - offset]
            break
          }
          offset += node.length
        }
        if (start && end) {
          const range = document.createRange()
          range.setStart(...start)
          range.setEnd(...end)
          ranges.push(range)
        }
        index += search.length
      }
    }
    return ranges
  }

  findText(search: string, index: number): number {
    const ranges = this.textMatches(search)
    if (ranges.length) this.select(ranges[index % ranges.length])
    return ranges.length
  }

  replaceAllText(search: string, replacement: string): number {
    const ranges = this.textMatches(search)
    if (!ranges.length) return 0
    this.transact(() => {
      for (const range of ranges.reverse()) {
        range.deleteContents()
        range.insertNode(document.createTextNode(replacement))
      }
    })
    return ranges.length
  }

  insertLink(url: string, text?: string): void {
    if (!safeUrl(url)) throw new LocalizedError('errorLinkUrl')
    this.transact((selected) => {
      const blocks = selected.collapsed ? [] : this.textBlocks(selected)
      if (blocks.length > 1) throw new LocalizedError('errorLinkBlock')
      const range = blocks.length === 1 ? this.rangeInBlock(selected, blocks[0]) : selected
      const existing = closest(range.commonAncestorContainer, 'a', this.root)
      if (this.disabled('link') && !existing) throw new LocalizedError('errorLinkDisabled')
      if (existing) {
        existing.setAttribute('href', url.trim())
        if (text !== undefined && text !== existing.textContent) existing.textContent = text
        this.caret(existing, true)
        return
      }
      const link = document.createElement('a')
      link.setAttribute('href', url.trim())
      if (range.collapsed || (text !== undefined && text !== range.toString())) {
        range.deleteContents()
        link.textContent = text || url.trim()
      }
      else {
        const content = range.extractContents()
        for (const nested of content.querySelectorAll('a')) nested.replaceWith(...nested.childNodes)
        link.append(content)
      }
      range.insertNode(link)
      this.caret(link, true)
    })
  }

  // selectionchange is asynchronous, so shortcuts refresh the saved range before consulting it.
  refreshSelection(): void {
    const range = this.currentRange()
    if (range) this.savedRange = range.cloneRange()
  }

  linkUrl(): string {
    return closest(this.savedRange?.commonAncestorContainer ?? null, 'a', this.root)?.getAttribute('href') ?? ''
  }

  linkText(): string {
    const range = this.savedRange
    const existing = closest(range?.commonAncestorContainer ?? null, 'a', this.root)
    return existing?.textContent ?? range?.toString() ?? ''
  }

  removeLink(): void {
    this.transact((range) => {
      const link = closest(range.commonAncestorContainer, 'a', this.root)
      if (!link) return
      const last = link.lastChild
      link.replaceWith(...link.childNodes)
      if (last) this.caret(last, true)
    })
  }

  captureInsertionRange(): Range {
    return this.restoreRange().cloneRange()
  }

  selectedImage(): HTMLImageElement | null {
    const range = this.savedRange
    if (!range) return null
    const node = range.startContainer
    if (node instanceof HTMLImageElement && this.root.contains(node)) return node
    if (range.endContainer === node && range.endOffset === range.startOffset + 1) {
      const selected = node.childNodes[range.startOffset]
      return selected instanceof HTMLImageElement ? selected : null
    }
    return null
  }

  insertImage(url: string, alt: string, range: Range, layout: ImageLayout = {}): void {
    if (!safeUrl(url, true)) throw new LocalizedError('errorImageUrl')
    if (!this.root.contains(range.commonAncestorContainer)) throw new LocalizedError('errorImagePosition')
    if (this.disabled('image')) {
      const selected = range.startContainer === range.endContainer && range.endOffset === range.startOffset + 1
        ? range.startContainer.childNodes[range.startOffset] : null
      if (!(selected instanceof HTMLImageElement) || selected.getAttribute('src') !== url.trim()) {
        throw new LocalizedError('errorImageDisabled')
      }
    }
    this.savedRange = range
    this.transact((selection) => {
      const image = document.createElement('img')
      image.setAttribute('src', url.trim())
      image.setAttribute('alt', alt)
      if (layout.width) image.setAttribute('width', String(layout.width))
      if (layout.height) image.setAttribute('height', String(layout.height))
      if (layout.align) image.setAttribute('align', layout.align)
      selection.deleteContents()
      selection.insertNode(image)
      selection.setStartAfter(image)
      selection.collapse(true)
      this.select(selection)
    }, true)
  }

  private insertText(text: string): void {
    this.transact((range) => {
      range.deleteContents()
      const node = document.createTextNode(text)
      range.insertNode(node)
      this.caret(node, true)
    })
  }

  private paste(event: ClipboardEvent): void {
    if (!event.clipboardData) return
    event.preventDefault()
    const html = event.clipboardData.getData('text/html')
    const text = event.clipboardData.getData('text/plain')
    if (!html && !text) return
    this.transact((range) => {
      const fragment = html ? cleanHtml(html, this.disabled('image')) : document.createDocumentFragment()
      if (!html) {
        const lines = text.split(/\r?\n/)
        lines.forEach((line, index) => {
          if (index) fragment.append(document.createElement('br'))
          fragment.append(document.createTextNode(line))
        })
      }
      restrictPaste(fragment, this.disabled)
      const only = fragment.childNodes.length === 1 ? fragment.firstChild : null
      if (only instanceof HTMLElement && only.matches('p,div')) {
        fragment.replaceChildren(...only.childNodes)
      }
      range.deleteContents()
      const cell = closest(range.startContainer, 'td,th', this.root)
      if (cell) {
        for (const element of [...fragment.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,li,table,tr,td,th,br')].reverse()) {
          if (element.localName === 'br') element.replaceWith(document.createTextNode(' '))
          else element.replaceWith(...element.childNodes, document.createTextNode(' '))
        }
      }
      const block = closest(range.startContainer, 'p,div,h1,h2,h3,h4,h5,h6,blockquote,pre', this.root)
      const hasBlocks = [...fragment.childNodes].some((node) =>
        node instanceof HTMLElement && node.matches('p,div,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,table,hr'))
      if (hasBlocks && block?.parentElement === this.root && block.contains(range.endContainer)) {
        const beforeRange = document.createRange()
        beforeRange.selectNodeContents(block)
        beforeRange.setEnd(range.startContainer, range.startOffset)
        const afterRange = document.createRange()
        afterRange.selectNodeContents(block)
        afterRange.setStart(range.endContainer, range.endOffset)
        const before = block.cloneNode(false) as HTMLElement
        const after = block.cloneNode(false) as HTMLElement
        before.append(beforeRange.cloneContents())
        after.append(afterRange.cloneContents())
        const last = fragment.lastChild
        const nodes: Node[] = []
        if (before.textContent || before.querySelector('img,input')) nodes.push(before)
        nodes.push(...fragment.childNodes)
        if (after.textContent || after.querySelector('img,input')) nodes.push(after)
        block.replaceWith(...nodes)
        if (last) this.caret(last, true)
        return
      }
      const last = fragment.lastChild
      range.insertNode(fragment)
      if (last) {
        range.setStartAfter(last)
        range.collapse(true)
        this.select(range)
      }
    })
  }

  private insertTable(range: Range, rows = 3, columns = 3): void {
    const table = document.createElement('table')
    const head = table.createTHead()
    const body = table.createTBody()
    for (let row = 0; row < rows; row++) {
      const tr = (row ? body : head).insertRow()
      for (let col = 0; col < columns; col++) {
        const cell = document.createElement(row ? 'td' : 'th')
        cell.append(document.createElement('br'))
        tr.append(cell)
      }
    }
    const block = closest(range.startContainer, blockSelector, this.root)
    let top = block
    while (top?.parentElement && top.parentElement !== this.root) top = top.parentElement
    if (top) top.after(table)
    else this.root.append(table)
    table.after(this.emptyParagraph())
    this.caret(table.querySelector('th')!)
  }

  private editTable(range: Range, action: EditorAction): void {
    const cell = closest(range.startContainer, 'td,th', this.root)
    const row = cell?.closest('tr')
    const table = row?.closest('table')
    if (!cell || !row || !table) return
    const index = [...row.cells].indexOf(cell as HTMLTableCellElement)
    if (action === 'delete-table') {
      const paragraph = this.emptyParagraph()
      table.replaceWith(paragraph)
      this.caret(paragraph)
    } else if (action === 'add-row' || action === 'add-row-before') {
      if (action === 'add-row-before' && row.parentElement?.localName === 'thead') return
      const newRow = document.createElement('tr')
      for (let i = 0; i < row.cells.length; i++) {
        const newCell = document.createElement('td')
        const align = table.tHead?.rows[0]?.cells[i]?.getAttribute('align')
        if (align) newCell.setAttribute('align', align)
        newCell.append(document.createElement('br'))
        newRow.append(newCell)
      }
      if (row.parentElement?.localName === 'thead') {
        const body = table.tBodies[0] ?? table.createTBody()
        body.prepend(newRow)
      } else if (action === 'add-row-before') row.before(newRow)
      else row.after(newRow)
      this.caret(newRow.cells[Math.max(0, index)])
    } else if (action === 'delete-row' && row.parentElement?.localName === 'tbody') {
      const next = row.nextElementSibling ?? row.previousElementSibling ?? table.tHead?.rows[0]
      row.remove()
      if (next instanceof HTMLTableRowElement) this.caret(next.cells[Math.min(index, next.cells.length - 1)])
    } else if (action === 'add-column' || action === 'add-column-before' || action === 'delete-column') {
      for (const tableRow of table.rows) {
        if (action === 'add-column' || action === 'add-column-before') {
          const newCell = document.createElement(tableRow.parentElement?.localName === 'thead' ? 'th' : 'td')
          newCell.append(document.createElement('br'))
          if (action === 'add-column-before') tableRow.cells[index]?.before(newCell)
          else tableRow.cells[index]?.after(newCell)
        } else if (tableRow.cells.length > 1) tableRow.cells[index]?.remove()
      }
      this.caret(row.cells[Math.min(index, row.cells.length - 1)])
    } else if (action.startsWith('align-')) {
      const alignment = action.slice('align-'.length)
      for (const tableRow of table.rows) {
        const target = tableRow.cells[index]
        if (alignment === 'default') target?.removeAttribute('align')
        else target?.setAttribute('align', alignment)
      }
      this.caret(cell)
    }
  }

  private nextCell(backwards: boolean): boolean {
    const cell = closest(this.currentRange()?.startContainer ?? null, 'td,th', this.root)
    const table = cell?.closest('table')
    if (!cell || !table) return false
    const cells = [...table.querySelectorAll<HTMLElement>('th,td')]
    const next = cells[cells.indexOf(cell) + (backwards ? -1 : 1)]
    if (next) this.caret(next)
    return !!next
  }
}
