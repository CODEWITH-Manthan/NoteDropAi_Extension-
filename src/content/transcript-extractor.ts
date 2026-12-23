import type { CaptionResult, CaptionRow, Cue } from '../types'

// Read only the current player's cues or the transcript YouTube renders for the viewer.
// No private player APIs, credentials, remote requests or changes to the caption language.
function playerScope(id: string): Element | null {
  if (!/^[\w-]{11}$/.test(id)) return null
  if (location.pathname.startsWith('/shorts/')) {
    if (location.pathname.split('/')[2] !== id) return null
    const reel = document.querySelector('ytd-reel-video-renderer[is-active]')
    const link = reel?.querySelector('h2 a[href^="/shorts/"]')
    if (link && !link.getAttribute('href')?.startsWith('/shorts/' + id)) return null
    return reel ?? (document.querySelector('ytd-reel-video-renderer, ytd-watch-flexy') ? null : document.body)
  }
  if (location.pathname !== '/watch' || new URL(location.href).searchParams.get('v') !== id) return null
  const watch = document.querySelector('ytd-watch-flexy[video-id]:not([hidden])')
  if (watch && watch.getAttribute('video-id') !== id) return null
  if (!watch && document.querySelector('ytd-reel-video-renderer[is-active]')) return null
  return watch ?? document.body
}

function player(scope: Element) {
  return scope.querySelector<HTMLVideoElement>('video.html5-main-video, #movie_player video')
    ?? scope.querySelector('video')
}

function loadedCues(video: HTMLVideoElement): Cue[] {
  const tracks = Array.from(video.textTracks).filter(track =>
    (track.kind === 'subtitles' || track.kind === 'captions') && track.cues?.length)
  const track = tracks.find(t => t.mode === 'showing') ?? tracks[0]
  if (!track?.cues) return []
  return Array.from(track.cues).flatMap(cue => {
    if (!(cue instanceof VTTCue)) return []
    const text = cue.getCueAsHTML().textContent?.trim()
    return text ? [{ start: cue.startTime, end: cue.endTime, text }] : []
  })
}

const segmentSelector = 'transcript-segment-view-model, yt-transcript-segment-view-model, ytd-transcript-segment-renderer'

function renderedRows(scope: Element) {
  const rows: CaptionRow[] = []
  for (const segment of scope.querySelectorAll(segmentSelector)) {
    if (segment.closest('[hidden], [aria-hidden="true"], [visibility="ENGAGEMENT_PANEL_VISIBILITY_HIDDEN"]')) continue
    const time = segment.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp, #timestamp')
    const body = segment.querySelector('.segment-text, .ytwTranscriptSegmentViewModelText, #segment-text')
      ?? Array.from(segment.querySelectorAll('span[role="text"]')).find(node => !time?.contains(node) && !node.contains(time))
    if (!time?.textContent || !body?.textContent || !body.getClientRects().length) continue
    rows.push({ start: time.textContent.trim(), text: body.textContent })
  }
  return rows
}

function showTranscript(scope: Element) {
  // Only invoked by the panel's explicit Get notes action.
  const findButton = () => scope.querySelector<HTMLButtonElement>(
    'ytd-video-description-transcript-section-renderer button, button[aria-label="Show transcript" i]',
  ) ?? Array.from(scope.querySelectorAll('button')).find(button =>
    button.textContent?.trim().toLowerCase() === 'show transcript')
  if (!findButton()) scope.querySelector<HTMLElement>('ytd-watch-metadata #description-inline-expander #expand')?.click()
  const button = findButton()
  if (!button || button.disabled || button.getAttribute('aria-expanded') === 'true') return false
  button.click()
  return true
}

export function captions(id: string, open: boolean): CaptionResult {
  const scope = playerScope(id)
  if (!scope || scope.querySelector('.ad-showing')) return { error: 'loading' }
  const video = player(scope)
  if (video?.error?.code === MediaError.MEDIA_ERR_NETWORK) return { error: 'offline' }
  if (scope.querySelector('ytd-player-error-message-renderer:not([hidden]), .ytp-error-content-wrap:not(:empty)')?.getClientRects().length) {
    return { error: 'restricted' }
  }
  const rows = renderedRows(scope)
  if (rows.length) return { source: 'panel', rows }
  const cues = video ? loadedCues(video) : []
  if (cues.length) return { source: 'track', rows: cues }
  if (!navigator.onLine) return { error: 'offline' }
  if (open && showTranscript(scope)) return { error: 'loading' }
  return { error: 'unavailable' }
}

export function seek(id: string, seconds: number): boolean {
  const scope = playerScope(id)
  if (!scope || scope.querySelector('.ad-showing') || !Number.isFinite(seconds) || seconds < 0) return false
  const video = player(scope)
  if (!video || video.error || seconds > video.duration) return false
  video.currentTime = seconds
  return true
}
