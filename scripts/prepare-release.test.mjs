import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { nextReleaseVersion, releaseChangelog } from './prepare-release.mjs'

const releaseFiles = ['CHANGELOG.md', 'package-lock.json', 'package.json']
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' }

function run(dir, executable, args) {
  return spawnSync(executable, args, { cwd: dir, env, encoding: 'utf8' })
}

function git(dir, ...args) {
  const result = run(dir, 'git', args)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-md-prepare-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'scripts'))
  for (const file of ['prepare-release.mjs', 'release.mjs']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, 'scripts', file))
  }
  const manifest = {
    name: '@soesah/jigsaw-md', version: '1.2.3',
    scripts: {
      ...Object.fromEntries(['patch', 'minor', 'major'].map(bump => [`release:${bump}`, scripts[`release:${bump}`]])),
      preversion: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
      version: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
      postversion: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
    },
  }
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(join(dir, 'package-lock.json'), `${JSON.stringify({
    name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true,
    packages: { '': { name: manifest.name, version: manifest.version } },
  }, null, 2)}\n`)
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- Preserve editor content.\n\n## [1.2.3] - 2026-12-01\n\n- Previous release.\n\n[Unreleased]: https://github.com/Soesah/JigsawMD/compare/v1.2.3...HEAD\n[1.2.3]: https://github.com/Soesah/JigsawMD/compare/v1.2.2...v1.2.3\n')
  writeFileSync(join(dir, 'unrelated.txt'), 'Leave this alone.\n')
  git(dir, 'init', '--quiet', '--initial-branch=develop')
  git(dir, 'config', 'user.name', 'Release Tester')
  git(dir, 'config', 'user.email', 'release@example.test')
  git(dir, 'config', 'commit.gpgsign', 'false')
  git(dir, 'add', '.')
  git(dir, 'commit', '--quiet', '-m', 'Fixture')
  return dir
}

function snapshot(dir) {
  return {
    files: releaseFiles.map(file => readFileSync(join(dir, file), 'utf8')),
    head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain=v1', '--untracked-files=all'),
    staged: git(dir, 'diff', '--cached', '--binary'), tags: git(dir, 'tag', '--list'),
  }
}

function prepare(dir, ...args) {
  return run(dir, process.execPath, ['scripts/prepare-release.mjs', ...args])
}

test('release commands create isolated patch, minor, and major version commits', async t => {
  for (const [bump, version] of [['patch', '1.2.4'], ['minor', '1.3.0'], ['major', '2.0.0']]) {
    await t.test(bump, t => {
      const dir = fixture(t)
      const before = snapshot(dir)
      const result = run(dir, 'npm', ['run', `release:${bump}`])
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, new RegExp(`Prepared Release ${version.replaceAll('.', '\\.')}`))
      assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version, version)
      const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'))
      assert.equal(lock.version, version)
      assert.equal(lock.packages[''].version, version)
      const date = new Date().toISOString().slice(0, 10)
      assert.equal(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'),
        before.files[0]
          .replace('## [Unreleased]\n', `## [Unreleased]\n\n## [${version}] - ${date}\n`)
          .replace('compare/v1.2.3...HEAD', `compare/v${version}...HEAD\n[${version}]: https://github.com/Soesah/JigsawMD/compare/v1.2.3...v${version}`))
      assert.equal(git(dir, 'log', '-1', '--format=%B'), `Release ${version}`)
      assert.equal(git(dir, 'log', '-1', '--format=%an <%ae>'), 'Release Tester <release@example.test>')
      assert.equal(git(dir, 'rev-list', '--count', `${before.head}..HEAD`), '1')
      assert.deepEqual(git(dir, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n'), releaseFiles)
      assert.equal(git(dir, 'branch', '--show-current'), 'develop')
      assert.equal(git(dir, 'status', '--porcelain=v1'), '')
      assert.equal(git(dir, 'tag', '--list'), '')
      assert.equal(readFileSync(join(dir, 'unrelated.txt'), 'utf8'), 'Leave this alone.\n')
    })
  }
})

test('prepares the current repository manifests and changelog in an isolated repository', t => {
  const dir = fixture(t)
  for (const file of releaseFiles) {
    copyFileSync(new URL(`../${file}`, import.meta.url), join(dir, file))
  }
  const changelogPath = join(dir, 'CHANGELOG.md')
  const changelog = readFileSync(changelogPath, 'utf8')
  const fixtureChangelog = changelog.replace(
    /^(## \[Unreleased\])(\r?\n)/m,
    '$1$2$2### Fixed$2$2- Fixture release note.$2',
  )
  assert.notEqual(fixtureChangelog, changelog, 'Expected an Unreleased heading in the current changelog')
  writeFileSync(changelogPath, fixtureChangelog)
  git(dir, 'add', '--', ...releaseFiles)
  git(dir, 'commit', '--quiet', '-m', 'Current package')
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const target = nextReleaseVersion(manifest.version, 'patch')
  const result = prepare(dir, 'patch')
  assert.equal(result.status, 0, result.stderr)
  assert.match(readFileSync(changelogPath, 'utf8'), new RegExp(`## \\[${target.replaceAll('.', '\\.')}\\] - \\d{4}-\\d{2}-\\d{2}[\\s\\S]*?- Fixture release note\\.`))
  assert.equal(git(dir, 'log', '-1', '--format=%s'), `Release ${target}`)
  assert.equal(git(dir, 'status', '--porcelain=v1'), '')
})

test('version increments follow npm prerelease semantics and reject malformed input', () => {
  for (const [current, bump, expected] of [
    ['1.2.3-rc.1', 'patch', '1.2.3'], ['1.2.3-rc.1', 'minor', '1.3.0'],
    ['1.2.0-rc.1', 'minor', '1.2.0'], ['1.0.0-rc.1', 'major', '1.0.0'],
    ['1.2.0-rc.1', 'major', '2.0.0'],
  ]) assert.equal(nextReleaseVersion(current, bump), expected)
  for (const [version, bump] of [
    ['1.2.3', 'prerelease'], ['1.02.3', 'patch'], ['1.2.3+build', 'patch'],
    ['1.2.3\n', 'patch'], ['9007199254740991.0.0', 'major'], ['1.0.9007199254740992', 'major'],
  ]) assert.throws(() => nextReleaseVersion(version, bump))
})

test('changelog rotation preserves CRLF and section content', () => {
  const text = '# Changelog\r\n\r\n## [Unreleased]\r\n\r\n### Added\r\n\r\n- New feature.\r\n\r\n## [1.2.3] - 2026-12-01\r\n\r\n- Old feature.\r\n\r\n[Unreleased]: https://github.com/Soesah/JigsawMD/compare/v1.2.3...HEAD\r\n'
  assert.equal(releaseChangelog(text, '1.2.3', '1.2.4', '2026-12-17'),
    text.replace('## [Unreleased]\r\n', '## [Unreleased]\r\n\r\n## [1.2.4] - 2026-12-17\r\n')
      .replace('compare/v1.2.3...HEAD', 'compare/v1.2.4...HEAD\r\n[1.2.4]: https://github.com/Soesah/JigsawMD/compare/v1.2.3...v1.2.4'))
})

test('unsafe Git states fail without changing files, the index or HEAD', async t => {
  for (const [name, change, error] of [
    ['tracked edit', dir => writeFileSync(join(dir, 'unrelated.txt'), 'User draft.\n'), /clean working tree/],
    ['untracked file', dir => writeFileSync(join(dir, 'draft.txt'), 'User draft.\n'), /clean working tree/],
    ['staged change', dir => { writeFileSync(join(dir, 'unrelated.txt'), 'User draft.\n'); git(dir, 'add', 'unrelated.txt') }, /clean working tree/],
    ['detached HEAD', dir => git(dir, 'checkout', '--quiet', '--detach'), /named branch/],
    ['merge in progress', dir => writeFileSync(join(dir, '.git', 'MERGE_HEAD'), `${git(dir, 'rev-parse', 'HEAD')}\n`), /Finish the current Git/],
  ]) await t.test(name, t => {
    const dir = fixture(t)
    change(dir)
    const before = snapshot(dir)
    const result = prepare(dir, 'patch')
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, error)
    assert.deepEqual(snapshot(dir), before)
  })
})

test('invalid changelogs, manifests and arguments fail before changing release files', async t => {
  const edit = (dir, file, transform) => writeFileSync(join(dir, file), transform(readFileSync(join(dir, file), 'utf8')))
  for (const [name, change, args, error] of [
    ['unknown bump', () => {}, ['prerelease'], /Expected exactly one/],
    ['extra argument', () => {}, ['patch', 'minor'], /Expected exactly one/],
    ['invalid JSON', dir => edit(dir, 'package.json', () => '{'), ['patch'], /Cannot read valid JSON/],
    ['lock mismatch', dir => edit(dir, 'package-lock.json', text => text.replaceAll('1.2.3', '1.2.2')), ['patch'], /matching npm/],
    ['missing Unreleased', dir => edit(dir, 'CHANGELOG.md', text => text.replace('## [Unreleased]', '## [Pending]')), ['patch'], /exactly one/],
    ['empty notes', dir => edit(dir, 'CHANGELOG.md', text => text.replace('- Preserve editor content.', '<!-- pending -->')), ['patch'], /no Unreleased entries/],
    ['stale version heading', dir => edit(dir, 'CHANGELOG.md', text => text.replace('## [1.2.3]', '## [1.2.2]')), ['patch'], /latest dated changelog section/],
    ['duplicate target release', dir => edit(dir, 'CHANGELOG.md', text => `${text}\n## [1.2.4] - 2026-12-02\n`), ['patch'], /already contains version/],
    ['stale link', dir => edit(dir, 'CHANGELOG.md', text => text.replace('v1.2.3...HEAD', 'v1.2.2...HEAD')), ['patch'], /current Unreleased comparison/],
    ['duplicate target link', dir => edit(dir, 'CHANGELOG.md', text => `${text}[1.2.4]: https://example.test\n`), ['patch'], /target version link/],
    ['existing tag', dir => git(dir, 'tag', 'v1.2.4'), ['patch'], /Local tag v1.2.4 already exists/],
  ]) await t.test(name, t => {
    const dir = fixture(t)
    change(dir)
    git(dir, 'add', '.')
    git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'Fixture case')
    const before = snapshot(dir)
    const result = prepare(dir, ...args)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, error)
    assert.deepEqual(snapshot(dir), before)
  })
})

test('commit hook failure leaves inspectable release changes without claiming success', t => {
  const dir = fixture(t)
  const head = git(dir, 'rev-parse', 'HEAD')
  writeFileSync(join(dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "Commit refused by test hook" >&2\nexit 1\n', { mode: 0o755 })
  const result = prepare(dir, 'patch')
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /local changes may remain/)
  assert.match(result.stderr, /Commit refused by test hook/)
  assert.doesNotMatch(result.stdout, /Prepared Release/)
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head)
  assert.deepEqual(git(dir, 'diff', '--cached', '--name-only').split('\n'), releaseFiles)
  assert.equal(git(dir, 'tag', '--list'), '')
})
