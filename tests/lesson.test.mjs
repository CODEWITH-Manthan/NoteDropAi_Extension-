import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groundLesson, prompt } from '../src/services/ai/lesson.ts'
import { makeNotes } from '../src/services/ai/AIManager.ts'
import { connect, defaults } from '../src/services/ai/providers.ts'

const lines = [
  { start: 2.5, text: 'धूप में पौधा 18 cm बढ़ा।' },
  { start: 12, text: 'छाया में पौधा 6 cm बढ़ा।' },
]
const lesson = {
  summary: 'The plant in sunlight grew more.',
  cards: [{ kind: 'Example', title: 'Sunlight', explanation: 'The plant grew 18 cm in sunlight.', line: 1 }],
  steps: [], unit: 'cm', bars: [
    { label: 'Sun', value: 18, line: 1 }, { label: 'Shade', value: 6, line: 2 },
  ],
}

test('Hindi input stays in the material while the teacher receives the selected language', () => {
  const { material, instructions } = prompt(lines, 'English')
  assert.match(material, /छाया/)
  assert.match(instructions, /plain English only/)
  assert.match(prompt(lines, 'Hinglish').instructions, /Latin letters/)
})

test('cards use caption timestamps and charts require real measurements', () => {
  const result = groundLesson(lesson, lines, 'English')
  assert.equal(result.cards[0].start, 2.5)
  assert.deepEqual(result.bars.map(b => b.start), [2.5, 12])
  const wrong = structuredClone(lesson)
  wrong.bars[1].line = 1
  assert.equal(groundLesson(wrong, lines, 'English').bars[1].start, 12)
  wrong.bars[0].value = 8
  assert.equal(groundLesson(wrong, lines, 'English').bars.length, 0)
})

test('rejects bad AI output, untranslated English results and nonexistent citations', () => {
  assert.throws(() => groundLesson({ summary: 'No cards' }, lines, 'English'))
  assert.throws(() => groundLesson({ ...lesson, summary: 'छाया' }, lines, 'English'), /translate/)
  const wrong = structuredClone(lesson)
  wrong.cards[0].line = 40
  assert.throws(() => groundLesson(wrong, lines, 'English'), /valid captions/)
})

test('keeps each section and its original times through translation retry', async () => {
  const groups = Array.from({ length: 10 }, (_, i) => ({ start: i * 10, text: 'तथ्य '.repeat(20) }))
  const calls = []
  const provider = {
    budget: 550,
    maxCards: 5,
    generate: async input => {
      if (input.instructions.startsWith('Translate')) return lesson
      return { ...lesson, summary: 'तथ्य' }
    },
  }
  const result = await makeNotes(provider, groups, 'English', new AbortController().signal, s => calls.push(s))
  assert.equal(calls.length, 4)
  assert.equal(result.total, 2)
  assert.deepEqual(result.sections.map(s => s.cards[0].start), [0, 50])
  assert.ok(result.sections.every(s => s.summary === lesson.summary && s.bars.length === 0))
  const cancelled = AbortSignal.abort()
  await assert.rejects(makeNotes(provider, groups, 'English', cancelled, () => {}), { name: 'AbortError' })
})

test('Gemini uses session credentials in headers only and validates its response', async t => {
  globalThis.chrome = { permissions: { contains: async () => true } }
  t.after(() => { delete globalThis.chrome })
  const stub = 'test-session-token'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'))
    assert.equal(options.headers['x-goog-api-key'], stub)
    assert.ok(!url.includes(stub) && !options.body?.includes(stub))
    if (options.method === 'GET') return Response.json({ name: 'models/test' })
    assert.ok(JSON.parse(options.body).generationConfig.responseJsonSchema.properties.cards)
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(lesson) }] } }] })
  })
  const signal = new AbortController().signal
  const provider = await connect({ ...defaults, provider: 'Gemini' }, signal, stub)
  const result = await makeNotes(provider, lines, 'English', signal, () => {})
  assert.equal(result.sections[0].summary, lesson.summary)
})

const gemini = { ...defaults, provider: 'Gemini' }
const busy = (headers = {}) => new Response('Unavailable', { status: 503, headers })

function mockGemini(t, handler) {
  globalThis.chrome = { permissions: { contains: async () => true } }
  t.after(() => { delete globalThis.chrome })
  return t.mock.method(globalThis, 'fetch', handler)
}

test('Gemini covers a long lecture exactly once from first caption to last, even beyond 60k characters', async t => {
  const groups = Array.from({ length: 720 }, (_, i) => ({
    start: i * 5, text: 'Topic ' + i + ' ' + 'details '.repeat(13) + 'end',
  }))
  const received = []
  mockGemini(t, async (_, options) => {
    const request = JSON.parse(options.body)
    const material = request.contents[0].parts[0].text
    const lines = material.split('\n\n')[0].split('\n').map(line => line.replace(/^\d+\. /, ''))
    received.push(...lines)
    assert.ok(lines.join('\n').length <= 6000)
    assert.match(request.systemInstruction.parts[0].text, /chronological order/)
    const cards = [lines.length, 1].map(line => ({
      ...lesson.cards[0], line, explanation: lines[line - 1],
    }))
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...lesson, cards }) }] } }] })
  })
  const signal = new AbortController().signal
  const provider = await connect(gemini, signal, 'test-key', { purpose: 'generate' })
  const { sections, total } = await makeNotes(provider, groups, 'English', signal, () => {})
  assert.deepEqual(received, groups.map(g => g.text))
  assert.ok(total > 10)
  assert.equal(sections.length, total)
  const cards = sections.flatMap(s => s.cards)
  assert.equal(cards[0].start, 0)
  assert.equal(cards.at(-1).start, groups.at(-1).start)
  assert.deepEqual(cards.map(c => c.start), cards.map(c => c.start).sort((a, b) => a - b))
})

test('time-based sections resume after cancellation without repeating completed requests', async () => {
  const groups = [0, 299, 300, 599, 600].map(start => ({ start, text: 'Fact ' + start }))
  const controller = new AbortController()
  const requests = []
  const provider = { budget: 6000, maxCards: 10, generate: async ({ material }) => {
    requests.push(material)
    return lesson
  } }
  let partial
  await assert.rejects(makeNotes(provider, groups, 'Hindi', controller.signal, () => {}, notes => {
    partial = notes
    controller.abort()
  }), { name: 'AbortError' })
  assert.equal(requests.length, 1)
  assert.equal(partial.total, 3)
  const result = await makeNotes(provider, groups, 'Hindi', new AbortController().signal, () => {}, undefined, partial.sections)
  assert.deepEqual(result.sections.map(s => s.start), [0, 300, 600])
  assert.equal(requests.length, 3)
})

function skipWaits(t) {
  const delays = []
  const schedule = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    delays.push(ms)
    return schedule(fn, 0)
  })
  return delays
}

test('Gemini directly generates notes and replays the same POST after a 503', async t => {
  const delays = skipWaits(t)
  const messages = []
  const calls = []
  mockGemini(t, async (url, options) => {
    assert.ok(url.endsWith(':generateContent'))
    assert.equal(options.method, 'POST')
    calls.push(options.body)
    if (calls.length === 1) return busy({ 'Retry-After': '5' })
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(lesson) }] } }] })
  })
  const signal = new AbortController().signal
  const provider = await connect(gemini, signal, 'test-key', { purpose: 'generate', progress: s => messages.push(s) })
  const result = await makeNotes(provider, lines, 'English', signal, () => {})
  assert.equal(result.sections[0].summary, lesson.summary)
  assert.deepEqual(delays, [5000])
  assert.equal(calls.length, 2)
  assert.equal(calls[0], calls[1])
  assert.match(messages[0], /Gemini.*1 of 3/)
})

test('a persistent Gemini 503 stops after three increasing waits during Test and save', async t => {
  const delays = skipWaits(t)
  const fetch = mockGemini(t, async (_, options) => {
    assert.equal(options.method, 'GET')
    return busy()
  })
  await assert.rejects(connect(gemini, new AbortController().signal, 'test-key'), /Gemini.*503.*Preferences/)
  assert.equal(fetch.mock.callCount(), 4)
  assert.equal(delays.length, 3)
  assert.ok(delays[0] < delays[1] && delays[1] < delays[2])
})

test('a long server wait, invalid key or quota error never triggers an immediate retry', async t => {
  const delays = skipWaits(t)
  const responses = [busy({ 'Retry-After': '60' }), new Response(null, { status: 401 }), new Response(null, { status: 429 })]
  mockGemini(t, async () => responses.shift())
  for (const error of [/503/, /key/, /limit/]) {
    await assert.rejects(connect(gemini, new AbortController().signal, 'test-key'), error)
  }
  assert.deepEqual(delays, [])
})

test('cancelling an Ollama retry stops the wait and prevents another request', async t => {
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async () => busy())
  await assert.rejects(connect(defaults, controller.signal, undefined, {
    progress(message) {
      assert.match(message, /Ollama.*1 of 3/)
      queueMicrotask(() => controller.abort())
    },
  }), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 1)
})
