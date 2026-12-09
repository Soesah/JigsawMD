import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { existingVersion, fetchJson, releaseVersion, shouldSkipPush, verifyExistingIntegrity, verifyPackage } from './release.mjs'

test('release versions use explicit stable and prerelease distribution tags', () => {
  assert.deepEqual(releaseVersion('1.2.3'), { tag: 'v1.2.3', prerelease: false, distTag: 'latest' })
  assert.deepEqual(releaseVersion('1.2.3-rc.1'), { tag: 'v1.2.3-rc.1', prerelease: true, distTag: 'next' })
  for (const invalid of ['v1.2.3', '1.02.3', '1.0.0-01', '1.0.0+build', '1.0', '1.0.0\n']) {
    assert.throws(() => releaseVersion(invalid))
  }
})

test('package validation requires matching identity and nonempty build and font notices', () => {
  const manifest = { name: '@soesah/jigsaw-md', version: '1.2.3' }
  const packed = {
    ...manifest,
    files: ['dist/jigsaw-md.js', 'dist/index.d.ts', 'src/fonts/LICENCE.txt', 'src/fonts/NOTICE.txt']
      .map((path) => ({ path, size: 10 })),
  }
  assert.equal(verifyPackage(manifest, packed).tag, 'v1.2.3')
  assert.throws(() => verifyPackage(manifest, { ...packed, version: '1.2.4' }))
  assert.throws(() => verifyPackage(manifest, { ...packed, files: packed.files.slice(1) }))
  assert.throws(() => verifyPackage(manifest, { ...packed, files: packed.files.map((file) => ({ ...file, size: 0 })) }))
})

test('registry 404 is distinct from authentication and server failures', async () => {
  const response = (status) => async () => ({ status, ok: status === 200, statusText: 'error', json: async () => ({ versions: {} }) })
  assert.equal(await fetchJson('https://example.test', null, response(404)), null)
  assert.deepEqual(await fetchJson('https://example.test', null, response(200)), { versions: {} })
  for (const status of [401, 403, 429, 500]) {
    await assert.rejects(fetchJson('https://example.test', null, response(status)), new RegExp(`HTTP ${status}`))
  }
  await assert.rejects(fetchJson('https://example.test', null, async () => { throw new Error('network') }), /network/)
  assert.throws(() => existingVersion({}, '1.0.0', 'registry'))
})

test('recovery requires matching immutable tarball integrity', () => {
  assert.doesNotThrow(() => verifyExistingIntegrity(null, 'sha512-good', 'registry'))
  assert.doesNotThrow(() => verifyExistingIntegrity({ dist: { integrity: 'sha512-good' } }, 'sha512-good', 'registry'))
  assert.throws(() => verifyExistingIntegrity({ dist: { integrity: 'sha512-other' } }, 'sha512-good', 'registry'))
  assert.throws(() => verifyExistingIntegrity({}, 'sha512-good', 'registry'))
})

test('ordinary pushes skip any existing destination while recovery remains explicit', () => {
  const absent = { tag: false, release: false, npm: false, github: false }
  assert.equal(shouldSkipPush(false, absent), false)
  for (const destination of Object.keys(absent)) {
    const partial = { ...absent, [destination]: true }
    assert.equal(shouldSkipPush(false, partial), true)
    assert.equal(shouldSkipPush(true, partial), false)
  }
})

test('release orchestration skips existing versions and recovers only missing destinations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-release-test-'))
  try {
    const tarball = Buffer.from('checked package')
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`
    const manifest = { name: '@soesah/jigsaw-md', version: '1.2.3' }
    const packed = {
      ...manifest, filename: 'package.tgz',
      files: ['dist/jigsaw-md.js', 'dist/index.d.ts', 'src/fonts/LICENCE.txt', 'src/fonts/NOTICE.txt']
        .map((path) => ({ path, size: 10 })),
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
    writeFileSync(join(dir, 'pack.json'), JSON.stringify([packed]))
    writeFileSync(join(dir, 'package.tgz'), tarball)
    writeFileSync(join(dir, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALLS"\n[ -z "$FAKE_NPM_FAIL" ] || exit 1\n', { mode: 0o755 })
    writeFileSync(join(dir, 'mock.mjs'), `
      const state = JSON.parse(process.env.STATES)
      const sha = process.env.RELEASE_COMMIT
      globalThis.fetch = async (url, options = {}) => {
        let value
        if (url.includes('/git/ref/tags/')) value = state.tag ? { object: { type: 'commit', sha: state.tagSha || sha } } : null
        else if (url.endsWith('/releases') && options.method === 'POST') { state.tag = true; value = {} }
        else if (url.includes('/releases/tags/')) value = state.release ? { draft: false, prerelease: false } : null
        else if (url.startsWith('https://registry.npmjs.org/')) value = state.npm ? { versions: { '1.2.3': { dist: { integrity: state.npm } } } } : null
        else if (url.startsWith('https://npm.pkg.github.com/')) value = state.github ? { versions: { '1.2.3': { dist: { integrity: state.github } } } } : null
        else throw new Error('Unexpected request: ' + url)
        return new Response(value === null ? '' : JSON.stringify(value), { status: value === null ? 404 : 200 })
      }
    `)
    const calls = join(dir, 'calls')
    const run = (states, recovery, failNpm = false) => {
      writeFileSync(calls, '')
      const result = spawnSync(process.execPath, ['--import', join(dir, 'mock.mjs'), 'scripts/release.mjs',
        'publish', join(dir, 'package.json'), join(dir, 'pack.json'), dir], {
        cwd: process.cwd(), encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CALLS: calls, STATES: JSON.stringify(states),
          GH_TOKEN: 'test-token', RELEASE_COMMIT: 'a'.repeat(40), RECOVERY: String(recovery),
          FAKE_NPM_FAIL: failNpm ? '1' : '' },
      })
      return { result, calls: readFileSync(calls, 'utf8') }
    }
    const fresh = run({}, false)
    assert.equal(fresh.result.status, 0, fresh.result.stderr)
    assert.match(fresh.calls, /registry\.npmjs\.org/)
    assert.match(fresh.calls, /npm\.pkg\.github\.com/)
    const skipped = run({ npm: integrity }, false)
    assert.equal(skipped.result.status, 0, skipped.result.stderr)
    assert.equal(skipped.calls, '')
    assert.match(skipped.result.stderr, /incomplete or inaccessible/)
    const recovered = run({ tag: true, release: true, npm: integrity }, true)
    assert.equal(recovered.result.status, 0, recovered.result.stderr)
    assert.doesNotMatch(recovered.calls, /registry\.npmjs\.org/)
    assert.match(recovered.calls, /npm\.pkg\.github\.com/)
    const mismatch = run({ tag: true, release: true, npm: 'sha512-wrong' }, true)
    assert.notEqual(mismatch.result.status, 0)
    assert.equal(mismatch.calls, '')
    assert.match(mismatch.result.stderr, /different integrity/)
    const wrongTag = run({ tag: true, tagSha: 'b'.repeat(40), release: true }, true)
    assert.notEqual(wrongTag.result.status, 0)
    assert.equal(wrongTag.calls, '')
    assert.match(wrongTag.result.stderr, /different commit/)
    const failed = run({}, false, true)
    assert.notEqual(failed.result.status, 0)
    assert.match(failed.calls, /registry\.npmjs\.org/)
    assert.doesNotMatch(failed.calls, /npm\.pkg\.github\.com/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
