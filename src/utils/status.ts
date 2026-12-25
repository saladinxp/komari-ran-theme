/**
 * One severity scale for every gauge: above 80% is a warning, above 90% is
 * critical. The 90% line is also where a node starts to count as degraded.
 */

export type Level = 'good' | 'warn' | 'bad'

export const LEVEL_COLOR: Record<Level, string> = {
  good: 'var(--signal-good)',
  warn: 'var(--signal-warn)',
  bad: 'var(--signal-bad)',
}

export function usageLevel(pct: number | undefined): Level {
  if (pct == null) return 'good'
  return pct > 90 ? 'bad' : pct > 80 ? 'warn' : 'good'
}

/** load1 against the node's own high-load limit. */
export function loadLevel(load: number | undefined, limit: number): Level {
  if (load == null) return 'good'
  return load > limit * 1.5 ? 'bad' : load > limit ? 'warn' : 'good'
}

/** Days until a subscription runs out: under a week is critical, a month a warning. */
export function expiryLevel(days: number | undefined): Level {
  if (days == null) return 'good'
  return days < 7 ? 'bad' : days < 30 ? 'warn' : 'good'
}
