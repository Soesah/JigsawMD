import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import rehypeParse from 'rehype-parse'
import rehypeRemark from 'rehype-remark'
import remarkStringify from 'remark-stringify'

const markdownToHtml = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeStringify)

const htmlToMarkdown = unified()
  .use(rehypeParse, { fragment: true })
  .use(rehypeRemark)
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

const markdownParser = unified().use(remarkParse).use(remarkGfm)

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
      if (type === 'image') result.alt = node.alt ?? ''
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
  'del', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'table', 'thead',
  'tbody', 'tr', 'th', 'td', 'a', 'img', 'hr', 'input',
])
const discard = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template'])
const aliases: Record<string, string> = { b: 'strong', i: 'em', s: 'del', strike: 'del' }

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
  return cleanHtml(String(markdownToHtml.processSync(markdown)))
}

export function renderHtmlDocument(markdown: string, ownerDocument: Document, options: {
  title: string
  taskLabel: { text: string; language: string }
}): string {
  const doc = ownerDocument.implementation.createHTMLDocument(options.title)
  const meta = doc.createElement('meta')
  meta.setAttribute('charset', 'utf-8')
  doc.head.prepend(meta)
  doc.body.append(cleanHtml(String(markdownToHtml.processSync(markdown)), false, doc))
  for (const checkbox of doc.body.querySelectorAll('input[type="checkbox"]')) {
    checkbox.removeAttribute('contenteditable')
    checkbox.setAttribute('disabled', '')
    checkbox.setAttribute('aria-label', options.taskLabel.text)
    checkbox.setAttribute('lang', options.taskLabel.language)
  }
  return `<!doctype html>\n${doc.documentElement.outerHTML}\n`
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
  return String(htmlToMarkdown.processSync(clone.innerHTML)).replace(/\n$/, '')
}
