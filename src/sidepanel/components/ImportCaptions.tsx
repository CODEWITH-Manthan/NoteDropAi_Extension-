import { FileUp, X } from 'lucide-react'
import { useRef, useState } from 'react'

export function ImportCaptions({ onImport }: { onImport: (input: string) => boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const limit = 2_000_000

  async function load(file: File) {
    if (file.size > limit) return setError('Choose a caption file under 2 MB.')
    setReading(true)
    try {
      setText(await file.text())
      setError('')
    } catch {
      setError('Couldn’t open this file. Paste the text instead.')
    } finally {
      setReading(false)
    }
  }

  function submit() {
    if (onImport(text)) {
      dialog.current?.close()
      setText('')
      setError('')
    } else setError('No timed captions found. Include a timestamp such as 0:24 before the text.')
  }

  return (
    <>
      <button className="small-action" onClick={() => dialog.current?.showModal()}>
        <FileUp size={16} /> Import captions
      </button>
      <dialog ref={dialog} aria-labelledby="import-title">
        <div className="flex justify-between items-center mb-3">
          <h2 id="import-title">Import captions</h2>
          <button className="icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <p className="hint">Paste timestamped text or choose a VTT, SRT or TXT file for this video. This replaces the current captions and notes.</p>
        <input type="file" accept=".srt,.vtt,.txt" aria-label="Choose caption file" disabled={reading}
          onChange={event => {
            const file = event.target.files?.[0]
            if (file) void load(file)
            event.target.value = ''
          }} />
        <textarea aria-label="Timestamped captions" value={text} disabled={reading} maxLength={limit}
          placeholder={'0:00  First line…\n0:12  Next line…'}
          onChange={event => { setText(event.target.value); setError('') }} />
        {error && <p role="alert" className="text-sm mb-3">{error}</p>}
        <button className="primary" disabled={reading || !text.trim()} onClick={submit}>
          {reading ? 'Reading file…' : 'Use captions'}
        </button>
      </dialog>
    </>
  )
}
