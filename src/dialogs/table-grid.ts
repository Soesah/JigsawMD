import { MessageSlot, type Localization } from '../i18n'

const maxRows = 12
const maxColumns = 12
const minRows = 2
const minColumns = 1
const minVisible = 6

export interface TableGridOptions {
  localization: Localization
  onPick(rows: number, columns: number): void
  onCancel(): void
  onResize(): void
}

export class TableGrid {
  private readonly grid: HTMLElement
  private readonly label: HTMLElement
  private readonly message: MessageSlot
  private rows = 3
  private columns = 3
  private visibleRows = minVisible
  private visibleColumns = minVisible
  private dragging = false

  constructor(readonly element: HTMLElement, private readonly options: TableGridOptions, signal: AbortSignal) {
    this.grid = element.querySelector('.table-grid')!
    this.label = element.querySelector('.table-grid-label')!
    this.message = new MessageSlot(this.label, options.localization)
    this.grid.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      this.dragging = true
      this.grid.setPointerCapture(event.pointerId)
      this.pointTo(event, true)
    }, { signal })
    this.grid.addEventListener('pointermove', (event) => {
      if (this.dragging) this.pointTo(event, true)
      else if (event.pointerType === 'mouse') this.pointTo(event, false)
    }, { signal })
    this.grid.addEventListener('pointerup', (event) => {
      if (!this.dragging) return
      this.dragging = false
      this.pointTo(event, true)
      this.options.onPick(this.rows, this.columns)
    }, { signal })
    this.grid.addEventListener('pointercancel', () => { this.dragging = false }, { signal })
    this.grid.addEventListener('keydown', (event) => this.keydown(event), { signal })
  }

  get open(): boolean { return !this.element.hidden }

  show(): void {
    if (this.open) return
    this.reset()
    this.element.hidden = false
    this.render(true)
    this.options.onResize()
  }

  hide(): void {
    this.reset()
    this.element.hidden = true
  }

  private reset(): void {
    this.dragging = false
    this.rows = 3
    this.columns = 3
    this.visibleRows = minVisible
    this.visibleColumns = minVisible
    this.grid.replaceChildren()
  }

  focus(): void { this.grid.focus() }

  updateLocalization(): void { this.message.refresh() }

  private keydown(event: KeyboardEvent): void {
    const rtl = getComputedStyle(this.grid).direction === 'rtl'
    let rows = this.rows
    let columns = this.columns
    if (event.key === 'ArrowDown') rows++
    else if (event.key === 'ArrowUp') rows--
    else if (event.key === 'ArrowRight') columns += rtl ? -1 : 1
    else if (event.key === 'ArrowLeft') columns += rtl ? 1 : -1
    else if (event.key === 'Home') columns = minColumns
    else if (event.key === 'End') columns = maxColumns
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      this.options.onPick(this.rows, this.columns)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.options.onCancel()
      return
    } else return
    event.preventDefault()
    event.stopPropagation()
    this.select(rows, columns, true)
  }

  private pointTo(event: PointerEvent, grow: boolean): void {
    const cell = this.grid.firstElementChild as HTMLElement | null
    if (!cell) return
    const bounds = this.grid.getBoundingClientRect()
    const rtl = getComputedStyle(this.grid).direction === 'rtl'
    const x = rtl ? bounds.right - event.clientX : event.clientX - bounds.left
    const y = event.clientY - bounds.top
    if (!cell.offsetWidth || !cell.offsetHeight) return
    const row = Math.floor(y / cell.offsetHeight) + 1
    const column = Math.floor(x / cell.offsetWidth) + 1
    const atEdge = row >= this.visibleRows || column >= this.visibleColumns
    this.select(row, column, grow || atEdge)
  }

  private select(rows: number, columns: number, grow: boolean): void {
    const limitRows = grow ? maxRows : this.visibleRows
    const limitColumns = grow ? maxColumns : this.visibleColumns
    this.rows = Math.min(limitRows, Math.max(minRows, rows))
    this.columns = Math.min(limitColumns, Math.max(minColumns, columns))
    this.render(grow)
  }

  private render(grow: boolean): void {
    const visibleRows = Math.min(maxRows, Math.max(minVisible, this.rows + 1))
    const visibleColumns = Math.min(maxColumns, Math.max(minVisible, this.columns + 1))
    const resized = visibleRows !== this.visibleRows || visibleColumns !== this.visibleColumns || !this.grid.childElementCount
    this.visibleRows = visibleRows
    this.visibleColumns = visibleColumns
    if (resized) {
      this.grid.style.setProperty('--grid-columns', String(visibleColumns))
      const cells: HTMLElement[] = []
      for (let count = 0; count < visibleRows * visibleColumns; count++) {
        const cell = document.createElement('span')
        cells.push(cell)
      }
      this.grid.replaceChildren(...cells)
    }
    const cells = this.grid.children
    for (let row = 0; row < visibleRows; row++) {
      for (let column = 0; column < visibleColumns; column++) {
        cells[row * visibleColumns + column].classList.toggle('selected', row < this.rows && column < this.columns)
      }
    }
    this.message.set('tableGridSize', { rows: this.rows, columns: this.columns })
    if (resized) this.options.onResize()
  }
}
