import { Captions, Copy, LoaderCircle, Play, RefreshCw, StickyNote } from 'lucide-react'
import { useEffect, useState } from 'react'
import { timeLabel } from '../../services/transcript/TranscriptService'
import type { CaptionRequest, Video } from '../../types'
import { useTranscript } from '../useTranscript'
import { ImportCaptions } from './ImportCaptions'
import { AINotes } from './AINotes'
import type { Settings } from '../../services/ai/providers'

const issues = {
  unavailable: 'No captions are visible yet. Load captions to open YouTube’s transcript, then generate AI notes.',
  missing: 'Couldn’t read any captions. Choose Show transcript in the video description, then try again. If the option is missing, import a caption file below.',
  restricted: 'YouTube can’t play this video here. Check video access in the player before trying again.',
  offline: 'There’s a network issue. Check your connection or import captions from a file.',
  loading: 'The player isn’t ready. Wait for the video or ad to finish loading, then try again.',
  disconnected: 'Refresh the YouTube tab to connect the updated extension, then try again.',
  empty: 'The captions contain no readable timestamped lines. Check the transcript or import a caption file.',
}

const sources = { track: 'Player captions', panel: 'Visible YouTube transcript', import: 'Imported captions' }

export function TranscriptWorkspace({ video, settings }: { video: Video; settings: Settings }) {
  const { result, problem, loading, refresh, importText, collect } = useTranscript(video)
  const [full, setFull] = useState(false)
  const [limit, setLimit] = useState(30)
  const [notice, setNotice] = useState('')
  const rows = result?.data.groups
  const cues = result?.data.cues
  const last = cues?.at(-1)
  const end = last?.end ?? last?.start ?? 0
  const possibleGap = cues?.some((cue, i) => {
    const previous = cues[i - 1]
    return cue.start - (previous?.end ?? previous?.start ?? 0) > 45
  }) || (result?.duration ?? end) - end > 45

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timeout)
  }, [notice])

  function select(transcript: boolean) {
    setFull(transcript)
    setNotice('')
    setLimit(30)
  }

  async function jump(seconds: number) {
    const message: CaptionRequest = { type: 'seek', id: video.id, seconds }
    const ok = await chrome.tabs.sendMessage(video.tabId, message).catch(() => false)
    setNotice(ok ? 'Jumped to ' + timeLabel(seconds) : 'Can’t jump yet. Check the video player and try again.')
  }

  async function copy() {
    if (!rows?.length) return
    const lines = rows.map(row => timeLabel(row.start) + '  ' + row.text)
    try {
      await navigator.clipboard.writeText([video.title, video.url, ...lines].filter(Boolean).join('\n'))
      setNotice('Transcript copied')
    } catch {
      setNotice('Clipboard unavailable. Select the text to copy it manually.')
    }
  }

  return (
    <section className="study" aria-label="Video notes">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2"><StickyNote color="#f9e547" size={21} /> Study notes</h2>
        {result && result.source !== 'panel' && <button className="icon" title="Refresh from YouTube" aria-label="Refresh from YouTube"
          disabled={loading} onClick={() => { setNotice(''); refresh() }}><RefreshCw size={17} /></button>}
      </div>
      {loading && <p role="status" className="flex gap-2 items-center hint">
        <LoaderCircle size={18} className="animate-spin" /> Collecting video captions…
      </p>}
      {problem && <p role="status" className="hint">{issues[problem]}</p>}
      {!result && <>
        <button className="primary" disabled={loading} onClick={refresh}>
          <Captions size={22} /> Load captions
        </button>
        {video.format === 'Short' && <a className="small-action" target="_blank" rel="noreferrer"
          href={'https://www.youtube.com/watch?v=' + video.id}>Open as a regular video ↗</a>}
      </>}
      {result && rows && <>
        <div className="switch" role="group" aria-label="Reading view">
          <button aria-pressed={!full} onClick={() => select(false)}>AI notes</button>
          <button aria-pressed={full} onClick={() => select(true)}>Transcript</button>
        </div>
        <div className="hint">
          {sources[result.source]} · {result.data.cues.length} {result.data.cues.length === 1 ? 'timed line' : 'timed lines'}
          <p>Captions from {timeLabel(result.data.cues[0]!.start)} to {timeLabel(end)}
            {result.duration ? ' of ' + timeLabel(result.duration) : ''}</p>
          {collect && <p>Generating notes will first scroll through YouTube’s transcript to collect more lines.</p>}
          {(possibleGap || result.interrupted) && <p className="text-yellow-300">Captions may be incomplete. Notes can only cover loaded lines. Try loading again or import full captions.</p>}
        </div>
        {result.source === 'panel' && !full && <button className="small-action" disabled={loading}
          onClick={() => { setNotice(''); refresh() }}><RefreshCw size={15} /> Load full transcript</button>}
        {notice && <p role="status" className="notice">{notice}</p>}
        <div hidden={full || loading}>
          <AINotes key={JSON.stringify([settings, result.revision])} settings={settings} groups={rows} collect={collect} video={video} jump={jump} />
        </div>
        {full && <>
        <div className="flex flex-wrap gap-2">
          <button className="small-action grow" onClick={copy}><Copy size={16} /> Copy transcript</button>
          {result.source === 'panel' && <button className="small-action grow" disabled={loading}
            onClick={() => { setNotice(''); refresh() }}><RefreshCw size={15} /> Add visible lines</button>}
        </div>
        <ol className="passages">
          {rows.slice(0, limit).map((row, i) => (
            <li key={i}>
              <div className="flex items-center justify-between gap-2">
                <button className="stamp" title={'Jump to ' + timeLabel(row.start)} onClick={() => jump(row.start)}>
                  <Play size={11} fill="currentColor" /> {timeLabel(row.start)}
                </button>
              </div>
              <p dir="auto">{row.text}</p>
            </li>
          ))}
        </ol>
        {rows.length > limit && <button className="small-action" onClick={() => setLimit(n => n + 30)}>Show more</button>}
        </>}
      </>}
      <ImportCaptions onImport={text => {
        if (!importText(text)) return false
        select(false)
        return true
      }} />
      {result && <p className="hint">Copy notes before changing captions, switching tabs or closing this panel.</p>}
    </section>
  )
}
