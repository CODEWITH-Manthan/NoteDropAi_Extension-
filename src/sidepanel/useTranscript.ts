import { useEffect, useState } from 'react'
import type { CaptionRequest, CaptionResult, Video } from '../types'
import { parseCaptions, prepareTranscript } from '../services/transcript/TranscriptService'

type Data = NonNullable<ReturnType<typeof prepareTranscript>>
type Source = 'panel' | 'track' | 'import'
type Result = { source: Source; data: Data; revision: number }
type Problem = Extract<CaptionResult, { error: string }>['error'] | 'empty' | 'missing'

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
      const message: CaptionRequest = { type: 'captions', id, open: open && tries === 0 }
      const response = await chrome.tabs.sendMessage<CaptionRequest, CaptionResult>(tabId, message)
        .catch(() => undefined)
      if (cancelled) return

      if (response && 'rows' in response) {
        // YouTube can virtualize long transcripts. Manual updates keep earlier
        // timestamps while the reader scrolls through subsequent sections.
        let data = prepareTranscript(response.rows)
        if (result?.source === 'panel' && response.source === 'panel' && data) {
          // Re-read overlapping timestamps as a unit so repeated scrolling
          // cannot duplicate previously cleaned rolling captions.
          const incoming = new Set(data.cues.map(cue => cue.start))
          const retained = result.data.cues.filter(cue => !incoming.has(cue.start))
          data = prepareTranscript([...retained, ...data.cues])
        }
        if (data) {
          setResult({ source: response.source, data, revision: (result?.revision ?? 0) + 1 })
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
    loading: request !== null,
    refresh: () => { setProblem(undefined); setRequest({ open: true }) },
  }
}
