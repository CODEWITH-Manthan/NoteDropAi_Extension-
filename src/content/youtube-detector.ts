import type { CaptionRequest, TitleRequest } from '../types'
import { captions, seek } from './transcript-extractor'

// A SPA transition can leave the last player's heading in the DOM. Only
// prefer headings that belong to the requested video. The panel also has
// Chrome's tab title as a fallback if YouTube changes its markup.
function readTitle({ id, format }: TitleRequest): string | null {
  if (!/^[\w-]{11}$/.test(id)) return null
  if (format === 'Short') {
    if (location.pathname.split('/')[2] !== id) return null
    const active = document.querySelector('ytd-reel-video-renderer[is-active]')
    const link = active?.querySelector(`a[href="/shorts/${id}"]`)
    return link?.closest('h2')?.textContent ?? document.title
  }

  if (new URL(location.href).searchParams.get('v') !== id) return null
  const player = document.querySelector(`ytd-watch-flexy[video-id="${id}"]`)
  return player?.querySelector('ytd-watch-metadata h1, h1.title')?.textContent?.trim()
    || document.title
}

chrome.runtime.onMessage.addListener((message: TitleRequest | CaptionRequest, _sender, reply) => {
  if (message?.type === 'read-title') reply(readTitle(message))
  if (message?.type === 'captions') {
    void captions(message.id, message.open, message.collect).then(reply, () => reply({ error: 'unavailable' }))
    return true
  }
  if (message?.type === 'seek') reply(seek(message.id, message.seconds))
})

// The Tabs API covers history changes. These events also catch late player
// updates without an always-on DOM observer or timer in every YouTube tab.
function notifyPanel() {
  if (chrome.runtime.id) {
    void chrome.runtime.sendMessage({ type: 'youtube-updated' }).catch(() => {
      // No receiver is expected while the panel is closed.
    })
  }
}

document.addEventListener('yt-navigate-finish', notifyPanel)
document.addEventListener('yt-page-data-updated', notifyPanel)
window.addEventListener('pageshow', notifyPanel)
