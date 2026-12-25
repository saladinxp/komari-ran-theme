import { memo } from 'react'
import { Etch } from '@/components/atoms/Etch'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { AreaChart } from '@/components/charts/AreaChart'
import { CardFrame } from '@/components/panels/CardFrame'

/**
 * ConnectionsPanel — TCP/UDP sockets and process count.
 *
 * Absolute numbers mean little across a fleet (a busy proxy and an idle relay
 * have nothing in common), so the history is ruled with the node's OWN windowed
 * mean and coloured by how far the count has left it. A count several times its
 * own baseline is what matters: the first visible sign of a port scan, a
 * connection leak, or a flood.
 */
function fmtCount(v?: number): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return Math.round(v).toLocaleString('en-US')
}

/** Colour for a count against its own mean. */
function driftColor(rel: number | undefined, calm: string): string {
  if (rel == null) return calm
  return rel >= 2 ? 'var(--signal-bad)' : rel >= 1.3 ? 'var(--signal-warn)' : calm
}

function ConnectionsPanel_({
  tcp,
  tcpNow,
  udpNow,
  procNow,
  tcpMean,
  xLabels,
  chartHeight = 120,
  code = 'CON · 10',
  windowLabel,
}: {
  tcp: number[]
  tcpNow?: number
  udpNow?: number
  procNow?: number
  tcpMean?: number
  xLabels?: string[]
  chartHeight?: number
  code?: string
  windowLabel?: string
}) {
  const peak = tcp.length > 0 ? Math.max(...tcp) : 0
  const rel = tcpMean && tcpNow != null ? tcpNow / tcpMean : undefined

  return (
    <CardFrame
      title="Connections & Processes"
      code={code}
      inset
      style={{ flex: '1 0 auto' }}
      action={windowLabel ? <Etch>{windowLabel}</Etch> : undefined}
    >
      <div style={{ padding: 14 }}>
        <ReadoutGrid
          columns={3}
          items={[
            { label: 'TCP', value: fmtCount(tcpNow), color: driftColor(rel, 'var(--fg-0)') },
            { label: 'UDP', value: fmtCount(udpNow) },
            { label: 'PROC', value: fmtCount(procNow) },
          ]}
        />
      </div>
      <div style={{ padding: '0 14px 10px' }}>
        <Etch size={8.5}>TCP · 虚线为窗口均值</Etch>
        <AreaChart
          data={tcp}
          height={chartHeight}
          color={driftColor(rel, 'var(--accent)')}
          yMax={Math.max(4, peak * 1.2)}
          gridY={3}
          threshold={tcpMean}
          xLabels={xLabels}
          formatY={fmtCount}
          formatValue={fmtCount}
        />
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          padding: '8px 14px',
          borderTop: '1px solid var(--edge-engrave)',
        }}
      >
        <Etch>均值 {fmtCount(tcpMean)}</Etch>
        <Etch>峰值 {fmtCount(peak)}</Etch>
        <Etch color={driftColor(rel, 'var(--fg-2)')}>
          较均值 {rel != null ? `${rel.toFixed(1)}×` : '—'}
        </Etch>
      </div>
    </CardFrame>
  )
}

export const ConnectionsPanel = memo(ConnectionsPanel_)
