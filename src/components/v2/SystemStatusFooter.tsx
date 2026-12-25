/**
 * SystemStatusFooter — connection state at the foot of the sidebar.
 *
 *   ● Operational        [UTC+8]
 *   ─────────────────────────────
 *   LAST SYNC           09:42:13
 *
 * Determining "operational":
 *   - All-good: conn === 'open' AND lastUpdate is recent (< 30s)
 *   - Degraded: conn === 'connecting' OR lastUpdate stale (30-120s)
 *   - Down:     anything else
 */

import { useEffect, useState } from 'react'
import { Etch } from '@/components/atoms/Etch'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { StatusDot } from '@/components/atoms/StatusDot'
import { contentFs } from '@/utils/fontScale'

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'
type Status = 'operational' | 'degraded' | 'down'

interface Props {
  conn?: Conn
  lastUpdate?: number | null
}

const STATUS_LAMP = { operational: 'good', degraded: 'warn', down: 'bad' } as const

const STATUS_LABEL: Record<Status, string> = {
  operational: 'Operational',
  degraded: 'Degraded',
  down: 'Disconnected',
}

function fmtClock(ms: number): string {
  const d = new Date(ms)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function fmtUtcOffset(): string {
  // Browser timezone offset, e.g. "UTC+8" or "UTC-5"
  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const hours = Math.floor(Math.abs(offsetMin) / 60)
  const mins = Math.abs(offsetMin) % 60
  return mins === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(mins).padStart(2, '0')}`
}

export function SystemStatusFooter({ conn, lastUpdate }: Props) {
  const [now, setNow] = useState(Date.now())

  // Tick every 5s for the clock
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])

  const wsAge = lastUpdate ? now - lastUpdate : Infinity
  const status: Status =
    conn === 'open' && wsAge < 30_000
      ? 'operational'
      : (conn === 'open' && wsAge < 120_000) || conn === 'connecting'
        ? 'degraded'
        : 'down'


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <StatusDot status={STATUS_LAMP[status]} size={6} />
        <span style={{ flex: 1, fontSize: contentFs(11), color: 'var(--fg-1)', whiteSpace: 'nowrap' }}>
          {STATUS_LABEL[status]}
        </span>
        <SerialPlate>{fmtUtcOffset()}</SerialPlate>
      </div>
      <div className="seam" />
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Etch>Last sync</Etch>
        <span className="mono tnum" style={{ fontSize: contentFs(10), color: 'var(--fg-1)' }}>
          {lastUpdate ? fmtClock(lastUpdate) : '—'}
        </span>
      </div>
    </div>
  )
}
