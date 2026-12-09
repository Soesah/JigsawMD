export function closeButton(): string {
  return `<button type="button" class="dialog-close" data-close aria-label="Close dialog" title="Close dialog">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <path d="M6 6l12 12M18 6L6 18"></path>
    </svg>
  </button>`
}
