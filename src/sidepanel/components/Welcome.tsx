import { ArrowUpRight, Play } from 'lucide-react'
import mascot from '../mascot.svg'

export function Welcome({ browsing }: { browsing: boolean }) {
  return (
    <>
      <img className="mascot" width="320" height="212" src={mascot} alt="" />
      <h1>{browsing ? 'Pick a ' : 'Ready to '}
        <span className="accent">{browsing ? 'video' : 'learn?'}
          <svg viewBox="0 0 120 12" aria-hidden="true">
            <path d="M2 9 Q44 -2 118 5 Q47 4 15 10" stroke="currentColor" fill="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </span>
      </h1>
      <p className="description">
        {browsing ? 'Choose a video or Short in this tab. Its details will appear here automatically.'
          : 'Open a YouTube video or Short and it’ll show up here automatically.'}
      </p>
      <a className="primary" href={browsing ? 'https://www.youtube.com/shorts/' : 'https://www.youtube.com/'}
        target="_blank" rel="noreferrer">
        <span className="play"><Play size={12} fill="currentColor" strokeWidth={3} /></span>
        {browsing ? 'Explore Shorts' : 'Open YouTube'}
        <ArrowUpRight size={20} strokeWidth={2.5} />
      </a>
    </>
  )
}
