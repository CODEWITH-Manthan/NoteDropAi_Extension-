import { useEffect, useState } from 'react'
import type { Preferences } from '../types'

const defaults: Preferences = { showId: true, copyTitle: false, reduceMotion: false }

export function usePreferences() {
  const [preferences, set] = useState(defaults)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!globalThis.chrome?.storage?.local) return
    let mounted = true
    void chrome.storage.local.get(defaults).then(values => {
      if (mounted) set({
        showId: values.showId !== false,
        copyTitle: values.copyTitle === true,
        reduceMotion: values.reduceMotion === true,
      })
    }).catch(() => setError(true))
    return () => { mounted = false }
  }, [])

  function update(key: keyof Preferences, value: boolean) {
    set(previous => ({ ...previous, [key]: value }))
    if (globalThis.chrome?.storage?.local) {
      void chrome.storage.local.set({ [key]: value })
        .then(() => setError(false)).catch(() => setError(true))
    }
  }
  return { preferences, update, error }
}
