/**
 * AggregateBar — summary counts at the top of the Nodes page.
 *
 *   TOTAL   ● ONLINE   ● DEGRADED   ● OFFLINE   ● EXPIRING   ● HIGH LOAD
 *   18      17         3            1           2            0
 *
 * One plate, cells split by cut lines; a lamp goes dark when its count is zero.
 */

import type { NodeStatus } from '@/types/komari'
import type { AggregateStats } from '@/hooks/v2'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { StatusDot } from '@/components/atoms/StatusDot'
import { useIsMobile, useIsNarrow } from '@/hooks/useMediaQuery'

interface Props {
  stats: AggregateStats
  /** Nodes above their load limit, counted by the caller */
  highLoadCount?: number
}

export function AggregateBar({ stats, highLoadCount = 0 }: Props) {
  const isMobile = useIsMobile()
  const isNarrow = useIsNarrow()

  const cells: { label: string; value: number; lamp?: NodeStatus }[] = [
    { label: 'TOTAL', value: stats.total },
    { label: 'ONLINE', value: stats.online, lamp: 'good' },
    { label: 'DEGRADED', value: stats.degraded, lamp: 'warn' },
    { label: 'OFFLINE', value: stats.offline, lamp: 'bad' },
    { label: 'EXPIRING · 30D', value: stats.expiringSoon, lamp: 'warn' },
    { label: 'HIGH LOAD', value: highLoadCount, lamp: 'warn' },
  ]

  // Mobile: 3 columns × 2 rows. Narrow phone: 2 × 3.
  const cols = isNarrow ? 2 : isMobile ? 3 : cells.length

  return (
    <div
      className="precision-card"
      style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)` }}
      aria-label="cluster aggregate stats"
    >
      {cells.map((c, i) => {
        const isLastCol = (i + 1) % cols === 0
        const isLastRow = i >= cells.length - cols
        return (
          <div
            key={c.label}
            style={{
              padding: isMobile ? '9px 12px' : '11px 16px 12px',
              borderRight: isLastCol ? 'none' : '1px solid var(--edge-engrave)',
              borderBottom: isLastRow ? 'none' : '1px solid var(--edge-engrave)',
              boxShadow: isLastCol ? 'none' : '1px 0 0 var(--edge-mid)',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              {c.lamp && (
                <StatusDot status={c.value > 0 ? c.lamp : 'idle'} size={6} halo={c.value > 0} />
              )}
              <Etch>{c.label}</Etch>
            </div>
            <Numeric value={c.value} size={20} />
          </div>
        )
      })}
    </div>
  )
}
