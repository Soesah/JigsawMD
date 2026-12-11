import { expect, test } from '@playwright/test'

test('exports sanitized HTML fragments using the editor conversion', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const modulePath = '/src/index.ts'
    const { markdownToHtml } = await import(modulePath) as typeof import('../src/index')
    const markdown = [
      '# Heading', '',
      'First **bold** line\nsecond line', '',
      '- [x] Done', '',
      '| Left | Right |', '| --- | ---: |', '| one | two |', '',
      '[unsafe](javascript:alert(1)) [safe](https://example.test)', '',
      '<script>alert(1)</script>', '',
      '![bad](javascript:alert(1))',
    ].join('\n')
    const editor = document.querySelector('jigsaw-md')!
    editor.value = markdown
    const html = markdownToHtml(markdown)
    const container = document.createElement('div')
    container.innerHTML = html
    const editorContent = editor.shadowRoot!.querySelector('[contenteditable="true"]')!.cloneNode(true) as Element
    editorContent.querySelectorAll('input[type="checkbox"]').forEach((input) => input.removeAttribute('lang'))
    return {
      html,
      editorHtml: editorContent.innerHTML,
      heading: container.querySelector('h1')?.textContent,
      bold: container.querySelector('strong')?.textContent,
      paragraphs: [...container.querySelectorAll('p')].map((p) => p.textContent),
      task: container.querySelector('input[type="checkbox"]')?.hasAttribute('checked'),
      table: container.querySelector('td')?.textContent,
      links: [...container.querySelectorAll('a')].map((a) => a.getAttribute('href')),
      images: container.querySelectorAll('img').length,
      scripts: container.querySelectorAll('script').length,
      empty: markdownToHtml(''),
    }
  })
  expect(result.html).toBe(result.editorHtml)
  expect(result.heading).toBe('Heading')
  expect(result.bold).toBe('bold')
  expect(result.paragraphs[0]).toBe('First bold line\nsecond line')
  expect(result.task).toBe(true)
  expect(result.table).toBe('one')
  expect(result.links).toEqual(['https://example.test'])
  expect(result.images).toBe(0)
  expect(result.scripts).toBe(0)
  expect(result.empty).toBe('')
})
