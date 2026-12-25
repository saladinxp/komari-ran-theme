import { memo } from 'react'
/**
 * NodeCardCompactV2 — dense node card for the v2 redesign.
 *
 * Compared to NodeCardCompact (Classic), this is:
 *   - SHORTER: about half the height, three gauges on one row
 *   - LESS BUSY: drops cumulative bytes, latency/loss table, pings bar
 *
 * Layout (compact ~330px wide):
 *   ┌──────────────────────────────────────────────────┐
 *   │ ● 深圳无忧佛山      [CN] [国内]     20ms  │  ← header
 *   │   Debian · 96c · 4G RAM · 200G SSD                │  ← subtitle
 *   │  CPU ▰▰▰▰▱▱▱▱▱▱ 14%  RAM ▰▰▰▱▱▱ 38%  DSK ▰▰▱▱ 16% │  ← 3 inline bars
 *   │  ↓ 12.8 Mbps  ↑ 8.6 Mbps        ╱╲╱╲╲╱╲╱╲╱      │  ← traffic + sparkline
 *   │  UPTIME 185d  EXPIRE 2025-11-20 (72d)             │  ← uptime/expire
 *   └──────────────────────────────────────────────────┘
 *
 * Clicking the card calls `onClick(node.uuid)` so the consumer can open
 * NodeDetailDrawer. Drawer opening is NOT built-in — kept as a prop so
 * a different consumer (e.g. comparison mode) can intercept clicks.
 */

import type { KomariNode, KomariRecord, NodeStatus } from '@/types/komari'
import { Etch } from '@/components/atoms/Etch'
import { StatusDot } from '@/components/atoms/StatusDot'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Sparkline } from '@/components/charts/Sparkline'
import { TrafficBar } from '@/components/atoms/TrafficBar'
import {
  daysUntil,
  formatBps,
  formatBytes,
  parseLabels,
  resolveRamPercent,
} from '@/utils/format'
import { contentFs } from '@/utils/fontScale'
import { nodeStatus } from '@/hooks/v2'
import { computeTrafficQuota } from '@/utils/traffic'

interface Props {
  node: KomariNode
  record?: KomariRecord
  /** Network sparkline data (e.g. last 30s combined throughput) */
  netSpark?: number[]
  /** Click handler — typically opens NodeDetailDrawer */
  onClick?: (uuid: string) => void
  /** True when this card is in a "selected/highlighted" state */
  selected?: boolean
  /** Keep room for the quota bar even without a threshold */
  quotaSlot?: boolean
}

const COLOR_BY_STATUS: Record<NodeStatus, string> = {
  good: 'var(--signal-good)',
  warn: 'var(--signal-warn)',
  bad: 'var(--signal-bad)',
}

/** Label, percent and a fine segmented gauge. */
function MiniMeter({ label, pct, color }: { label: string; pct: number | undefined; color: string }) {
  const valid = typeof pct === 'number' && Number.isFinite(pct)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 4 }}>
        <Etch>{label}</Etch>
        <span
          className="mono tnum"
          style={{ fontSize: contentFs(11), fontWeight: 500, color: 'var(--fg-0)' }}
        >
          {valid ? Math.round(pct) : '—'}
          <span style={{ fontSize: contentFs(8.5), color: 'var(--fg-2)', marginLeft: 1 }}>%</span>
        </span>
      </div>
      <BlockMeter
        value={valid ? pct : 0}
        blocks={14}
        height={5}
        gap={1}
        color={valid && pct > 90 ? 'var(--signal-bad)' : color}
      />
    </div>
  )
}

function fmtExpiry(expISO?: string): { date: string; days: string; color: string } {
  if (!expISO) return { date: '—', days: '', color: 'var(--fg-3)' }
  const d = new Date(expISO)
  if (Number.isNaN(d.getTime())) return { date: '—', days: '', color: 'var(--fg-3)' }
  const y = d.getFullYear()
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const dt = daysUntil(expISO)
  let color = 'var(--fg-1)'
  if (typeof dt === 'number') {
    if (dt < 7) color = 'var(--signal-bad)'
    else if (dt < 30) color = 'var(--signal-warn)'
  }
  return {
    date: `${y}-${mo}-${day}`,
    days: typeof dt === 'number' ? `(${dt}d)` : '',
    color,
  }
}

function fmtUptime(seconds?: number): string {
  if (!seconds || seconds <= 0) return '—'
  const d = Math.floor(seconds / 86400)
  if (d > 0) return `${d}d`
  const h = Math.floor(seconds / 3600)
  return `${h}h`
}

function NodeCardCompactV2_({
  node,
  record,
  netSpark,
  onClick,
  selected,
  quotaSlot,
}: Props) {
  const status = nodeStatus(record)
  const isOnline = record?.online !== false

  const memPct = resolveRamPercent(record?.memory_used, record?.memory_total)
  const diskPct =
    record?.disk_used && record?.disk_total && record.disk_total > 0
      ? (record.disk_used / record.disk_total) * 100
      : undefined

  const labels = parseLabels(node.tags)
  const quota = computeTrafficQuota(node, record)
  const expiry = fmtExpiry(node.expired_at)

  // Subtitle: OS · cores · RAM · disk (best effort)
  const subtitleParts: string[] = []
  if (node.os) {
    // Strip "GNU/Linux" and version suffix for compactness
    const cleanOs = node.os.replace(/^[A-Za-z]+/, (s) => s).split(' ')[0]
    subtitleParts.push(cleanOs || node.os)
  }
  if (node.cpu_cores) subtitleParts.push(`${node.cpu_cores}c`)
  if (record?.memory_total)
    subtitleParts.push(`${formatBytes(record.memory_total)} RAM`)
  if (record?.disk_total)
    subtitleParts.push(`${formatBytes(record.disk_total)} SSD`)

  const handleClick = () => {
    if (onClick) onClick(node.uuid)
  }

  return (
    <div
      role="button"
      tabIndex={onClick ? 0 : -1}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          handleClick()
        }
      }}
      className="precision-card liftable"
      style={{
        padding: '11px 13px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        height: '100%',
        cursor: onClick ? 'pointer' : 'default',
        opacity: isOnline ? 1 : 0.6,
        outline: selected ? '1px solid var(--accent)' : 'none',
        outlineOffset: selected ? -1 : 0,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {status !== 'good' && (
        <div
          className="status-sweep"
          style={{ background: `linear-gradient(90deg, transparent, ${COLOR_BY_STATUS[status]}, transparent)` }}
        />
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
          <StatusDot status={status} size={6} pulse={status === 'good'} />
          <span
            className="engraved"
            style={{
              fontSize: contentFs(13),
              fontWeight: 600,
              color: 'var(--fg-0)',
              letterSpacing: '-0.01em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
            }}
          >
            {node.name ?? node.uuid.slice(0, 8)}
          </span>
          {node.region && <Etch color="var(--accent-bright)">{node.region}</Etch>}
          {node.group && (
            <Etch color="var(--fg-3)" style={{ whiteSpace: 'nowrap' }}>
              {node.group}
            </Etch>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flexShrink: 0,
            fontFamily: 'var(--font-mono)',
            fontSize: contentFs(10),
            color:
              typeof record?.ping === 'number' && record.ping > 200
                ? 'var(--signal-warn)'
                : 'var(--fg-2)',
          }}
        >
          {isOnline && typeof record?.ping === 'number' && record.ping > 0
            ? `${Math.round(record.ping)}ms`
            : isOnline
              ? ''
              : 'OFFLINE'}
          {isOnline && (record?.loss ?? 0) >= 1 && (
            <span
              title="Packet loss, last hour"
              style={{ color: record!.loss! > 5 ? 'var(--signal-bad)' : 'var(--signal-warn)' }}
            >
              {Math.round(record!.loss!)}% loss
            </span>
          )}
        </div>
      </div>

      {/* Subtitle */}
      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: contentFs(9.5),
          color: 'var(--fg-3)',
          letterSpacing: '0.04em',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {subtitleParts.join(' · ') || '—'}
      </div>

      {/* CPU / MEM / DISK row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          gap: 10,
          marginTop: 1,
        }}
      >
        <MiniMeter label="CPU" pct={isOnline ? record?.cpu : undefined} color="var(--signal-info)" />
        <MiniMeter label="RAM" pct={isOnline ? memPct : undefined} color="var(--accent)" />
        <MiniMeter label="DISK" pct={isOnline ? diskPct : undefined} color="var(--signal-warn)" />
      </div>

      <div className="seam" style={{ marginTop: 2 }} />

      {/* Network row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'baseline',
            fontFamily: 'var(--font-mono)',
            fontVariantNumeric: 'tabular-nums',
            fontSize: contentFs(11),
          }}
        >
          <span style={{ color: 'var(--signal-good)' }}>
            ↓ {record?.network_rx ? formatBps(record.network_rx) : '—'}
          </span>
          <span style={{ color: 'var(--accent)' }}>
            ↑ {record?.network_tx ? formatBps(record.network_tx) : '—'}
          </span>
        </div>
        {netSpark && netSpark.length > 0 && (
          <div style={{ width: 70, height: 14, flexShrink: 0 }}>
            <Sparkline
              data={netSpark}
              color="var(--signal-good)"
              height={14}
              responsive
            />
          </div>
        )}
      </div>

      {/* traffic quota — when this node, or any node in the list, has a threshold */}
      {(quota || quotaSlot) && <TrafficBar quota={quota} variant="compact" />}

      {/* Uptime / Expire row */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          fontFamily: 'var(--font-mono)',
          fontSize: contentFs(10),
          letterSpacing: '0.04em',
        }}
      >
        <span style={{ color: 'var(--fg-3)' }}>
          <Etch>UPTIME</Etch>{' '}
          <span style={{ color: 'var(--fg-1)' }}>
            {fmtUptime(record?.uptime)}
          </span>
        </span>
        <span>
          <Etch>EXPIRE</Etch>{' '}
          <span style={{ color: expiry.color, fontWeight: 500 }}>
            {expiry.date}
          </span>{' '}
          <span style={{ color: 'var(--fg-3)' }}>{expiry.days}</span>
        </span>
      </div>

      {(labels.bandwidth || labels.traffic) && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {labels.bandwidth && <Etch color="var(--signal-info)">{labels.bandwidth.value}</Etch>}
          {labels.traffic && <Etch color="var(--accent-bright)">{labels.traffic.value}</Etch>}
        </div>
      )}
    </div>
  )
}

export const NodeCardCompactV2 = memo(NodeCardCompactV2_)
