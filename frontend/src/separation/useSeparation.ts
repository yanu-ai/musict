import { useEffect, useRef, useState } from 'react'
import type { AudioEngine } from '../audio/engine'
import {
  getAutoSeparate,
  getChunkSeconds,
  getOnlineLimitAt,
  listRecents,
  setAutoSeparate,
  setChunkSeconds,
  setOnlineLimitAt,
} from '../lib/storage'
import { loadStems, saveStems } from '../lib/stemStorage'
import { UserError, type Range, type Track } from '../lib/types'
import { BrowserSeparator } from './browserSeparator'
import { chunkCount, SAMPLE_RATE } from './chunks'
import { OnlineError, OnlineSeparator, type OnlineFailure } from './onlineSeparator'
import type { Progress, SeparationJob, Stems } from './separator'
import { ChunkTimer, isSlow, minutesLeft } from './speed'

/** What the Stems panel shows. */
export type SeparationStatus =
  /** Not possible for this track (no file, or too long). `reason` is shown if set. */
  | { kind: 'unavailable'; reason: string | null }
  | { kind: 'idle' }
  /** Looking for this song's saved stems, and loading them. */
  | { kind: 'restoring' }
  /** Waiting for the one-time OK to download the model. */
  | { kind: 'confirm'; bytes: number }
  /** `loopReady`: the current loop's stems are playable (false right after the loop moves). */
  | { kind: 'running'; phase: Progress['phase']; fraction: number; hasLoop: boolean; loopReady: boolean }
  /** `notSaved`: the stems play, but couldn't be kept for next time. */
  | { kind: 'done'; notSaved?: boolean }
  | { kind: 'error'; message: string }

/** On slow computers only: the faster online option, next to the job running in the browser. */
export type OnlineStatus =
  /** Asking. Nothing is uploaded unless they say yes. `minutes`: what's left on this computer. */
  | { kind: 'offer'; minutes: number }
  | { kind: 'working'; phase: Progress['phase'] }
  | { kind: 'failed'; reason: OnlineFailure }
  | { kind: 'declined' }

type Job = {
  id: number
  controller: AbortController
  handle: SeparationJob
  /** Ends the job with these stems, from whichever side finished first. */
  finish: (stems: Stems) => Promise<void>
  fail: (message: string) => void
  /** Set while the online GPU is working on it too. */
  online?: boolean
  /** The browser's error, held back while the online GPU may still succeed. */
  browserError?: string
}

type RunningStored = { kind: 'running'; phase: Progress['phase']; fraction: number }
/**
 * Status as stored, tagged with the track it belongs to, so a new track starts fresh. Every
 * opening makes a new Track object: compare those, not ids, or reopening a song looks done.
 */
type Stored = (Exclude<SeparationStatus, { kind: 'unavailable' | 'running' }> | RunningStored) & { track: Track }

/**
 * How long to hide the online offer after its free runs ran out. The song is uploaded before
 * the Space says so, so offering it again straight away would upload songs for nothing.
 */
const HIDE_AFTER_LIMIT_MS = 3 * 60 * 60_000

const loopKey = (loop: Range | null) => (loop ? `${loop.start}-${loop.end}` : null)

type Options = {
  engine: AudioEngine
  track: Track | null
  /** The active loop, separated first. */
  loop: Range | null
  /** Called when a track's first stems are playable (e.g. to switch the mixer on). */
  onStemsReady: () => void
}

/**
 * Runs stem separation for the open file: on request (with a one-time download OK),
 * or automatically once the user has allowed it. The loop goes first and is playable
 * early; moving the loop moves the work; opening another track cancels.
 */
export function useSeparation({ engine, track, loop, onStemsReady }: Options) {
  const [separator] = useState(() => new BrowserSeparator())
  const [stored, setStored] = useState<Stored | null>(null)
  /** Track whose stems are (at least partly) loaded in the engine. */
  const [loadedFor, setLoadedFor] = useState<Track | null>(null)
  const [autoSeparate, setAuto] = useState(false)
  /** Track we've finished looking up saved stems for. Nothing separates before that. */
  const [lookedUp, setLookedUp] = useState<Track | null>(null)
  /** The loop whose stems were last made playable. */
  const [readyLoop, setReadyLoop] = useState<string | null>(null)
  const [onlineSeparator] = useState(() => new OnlineSeparator())
  const [online, setOnline] = useState<{ track: Track; status: OnlineStatus } | null>(null)
  const job = useRef<Job | null>(null)
  const jobCounter = useRef(0)
  const latest = useRef({ loop, onStemsReady })
  useEffect(() => {
    latest.current = { loop, onStemsReady }
  })

  const eligible = track?.source === 'file' && track.duration > 0
  const tooLong = eligible && track.duration > separator.maxDuration
  const status: SeparationStatus = !eligible
    ? { kind: 'unavailable', reason: null }
    : tooLong
      ? { kind: 'unavailable', reason: `Stems work on songs up to ${separator.maxDuration / 60} minutes for now.` }
      : stored && stored.track === track
        ? stored.kind === 'running'
          ? { ...stored, hasLoop: !!loop, loopReady: !!loop && readyLoop === loopKey(loop) }
          : stored
        : lookedUp === track
          ? { kind: 'idle' }
          : { kind: 'restoring' }

  const stop = () => {
    job.current?.controller.abort()
    job.current = null
  }

  /** Starts separating the loaded file. `background`: started automatically, so use fewer threads. */
  const start = (background: boolean) => {
    const audio = engine.audio
    if (!audio || !track) return
    stop()
    const id = ++jobCounter.current
    const controller = new AbortController()
    const current = () => job.current?.id === id
    let announced = false
    const stemsPlayable = () => {
      setLoadedFor(track)
      if (!announced) latest.current.onStemsReady()
      announced = true
    }
    let lastUpdate = ''
    setStored({ track, kind: 'running', phase: 'prepare', fraction: 0 })
    setOnline(null)

    // Slow computer? Known from last time, then checked again with this song's own chunks.
    const chunks = chunkCount(Math.ceil((audio.left.length * SAMPLE_RATE) / audio.sampleRate))
    const timer = new ChunkTimer(background)
    let chunksDone = 0
    let canOffer = false // until we know the free runs weren't used up recently
    const offerIfSlow = (chunkSeconds: number) => {
      if (!canOffer) return
      const minutes = isSlow(chunkSeconds) ? minutesLeft(chunkSeconds, background, chunks - chunksDone) : null
      // Only ever from "nothing yet" to an offer, so an answer is never asked for twice.
      if (minutes !== null && current()) setOnline((now) => (now?.track === track ? now : { track, status: { kind: 'offer', minutes } }))
    }
    void Promise.all([getChunkSeconds(), getOnlineLimitAt()]).then(([seconds, limitAt]) => {
      canOffer = Date.now() - limitAt > HIDE_AFTER_LIMIT_MS
      if (seconds !== null) offerIfSlow(seconds)
    })

    const finish = async (stems: Stems) => {
      if (!current()) return
      controller.abort() // stop the side that's still working, and free its memory
      await engine.setStems(stems, [{ start: 0, end: engine.duration }])
      if (!current()) return
      job.current = null
      stemsPlayable()
      setStored({ track, kind: 'done' })
      setOnline(null)
      // Keep them for next time, as long as the song is in Recent.
      const inRecent = async () => (await listRecents()).some((r) => r.id === track.id)
      if (!(await inRecent())) return
      const saved = await saveStems(track.id, stems, separator.model, inRecent)
      if (!saved) setStored((now) => (now?.track === track && now.kind === 'done' ? { ...now, notSaved: true } : now))
    }
    const fail = (message: string) => {
      job.current = null
      setOnline(null)
      setStored({ track, kind: 'error', message })
    }

    const handle = separator.separate(audio, {
      priority: latest.current.loop,
      background,
      signal: controller.signal,
      onProgress: ({ phase, fraction }) => {
        if (phase === 'separate') {
          chunksDone = Math.round(fraction * chunks)
          const chunkSeconds = timer.tick()
          if (chunkSeconds !== null && current()) {
            void setChunkSeconds(chunkSeconds)
            offerIfSlow(chunkSeconds)
          }
        }
        const percent = Math.floor(fraction * 100)
        const update = `${phase} ${percent}`
        if (!current() || update === lastUpdate) return // at most one update per percent, per phase
        lastUpdate = update
        setStored({ track, kind: 'running', phase, fraction })
      },
      onPartial: async ({ stems, ready }) => {
        if (!current()) return
        const loop = latest.current.loop
        await engine.setStems(stems, ready)
        if (!current()) return
        setReadyLoop(loopKey(loop))
        stemsPlayable()
      },
    })
    job.current = { id, controller, handle, finish, fail }

    handle.result.then(finish, (error) => {
      if (!current() || controller.signal.aborted) return // cancelled: not an error
      const message = error instanceof UserError ? error.message : `Separation stopped: ${error instanceof Error ? error.message : error}`
      if (job.current?.online) job.current.browserError = message
      else fail(message)
    })
  }

  /**
   * They said yes: upload the song and separate it on the online GPU too. The browser keeps
   * going, so whichever finishes first wins and nothing is lost if online doesn't work.
   */
  const goOnline = () => {
    const running = job.current
    const audio = engine.audio
    if (!running || running.online || !audio || !track) return
    running.online = true
    const show = (status: OnlineStatus) => job.current === running && setOnline({ track, status })
    show({ kind: 'working', phase: 'upload' })
    onlineSeparator
      .separate(audio, { signal: running.controller.signal, onProgress: ({ phase }) => show({ kind: 'working', phase }) })
      .result.then(running.finish, (error) => {
        if (job.current !== running) return
        console.warn('Online separation failed:', error)
        const reason = error instanceof OnlineError ? error.reason : 'problem'
        if (reason === 'limit') void setOnlineLimitAt(Date.now())
        running.online = false
        if (running.browserError) running.fail(running.browserError)
        else show({ kind: 'failed', reason })
      })
  }

  // Remember whether the user allowed automatic separation.
  useEffect(() => {
    void getAutoSeparate().then(setAuto)
  }, [])

  // A new track (or closing it) cancels whatever was running for the old one.
  useEffect(() => stop, [track])

  // A song that was separated before: load its saved stems instead.
  const needsLookup = eligible && !tooLong && lookedUp !== track
  useEffect(() => {
    if (!needsLookup || !track) return
    let stale = false // another track was opened meanwhile
    void (async () => {
      const length = engine.audio?.left.length ?? 0
      const stems = await loadStems(track.id, separator.model, length)
      if (stale) return
      if (stems) {
        await engine.setStems(stems, [{ start: 0, end: engine.duration }])
        if (stale) return
        setLoadedFor(track)
        latest.current.onStemsReady()
        setStored({ track, kind: 'done' })
      }
      setLookedUp(track)
    })()
    return () => {
      stale = true
    }
  }, [needsLookup, track, engine, separator])

  // Auto-start: once allowed, newly opened songs separate by themselves, if the model is already here.
  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  })
  const autoStartedFor = useRef<Track | null>(null)
  const canAutoStart = autoSeparate && eligible && !tooLong && status.kind === 'idle' && loadedFor !== track
  useEffect(() => {
    // Once per track, so cancelling doesn't immediately start it again.
    if (!canAutoStart || autoStartedFor.current === track) return
    autoStartedFor.current = track
    void separator.downloadSize().then((bytes) => bytes === 0 && startRef.current(true))
  }, [canAutoStart, track, separator])

  // Moving the loop moves the work there.
  const loopStart = loop?.start
  const loopEnd = loop?.end
  useEffect(() => {
    job.current?.handle.prioritize(loopStart !== undefined && loopEnd !== undefined ? { start: loopStart, end: loopEnd } : null)
  }, [loopStart, loopEnd])

  return {
    status,
    /** Null unless this computer is slow and a separation is running. */
    online: status.kind === 'running' && online?.track === track ? online.status : null,
    goOnline,
    stayLocal: () => track && setOnline({ track, status: { kind: 'declined' } }),
    /** Stems for this track are in the engine (the mixer can be used). */
    stemsLoaded: loadedFor !== null && loadedFor === track,
    label: separator.label,
    autoSeparate,
    setAutoSeparate: (on: boolean) => {
      setAuto(on)
      void setAutoSeparate(on)
    },
    /** "Separate stems": asks first if the model still needs downloading. */
    request: () => {
      if (!track) return
      void separator.downloadSize().then((bytes) => (bytes > 0 ? setStored({ track, kind: 'confirm', bytes }) : start(false)))
    },
    /** The one-time OK. */
    confirm: (auto: boolean) => {
      setAuto(auto)
      void setAutoSeparate(auto)
      start(false)
    },
    /** Back to idle (from the OK box, a running job, or an error). Stems already loaded keep playing. */
    cancel: () => {
      stop()
      if (track) setStored({ track, kind: 'idle' })
    },
  }
}
