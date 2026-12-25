/**
 * Path helpers for series that can have holes. A bucket nobody reported in is
 * NaN: it is not a reading of zero, so the line must not dive to the axis.
 */

export type Point = [x: number, y: number]

/**
 * Split a series into runs to draw as separate lines. A hole is bridged while
 * it is about as wide as the series' usual sample spacing (a target probed
 * every five minutes leaves four empty one-minute buckets each time); a wider
 * one is an outage and breaks the line.
 */
export function seriesRuns(data: number[]): number[][] {
  const valid: number[] = []
  data.forEach((v, i) => {
    if (Number.isFinite(v)) valid.push(i)
  })
  if (valid.length === 0) return []
  const steps = valid.slice(1).map((v, i) => v - valid[i])
  const typical = steps.length ? [...steps].sort((a, b) => a - b)[steps.length >> 1] : 1
  const bridge = Math.max(2, typical * 2.5)
  const runs: number[][] = [[valid[0]]]
  for (let i = 1; i < valid.length; i++) {
    if (valid[i] - valid[i - 1] > bridge) runs.push([])
    runs[runs.length - 1].push(valid[i])
  }
  return runs
}

export function linePath(pts: Point[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ')
}

/** Index of the reading nearest to `idx`, or -1 when the series is empty. */
export function nearestReading(data: number[], idx: number): number {
  for (let d = 0; d < data.length; d++) {
    if (Number.isFinite(data[idx - d])) return idx - d
    if (Number.isFinite(data[idx + d])) return idx + d
  }
  return -1
}

/** Largest reading, ignoring holes. */
export function seriesMax(data: number[], floor = 0): number {
  return data.reduce((m, v) => (v > m ? v : m), floor)
}
