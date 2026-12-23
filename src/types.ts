export type Video = {
  tabId: number
  id: string
  format: 'Video' | 'Short'
  title: string | null
  url: string
}

export type Page =
  | { kind: 'loading' | 'outside' | 'browsing' | 'error' }
  | { kind: 'video'; video: Video }

export type TitleRequest = {
  type: 'read-title'
  id: string
  format: Video['format']
}

export type Preferences = {
  showId: boolean
  copyTitle: boolean
  reduceMotion: boolean
}

export type Cue = { start: number; end?: number; text: string }
export type CaptionRow = Omit<Cue, 'start'> & { start: number | string }
export type CaptionRequest =
  | { type: 'captions'; id: string; open: boolean; collect: boolean }
  | { type: 'seek'; id: string; seconds: number }

export type CaptionResult =
  | { source: 'track' | 'panel'; rows: CaptionRow[]; duration?: number; interrupted?: boolean; needsCollection?: boolean }
  | { error: 'unavailable' | 'restricted' | 'offline' | 'loading' | 'disconnected' }
