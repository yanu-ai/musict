import drums from '../assets/sample/drums.m4a?url'
import guitar from '../assets/sample/guitar.m4a?url'
import other from '../assets/sample/other.m4a?url'
import vocals from '../assets/sample/vocals.m4a?url'
import { SAMPLE_RATE } from '../separation/chunks'
import type { StereoAudio, Stems } from '../separation/separator'
import { toWav } from './wav'

/** Shown next to the button. CC0 needs no credit, but it's deserved. */
export const SAMPLE_CREDIT = '“House of the Rising Sun” by HoliznaCC0'
const FILE_NAME = 'House of the Rising Sun.wav'

// "Try a sample song": 38 seconds, separated ahead of time with the same model, so stems play
// without downloading it. Bass and piano barely play here, so they're left inside Other.
const PARTS = { vocals, drums, guitar, other }

/**
 * The sample as a normal file, plus its stems. The song is the four parts added up, not a fifth
 * download: every part goes through the same decoder, so they line up in every browser.
 */
export async function loadSample(): Promise<{ file: File; stems: Stems }> {
  const decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE)
  const stems: Stems = {}
  const loaded = await Promise.all(
    Object.entries(PARTS).map(async ([name, url]) => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const audio = await decoder.decodeAudioData(await response.arrayBuffer())
      return [name as keyof typeof PARTS, { left: audio.getChannelData(0), right: audio.getChannelData(1), sampleRate: SAMPLE_RATE }] as const
    }),
  )
  const length = Math.min(...loaded.map(([, part]) => part.left.length))
  const mix: StereoAudio = { left: new Float32Array(length), right: new Float32Array(length), sampleRate: SAMPLE_RATE }
  for (const [name, part] of loaded) {
    stems[name] = { left: part.left.slice(0, length), right: part.right.slice(0, length), sampleRate: SAMPLE_RATE }
    for (let i = 0; i < length; i++) {
      mix.left[i] += part.left[i]
      mix.right[i] += part.right[i]
    }
  }
  return { file: new File([toWav(mix.left, mix.right)], FILE_NAME, { type: 'audio/wav' }), stems }
}
