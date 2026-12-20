import { SAMPLE_RATE } from '../separation/chunks'

const clamp = (v: number) => Math.max(-1, Math.min(1, v))

/** A 16-bit stereo WAV file. */
export function toWav(left: Float32Array, right: Float32Array, scale = 1): Blob {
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
    samples[2 * i] = Math.round(clamp(left[i] * scale) * 32767)
    samples[2 * i + 1] = Math.round(clamp(right[i] * scale) * 32767)
  }
  return new Blob([header, samples], { type: 'audio/wav' })
}
