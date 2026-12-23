import type { CaptionRow, Cue } from '../../types'

export function seconds(value: string): number | null {
  const clock = value.trim().replace(/[\u200e\u200f]/g, '')
  if (!/^(?:\d+:)?\d+:[0-5]\d(?:[.,]\d{1,3})?$/.test(clock)) return null
  const parts = clock.replace(',', '.').split(':').map(Number)
  if (parts.length === 3 && (parts[1] ?? 0) >= 60) return null
  const total = parts.reduce((sum, part) => sum * 60 + part, 0)
  return Number.isFinite(total) ? total : null
}

export function timeLabel(start: number) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return (start >= 3600 ? Math.floor(start / 3600) + ':' : '') + pad(start / 60 % 60) + ':' + pad(start % 60)
}

// Plain timestamped text from YouTube, or WebVTT/SRT blocks with start and end.
export function parseCaptions(input: string): CaptionRow[] {
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const rows: CaptionRow[] = []
  let current: CaptionRow | undefined
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim()
    if (!line) {
      if (current?.end !== undefined) current = undefined
      continue
    }
    if (/^\d+$/.test(line) && lines[i + 1]?.includes('-->')) continue
    const range = /^(\S+)\s*-->\s*(\S+)/.exec(line)
    if (range) {
      const start = seconds(range[1]!)
      const end = seconds(range[2]!)
      current = undefined
      if (start !== null && end !== null && end > start) {
        current = { start, end, text: '' }
        rows.push(current)
      }
      continue
    }
    const match = /^\[?((?:\d+:)?\d+:\d{2}(?:[.,]\d{1,3})?)\]?(?:\s+|$)(.*)/.exec(line)
    if (match) {
      current = { start: match[1]!, text: match[2]! }
      rows.push(current)
    } else if (current) {
      const text = current.end === undefined ? line : line
        .replace(/<\/?(?:b|i|u|v|ruby|rt|lang|c)(?:[ .][^>]*)?>|<[\d:.]+>/gi, '')
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
      current.text += ' ' + text
    }
  }
  return rows
}

export function cleanRows(rows: CaptionRow[]): Cue[] {
  const sorted: Cue[] = []
  for (const row of rows) {
    const start = typeof row.start === 'number' ? row.start : seconds(row.start)
    const text = row.text.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim()
    if (start === null || !Number.isFinite(start) || start < 0 || !text) continue
    const cue: Cue = { start, text }
    if (row.end !== undefined && Number.isFinite(row.end) && row.end > start) cue.end = row.end
    sorted.push(cue)
  }
  const cues: Cue[] = []
  const seen = new Set<string>()
  let previousLine = ''
  for (const cue of sorted.sort((a, b) => a.start - b.start)) {
    const last = cues.at(-1)
    if (last?.start !== cue.start) seen.clear()
    if (seen.has(cue.text)) continue
    seen.add(cue.text)
    if (last && previousLine === cue.text && cue.start <= (last.end ?? last.start + 1)) {
      if (cue.end !== undefined) last.end = Math.max(cue.end, last.end ?? 0)
      continue
    }
    // Rolling captions can repeat the previous line at the start of the next cue.
    const original = cue.text
    if (last && cue.start <= (last.end ?? last.start + 2) && previousLine.includes(' ')
      && cue.text.startsWith(previousLine + ' ')) {
      cue.text = cue.text.slice(previousLine.length + 1)
    }
    previousLine = original
    cues.push(cue)
  }
  return cues
}

// Break a very long single cue without inventing new timestamps for its words.
function pieces(cue: Cue, max: number) {
  const result: Cue[] = []
  let text = cue.text
  while (text.length > max) {
    const space = text.lastIndexOf(' ', max)
    let split = space > max / 2 ? space : max
    if (/[\uD800-\uDBFF]/.test(text[split - 1]!)) split--
    result.push({ ...cue, text: text.slice(0, split) })
    text = text.slice(split).trimStart()
  }
  result.push({ ...cue, text })
  return result
}

export function chunkTranscript(cues: Cue[], max = 4000) {
  if (!Number.isInteger(max) || max < 2) throw new RangeError('Invalid chunk size')
  const chunks: { start: number; end: number; cues: Cue[] }[] = []
  let size = 0
  for (const cue of cues.flatMap(c => pieces(c, max))) {
    let chunk = chunks.at(-1)
    if (!chunk || size + 1 + cue.text.length > max) {
      chunk = { start: cue.start, end: cue.start, cues: [] }
      chunks.push(chunk)
      size = 0
    }
    size += cue.text.length + (chunk.cues.length ? 1 : 0)
    chunk.cues.push(cue)
    chunk.end = Math.max(chunk.end, cue.end ?? cue.start)
  }
  return chunks
}

function passages(cues: Cue[]) {
  const groups: Cue[] = []
  let previous = -Infinity
  for (const cue of cues.flatMap(c => pieces(c, 280))) {
    const last = groups.at(-1)
    if (last && cue.start - previous < 5 && cue.start - last.start < 30 &&
        last.text.length + cue.text.length < 280 && !/[.!?।。！？]["”']?$/.test(last.text)) {
      last.text += ' ' + cue.text
      last.end = cue.end
    } else groups.push({ ...cue })
    previous = cue.end ?? cue.start
  }
  return groups
}

export function prepareTranscript(rows: CaptionRow[]) {
  const cues = cleanRows(rows)
  if (!cues.length) return null
  const groups = passages(cues)
  return { cues, chunks: chunkTranscript(cues), groups }
}
