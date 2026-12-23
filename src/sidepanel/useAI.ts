import { useEffect, useState } from 'react'
import { defaults, settingsSchema, type Settings } from '../services/ai/providers'

export function useAI() {
  const [settings, setSettings] = useState(defaults)
  const [hasKey, setHasKey] = useState(false)
  useEffect(() => {
    if (!globalThis.chrome?.storage) return
    void Promise.all([chrome.storage.local.get('ai'), chrome.storage.session.get('geminiKey')])
      .then(([stored, session]) => {
        const config = settingsSchema.safeParse(stored.ai)
        if (config.success) setSettings(config.data)
        setHasKey(Boolean(session.geminiKey))
      }).catch(() => setHasKey(false))
  }, [])

  async function save(next: Settings, key: string, clear: boolean) {
    if (!settingsSchema.safeParse(next).success) throw new Error('Check the model name and loopback address.')
    if (!globalThis.chrome?.storage) throw new Error('Open Preferences in the installed extension.')
    if (clear) {
      await chrome.storage.session.remove('geminiKey')
      setHasKey(false)
    } else if (key) {
      await chrome.storage.session.set({ geminiKey: key })
      setHasKey(true)
    }
    await chrome.storage.local.set({ ai: next })
    setSettings(next)
  }
  return { settings, hasKey, save }
}

export type AIConfig = ReturnType<typeof useAI>
