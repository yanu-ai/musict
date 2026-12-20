import { createStore, delMany, get, set } from 'idb-keyval'
import type { StemName, Stems } from '../separation/separator'

// Finished stems, kept in the browser's IndexedDB so a song is only separated once.
// About 53 MB per minute of music. They live as long as the song is in Recent (see storage.ts).
const store = createStore('musict-stems', 'stems')

/** Other isn't stored: the player rebuilds it as the original minus these (buildStemChannels). */
const SAVED_STEMS: StemName[] = ['vocals', 'drums', 'bass', 'guitar', 'piano']

/** 16-bit samples, as on a CD: half the size, no audible difference. */
type SavedStem = { left: Int16Array; right: Int16Array }
/** Written last, so stems without one are an interrupted save and never loaded. */
type Complete = { model: string; sampleRate: number; length: number }

const stemKey = (id: string, name: StemName) => `${id}/${name}`
const completeKey = (id: string) => `${id}/complete`

function to16Bit(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767)
  return out
}

function toFloat(samples: Int16Array): Float32Array {
  const out = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] / 32767
  return out
}

/**
 * Saves a whole song's stems, one at a time to limit memory. Returns whether they're saved;
 * if not (e.g. the disk is full), nothing is left behind. `stillWanted` is checked at the
 * end, in case the song was removed from Recent meanwhile.
 */
export async function saveStems(id: string, stems: Stems, model: string, stillWanted: () => Promise<boolean>): Promise<boolean> {
  try {
    await deleteStems(id)
    let complete: Complete | null = null
    for (const name of SAVED_STEMS) {
      const stem = stems[name]
      if (!stem) continue
      const saved: SavedStem = { left: to16Bit(stem.left), right: to16Bit(stem.right) }
      await set(stemKey(id, name), saved, store)
      complete = { model, sampleRate: stem.sampleRate, length: stem.left.length }
    }
    if (complete && (await stillWanted())) {
      await set(completeKey(id), complete, store)
      return true
    }
  } catch {
    // Out of space or storage unavailable: clean up below.
  }
  await deleteStems(id).catch(() => {})
  return false
}

/**
 * The song's saved stems, or null. `length` (samples) must match the open file: a different
 * file can share a name and size. Stems from another model are ignored.
 */
export async function loadStems(id: string, model: string, length: number): Promise<Stems | null> {
  try {
    const complete = await get<Complete>(completeKey(id), store)
    if (!complete || complete.model !== model || complete.length !== length) return null
    const stems: Stems = {}
    for (const name of SAVED_STEMS) {
      const saved = await get<SavedStem>(stemKey(id, name), store)
      if (saved) stems[name] = { left: toFloat(saved.left), right: toFloat(saved.right), sampleRate: complete.sampleRate }
    }
    return stems
  } catch {
    return null
  }
}

/** "complete" goes in the same transaction, so a half-deleted set can't be loaded either. */
export const deleteStems = (id: string) => delMany([completeKey(id), ...SAVED_STEMS.map((name) => stemKey(id, name))], store)
