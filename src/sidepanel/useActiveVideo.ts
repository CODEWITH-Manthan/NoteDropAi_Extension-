import { useEffect, useState } from 'react'
import type { Page, TitleRequest } from '../types'
import { cleanTitle, identifyPage } from './video'

export function useActiveVideo() {
  const [page, setPage] = useState<Page>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!globalThis.chrome?.tabs) {
      setPage({ kind: 'outside' })
      return
    }

    let revision = 0
    let activeId: number | undefined
    let lastUrl: string | undefined
    let lastTitle: string | null = null
    let staleTitle: string | null = null
    let retry: number | undefined

    async function read() {
      const request = ++revision
      window.clearTimeout(retry)
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
        if (request !== revision || !tab) return
        const next = identifyPage(tab)
        if (tab.id !== activeId) {
          activeId = tab.id
          lastUrl = undefined
          staleTitle = null
        }

        if (next.kind === 'video' && tab.id !== undefined) {
          const video = next.video
          if (lastUrl && lastUrl !== video.url) staleTitle = lastTitle
          lastUrl = video.url
          const message: TitleRequest = { type: 'read-title', id: video.id, format: video.format }
          // Tabs opened before installation may not have the content script.
          const response: unknown = await chrome.tabs.sendMessage(tab.id, message).catch(() => null)
          if (request !== revision) return
          const heading = typeof response === 'string' ? cleanTitle(response) : null
          const title = heading && heading !== staleTitle ? heading : video.title
          video.title = title === staleTitle ? null : title
          if (video.title) staleTitle = null
          if (staleTitle) {
            // Two uploads can legitimately share a title. Recheck once after navigation.
            retry = window.setTimeout(() => {
              staleTitle = null
              void read()
            }, 1500)
          }
        } else {
          lastUrl = tab.url
          staleTitle = null
        }
        lastTitle = cleanTitle(tab.title)
        setPage(next)
      } catch {
        if (request === revision) setPage({ kind: 'error' })
      }
    }

    const updated: Parameters<typeof chrome.tabs.onUpdated.addListener>[0] = (id, change, tab) => {
      if ((id === activeId || tab.active) && (change.status || 'url' in change || 'title' in change)) {
        void read()
      }
    }
    const signaled = (message: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.tab?.id === activeId && (message as { type?: string })?.type === 'youtube-updated') {
        void read()
      }
    }
    chrome.tabs.onActivated.addListener(read)
    chrome.tabs.onReplaced.addListener(read)
    chrome.tabs.onUpdated.addListener(updated)
    chrome.runtime.onMessage.addListener(signaled)
    void read()
    return () => {
      revision++
      window.clearTimeout(retry)
      chrome.tabs.onActivated.removeListener(read)
      chrome.tabs.onReplaced.removeListener(read)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.runtime.onMessage.removeListener(signaled)
    }
  }, [attempt])

  return { page, retry: () => setAttempt(value => value + 1) }
}
