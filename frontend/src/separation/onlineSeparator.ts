import type { SeparateOptions, SeparationJob, Separator, StemName, Stems, StereoAudio } from './separator'
import { to44k } from './browserSeparator'
import { SAMPLE_RATE } from './chunks'

// A public Hugging Face Space (free ZeroGPU) that runs the same model as the browser.
// It isn't ours: it can change or vanish, handles one song at a time, and keeps uploads for
// an hour or more. TODO: switch to our own copy, which deletes files right away (CLAUDE.md).
const SPACE = 'https://neervana-stemsep.hf.space'
/** Who runs it, for the notice people see before uploading. */
export const SPACE_NAME = 'Neervana/stemsep'

/** Give up on a busy or stuck Space after this; the browser carries on meanwhile. */
const TIMEOUT_MS = 4 * 60_000
/** The Space turns down audio peaking above 0.9, stem by stem. Staying well below avoids that. */
const SAFE_PEAK = 0.5
/** Other isn't fetched: the player rebuilds it as the original minus these (buildStemChannels). */
const WANTED: StemName[] = ['vocals', 'drums', 'bass', 'guitar', 'piano']

/**
 * Why it didn't work. limit: the free runs are used up; they're one pool shared by everyone who
 * isn't signed in to Hugging Face, on any copy of musict. busy: took too long.
 */
export type OnlineFailure = 'limit' | 'busy' | 'unreachable' | 'problem'

export class OnlineError extends Error {
  readonly reason: OnlineFailure
  constructor(reason: OnlineFailure, detail: string) {
    super(detail)
    this.reason = reason
  }
}

/**
 * Separates on an online GPU. This uploads the song, so only use it after the person agreed.
 * All stems arrive together, so `priority` and `onPartial` don't apply.
 */
export class OnlineSeparator implements Separator {
  readonly label = 'Online GPU · Hugging Face'
  readonly model = 'htdemucs_6s'
  readonly stems: StemName[] = [...WANTED, 'other']
  readonly maxDuration = 600

  async downloadSize() {
    return 0
  }

  separate(audio: StereoAudio, options: SeparateOptions = {}): SeparationJob {
    return { result: run(audio, options), prioritize: () => {} }
  }
}

async function run(audio: StereoAudio, { signal, onProgress }: SeparateOptions): Promise<Stems> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const stop = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(() => controller.abort(new OnlineError('busy', 'Timed out')), TIMEOUT_MS)
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(new URL(path, SPACE), { ...init, signal: controller.signal, referrerPolicy: 'no-referrer' }).catch((e) => {
      throw e instanceof TypeError ? new OnlineError('unreachable', e.message) : e // fetch's network errors are TypeErrors
    })
    if (!response.ok) throw new OnlineError('unreachable', `HTTP ${response.status}`)
    return response
  }

  try {
    // The decoded audio, not the original file: other decoders shift MP3s slightly, and the
    // stems have to line up with what's playing.
    const mix = await to44k(audio)
    const length = mix.left.length
    const scale = Math.min(1, SAFE_PEAK / (peak(mix.left, mix.right) || 1))

    onProgress?.({ phase: 'upload', fraction: 0 })
    const form = new FormData()
    form.append('files', toWav(mix.left, mix.right, scale), 'song.wav') // not the real file name
    const [path] = (await (await request('/gradio_api/upload', { method: 'POST', body: form })).json()) as string[]

    onProgress?.({ phase: 'separate', fraction: 0 })
    const started = await request('/gradio_api/call/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [{ path, meta: { _type: 'gradio.FileData' } }, '', 'htdemucs_6s'] }),
    })
    const { event_id } = (await started.json()) as { event_id: string }
    const files = stemFiles(await finished(await request(`/gradio_api/call/run/${encodeURIComponent(event_id)}`)))

    // One at a time, to limit memory on the small computers this is for.
    const stems: Stems = {}
    for (const [i, name] of WANTED.entries()) {
      onProgress?.({ phase: 'collect', fraction: i / WANTED.length })
      const url = files.get(name)
      if (!url) throw new OnlineError('problem', `No ${name} returned`)
      const bytes = await (await request(url)).arrayBuffer()
      const decoded = await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(bytes)
      if (Math.abs(decoded.length - length) > SAMPLE_RATE / 10) throw new OnlineError('problem', 'Stems have a different length')
      const channel = (c: number) => {
        const out = new Float32Array(length)
        const samples = decoded.getChannelData(Math.min(c, decoded.numberOfChannels - 1))
        for (let k = 0; k < Math.min(length, samples.length); k++) out[k] = samples[k] / scale
        return out
      }
      stems[name] = { left: channel(0), right: channel(1), sampleRate: SAMPLE_RATE }
    }
    return stems
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** Reads the Space's event stream until the job completes, and returns its output. */
async function finished(response: Response): Promise<unknown> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new OnlineError('unreachable', 'Connection closed')
    buffer += value
    const events = buffer.split('\n\n')
    buffer = events.pop()!
    for (const event of events) {
      const kind = event.match(/^event: (.*)$/m)?.[1]
      const data = event.match(/^data: (.*)$/m)?.[1] ?? 'null'
      // For example: "You have exceeded your ZeroGPU runs limit. Authenticate with…"
      if (kind === 'error') throw new OnlineError(/exceeded|quota|limit/i.test(data) ? 'limit' : 'problem', data)
      if (kind === 'complete') return JSON.parse(data)
    }
  }
}

/** The address of each stem. Only files on the Space itself are accepted. */
function stemFiles(output: unknown): Map<string, string> {
  const files = new Map<string, string>()
  for (const slot of Array.isArray(output) ? output : []) {
    const url = slot?.value?.url
    if (typeof slot?.label === 'string' && typeof url === 'string' && new URL(url, SPACE).origin === SPACE) {
      files.set(slot.label.toLowerCase(), url)
    }
  }
  return files
}

function peak(...channels: Float32Array[]): number {
  let max = 0
  for (const samples of channels) for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i]))
  return max
}

/** A 16-bit stereo WAV file. */
function toWav(left: Float32Array, right: Float32Array, scale: number): Blob {
  const header = new DataView(new ArrayBuffer(44))
  const bytes = left.length * 4
  const text = (offset: number, s: string) => [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  header.setUint32(4, 36 + bytes, true)
  text(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, 2, true) // stereo
  header.setUint32(24, SAMPLE_RATE, true)
  header.setUint32(28, SAMPLE_RATE * 4, true)
  header.setUint16(32, 4, true)
  header.setUint16(34, 16, true)
  text(36, 'data')
  header.setUint32(40, bytes, true)
  const samples = new Int16Array(left.length * 2)
  for (let i = 0; i < left.length; i++) {
    samples[2 * i] = Math.round(left[i] * scale * 32767)
    samples[2 * i + 1] = Math.round(right[i] * scale * 32767)
  }
  return new Blob([header, samples], { type: 'audio/wav' })
}
