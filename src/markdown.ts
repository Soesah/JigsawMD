import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import rehypeParse from 'rehype-parse'
import rehypeRemark from 'rehype-remark'
import remarkStringify from 'remark-stringify'

export type ImageAlignment = 'left' | 'center' | 'right'
export type ImageLayout = { width?: number; height?: number; align?: ImageAlignment }

const imageAlignments: string[] = ['left', 'center', 'right']

export function parseImageDimension(value: string | null | undefined): number | undefined {
  const trimmed = String(value ?? '').trim()
  if (!/^\d{1,5}$/.test(trimmed)) return undefined
  const number = Number(trimmed)
  return number >= 1 && number <= 10000 ? number : undefined
}

export function imageLayout(element: Element): ImageLayout {
  const align = element.getAttribute('align')?.toLowerCase() ?? ''
  const layout: ImageLayout = {}
  const width = parseImageDimension(element.getAttribute('width'))
  const height = parseImageDimension(element.getAttribute('height'))
  if (width) layout.width = width
  if (height) layout.height = height
  if (imageAlignments.includes(align)) layout.align = align as ImageAlignment
  return layout
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function decodeAttribute(value: string): string {
  return value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')
}

type ParsedImage = { url: string; alt: string; title: string | null; layout: ImageLayout }

// Only a strict, attribute-whitelisted <img> tag is understood; everything else stays discarded raw HTML.
function parseImageTag(value: string): ParsedImage | null {
  const match = /^<img((?:\s+[a-zA-Z]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*\/?>$/i.exec(value.trim())
  if (!match) return null
  const attributes = new Map<string, string>()
  for (const [, name, quoted, single, bare] of match[1].matchAll(/\s+([a-zA-Z]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g)) {
    const key = name.toLowerCase()
    if (!['src', 'alt', 'title', 'width', 'height', 'align'].includes(key) || attributes.has(key)) return null
    attributes.set(key, decodeAttribute(quoted ?? single ?? bare ?? ''))
  }
  const url = attributes.get('src') ?? ''
  if (!safeUrl(url, true)) return null
  const layout: ImageLayout = {}
  for (const key of ['width', 'height'] as const) {
    if (!attributes.has(key)) continue
    const parsed = parseImageDimension(attributes.get(key))
    if (!parsed) return null
    layout[key] = parsed
  }
  if (attributes.has('align')) {
    const align = attributes.get('align')!.toLowerCase()
    if (!imageAlignments.includes(align)) return null
    layout.align = align as ImageAlignment
  }
  return { url, alt: attributes.get('alt') ?? '', title: attributes.get('title') || null, layout }
}

function imageTag(url: string, alt: string, title: string | null, layout: ImageLayout): string {
  const parts = [`src="${escapeAttribute(url)}"`, `alt="${escapeAttribute(alt)}"`]
  if (title) parts.push(`title="${escapeAttribute(title)}"`)
  if (layout.width) parts.push(`width="${layout.width}"`)
  if (layout.height) parts.push(`height="${layout.height}"`)
  if (layout.align) parts.push(`align="${layout.align}"`)
  return `<img ${parts.join(' ')}>`
}

type TreeNode = { type: string; value?: string; children?: TreeNode[]; data?: Record<string, unknown>; [key: string]: unknown }

function imageNode(parsed: ParsedImage): TreeNode {
  return { type: 'image', url: parsed.url, alt: parsed.alt, title: parsed.title, data: { hProperties: { ...parsed.layout }, layout: parsed.layout } }
}

function remarkImageHtml() {
  const walk = (node: TreeNode): void => {
    if (!node.children) return
    node.children = node.children.map((child) => {
      if (child.type !== 'html') { walk(child); return child }
      const parsed = parseImageTag(child.value ?? '')
      if (!parsed) return child
      return node.type === 'root' ? { type: 'paragraph', children: [imageNode(parsed)] } : imageNode(parsed)
    })
  }
  return (tree: TreeNode) => walk(tree)
}

// Underline has no Markdown syntax; it is stored as inline <u>…</u> and paired up here.
function remarkUnderline() {
  const walk = (node: TreeNode): void => {
    if (!node.children) return
    node.children.forEach(walk)
    const result: TreeNode[] = []
    for (const child of node.children) {
      if (child.type === 'html' && /^<\/u>$/i.test((child.value ?? '').trim())) {
        let open = result.length - 1
        while (open >= 0 && !(result[open].type === 'html' && /^<u>$/i.test((result[open].value ?? '').trim()))) open--
        if (open >= 0) {
          const children = result.splice(open + 1)
          result.pop()
          result.push({ type: 'underline', data: { hName: 'u' }, children })
          continue
        }
      }
      result.push(child)
    }
    node.children = result
  }
  return (tree: TreeNode) => walk(tree)
}

const markdownToHtmlProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkImageHtml)
  .use(remarkUnderline)
  .use(remarkRehype)
  .use(rehypeStringify)

const htmlToMarkdown = unified()
  .use(rehypeParse, { fragment: true })
  .use(rehypeRemark, {
    handlers: {
      u(state, node) {
        return [{ type: 'html', value: '<u>' }, ...state.all(node), { type: 'html', value: '</u>' }] as never
      },
      img(_state, node) {
        const properties = node.properties ?? {}
        const url = String(properties.src ?? '')
        const alt = String(properties.alt ?? '')
        const title = properties.title ? String(properties.title) : null
        const probe = { getAttribute: (name: string) => properties[name] === undefined ? null : String(properties[name]) } as Element
        const layout = imageLayout(probe)
        if (layout.width || layout.height || layout.align) return { type: 'html', value: imageTag(url, alt, title, layout) }
        return { type: 'image', url, alt, title }
      },
    },
  })
  .use(remarkGfm)
  .use(remarkStringify, { bullet: '-', fences: true, listItemIndent: 'one' })

type MarkdownNode = {
  type: string
  children?: MarkdownNode[]
  value?: string
  identifier?: string
  url?: string
  title?: string | null
  alt?: string | null
  depth?: number
  ordered?: boolean
  start?: number | null
  checked?: boolean | null
  align?: (string | null)[]
  lang?: string | null
  meta?: string | null
}

const markdownParser = unified().use(remarkParse).use(remarkGfm).use(remarkImageHtml).use(remarkUnderline)

function semanticMarkdown(markdown: string): string {
  const tree = markdownParser.parse(markdown) as MarkdownNode
  const definitions = new Map<string, MarkdownNode>()
  for (const child of tree.children ?? []) {
    if (child.type === 'definition' && child.identifier) definitions.set(child.identifier.toLowerCase(), child)
  }
  const normalize = (node: MarkdownNode): unknown => {
    if (node.type === 'definition') return null
    const ref = node.type === 'linkReference' || node.type === 'imageReference'
      ? definitions.get(node.identifier?.toLowerCase() ?? '') : undefined
    const type = ref ? (node.type === 'linkReference' ? 'link' : 'image') : node.type
    const result: Record<string, unknown> = { type }
    if (node.value !== undefined) result.value = node.value
    if (type === 'heading') result.depth = node.depth
    if (type === 'list') {
      result.ordered = !!node.ordered
      if (node.ordered) result.start = node.start ?? 1
    }
    if (type === 'listItem') result.checked = node.checked ?? null
    if (type === 'table') result.align = node.align
    if (type === 'code') { result.lang = node.lang ?? null; result.meta = node.meta ?? null }
    if (type === 'link' || type === 'image') {
      result.url = ref?.url ?? node.url
      result.title = ref?.title || node.title || null
      if (type === 'image') {
        result.alt = node.alt ?? ''
        result.layout = (node as { data?: { layout?: ImageLayout } }).data?.layout ?? null
      }
    }
    if (node.children) result.children = node.children.map(normalize).filter(Boolean)
    return result
  }
  return JSON.stringify(normalize(tree))
}

export function sourceWouldLoseContent(markdown: string): boolean {
  const root = document.createElement('div')
  root.append(renderMarkdown(markdown))
  return semanticMarkdown(markdown) !== semanticMarkdown(serializeMarkdown(root))
}

const allowed = new Set([
  'p', 'div', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em',
  'del', 'u', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'table', 'thead',
  'tbody', 'tr', 'th', 'td', 'a', 'img', 'hr', 'input',
])
const discard = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template'])
const aliases: Record<string, string> = { b: 'strong', i: 'em', s: 'del', strike: 'del', ins: 'u' }

export function safeUrl(value: string, image = false): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    const url = new URL(trimmed, 'https://jigsaw.invalid/')
    return image
      ? url.protocol === 'https:' || url.protocol === 'http:'
      : ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)
  } catch {
    return false
  }
}

function cleanNode(node: Node, imageAsText: boolean, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (!(node instanceof Element)) return null
  const name = node.localName.toLowerCase()
  if (discard.has(name)) return null
  const tag = aliases[name] ?? name
  const children = doc.createDocumentFragment()
  for (const child of node.childNodes) {
    const clean = cleanNode(child, imageAsText, doc)
    if (clean) children.append(clean)
  }
  if (name === 'span' && node instanceof HTMLElement) {
    let content: Node = children
    const weight = node.style.fontWeight
    const styles = [
      weight === 'bold' || weight === 'bolder' || Number(weight) >= 600 ? 'strong' : '',
      node.style.fontStyle === 'italic' || node.style.fontStyle === 'oblique' ? 'em' : '',
      node.style.textDecorationLine.includes('line-through') || node.style.textDecoration.includes('line-through') ? 'del' : '',
      (node.style.textDecorationLine.includes('underline') || node.style.textDecoration.includes('underline')) && !node.closest('a') && !node.querySelector('a') ? 'u' : '',
    ]
    for (const style of styles) {
      if (!style) continue
      const wrapper = doc.createElement(style)
      wrapper.append(content)
      content = wrapper
    }
    return content
  }
  if (!allowed.has(tag)) return children
  if (tag === 'a' && !safeUrl(node.getAttribute('href') ?? '')) return children
  if (tag === 'img' && imageAsText) return doc.createTextNode(node.getAttribute('alt') ?? '')
  if (tag === 'img' && !safeUrl(node.getAttribute('src') ?? '', true)) return null
  if (tag === 'input' && node.getAttribute('type')?.toLowerCase() !== 'checkbox') return null

  const result = doc.createElement(tag)
  if (tag === 'a') result.setAttribute('href', node.getAttribute('href')!)
  if (tag === 'img') {
    result.setAttribute('src', node.getAttribute('src')!)
    result.setAttribute('alt', node.getAttribute('alt') ?? '')
    const layout = imageLayout(node)
    if (layout.width) result.setAttribute('width', String(layout.width))
    if (layout.height) result.setAttribute('height', String(layout.height))
    if (layout.align) result.setAttribute('align', layout.align)
  }
  if (tag === 'a' || tag === 'img') {
    const title = node.getAttribute('title')
    if (title) result.setAttribute('title', title)
  }
  if (tag === 'ol') {
    const start = node.getAttribute('start')
    if (start && /^\d+$/.test(start)) result.setAttribute('start', start)
  }
  if (tag === 'th' || tag === 'td') {
    const align = node.getAttribute('align')
    if (align && ['left', 'center', 'right'].includes(align)) result.setAttribute('align', align)
  }
  if (tag === 'code') {
    const language = [...node.classList].find((item) => /^language-[\w+-]+$/.test(item))
    if (language) result.className = language
  }
  if (tag === 'input') {
    result.setAttribute('type', 'checkbox')
    result.setAttribute('aria-label', 'Task complete')
    result.setAttribute('contenteditable', 'false')
    if ((node as HTMLInputElement).checked || node.hasAttribute('checked')) result.setAttribute('checked', '')
  }
  result.append(children)
  return result
}

export function cleanHtml(html: string, imageAsText = false, doc: Document = document): DocumentFragment {
  const template = doc.createElement('template')
  template.innerHTML = html
  const result = doc.createDocumentFragment()
  for (const node of template.content.childNodes) {
    const clean = cleanNode(node, imageAsText, doc)
    if (clean) result.append(clean)
  }
  return result
}

export function renderMarkdown(markdown: string): DocumentFragment {
  return cleanHtml(String(markdownToHtmlProcessor.processSync(markdown)))
}

export function markdownToHtml(markdown: string): string {
  const container = document.createElement('div')
  container.append(renderMarkdown(markdown))
  return container.innerHTML
}

export function renderHtmlDocument(markdown: string, ownerDocument: Document, options: {
  title: string
  taskLabel: { text: string; language: string }
}): string {
  const doc = ownerDocument.implementation.createHTMLDocument(options.title)
  const meta = doc.createElement('meta')
  meta.setAttribute('charset', 'utf-8')
  doc.head.prepend(meta)
  doc.body.append(cleanHtml(String(markdownToHtmlProcessor.processSync(markdown)), false, doc))
  for (const checkbox of doc.body.querySelectorAll('input[type="checkbox"]')) {
    checkbox.removeAttribute('contenteditable')
    checkbox.setAttribute('disabled', '')
    checkbox.setAttribute('aria-label', options.taskLabel.text)
    checkbox.setAttribute('lang', options.taskLabel.language)
  }
  if (doc.body.querySelector('img[align]')) {
    const style = doc.createElement('style')
    style.textContent = 'img[align]{display:block}img[align=left]{margin-right:auto}img[align=center]{margin-inline:auto}img[align=right]{margin-left:auto}'
    doc.head.append(style)
  }
  return `<!doctype html>\n${doc.documentElement.outerHTML}\n`
}

const blockTags = 'p,div,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,table,hr'

// Inline content placed directly in the root (for example by a paste) must serialize as one paragraph,
// otherwise the raw <u> html nodes become separate blocks.
function wrapLooseInlineContent(root: HTMLElement): void {
  let run: Node[] = []
  const flush = (before: Node | null) => {
    if (run.some((node) => node.nodeType !== Node.TEXT_NODE || node.textContent?.trim())) {
      const paragraph = document.createElement('p')
      root.insertBefore(paragraph, before)
      paragraph.append(...run)
    }
    run = []
  }
  for (const node of [...root.childNodes]) {
    if (node instanceof Element && node.matches(blockTags)) flush(node)
    else run.push(node)
  }
  flush(null)
}

export function serializeMarkdown(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement
  const originals = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
  clone.querySelectorAll('input[type="checkbox"]').forEach((input, index) => {
    const original = originals[index]
    input.toggleAttribute('checked', original?.checked ?? false)
  })
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    walker.currentNode.textContent = walker.currentNode.textContent?.replaceAll('\u200b', '') ?? ''
  }
  wrapLooseInlineContent(clone)
  return String(htmlToMarkdown.processSync(clone.innerHTML)).replace(/\n$/, '')
}
