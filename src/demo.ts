import './index'

const editor = document.querySelector('jigsaw-md')!
const output = document.querySelector('#output')!

editor.value = '# Welcome to JigsawMD\n\nWrite **notes**, docs, or a blog post.'
editor.selectImage = () => window.prompt('Enter the URL of an uploaded image:')
output.textContent = editor.getMarkdown()
editor.addEventListener('input', () => { output.textContent = editor.getMarkdown() })
editor.addEventListener('submit', (event) => {
  output.textContent = event.detail.markdown
})
