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
  const { material, instructions } = prompt(lines, 'English', false)
  assert.match(material, /छाया/)
  assert.match(instructions, /plain English only/)
  assert.match(prompt(lines, 'Hinglish', false).instructions, /Latin letters/)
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

test('condenses a long lesson and keeps original times through translation retry', async () => {
  const groups = Array.from({ length: 10 }, (_, i) => ({ start: i * 10, text: 'तथ्य '.repeat(20) }))
  const calls = []
  const provider = {
    budget: 550,
    generate: async input => {
      if (input.instructions.includes('essential facts')) {
        return { points: [{ line: 2, fact: 'An important finding.' }] }
      }
      if (input.instructions.startsWith('Translate')) return lesson
      return { ...lesson, summary: 'तथ्य' }
    },
  }
  const result = await makeNotes(provider, groups, 'English', new AbortController().signal, s => calls.push(s))
  assert.ok(calls.length >= 4)
  assert.equal(result.cards[0].start, 10)
  assert.equal(result.summary, lesson.summary)
  assert.equal(result.bars.length, 0)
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
  assert.equal(result.summary, lesson.summary)
})

const gemini = { ...defaults, provider: 'Gemini' }
const busy = (headers = {}) => new Response('Unavailable', { status: 503, headers })

function mockGemini(t, handler) {
  globalThis.chrome = { permissions: { contains: async () => true } }
  t.after(() => { delete globalThis.chrome })
  return t.mock.method(globalThis, 'fetch', handler)
}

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
  assert.equal(result.summary, lesson.summary)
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
