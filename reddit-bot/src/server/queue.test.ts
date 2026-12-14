import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  clampTitle,
  dedupeKey,
  oldestFirst,
  parseQueueMessage,
  pickFlair,
} from './queue.ts'

const ok = {
  v: 1,
  kind: 'live',
  title: '🟢 LIVE: Witcher Holidays Ciri Twitch Badge',
  url: 'https://badgedrops.com/badge/witcher-holidays-ciri/',
  flair: 'Live Now',
}

test('parses a well-formed BDQ message', () => {
  assert.deepEqual(parseQueueMessage(`BDQ ${JSON.stringify(ok)}`), ok)
})

test('ignores messages that are not BDQ, bad JSON, or wrong shape', () => {
  assert.equal(parseQueueMessage('hello'), undefined)
  assert.equal(parseQueueMessage(undefined), undefined)
  assert.equal(parseQueueMessage('BDQ {not json'), undefined)
  assert.equal(parseQueueMessage(`BDQ ${JSON.stringify({...ok, v: 2})}`), undefined)
  assert.equal(parseQueueMessage(`BDQ ${JSON.stringify({...ok, kind: 'x'})}`), undefined)
  assert.equal(parseQueueMessage(`BDQ ${JSON.stringify({...ok, title: ' '})}`), undefined)
})

test('only accepts https://badgedrops.com links', () => {
  for (const url of ['https://evil.com/x', 'http://badgedrops.com/x', 'https://badgedrops.com.evil.com/', 'nope']) {
    assert.equal(parseQueueMessage(`BDQ ${JSON.stringify({...ok, url})}`), undefined, url)
  }
})

test('sorts Discord snowflakes oldest first, beyond Number precision', () => {
  const ids = ['1317000000000000003', '1317000000000000001', '1317000000000000002']
  assert.deepEqual(oldestFirst(ids.map(id => ({id}))).map(m => m.id), [...ids].sort())
})

test('clamps titles to 300 characters', () => {
  assert.equal(clampTitle('a'.repeat(500)).length, 300)
  assert.equal(clampTitle('  short   title '), 'short title')
})

test('matches flair ignoring emoji and case, preferring exact', () => {
  const t = [
    {id: '1', text: '🆕 New Badge'},
    {id: '2', text: '🟢 Live Now'},
    {id: '3', text: '💬 Discussion'},
  ]
  assert.equal(pickFlair(t, 'live now')?.id, '2')
  assert.equal(pickFlair(t, '🆕 New Badge')?.id, '1')
  assert.equal(pickFlair(t, 'new')?.id, '1')
  assert.equal(pickFlair(t, 'Coming Soon'), undefined)
  assert.equal(pickFlair(t, ''), undefined)
})

test('dedupe key depends on kind and url', () => {
  assert.notEqual(dedupeKey({...ok, kind: 'new'}), dedupeKey({...ok, kind: 'live'}))
})
