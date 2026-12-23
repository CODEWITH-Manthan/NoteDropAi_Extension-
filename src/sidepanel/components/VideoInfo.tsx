import { Check, Link2, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Preferences, Video } from '../../types'

export function VideoInfo({ video, preferences }: { video: Video; preferences: Preferences }) {
  const [copy, setCopy] = useState<'idle' | 'done' | 'error'>('idle')
  useEffect(() => {
    if (copy !== 'done') return
    const timeout = window.setTimeout(() => setCopy('idle'), 2200)
    return () => window.clearTimeout(timeout)
  }, [copy])

  async function copyLink() {
    try {
      const text = preferences.copyTitle && video.title ? video.title + '\n' + video.url : video.url
      await navigator.clipboard.writeText(text)
      setCopy('done')
    } catch {
      setCopy('error')
    }
  }

  return (
    <>
      <article className="video-note">
        <div className="flex items-center gap-2 font-bold text-sm">
          <span className="play"><Play size={11} fill="currentColor" /></span>
          YouTube {video.format}
          <button onClick={copyLink} className="copy-link ml-auto" aria-live="polite">
            {copy === 'done' ? <><Check size={15} /> Link copied</> : <><Link2 size={15} /> Copy link</>}
          </button>
        </div>
        <h1 dir="auto">{video.title ?? 'Title unavailable'}</h1>
        {preferences.showId && <p className="font-mono text-sm">ID · {video.id}</p>}
      </article>
      {copy === 'error' && <p role="alert" className="mt-4 text-sm">
        Copy unavailable. Select this link to copy it manually.
        <span className="block break-all select-all mt-1">{video.url}</span>
      </p>}
    </>
  )
}
