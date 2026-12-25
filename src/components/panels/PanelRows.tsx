/**
 * Rows for `inset` cards: they run edge to edge and are parted by the same cut
 * lines as the card rails.
 */

import type { ReactNode } from 'react'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { StatusDot } from '@/components/atoms/StatusDot'
import { contentFs } from '@/utils/fontScale'
import { LEVEL_COLOR, type Level } from '@/utils/status'

const clip = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const

/** Label on the left, reading on the right. */
export function ReadingRow({
  label,
  value,
  unit,
  dot,
  title,
  strong = false,
  color,
}: {
  label: string
  value: ReactNode
  unit?: string
  dot?: Level | 'info'
  title?: string
  /** Totals and headline readings: larger, on a raised strip. */
  strong?: boolean
  color?: string
}) {
  return (
    <div
      className="panel-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        minHeight: strong ? 40 : 30,
        padding: '0 14px',
        background: strong ? 'var(--bg-1)' : undefined,
      }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {dot && <StatusDot status={dot} size={5} />}
        <Etch>{label}</Etch>
      </span>
      <span
        className="mono tnum"
        title={title}
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: 'right',
          fontSize: contentFs(strong ? 17 : 11.5),
          fontWeight: 500,
          color: color ?? (strong ? 'var(--fg-0)' : 'var(--fg-1)'),
          ...clip,
        }}
      >
        {value}
        {unit && value !== '—' && (
          <span style={{ fontSize: contentFs(9), color: 'var(--fg-2)', marginLeft: 4 }}>{unit}</span>
        )}
      </span>
    </div>
  )
}

/** Label, reading and detail over a segmented gauge. */
export function GaugeRow({
  label,
  value,
  unit,
  pct,
  detail,
  level = 'good',
  color = 'var(--accent)',
  blocks = 40,
  note,
}: {
  label: string
  value: string
  unit?: string
  pct: number
  detail?: string
  level?: Level
  /** Colour of the lit blocks while the level is fine. */
  color?: string
  blocks?: number
  /** Small print under the gauge */
  note?: string
}) {
  return (
    <div className="panel-row" style={{ padding: '8px 14px 10px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6 }}>
        <Etch>{label}</Etch>
        <span
          className="mono tnum"
          style={{
            flex: 1,
            minWidth: 0,
            textAlign: 'right',
            fontSize: contentFs(10),
            color: 'var(--fg-3)',
            ...clip,
          }}
        >
          {detail}
        </span>
        <span
          className="mono tnum"
          style={{
            minWidth: 46,
            textAlign: 'right',
            fontSize: contentFs(13),
            fontWeight: 500,
            color: level === 'good' ? 'var(--fg-0)' : LEVEL_COLOR[level],
          }}
        >
          {value}
          {unit && value !== '—' && (
            <span style={{ fontSize: contentFs(9), color: 'var(--fg-2)', marginLeft: 1 }}>{unit}</span>
          )}
        </span>
      </div>
      <BlockMeter
        value={pct}
        blocks={blocks}
        height={5}
        color={level === 'good' ? color : LEVEL_COLOR[level]}
      />
      {note && (
        <div
          className="mono tnum"
          title={note}
          style={{ marginTop: 6, fontSize: contentFs(9.5), color: 'var(--fg-3)', ...clip }}
        >
          {note}
        </div>
      )}
    </div>
  )
}

/** Live reading on a card's title rail. */
export function RailReading({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="mono tnum"
      style={{
        fontSize: contentFs(11),
        fontWeight: 600,
        color: color ?? 'var(--accent-bright)',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  )
}

/** Centred note for a card with nothing to list. */
export function EmptyNote({ children, height = 72 }: { children: ReactNode; height?: number }) {
  return (
    <div style={{ minHeight: height, display: 'grid', placeItems: 'center', padding: 14 }}>
      <Etch color="var(--fg-3)">{children}</Etch>
    </div>
  )
}
