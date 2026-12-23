import { ArrowDown, ChartBar, Copy, LoaderCircle, Play, Sparkles, Workflow } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Cue, Video } from '../../types'
import { makeNotes } from '../../services/ai/AIManager'
import { languages, type Language, type Lesson } from '../../services/ai/lesson'
import { connect, explainError, type Settings } from '../../services/ai/providers'
import { timeLabel } from '../../services/transcript/TranscriptService'

type Props = {
  video: Video
  settings: Settings
  groups: Cue[]
  jump: (seconds: number) => void
}

function Visuals({ lesson, jump }: { lesson: Lesson; jump: Props['jump'] }) {
  const { steps, cards, bars, unit } = lesson
  const flow = steps.length > 1
  const nodes = flow ? steps : cards.map(card => card.title)
  const peak = Math.max(...bars.map(bar => bar.value))
  return (
    <>
      {nodes.length > 1 && <figure className="visual">
        <figcaption><Workflow size={18} />{flow ? 'How it works' : 'Key ideas'}</figcaption>
        <ol className={flow ? 'flow' : 'branches'}>
          {nodes.map((label, index) => (
            <li key={index}>
              {flow && index > 0 && <ArrowDown aria-hidden="true" className="mx-auto" size={19} />}
              <span>{label}</span>
            </li>
          ))}
        </ol>
      </figure>}
      {bars.length > 0 && <figure className="visual">
        <figcaption><ChartBar size={18} />Comparison · {unit}</figcaption>
        {bars.map(bar => (
          <button className="bar" key={bar.label} onClick={() => jump(bar.start)} title={'Jump to ' + timeLabel(bar.start)}>
            <span className="flex justify-between gap-2"><span>{bar.label}</span><strong>{bar.value} {unit}</strong></span>
            <span className="track"><span style={{ width: (bar.value / peak * 100) + '%' }} /></span>
          </button>
        ))}
      </figure>}
    </>
  )
}

export function AINotes({ video, settings, groups, jump }: Props) {
  const [language, setLanguage] = useState<Language>('English')
  const [lesson, setLesson] = useState<Lesson>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  function cancel() {
    active.current?.abort()
    setProgress('')
  }

  async function generate() {
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setError('')
    setCopied(false)
    setProgress('Connecting to ' + settings.provider + '…')
    try {
      const key = settings.provider === 'Gemini' ? (await chrome.storage.session.get('geminiKey')).geminiKey : undefined
      const provider = await connect(settings, signal, key, { purpose: 'generate', progress: setProgress })
      signal.throwIfAborted()
      const data = await makeNotes(provider, groups, language, signal, setProgress)
      if (!signal.aborted) setLesson(data)
    } catch (error) {
      if (!signal.aborted) setError(explainError(error))
    } finally {
      if (!signal.aborted) setProgress('')
    }
  }

  async function copy() {
    if (!lesson) return
    try {
      await navigator.clipboard.writeText([
        video.title, video.url, lesson.summary, lesson.steps.join(' → '),
        ...lesson.bars.map(bar => bar.label + ' · ' + bar.value + ' ' + lesson.unit),
        ...lesson.cards.map(card => timeLabel(card.start) + '  ' + card.title + '\n' + card.explanation),
      ].filter(Boolean).join('\n\n'))
      setCopied(true)
    } catch {
      setError('Couldn’t access the clipboard. Select the notes to copy them manually.')
    }
  }

  return (
    <div className="ai-notes">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="language">Explain in</label>
        <select id="language" value={language} disabled={!!progress} onChange={event => {
          setLanguage(event.target.value as Language)
          setLesson(undefined)
          setError('')
        }}>
          {languages.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      {!lesson && !progress && <p className="hint">Get a simple explanation, a diagram when useful and short revision cards.</p>}
      {progress ? <div className="working">
        <p role="status"><LoaderCircle className="animate-spin shrink-0" size={19} />{progress}</p>
        <button className="small-action" onClick={cancel}>Cancel</button>
      </div> : <div className="flex flex-wrap gap-2">
        <button className={lesson ? 'small-action grow' : 'primary'} onClick={generate} data-generate>
          <Sparkles size={18} /> {lesson ? 'Regenerate' : 'Generate AI notes'}
        </button>
        {lesson && <button className="small-action grow" onClick={copy}><Copy size={16} /> {copied ? 'Copied' : 'Copy notes'}</button>}
      </div>}
      <p className="hint">{settings.provider === 'Ollama' ? 'Local · ' + settings.model : 'Gemini · Generating sends loaded text to Google'}</p>
      {error && <p className="notice" role="alert">{error}</p>}
      {lesson && <>
        <article className="takeaway" role="status">
          <strong>In a nutshell</strong>
          <p dir="auto">{lesson.summary}</p>
        </article>
        <Visuals lesson={lesson} jump={jump} />
        <h2>Quick revision</h2>
        <ol className="excerpts">
          {lesson.cards.map((card, index) => (
            <li key={index} data-kind={card.kind}>
              <div className="flex items-center justify-between gap-2">
                <strong>{card.kind}</strong>
                <button className="stamp" title={'Jump to ' + timeLabel(card.start)} onClick={() => jump(card.start)}>
                  <Play size={11} fill="currentColor" />{timeLabel(card.start)}
                </button>
              </div>
              <h3>{card.title}</h3>
              <p dir="auto">{card.explanation}</p>
            </li>
          ))}
        </ol>
        <p className="hint">AI can make mistakes. Check important details using the timestamps.</p>
      </>}
    </div>
  )
}
