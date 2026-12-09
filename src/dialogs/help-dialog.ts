import { closeButton } from './close-button'

export class HelpDialog {
  readonly element = document.createElement('dialog')

  constructor() {
    this.element.id = 'help-dialog'
    this.element.setAttribute('aria-labelledby', 'help-title')
    this.element.innerHTML = `
      <div class="help-content">
        <div class="dialog-header"><strong id="help-title">Toolbar help</strong>${closeButton()}</div>
        <div class="help-body" role="region" aria-label="Toolbar guide" tabindex="0">
          <p>Place the caret or select text, then choose a toolbar action. Disabled actions are unavailable in the current context or configuration.</p>
          <dl>
            <dt>Bold and Italic</dt>
            <dd>Toggle formatting. Use Ctrl/Cmd+B or Ctrl/Cmd+I, or type <code>**bold**</code> or <code>*italic*</code>.</dd>
            <dt>Strikethrough and Inline code</dt>
            <dd>Toggle the selected text, or type <code>~~strikethrough~~</code> or <code>&#96;code&#96;</code>.</dd>
            <dt>Heading</dt>
            <dd>Choose Heading 1–4 to apply or toggle a heading. At the start of a paragraph, type 1–6 <code>#</code> characters and a space for a heading.</dd>
            <dt>Bulleted list and Numbered list</dt>
            <dd>Toggle the list at the caret. At the start of a paragraph, type <code>-</code>, <code>+</code>, or <code>*</code> and a space, or a number followed by <code>.</code> and a space.</dd>
            <dt>Table</dt>
            <dd>Insert a table, or use its menu to add or delete rows and columns or delete the table. Row and column actions require a table selection. Tab and Shift+Tab move between cells.</dd>
            <dt>Insert image</dt>
            <dd>Choose or upload an image if configured, or select a specific image when available. Edit its alt text and apply; select an existing image to edit it.</dd>
            <dt>Blockquote and Code block</dt>
            <dd>Toggle the current block. At the start of a paragraph, type <code>&gt;</code>, <code>&#96;&#96;&#96;</code>, or <code>~~~</code> followed by a space.</dd>
            <dt>Edit link</dt>
            <dd>Enter a URL and link text, or choose a specific link when available. Apply the link, or remove an existing link.</dd>
            <dt>Undo and Redo</dt>
            <dd>Move through edit history. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.</dd>
            <dt>Save</dt>
            <dd>Send the current Markdown to the surrounding application. Ctrl/Cmd+Enter also sends it.</dd>
            <dt>JigsawMD menu</dt>
            <dd>Open Settings, Toolbar help, or About.</dd>
          </dl>
          <p>In menus, use Arrow keys, Home, End, Enter, and Escape. Escape also closes dialogs.</p>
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
