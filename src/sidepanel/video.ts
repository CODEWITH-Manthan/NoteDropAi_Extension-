import type { Page } from '../types'

const hosts = new Set(['www.youtube.com', 'm.youtube.com', 'youtube.com'])

export function cleanTitle(raw?: string): string | null {
  const title = raw?.replace(/^\(\d+\)\s*/, '').replace(/\s+-\s+YouTube\s*$/, '')
    .replace(/\s+/g, ' ').trim()
  if (!title || title === 'YouTube' || title === 'YouTube Shorts') return null
  // A loading or blocked page can expose its address as the tab title.
  return /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\//i.test(title) ? null : title
}

export function identifyPage(tab: Pick<chrome.tabs.Tab, 'id' | 'url' | 'title'>): Page {
  if (!tab.url) return { kind: 'outside' }
  const url = new URL(tab.url)
  if (url.protocol !== 'https:' || !hosts.has(url.hostname)) return { kind: 'outside' }

  const short = /^\/shorts\/([\w-]{11})\/?$/.exec(url.pathname)
  const id = short?.[1] ?? (url.pathname === '/watch' ? url.searchParams.get('v') : null)
  if (!id || !/^[\w-]{11}$/.test(id) || tab.id === undefined) return { kind: 'browsing' }

  return {
    kind: 'video',
    video: {
      tabId: tab.id,
      id,
      format: short ? 'Short' : 'Video',
      title: cleanTitle(tab.title),
      url: 'https://www.youtube.com/' + (short ? 'shorts/' + id : 'watch?v=' + id),
    },
  }
}
