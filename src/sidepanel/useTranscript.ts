import { useEffect, useState } from 'react'
import type { CaptionRequest, CaptionResult, Video } from '../types'
import { parseCaptions, prepareTranscript } from '../services/transcript/TranscriptService'

type Data = NonNullable<ReturnType<typeof prepareTranscript>>
type Source = 'panel' | 'track' | 'import'
type Result = { source: Source; data: Data; revision: number; duration?: number; interrupted?: boolean; needsCollection?: boolean }
type Problem = Extract<CaptionResult, { error: string }>['error'] | 'empty' | 'missing'

function readResult(response: Extract<CaptionResult, { rows: unknown }>, previous?: Result): Result | undefined {
  const { rows, ...metadata } = response
  let data = prepareTranscript(rows)
  if (previous?.source === 'panel' && response.source === 'panel' && data) {
    // Re-read overlapping timestamps as a unit so repeated scrolling
    // cannot duplicate previously cleaned rolling captions.
    const incoming = new Set(data.cues.map(cue => cue.start))
    const retained = previous.data.cues.filter(cue => !incoming.has(cue.start))
    data = prepareTranscript([...retained, ...data.cues])
  }
  if (data) return { ...metadata, data, revision: (previous?.revision ?? 0) + 1 }
}

export function useTranscript({ tabId, id }: Video) {
  const [request, setRequest] = useState<{ open: boolean } | null>({ open: false })
  const [result, setResult] = useState<Result>()
  const [problem, setProblem] = useState<Problem>()

  useEffect(() => {
    if (!request) return
    const { open } = request
    let cancelled = false
    let timer: number | undefined
    let tries = 0
    let opening = false
    async function read() {
      const message: CaptionRequest = { type: 'captions', id, open: open && tries === 0, collect: open }
      const response = await chrome.tabs.sendMessage<CaptionRequest, CaptionResult>(tabId, message)
        .catch(() => undefined)
      if (cancelled) return

      if (response && 'rows' in response) {
        const next = readResult(response, result)
        if (next) {
          setResult(next)
          setProblem(undefined)
        } else setProblem('empty')
      } else {
        const error = response?.error ?? 'disconnected'
        opening ||= error === 'loading'
        if (!['restricted', 'offline'].includes(error) && ++tries < (opening ? 14 : 4)) {
          timer = window.setTimeout(read, 500)
          return
        }
        setProblem(open && error === 'unavailable' ? 'missing' : error)
      }
      setRequest(null)
    }
    void read()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [request, id, tabId, result])

  // Opening the side panel alone must not move YouTube's transcript.
  // Complete a virtualized list on Generate, keeping the active job mounted.
  async function collect(signal: AbortSignal) {
    const message: CaptionRequest = { type: 'captions', id, open: false, collect: true }
    const response = await chrome.tabs.sendMessage<CaptionRequest, CaptionResult>(tabId, message).catch(() => undefined)
    signal.throwIfAborted()
    const next = response && 'rows' in response && response.source === 'panel' && readResult(response, result)
    if (!next || !result) throw new Error('Couldn’t collect the transcript. Load captions again or import a caption file.')
    setResult({ ...next, revision: result.revision })
    if (next.interrupted) throw new Error('Transcript collection stopped early. Check the loaded range before generating again.')
    return next.data.groups
  }

  function importText(input: string) {
    const data = prepareTranscript(parseCaptions(input))
    if (!data) return false
    setRequest(null)
    setProblem(undefined)
    setResult({ source: 'import', data, revision: (result?.revision ?? 0) + 1 })
    return true
  }

  return {
    result, problem, importText,
    collect: result?.needsCollection ? collect : undefined,
    loading: request !== null,
    refresh: () => { setProblem(undefined); setRequest({ open: true }) },
  }
}
