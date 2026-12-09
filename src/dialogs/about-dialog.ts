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
          <h3 id="about-title" data-i18n="aboutTitle"></h3>${closeButton()}
        </div>
        <img src="${logo}" data-i18n-alt="frontCrafter" width="56" height="56">
        <p data-i18n="createdBy"></p>
        <p><span data-i18n="version"></span> <span class="version"></span></p>
        <a href="https://github.com/Soesah/JigsawMD" target="_blank" rel="noopener noreferrer" data-i18n="githubLink"></a>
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
