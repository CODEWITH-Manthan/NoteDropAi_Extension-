import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chunkTranscript, cleanRows, parseCaptions, prepareTranscript, seconds, timeLabel,
} from '../src/services/transcript/TranscriptService.ts'

test('validates timestamps, normalizes whitespace and preserves repeated phrases later on', () => {
  assert.equal(seconds('1:02:03,456'), 3723.456)
  assert.equal(timeLabel(3723.456), '1:02:03')
  assert.equal(seconds('0:67'), null)
  assert.equal(seconds('5:72:01'), null)
  assert.equal(prepareTranscript(parseCaptions('No timestamps')), null)
  const rows = cleanRows([
    { start: '0:18', text: 'A variable' },
    { start: '0:01', text: ' A  variable\n ' },
    { start: 1, text: 'A variable' },
    { start: 2, text: 'A variable holds a value.' },
    { start: 2.5, text: 'A variable holds a value. Next.' },
    { start: 3, text: '  ' },
    { start: -1, text: 'invalid' },
    { start: NaN, text: 'invalid' },
  ])
  assert.deepEqual(rows, [
    { start: 1, text: 'A variable' },
    { start: 2, text: 'holds a value.' },
    { start: 2.5, text: 'Next.' },
    { start: 18, text: 'A variable' },
  ])
})

test('reads timestamped text, SRT and WebVTT with precise times and no subtitle markup', () => {
  const text = prepareTranscript(parseCaptions('0:01\nA graph is a\n0:03 set of nodes.\n[1:10] For example, a road map.'))
  assert.equal(text.groups.length, 2)
  assert.deepEqual(text.groups.map(n => [n.start, n.text]), [
    [1, 'A graph is a set of nodes.'],
    [70, 'For example, a road map.'],
  ])
  const vtt = 'WEBVTT\n\n00:00:02.250 --> 00:00:05.500 align:start\n<c.green>one</c> &amp; two\n\n'
  const srt = '1\r\n00:00:02,250 --> 00:00:05,500\r\none & two\r\n'
  for (const input of [vtt, srt]) {
    assert.deepEqual(cleanRows(parseCaptions(input)), [{ start: 2.25, end: 5.5, text: 'one & two' }])
  }
})

test('bounds long chunks without losing the timestamp map or splitting surrogate pairs', () => {
  const cues = Array.from({ length: 3000 }, (_, i) => ({ start: i * 2, end: i * 2 + 1, text: 'Line ' + i }))
  const { chunks } = prepareTranscript(cues)
  assert.ok(chunks.length > 1)
  assert.deepEqual(chunks.flatMap(chunk => chunk.cues), cues)
  for (const chunk of chunks) {
    assert.equal(chunk.start, chunk.cues[0].start)
    assert.equal(chunk.end, chunk.cues.at(-1).end)
    assert.ok(chunk.cues.map(c => c.text).join('\n').length <= 4000)
  }
  const long = chunkTranscript([{ start: 5.1, text: '📓'.repeat(20) }], 9)
  assert.ok(long.every(c => c.start === 5.1 && c.cues[0].text.length <= 9 && !c.cues[0].text.endsWith('\ud83d')))
  assert.equal(long.flatMap(c => c.cues.map(x => x.text)).join(''), '📓'.repeat(20))
})
