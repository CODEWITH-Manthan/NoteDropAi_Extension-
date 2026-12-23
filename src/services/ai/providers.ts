import { z } from 'zod'

export const geminiOrigin = 'https://generativelanguage.googleapis.com'
export const settingsSchema = z.object({
  provider: z.enum(['Ollama', 'Gemini']),
  endpoint: z.string().regex(/^http:\/\/(localhost|127\.0\.0\.1):[1-9]\d{0,4}$/)
    .refine(value => URL.canParse(value)),
  model: z.string().regex(/^[a-zA-Z0-9_./:-]{1,100}$/),
  geminiModel: z.string().regex(/^gemini-[a-zA-Z0-9.-]+$/),
})
export type Settings = z.infer<typeof settingsSchema>
export const defaults: Settings = {
  provider: 'Ollama', model: 'llama3.2', endpoint: 'http://127.0.0.1:11434',
  geminiModel: 'gemini-3.5-flash-lite',
}

export type Provider = {
  budget: number
  maxCards: number
  generate: (input: { instructions: string; material: string }, schema: z.ZodType, signal: AbortSignal) => Promise<unknown>
}

function jsonSchema(schema: z.ZodType) {
  const format = z.toJSONSchema(schema, { target: 'draft-7' })
  delete format.$schema
  return format
}

type Progress = (message: string) => void
const retries = 3

function retryAfterMs(header: string | null) {
  if (!header) return 0
  if (/^\d+$/.test(header)) return Number(header) * 1000
  const date = Date.parse(header)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0
}

function waitForRetry(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

async function request(url: string, signal: AbortSignal, progress?: Progress, data?: unknown, key?: string) {
  const generating = url.endsWith(':generateContent') || url.endsWith('/chat')
  const timeout = generating ? 180000 : 12000
  const expires = Date.now() + timeout
  const combined = AbortSignal.any([AbortSignal.timeout(timeout), signal])
  const options: RequestInit = {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'x-goog-api-key': key } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: combined, redirect: 'error', credentials: 'omit',
  }
  const provider = key ? 'Gemini' : 'Ollama'
  combined.throwIfAborted()
  let response = await fetch(url, options)
  // Stay within the original deadline and replay only the failed section.
  for (let attempt = 0; response.status === 503; attempt++) {
    void response.body?.cancel().catch(() => {})
    combined.throwIfAborted()
    const backoff = 1000 * 2 ** attempt + Math.random() * 250
    const delay = Math.max(backoff, retryAfterMs(response.headers.get('Retry-After')))
    if (attempt >= retries || delay > 30000 || Date.now() + delay >= expires) {
      const advice = key
        ? 'Try again later or choose another Gemini model in Preferences.'
        : 'Wait for other local requests to finish, then try again.'
      throw new Error(provider + ' is temporarily unavailable (HTTP 503). ' + advice)
    }
    const count = (attempt + 1) + ' of ' + retries
    progress?.(provider + ' is busy. Waiting to retry (' + count + ')…')
    await waitForRetry(delay, combined)
    combined.throwIfAborted()
    progress?.('Retrying ' + provider + ' (' + count + ')…')
    response = await fetch(url, options)
  }
  if (!response.ok) {
    if (response.status === 429) throw new Error('Request limit reached. Wait and try again.')
    if (response.status === 404) throw new Error('Model not found. Check the model in Preferences.')
    if (!key && response.status === 403) throw new Error('Ollama blocked Chrome. Run npm run ollama in the project folder, then retry.')
    if (key && [400, 401, 403].includes(response.status)) throw new Error('Gemini rejected the request. Check your key, model and permissions.')
    throw new Error('AI request failed (HTTP ' + response.status + '). Try again.')
  }
  return await response.json() as unknown
}

const localReply = z.object({ message: z.object({ content: z.string() }), done: z.literal(true) })
const cloudReply = z.object({ candidates: z.array(z.object({
  content: z.object({ parts: z.array(z.object({ text: z.string(), thought: z.boolean().optional() })) }),
})).nonempty() })

async function ollama({ model, endpoint }: Settings, signal: AbortSignal, progress?: Progress): Promise<Provider> {
  if (/cloud/i.test(model)) throw new Error('Choose a downloaded model for local generation.')
  const inspect = (base: string) => request(base + '/api/show', signal, progress, { model })
  let info: unknown
  try {
    info = await inspect(endpoint)
  } catch (error) {
    // The companion launcher permits this extension only, on a different loopback port.
    if (signal.aborted || endpoint !== defaults.endpoint ||
        !(error instanceof TypeError || (error instanceof Error && error.message.includes('blocked Chrome')))) throw error
    endpoint = 'http://127.0.0.1:11435'
    try {
      info = await inspect(endpoint)
    } catch (fallback) {
      if (fallback instanceof TypeError) throw new Error('Start local AI with npm run ollama in the project folder. Keep that terminal open and retry.')
      throw fallback
    }
  }
  const details = z.object({ details: z.object({}), remote_host: z.string().optional(), remote_model: z.string().optional() }).parse(info)
  if (details.remote_host || details.remote_model) throw new Error('Select a local Ollama model.')
  return {
    budget: 3600,
    maxCards: 5,
    async generate(input, schema, signal) {
      const response = await request(endpoint + '/api/chat', signal, progress, {
        model, messages: [{ role: 'system', content: input.instructions }, { role: 'user', content: input.material }],
        stream: false, format: jsonSchema(schema),
        options: { temperature: 0.15, num_ctx: 6144, num_predict: 1600 },
      })
      return JSON.parse(localReply.parse(response).message.content) as unknown
    },
  }
}

type ConnectionOptions = { purpose?: 'test' | 'generate'; progress?: Progress }

async function gemini(settings: Settings, signal: AbortSignal, key: unknown, options: ConnectionOptions): Promise<Provider> {
  if (typeof key !== 'string' || !key) throw new Error('Add a Gemini key in Preferences for this browser session.')
  if (!await chrome.permissions.contains({ origins: [geminiOrigin + '/*'] })) {
    throw new Error('Allow Google API access in Preferences to use Gemini.')
  }
  const url = geminiOrigin + '/v1beta/models/' + settings.geminiModel
  // Test credentials without sending captions. Generation authenticates its own POST.
  if (options.purpose !== 'generate') {
    z.object({ name: z.string() }).parse(await request(url, signal, options.progress, undefined, key))
  }
  return {
    budget: 6000,
    maxCards: 10,
    async generate(input, schema, signal) {
      const response = await request(url + ':generateContent', signal, options.progress, {
        systemInstruction: { parts: [{ text: input.instructions }] },
        contents: [{ parts: [{ text: input.material }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: jsonSchema(schema) },
      }, key)
      const parts = cloudReply.parse(response).candidates[0]!.content.parts
      return JSON.parse(parts.filter(p => !p.thought).map(p => p.text).join('')) as unknown
    },
  }
}

export function connect(settings: Settings, signal: AbortSignal, key?: unknown, options: ConnectionOptions = {}) {
  if (!settingsSchema.safeParse(settings).success) throw new Error('Check the model name and local address in Preferences.')
  return settings.provider === 'Gemini' ? gemini(settings, signal, key, options) : ollama(settings, signal, options.progress)
}

export function explainError(error: unknown) {
  if (error instanceof z.ZodError || error instanceof SyntaxError) return 'The model returned incomplete or invalid notes. Retry or choose another model.'
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'The AI timed out. Choose a smaller model or retry.'
  if (error instanceof TypeError) return 'Couldn’t reach the provider. Check the connection in Preferences.'
  return error instanceof Error ? error.message : 'Couldn’t generate notes. Please retry.'
}
