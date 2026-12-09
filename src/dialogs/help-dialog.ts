import { closeButton } from './close-button'

export class HelpDialog {
  readonly element = document.createElement('dialog')

  constructor(icon: (name: string) => string, logo: string) {
    const groups = [
      {
        title: 'Menu',
        items: [
          { name: 'brand', label: 'JigsawMD menu', description: 'Open Settings, Markdown help, About, or the download actions.' },
          { name: 'download-html', label: 'Download HTML', description: 'Download the current document as a standalone HTML file.' },
          { name: 'download-markdown', label: 'Download Markdown', description: 'Download the current document as a Markdown file.' },
        ],
      },
      {
        title: 'Text formatting',
        items: [
          { name: 'bold', label: 'Bold', description: 'Toggle bold. Use <code>Ctrl/Cmd+B</code> or type <code>**bold**</code>.' },
          { name: 'italic', label: 'Italic', description: 'Toggle italic. Use <code>Ctrl/Cmd+I</code> or type <code>*italic*</code>.' },
          { name: 'strike', label: 'Strikethrough', description: 'Toggle strikethrough, or type <code>~~strikethrough~~</code>.' },
          { name: 'inline-code', label: 'Inline code', description: 'Toggle inline code, or type <code>&#96;code&#96;</code>.' },
          { name: 'heading', label: 'Heading', description: 'Choose Heading 1–4 to apply or toggle a heading. At the start of a paragraph, type 1–6 <code>#</code> characters and a <code>space</code>.' },
        ],
      },
      {
        title: 'Lists, tables, and images',
        items: [
          { name: 'bullet-list', label: 'Bulleted list', description: 'Toggle a bulleted list. At the start of a paragraph, type <code>-</code>, <code>+</code>, or <code>*</code> and a <code>space</code>.' },
          { name: 'ordered-list', label: 'Numbered list', description: 'Toggle a numbered list. At the start of a paragraph, type a number followed by <code>.</code> and a <code>space</code>.' },
          { name: 'table', label: 'Table', description: 'Insert a table, or use its menu to add or delete rows and columns or delete the table. Row and column actions require a table selection. <code>Tab</code> and <code>Shift+Tab</code> move between cells.' },
          { name: 'image', label: 'Insert image', description: 'Choose or upload an image if configured, or select a specific image when available. Edit its alt text and apply; select an existing image to edit it.' },
        ],
      },
      {
        title: 'Blocks and links',
        items: [
          { name: 'quote', label: 'Blockquote', description: 'Toggle a blockquote. At the start of a paragraph, type <code>&gt;</code> and a <code>space</code>.' },
          { name: 'code-block', label: 'Code block', description: 'Toggle a code block. At the start of a paragraph, type <code>&#96;&#96;&#96;</code> or <code>~~~</code> and a <code>space</code>.' },
          { name: 'link', label: 'Edit link', description: 'Enter a URL and link text, or choose a specific link when available. Apply the link, or remove an existing link.' },
        ],
      },
      {
        title: 'History and saving',
        items: [
          { name: 'undo', label: 'Undo', description: 'Undo an edit with the button or <code>Ctrl/Cmd+Z</code>.' },
          { name: 'redo', label: 'Redo', description: 'Redo an edit with the button, <code>Ctrl/Cmd+Shift+Z</code>, or <code>Ctrl+Y</code>.' },
          { name: 'submit', label: 'Save', description: 'Send the current Markdown to the surrounding application. <code>Ctrl/Cmd+Enter</code> also sends it.' },
        ],
      },
    ]
    const button = (name: string): string => {
      if (name === 'brand') return `<img src="${logo}" alt="" width="28" height="28">`
      if (name === 'submit') return 'Save'
      return icon(name) + (name === 'heading' || name === 'table' ? icon('chevron') : '')
    }
    this.element.id = 'help-dialog'
    this.element.setAttribute('aria-labelledby', 'help-title')
    this.element.innerHTML = `
      <div class="help-content">
        <div class="dialog-header"><h3 id="help-title">Markdown help</h3>${closeButton()}</div>
        <div class="help-body" role="region" aria-label="Markdown guide" tabindex="0">
          <p>Place the caret or select text, then choose a toolbar action. Disabled actions are unavailable in the current context or configuration.</p>
          ${groups.map((group) => `
            <section class="help-section">
              <h4>${group.title}</h4>
              <dl>${group.items.map((item) => `
                <div class="help-entry">
                  <dt><span class="help-button${item.name === 'submit' ? ' help-save' : ''}"
                    data-help-icon="${item.name}" aria-hidden="true">${button(item.name)}</span><span>${item.label}</span></dt>
                  <dd>${item.description}</dd>
                </div>`).join('')}</dl>
            </section>`).join('')}
          <p>In menus, use <code>Arrow keys</code>, <code>Home</code>, <code>End</code>, <code>Enter</code>, and <code>Escape</code>. <code>Escape</code> also closes dialogs.</p>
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
