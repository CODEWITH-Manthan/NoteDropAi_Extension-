import { motion, useReducedMotion } from 'framer-motion'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { Header } from './components/Header'
import { Topics } from './components/Topics'
import { TranscriptWorkspace } from './components/TranscriptWorkspace'
import { VideoInfo } from './components/VideoInfo'
import { Welcome } from './components/Welcome'
import { useActiveVideo } from './useActiveVideo'
import { usePreferences } from './usePreferences'
import { useAI } from './useAI'

const status = {
  outside: 'Waiting for a video',
  browsing: 'YouTube connected',
  loading: 'Checking active tab',
  error: 'Connection issue',
  video: 'Video detected',
}

export function App() {
  const { page, retry } = useActiveVideo()
  const settings = usePreferences()
  const ai = useAI()
  const reduced = useReducedMotion() || settings.preferences.reduceMotion
  return (
    <div className="panel" data-reduced={Boolean(reduced)}>
      <Header {...settings} ai={ai} />
      <main className={page.kind === 'video' ? 'watch' : undefined}>
        <motion.section key={page.kind === 'video' ? page.video.tabId + page.video.url : page.kind}
          initial={reduced ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
          className="hero">
          {page.kind === 'loading' && <LoaderCircle className="animate-spin mx-auto" aria-hidden="true" />}
          {page.kind === 'error' && <>
            <h1>Can’t read this tab</h1>
            <button className="primary mt-6" onClick={retry}><RefreshCw size={18} /> Try again</button>
          </>}
          {(page.kind === 'outside' || page.kind === 'browsing') && <Welcome browsing={page.kind === 'browsing'} />}
          {page.kind === 'video' && <>
            <VideoInfo video={page.video} preferences={settings.preferences} />
            <TranscriptWorkspace video={page.video} settings={ai.settings} />
          </>}
        </motion.section>
        {page.kind !== 'video' && <Topics />}
      </main>
      <footer className="flex items-center justify-between">
        <span role="status" className="flex items-center gap-2">
          <span className="dot" data-active={page.kind === 'video' || page.kind === 'browsing'} />
          {status[page.kind]}
        </span>
        <span>v{globalThis.chrome?.runtime?.getManifest?.().version ?? '0.3.0'}</span>
      </footer>
    </div>
  )
}
