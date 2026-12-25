/**
 * Tick labels for a chart covering the last `hours` hours, oldest first and
 * ending at "now". Six divisions, or one per day for windows of about a week,
 * so that every tick lands on a round number.
 */
export function timeAxisLabels(hours: number): string[] {
  const days = hours / 24
  const divisions = Number.isInteger(days) && days >= 4 && days <= 8 ? days : 6
  const inDays = hours > 48 && Number.isInteger(days / divisions)
  return Array.from({ length: divisions + 1 }, (_, i) => {
    const left = hours * (1 - i / divisions)
    if (i === divisions) return 'now'
    if (inDays) return `-${Math.round(left / 24)}d`
    if (left < 1) return `-${Math.round(left * 60)}m`
    return `-${Math.round(left * 10) / 10}h`
  })
}
