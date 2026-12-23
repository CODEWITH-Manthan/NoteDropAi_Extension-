import { CircleHelp, Settings2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Preferences } from '../../types'
import type { AIConfig } from '../useAI'
import { AISettings } from './AISettings'

interface Props {
  ai: AIConfig
  preferences: Preferences
  update: (key: keyof Preferences, value: boolean) => void
  error: boolean
}

const settings = [
  ['showId', 'Show video ID'],
  ['copyTitle', 'Include title when copying a link'],
  ['reduceMotion', 'Reduce motion'],
] as const

export function Header({ preferences, update, error, ai }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<'Help' | 'Preferences' | null>(null)
  function open(name: NonNullable<typeof view>) {
    setView(name)
    dialog.current?.showModal()
  }
  return (
    <header className="flex items-center gap-1">
      <img width="35" height="35" className="-rotate-6" alt="" src="/icons/note-128.png" />
      <span className="wordmark ml-1">NoteDrop</span>
      <span className="ai">AI</span>
      <button className="icon ml-auto" title="Help" aria-label="Help" onClick={() => open('Help')}>
        <CircleHelp size={20} />
      </button>
      <button className="icon" title="Preferences" aria-label="Preferences" onClick={() => open('Preferences')}>
        <Settings2 size={21} />
      </button>
      <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => setView(null)}>
        <div className="flex items-center justify-between mb-4">
          <h2 id="dialog-title">{view}</h2>
          <button className="icon" aria-label="Close" title="Close" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {view === 'Preferences' ? (
          <>
            <AISettings config={ai} />
            {settings.map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3">
                {label}
                <input type="checkbox" checked={preferences[key]}
                  onChange={event => update(key, event.target.checked)} />
              </label>
            ))}
            {error && <p role="alert">Chrome couldn’t save your preferences on this device.</p>}
          </>
        ) : (
          <div className="grid gap-4 text-sm leading-relaxed text-neutral-300">
            <p>Open a video or Short on YouTube. Keep this panel open as you switch tabs or scroll through Shorts.</p>
            <p>Load or import captions, pick your language and select <strong>Generate AI notes</strong>. Check key facts with the timestamp buttons. Copy your notes before switching tabs or closing the panel.</p>
            <p>Ollama uses a downloaded model. Gemini sends the loaded text to Google only when you generate. Notes and captions stay in panel memory.</p>
          </div>
        )}
      </dialog>
    </header>
  )
}
