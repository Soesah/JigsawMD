import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('packed package exposes its types to legacy and bundler module resolution', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-package-types-'))
  try {
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', dir], { encoding: 'utf8' }))
    const packageDir = join(dir, 'node_modules', '@soesah', 'jigsaw-md')
    mkdirSync(packageDir, { recursive: true })
    execFileSync('tar', ['-xzf', join(dir, packed.filename), '-C', packageDir, '--strip-components=1'])
    writeFileSync(join(dir, 'consumer.ts'), `
      import '@soesah/jigsaw-md'
      import { JigsawMdElement, markdownToHtml, type EditorSettings } from '@soesah/jigsaw-md'
      const editor: JigsawMdElement = document.createElement('jigsaw-md')
      const settings: EditorSettings = editor.settings
      editor.settings = settings
      const html: string = markdownToHtml(editor.value)
    `)
    for (const moduleResolution of ['node', 'bundler']) {
      execFileSync(process.execPath, [
        resolve('node_modules/typescript/bin/tsc'),
        '--noEmit', '--strict', '--noUncheckedSideEffectImports',
        '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', moduleResolution,
        join(dir, 'consumer.ts'),
      ], { stdio: 'pipe' })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
