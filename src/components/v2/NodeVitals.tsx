/**
 * NodeVitals — the readings of one node, shared by the detail drawer and the
 * inline side panel: address, three segmented gauges, then a framed cluster of
 * traffic, latency, uptime and expiry.
 */

import { useState } from 'react'
import type { KomariNode, KomariRecord } from '@/types/komari'
import { nodeStatus } from '@/hooks/v2'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { StatusDot } from '@/components/atoms/StatusDot'
import { contentFs } from '@/utils/fontScale'
import {
  daysUntil,
  formatBps,
  formatBytes,
  formatUptimeShort,
  resolveRamPercent,
} from '@/utils/format'

function fmtIsoDate(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Name, region plate and spec line; sits on the panel's title rail. */
export function NodeHeading({ node, record }: { node: KomariNode; record?: KomariRecord }) {
  const spec = [
    node.os,
    node.cpu_cores ? `${node.cpu_cores}c` : null,
    record?.memory_total ? formatBytes(record.memory_total) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <StatusDot status={nodeStatus(record)} size={6} />
        <h3
          className="engraved"
          style={{
            margin: 0,
            fontSize: contentFs(14),
            fontWeight: 600,
            color: 'var(--fg-0)',
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {node.name ?? node.uuid.slice(0, 8)}
        </h3>
        {node.region && <SerialPlate>{node.region}</SerialPlate>}
      </div>
      <span
        className="mono"
        title={spec}
        style={{
          fontSize: contentFs(9.5),
          color: 'var(--fg-3)',
          letterSpacing: '0.04em',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {spec}
      </span>
    </div>
  )
}

function Gauge({
  label,
  pct,
  detail,
  color,
}: {
  label: string
  pct: number | undefined
  detail?: string
  color: string
}) {
  const valid = typeof pct === 'number' && Number.isFinite(pct)
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        // Paints its own face, so the 1px seam between rows shows the frame colour.
        background: 'var(--bg-2)',
        padding: '8px 10px 10px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Etch>{label}</Etch>
        <span
          className="mono tnum"
          style={{ fontSize: contentFs(13), fontWeight: 500, color: 'var(--fg-0)' }}
        >
          {valid ? Math.round(pct) : '—'}
          <span style={{ fontSize: contentFs(9), color: 'var(--fg-2)', marginLeft: 1 }}>%</span>
        </span>
      </div>
      {detail && (
        <span
          className="mono tnum"
          style={{
            fontSize: contentFs(10),
            color: 'var(--fg-2)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {detail}
        </span>
      )}
      <BlockMeter
        value={valid ? pct : 0}
        blocks={32}
        color={valid && pct > 90 ? 'var(--signal-bad)' : color}
      />
    </div>
  )
}

function CopyableLine({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    if (!navigator?.clipboard?.writeText) return
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    })
  }
  return (
    <div
      className="precision-inset"
      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px' }}
    >
      <Etch>{label}</Etch>
      <span
        className="mono tnum"
        style={{
          flex: 1,
          fontSize: contentFs(11),
          color: 'var(--fg-0)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {value}
      </span>
      <button
        type="button"
        onClick={handleCopy}
        style={{ padding: 0, border: 0, background: 'none', cursor: 'pointer' }}
      >
        <Etch color={copied ? 'var(--signal-good)' : 'var(--fg-2)'}>{copied ? 'Copied' : 'Copy'}</Etch>
      </button>
    </div>
  )
}

export function NodeVitals({ node, record }: { node: KomariNode; record?: KomariRecord }) {
  const online = !!record?.online
  const memPct = resolveRamPercent(record?.memory_used, record?.memory_total)
  const diskPct =
    record?.disk_used && record?.disk_total && record.disk_total > 0
      ? (record.disk_used / record.disk_total) * 100
      : undefined
  const days = daysUntil(node.expired_at)
  const expColor =
    typeof days !== 'number'
      ? 'var(--fg-3)'
      : days < 7
        ? 'var(--signal-bad)'
        : days < 30
          ? 'var(--signal-warn)'
          : 'var(--fg-1)'
  // The field name differs between Komari versions; guests don't get it at all.
  const ip = (node as { ipv4?: string }).ipv4 ?? (node as { ip?: string }).ip ?? ''
  const usage = (used?: number, total?: number) =>
    used !== undefined && total ? `${formatBytes(used)} / ${formatBytes(total)}` : undefined

  return (
    <>
      {ip && <CopyableLine label="IP" value={ip} />}
      {node.group && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Etch>Group</Etch>
          <span style={{ fontSize: contentFs(11), color: 'var(--fg-1)' }}>{node.group}</span>
        </div>
      )}
      <div
        style={{
          display: 'grid',
          gap: 1,
          background: 'var(--edge-engrave)',
          border: 'var(--hairline) solid var(--edge-engrave)',
          borderRadius: 'var(--radius-sm)',
          boxShadow: 'var(--shadow-inset)',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <Gauge
          label="CPU"
          pct={online ? record?.cpu : undefined}
          detail={node.cpu_name ?? undefined}
          color="var(--signal-info)"
        />
        <Gauge
          label="Memory"
          pct={online ? memPct : undefined}
          detail={usage(record?.memory_used, record?.memory_total)}
          color="var(--accent)"
        />
        <Gauge
          label="Disk"
          pct={online ? diskPct : undefined}
          detail={usage(record?.disk_used, record?.disk_total)}
          color="var(--signal-warn)"
        />
      </div>
      <ReadoutGrid
        dense
        items={[
          {
            label: '↑ OUTBOUND',
            value: record?.network_tx ? formatBps(record.network_tx) : '—',
            color: 'var(--accent-bright)',
          },
          {
            label: '↓ INBOUND',
            value: record?.network_rx ? formatBps(record.network_rx) : '—',
            color: 'var(--signal-good)',
          },
          {
            label: '↑ TOTAL',
            value: record?.network_total_up ? formatBytes(record.network_total_up) : '—',
            color: 'var(--fg-0)',
          },
          {
            label: '↓ TOTAL',
            value: record?.network_total_down ? formatBytes(record.network_total_down) : '—',
            color: 'var(--fg-0)',
          },
          {
            label: 'LATENCY',
            value: record?.ping ? `${Math.round(record.ping)} ms` : '—',
            color: (record?.ping ?? 0) > 200 ? 'var(--signal-warn)' : 'var(--fg-0)',
          },
          {
            label: 'PACKET LOSS',
            value: typeof record?.loss === 'number' ? `${record.loss.toFixed(1)}%` : '—',
            color: (record?.loss ?? 0) > 5 ? 'var(--signal-bad)' : 'var(--fg-0)',
          },
          { label: 'UPTIME', value: formatUptimeShort(record?.uptime), color: 'var(--fg-1)' },
          {
            label: 'EXPIRES',
            value: (
              <span title={typeof days === 'number' ? `${days}d` : undefined}>
                {fmtIsoDate(node.expired_at)}
              </span>
            ),
            color: expColor,
          },
        ]}
      />
    </>
  )
}
