/**
 * StatusStripe — slim horizontal strip showing cluster-level live status.
 *
 * Displays at the top of Overview / Nodes:
 *   ● LIVE │ ● 16 ONLINE │ ● 2 OFFLINE │ ● 1 DEGRADED │ ● 3 ALERTS │ 5 REGIONS │ …
 *
 * One plate, cells split by cut lines; a lamp goes dark when its count is zero. Values are pulled from the AggregateStats
 * derivation. Sync timestamp shows seconds-since-update (auto-refresh via a
 * small ticking timer).
 */

import { useEffect, useState, type ReactNode } from 'react'
import type { AggregateStats } from '@/hooks/v2'
import { Etch } from '@/components/atoms/Etch'
import { StatusDot } from '@/components/atoms/StatusDot'
import { contentFs } from '@/utils/fontScale'
import { useIsMobile } from '@/hooks/useMediaQuery'

interface Props {
  stats: AggregateStats
  /** Number of pending alerts (from useAlertSummary.counts.total) */
  alertCount?: number
  /** Number of regions (from useRegionDistribution.length) */
  regionCount?: number
  /** Connection live? Drives the leading green dot */
  isLive?: boolean
  /** Last WS update timestamp (ms) — drives the "SYNC Xs ago" tail */
  lastUpdate?: number | null
}

function formatSyncAgo(ms: number): string {
  if (ms < 1000) return 'just now'
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  return `${h}h ago`
}

function formatLatency(avgPing: number | undefined): string {
  if (typeof avgPing !== 'number' || !Number.isFinite(avgPing)) return '—'
  if (avgPing < 10) return avgPing.toFixed(1) + 'ms'
  return Math.round(avgPing) + 'ms'
}

export function StatusStripe({
  stats,
  alertCount = 0,
  regionCount,
  isLive,
  lastUpdate,
}: Props) {
  const [now, setNow] = useState(Date.now())
  const isMobile = useIsMobile()

  // Tick every second to refresh the "SYNC Xs ago" text
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const syncAgo = lastUpdate ? formatSyncAgo(now - lastUpdate) : '—'

  const lamp = (status: 'good' | 'bad' | 'warn' | 'idle', lit: boolean) => (
    <StatusDot status={lit ? status : 'idle'} size={6} halo={lit} />
  )
  // Phones drop latency and sync, so the strip stays on two short lines.
  const items: { label: string; value?: string | number; lamp?: ReactNode }[] = [
    { label: isLive ? 'LIVE' : 'OFFLINE', lamp: lamp('good', !!isLive) },
    { label: 'ONLINE', value: stats.online, lamp: lamp('good', stats.online > 0) },
    { label: 'OFFLINE', value: stats.offline, lamp: lamp('bad', stats.offline > 0) },
    { label: 'DEGRADED', value: stats.degraded, lamp: lamp('warn', stats.degraded > 0) },
    { label: 'ALERTS', value: alertCount, lamp: lamp('warn', alertCount > 0) },
  ]
  if (typeof regionCount === 'number') items.push({ label: 'REGIONS', value: regionCount })
  if (!isMobile) {
    items.push({ label: 'AVG LAT', value: formatLatency(stats.avgPing) })
    items.push({ label: 'SYNC', value: syncAgo })
  }

  return (
    <div
      className="precision-card"
      style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : `repeat(${items.length}, auto)`,
        padding: isMobile ? '4px 0' : 0,
      }}
      aria-label="cluster status"
    >
      {items.map((it, i) => (
        <div
          key={it.label + i}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            padding: isMobile ? '4px 6px' : '9px 12px',
            borderRight:
              i === items.length - 1 || (isMobile && i % 3 === 2)
                ? 'none'
                : '1px solid var(--edge-engrave)',
            whiteSpace: 'nowrap',
          }}
        >
          {it.lamp}
          {it.value !== undefined && (
            <span
              className="mono tnum"
              style={{ fontSize: contentFs(12), fontWeight: 500, color: 'var(--fg-0)' }}
            >
              {it.value}
            </span>
          )}
          <Etch>{it.label}</Etch>
        </div>
      ))}
    </div>
  )
}
