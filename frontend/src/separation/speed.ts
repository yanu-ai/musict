// Deciding whether this computer is too slow to separate comfortably in the browser.
// Judged by timing real chunks: browsers can't see the processor, and core counts mislead.

import { chunkCount, SAMPLE_RATE } from './chunks'

/** Slow: a 4-minute song would take longer than this. */
const SLOW_SECONDS = 7 * 60
const FOUR_MINUTES = chunkCount(240 * SAMPLE_RATE)
/** Not worth going online for less than this. */
const WORTH_IT_SECONDS = 2 * 60
/** Automatic jobs use 2 threads instead of 4, which makes each chunk take about this much longer. */
const BACKGROUND_FACTOR = 1.7
/** Two, judged by the faster one: a single chunk sometimes stalls (e.g. low memory) on a fast computer. */
const CHUNKS_NEEDED = 2

/** `chunkSeconds` is for a normal (4-thread) job. */
export const isSlow = (chunkSeconds: number) => chunkSeconds * FOUR_MINUTES > SLOW_SECONDS

/** Minutes left for this song if that's long enough to offer something faster, else null. */
export function minutesLeft(chunkSeconds: number, background: boolean, chunksLeft: number): number | null {
  const seconds = chunkSeconds * (background ? BACKGROUND_FACTOR : 1) * chunksLeft
  return seconds < WORTH_IT_SECONDS ? null : Math.round(seconds / 60)
}

/** Times a job's chunks. Skips those where the tab was hidden, since browsers slow hidden tabs down a lot. */
export class ChunkTimer {
  private last: number | null = null
  private times: number[] = []
  private readonly background: boolean

  constructor(background: boolean) {
    this.background = background
  }

  /** Call when separating starts and after each chunk. Returns the typical chunk time once it's known. */
  tick(now = performance.now(), hidden = document.hidden): number | null {
    if (this.last !== null && !hidden) this.times.push((now - this.last) / 1000)
    this.last = hidden ? null : now
    if (this.times.length < CHUNKS_NEEDED) return null
    const sorted = [...this.times].sort((a, b) => a - b)
    // The middle time; with two (or any even number), the faster of the middle pair.
    return sorted[Math.floor((sorted.length - 1) / 2)] / (this.background ? BACKGROUND_FACTOR : 1)
  }
}
