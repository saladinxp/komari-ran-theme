/**
 * TimeWindowSwitcher — [24h | 3d | 7d | 30d] segmented switcher used in
 * the GLOBAL THROUGHPUT chart header to let users zoom the time window.
 *
 * Stateless — caller owns the current value and the change handler.
 * Stays small (~140px wide) so it can sit next to the IN/OUT/BOTH
 * legend toggle without crowding the chart card.
 */

import { Segmented } from '@/components/atoms/Segmented'

export interface TimeWindowOption {
  hours: number
  label: string
}

export const DEFAULT_TIME_WINDOWS: TimeWindowOption[] = [
  { hours: 24, label: '24H' },
  { hours: 72, label: '3D' },
  { hours: 168, label: '7D' },
  { hours: 720, label: '30D' },
]

interface Props {
  value: number
  onChange: (hours: number) => void
  options?: TimeWindowOption[]
}

export function TimeWindowSwitcher({
  value,
  onChange,
  options = DEFAULT_TIME_WINDOWS,
}: Props) {
  return (
    <Segmented
      size="sm"
      options={options.map((o) => ({ value: String(o.hours), label: o.label }))}
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
    />
  )
}
