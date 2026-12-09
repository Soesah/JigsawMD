import logo from '../front-crafter.svg?inline'
import packageJson from '../../package.json?raw'
import { closeButton } from './close-button'

const { version }: { version: string } = JSON.parse(packageJson)

export class AboutDialog {
  readonly element = document.createElement('dialog')

  constructor() {
    this.element.id = 'about-dialog'
    this.element.setAttribute('aria-labelledby', 'about-title')
    this.element.innerHTML = `
      <div class="about-content">
        <div class="dialog-header">
          <img src="${logo}" alt="Front Crafter" width="56" height="56">${closeButton()}
        </div>
        <strong id="about-title">About JigsawMD</strong>
        <p>Created by Front Crafter · Carl Giesberts</p>
        <p>Version <span class="version"></span></p>
        <a href="https://github.com/Soesah/JigsawMD" target="_blank" rel="noopener noreferrer">JigsawMD on GitHub</a>
      </div>`
    this.element.querySelector('.version')!.textContent = version
  }

  connect(signal: AbortSignal): void {
    this.element.querySelector('[data-close]')!.addEventListener('click', () => this.close(), { signal })
    this.element.addEventListener('cancel', (event) => {
      event.preventDefault()
      this.close()
    }, { signal })
  }

  open(): void {
    this.element.showModal()
    this.element.querySelector<HTMLButtonElement>('[data-close]')!.focus()
  }

  close(): void {
    if (this.element.open) this.element.close()
  }
}
