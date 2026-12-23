import { useEffect, useRef, useState } from 'react'
import { connect, explainError, geminiOrigin } from '../../services/ai/providers'
import type { AIConfig } from '../useAI'

export function AISettings({ config }: { config: AIConfig }) {
  const [draft, setDraft] = useState(config.settings)
  const [key, setKey] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const local = draft.provider === 'Ollama'
  useEffect(() => setDraft(config.settings), [config.settings])

  async function apply() {
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setBusy(true)
    setStatus('Testing connection…')
    try {
      if (!local && !await chrome.permissions.request({ origins: [geminiOrigin + '/*'] })) {
        throw new Error('Google API access was declined.')
      }
      const secret = local ? undefined : key.trim() || (await chrome.storage.session.get('geminiKey')).geminiKey
      signal.throwIfAborted()
      await connect(draft, signal, secret, { purpose: 'test', progress: setStatus })
      signal.throwIfAborted()
      await config.save(draft, local ? '' : key.trim(), false)
      setKey('')
      setStatus(draft.provider + ' connected. Settings saved.')
    } catch (error) {
      if (!signal.aborted) setStatus(explainError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className="provider" disabled={busy} onChange={() => setStatus('')}>
      <legend>AI provider</legend>
      <div className="switch">
        {(['Ollama', 'Gemini'] as const).map(provider => (
          <button key={provider} aria-pressed={draft.provider === provider}
            onClick={() => { setDraft({ ...draft, provider }); setStatus(''); setKey('') }}>{provider}</button>
        ))}
      </div>
      {local ? <>
        <label>Local endpoint
          <input value={draft.endpoint} onChange={e => setDraft({ ...draft, endpoint: e.target.value.trim() })} />
        </label>
        <label>Installed model
          <input value={draft.model} onChange={e => setDraft({ ...draft, model: e.target.value.trim() })} />
        </label>
        <p>Downloaded models only. If Ollama blocks Chrome, run <code>npm run ollama</code> in the project folder and keep it open.</p>
      </> : <>
        <label>Gemini model
          <input value={draft.geminiModel} onChange={e => setDraft({ ...draft, geminiModel: e.target.value.trim() })} />
        </label>
        <label>Gemini API key
          <input type="password" autoComplete="off" value={key}
            placeholder={config.hasKey ? 'Key saved for this session' : 'Paste your own API key'}
            onChange={e => setKey(e.target.value)} />
        </label>
        <p>Generating sends captions to Google and may use paid quota. The key stays in Chrome session storage until restart.</p>
      </>}
      <button className="small-action" onClick={apply}>Test and save</button>
      {config.hasKey && <button className="small-action" onClick={async () => {
        try {
          await config.save(config.settings, '', true)
          setKey('')
          setStatus('Session key removed.')
        } catch { setStatus('Couldn’t remove the key.') }
      }}>Remove key</button>}
      {status && <p role="status">{status}</p>}
    </fieldset>
  )
}
