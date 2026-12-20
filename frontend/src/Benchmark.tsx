import { useEffect, useRef, useState, type ReactNode } from 'react'
import { UserError } from './lib/types'
import { BrowserSeparator } from './separation/browserSeparator'
import { chunkCount, SAMPLE_RATE } from './separation/chunks'
import type { Progress, StereoAudio } from './separation/separator'

// The speed test at /benchmark: times the app's real separation code on a fixed minute of
// generated audio, so results from different computers compare directly. Speed depends only
// on the length of the audio, not on what's in it. Nothing is sent anywhere.

const TEST_SECONDS = 60
const CHUNKS = chunkCount(TEST_SECONDS * SAMPLE_RATE)

type Result = {
  /** Loading the model, after any download. */
  loadSeconds: number
  /** Separating the whole test, without loading. */
  separateSeconds: number
  chunkSeconds: number[]
  /** The tab was hidden at some point; browsers slow hidden tabs down a lot. */
  wasHidden: boolean
  fastMode: boolean
}

type State =
  | { kind: 'idle' }
  | { kind: 'running'; phase: Progress['phase']; fraction: number }
  | { kind: 'done'; result: Result }
  | { kind: 'error'; message: string }

/** A minute of chords with a little noise. */
function testAudio(): StereoAudio {
  const length = TEST_SECONDS * SAMPLE_RATE
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const notes = [110, 220, 277.18, 329.63]
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE
    let chord = 0
    for (const hz of notes) chord += Math.sin(2 * Math.PI * hz * t)
    chord *= 0.08 * (1 - (t % 0.5)) // a new strum every half second
    left[i] = chord + (Math.random() - 0.5) * 0.02
    right[i] = chord + (Math.random() - 0.5) * 0.02
  }
  return { left, right, sampleRate: SAMPLE_RATE }
}

async function measure(separator: BrowserSeparator, signal: AbortSignal, onProgress: (p: Progress) => void): Promise<Result> {
  const audio = testAudio()
  let wasHidden = document.hidden
  const watch = () => (wasHidden ||= document.hidden)
  document.addEventListener('visibilitychange', watch)
  try {
    let loadStart = performance.now()
    let separateStart = 0
    let last = 0
    const chunkSeconds: number[] = []
    await separator.separate(audio, {
      signal,
      onProgress: (p) => {
        const now = performance.now()
        if (p.phase === 'prepare') loadStart = now // sent again once a download finishes
        else if (p.phase === 'separate' && p.fraction === 0) separateStart = last = now
        else if (p.phase === 'separate') {
          chunkSeconds.push((now - last) / 1000)
          last = now
        }
        onProgress(p)
      },
    }).result
    return {
      loadSeconds: (separateStart - loadStart) / 1000,
      separateSeconds: (last - separateStart) / 1000,
      chunkSeconds,
      wasHidden,
      fastMode: crossOriginIsolated,
    }
  } finally {
    document.removeEventListener('visibilitychange', watch)
  }
}

/** As much as a browser reveals: its name, the system and the number of cores. Not the processor. */
function describeComputer(): string {
  const ua = navigator.userAgent
  const browsers: [string, RegExp][] = [
    ['Edge', /Edg\/(\d+)/],
    ['Firefox', /Firefox\/(\d+)/],
    ['Chrome', /Chrome\/(\d+)/],
    ['Safari', /Version\/([\d.]+).*Safari/],
  ]
  const browser = browsers.map(([name, pattern]) => [name, ua.match(pattern)?.[1]]).find(([, version]) => version)
  const system = /iPhone|iPad/.test(ua) ? 'iOS' : (ua.match(/Android|Windows|Mac|Linux/)?.[0] ?? 'Unknown system')
  return [browser?.join(' ') ?? 'Unknown browser', system, `${navigator.hardwareConcurrency} cores`].join(' · ')
}

const duration = (seconds: number) => {
  const s = Math.round(seconds)
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}

const HIDDEN_WARNING = 'Unreliable: the tab was hidden during the test, which slows it down. Run it again with the tab in front.'

function resultRows(r: Result): [string, string][] {
  const perChunk = r.separateSeconds / r.chunkSeconds.length
  return [
    ['Speed', `${(TEST_SECONDS / r.separateSeconds).toFixed(2)}× real time`],
    ['1 minute of music', duration(r.separateSeconds)],
    ['4-minute song', `about ${duration(perChunk * chunkCount(240 * SAMPLE_RATE))}`],
    ['Model loading', `${r.loadSeconds.toFixed(1)} s`],
    ['Per chunk', `${perChunk.toFixed(1)} s (slowest ${Math.max(...r.chunkSeconds).toFixed(1)} s)`],
    ['Computer', describeComputer()],
    ['Fast mode', r.fastMode ? 'on' : 'off (one thread)'],
  ]
}

const asText = (r: Result) =>
  ['musict speed test', ...resultRows(r).map(([name, value]) => `${name}: ${value}`), ...(r.wasHidden ? [HIDDEN_WARNING] : [])].join('\n')

export default function Benchmark() {
  const [separator] = useState(() => new BrowserSeparator())
  const [state, setState] = useState<State>({ kind: 'idle' })
  /** Still to download, so the button can say so before anything happens. */
  const [downloadMB, setDownloadMB] = useState<number | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const run = useRef<AbortController | null>(null)

  useEffect(() => {
    void separator.downloadSize().then((bytes) => setDownloadMB(Math.round(bytes / 1e6)))
    return () => run.current?.abort()
  }, [separator])

  const start = async () => {
    const controller = new AbortController()
    run.current = controller
    setCopied(null)
    setState({ kind: 'running', phase: 'prepare', fraction: 0 })
    try {
      const result = await measure(separator, controller.signal, ({ phase, fraction }) => {
        if (!controller.signal.aborted) setState({ kind: 'running', phase, fraction })
      })
      setDownloadMB(0)
      setState({ kind: 'done', result })
    } catch (e) {
      if (controller.signal.aborted) return
      const reason = e instanceof Error ? e.message : String(e)
      setState({ kind: 'error', message: e instanceof UserError ? reason : `The test stopped: ${reason}` })
    }
  }

  const cancel = () => {
    run.current?.abort()
    setState({ kind: 'idle' })
  }

  const copy = async (result: Result) => {
    try {
      await navigator.clipboard.writeText(asText(result))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center p-4 sm:p-6">
      <div className="neu-raised rounded-[32px] p-6 sm:p-8">
        <h1 className="text-2xl font-bold">musict speed test</h1>
        <p className="mt-2 text-sm text-muted">
          Times how fast this computer separates one minute of built-in test audio. Keep this tab in front until it finishes. Nothing is
          uploaded.
        </p>

        {state.kind === 'idle' && (
          <div className="mt-6">
            <Button onClick={() => void start()} disabled={downloadMB === null}>
              {downloadMB ? 'Download and start' : 'Start test'}
            </Button>
            {!!downloadMB && (
              <p className="mt-3 text-xs text-muted">
                First time only: downloads the separation model ({downloadMB} MB), which is saved in this browser.
              </p>
            )}
          </div>
        )}

        {state.kind === 'running' && (
          <div className="mt-6 text-sm text-muted" aria-live="polite">
            <div className="mb-2 flex justify-between">
              <span>
                {state.phase === 'download' ? 'Downloading model…' : state.phase === 'prepare' ? 'Loading the model…' : 'Separating…'}
              </span>
              <span className="font-mono">
                {state.phase === 'download' && `${Math.round(state.fraction * 100)}%`}
                {state.phase === 'separate' && `${Math.round(state.fraction * CHUNKS)} of ${CHUNKS}`}
              </span>
            </div>
            <div className="neu-inset h-2 overflow-hidden rounded-full">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${state.phase === 'prepare' ? 0 : state.fraction * 100}%` }}
              />
            </div>
            <button type="button" onClick={cancel} className="mt-4 text-xs hover:text-ink">
              Cancel
            </button>
          </div>
        )}

        {state.kind === 'error' && (
          <div className="mt-6">
            <p className="mb-4 text-sm">{state.message}</p>
            <Button onClick={() => void start()}>Try again</Button>
          </div>
        )}

        {state.kind === 'done' && (
          <div className="mt-6">
            {state.result.wasHidden && <p className="mb-4 rounded-2xl border border-dashed border-line p-3 text-sm">{HIDDEN_WARNING}</p>}
            <dl className="neu-inset rounded-2xl px-4 py-2 text-sm">
              {resultRows(state.result).map(([name, value]) => (
                <div key={name} className="flex justify-between gap-4 py-1.5">
                  <dt className="shrink-0 text-muted">{name}</dt>
                  <dd className="text-right font-mono">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button onClick={() => void copy(state.result)}>{copied ? 'Copied' : 'Copy results'}</Button>
              <button type="button" onClick={() => void start()} className="px-3 text-sm text-muted hover:text-ink">
                Run again
              </button>
            </div>
            <p className="mt-3 text-xs text-muted">
              {copied === false
                ? 'Copying was blocked. Select the results above instead.'
                : 'Browsers can’t see the processor, so add your computer’s model when you share this.'}
            </p>
          </div>
        )}
      </div>
    </main>
  )
}

function Button({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="neu-soft rounded-full px-5 py-2.5 text-sm font-semibold text-accent disabled:opacity-50"
    >
      {children}
    </button>
  )
}
