import assert from 'node:assert/strict'
import test from 'node:test'
import { canonicalLocale } from '../../src/i18n.ts'
import { imageLayout, parseImageDimension, safeUrl } from '../../src/markdown.ts'
import { actionFeature } from '../../src/settings.ts'
import { requestResponse } from '../../src/dialogs/request-response.ts'

test('parseImageDimension accepts trimmed integers within the supported range', () => {
  assert.equal(parseImageDimension(' 1 '), 1)
  assert.equal(parseImageDimension('10000'), 10000)
  assert.equal(parseImageDimension('250'), 250)
})

test('parseImageDimension rejects missing, malformed, and out-of-range values', () => {
  for (const value of [null, undefined, '', '  ', '0', '10001', '123456', '-1', '+1', '1.5', '1e2']) {
    assert.equal(parseImageDimension(value), undefined, `expected ${String(value)} to be rejected`)
  }
})

test('imageLayout normalizes alignment and retains only valid dimensions', () => {
  const element = (attributes) => ({
    getAttribute: (name) => attributes[name] ?? null,
  })
  assert.deepEqual(imageLayout(element({ align: 'CENTER', width: ' 640 ', height: '0' })), {
    width: 640,
    align: 'center',
  })
  assert.deepEqual(imageLayout(element({ align: 'justify', width: '10001', height: '480' })), {
    height: 480,
  })
})

test('safeUrl allows supported link schemes and relative URLs', () => {
  for (const value of ['https://example.test', 'http://example.test', 'mailto:hello@example.test', 'tel:+123456789', '/docs', '#section']) {
    assert.equal(safeUrl(value), true, `expected ${value} to be accepted as a link`)
  }
})

test('safeUrl restricts images to HTTP(S) and rejects unsafe protocols', () => {
  assert.equal(safeUrl('https://example.test/image.png', true), true)
  assert.equal(safeUrl('http://example.test/image.png', true), true)
  for (const value of ['javascript:alert(1)', 'data:image/png;base64,abc', 'mailto:image@example.test', 'ftp://example.test/image.png', '']) {
    assert.equal(safeUrl(value, true), false, `expected ${value} to be rejected as an image`)
  }
  assert.equal(safeUrl('javascript:alert(1)'), false)
  assert.equal(safeUrl('data:text/html,unsafe'), false)
})

test('canonicalLocale normalizes valid BCP 47 casing', () => {
  assert.equal(canonicalLocale('en-us'), 'en-US')
  assert.equal(canonicalLocale('zh-hant-tw'), 'zh-Hant-TW')
})

test('canonicalLocale rejects non-strings, whitespace, and malformed tags', () => {
  for (const value of [null, undefined, 42, '', ' en', 'en ', 'en--US', 'not_a_locale']) {
    assert.throws(() => canonicalLocale(value), TypeError, `expected ${String(value)} to be rejected`)
  }
})

test('actionFeature maps formatting, structural, and provider actions to their feature', () => {
  assert.equal(actionFeature('bold'), 'bold')
  assert.equal(actionFeature('underline'), 'underline')
  assert.equal(actionFeature('h4'), 'heading')
  assert.equal(actionFeature('quote'), 'blockquote')
  assert.equal(actionFeature('image'), 'image')
  assert.equal(actionFeature('link'), 'link')
  for (const action of ['table', 'add-row', 'delete-column', 'align-center']) {
    assert.equal(actionFeature(action), 'table')
  }
})

test('requestResponse returns undefined when no provider responds', async () => {
  assert.equal(await requestResponse(new EventTarget(), 'select-link'), undefined)
})

test('requestResponse supplies composed detail and adopts asynchronous responses', async () => {
  const target = new EventTarget()
  target.addEventListener('search-image', (event) => {
    assert.equal(event.bubbles, true)
    assert.equal(event.composed, true)
    assert.equal(event.detail.query, 'mountains')
    event.detail.respondWith(Promise.resolve(['image']))
  })
  assert.deepEqual(await requestResponse(target, 'search-image', { query: 'mountains' }), ['image'])
})

test('requestResponse only accepts one response during synchronous dispatch', async () => {
  const target = new EventTarget()
  let respondWith
  target.addEventListener('select-link', (event) => {
    respondWith = event.detail.respondWith
    respondWith({ href: '/docs' })
    assert.throws(() => respondWith({ href: '/other' }), { name: 'InvalidStateError' })
  })
  assert.deepEqual(await requestResponse(target, 'select-link'), { href: '/docs' })
  assert.throws(() => respondWith({ href: '/late' }), { name: 'InvalidStateError' })
})

test('requestResponse propagates rejected provider promises', async () => {
  const target = new EventTarget()
  target.addEventListener('search-image', (event) => {
    event.detail.respondWith(Promise.reject(new Error('provider failed')))
  })
  await assert.rejects(requestResponse(target, 'search-image'), /provider failed/)
})
