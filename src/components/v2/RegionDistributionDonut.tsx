/**
 * RegionDistributionDonut — multi-slice donut chart showing region split,
 * plus a labeled legend to the right.
 *
 * Layout:
 *   ╭───╮   深圳   8  (44.4%)
 *   │ 5 │   香港   3  (16.7%)
 *   ╰───╯   ...
 *
 * Geometry: each slice is rendered as a stroked SVG arc using
 * stroke-dasharray, inside a ring of bezel ticks.
 */

import type { RegionSlice } from '@/hooks/v2'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { CardFrame } from '@/components/panels/CardFrame'
import { contentFs } from '@/utils/fontScale'

interface Props {
  slices: RegionSlice[]
  title?: string
  /** Plate next to the title; defaults to the region count */
  code?: string
  /** Dial size in px */
  size?: number
}

export function RegionDistributionDonut({
  slices,
  title = 'Regions',
  code,
  size = 140,
}: Props) {
  const total = slices.reduce((s, x) => s + x.count, 0)

  const thickness = 9
  const mid = size / 2
  const r = mid - 9 - thickness / 2
  const c = 2 * Math.PI * r
  const GAP = 1.5

  // Slices in order, a hair of track showing between neighbours.
  let cumulative = 0
  const segments = slices.map((slc) => {
    const length = Math.max(0.5, slc.ratio * c - (slices.length > 1 ? GAP : 0))
    const offset = -cumulative
    cumulative += slc.ratio * c
    return { ...slc, length, offset }
  })

  return (
    <CardFrame title={title} code={code ?? `R · ${String(slices.length).padStart(2, '0')}`} style={{ height: '100%' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-evenly',
          gap: 14,
          height: '100%',
        }}
      >
        {/* Dial */}
        <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            {/* Bezel ticks, longer every quarter */}
            {Array.from({ length: 60 }, (_, i) => (
              <line
                key={i}
                x1={mid}
                x2={mid}
                y1={1}
                y2={i % 15 === 0 ? 5 : 3}
                stroke="var(--fg-3)"
                strokeWidth={0.75}
                opacity={i % 5 === 0 ? 0.9 : 0.4}
                transform={`rotate(${i * 6} ${mid} ${mid})`}
              />
            ))}
            <circle
              cx={mid}
              cy={mid}
              r={r}
              fill="none"
              stroke="var(--bg-inset)"
              strokeWidth={thickness + 2}
            />
            {segments.map((seg, i) => (
              <circle
                key={seg.name + i}
                cx={mid}
                cy={mid}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={thickness}
                strokeDasharray={`${seg.length} ${c - seg.length}`}
                strokeDashoffset={seg.offset}
                transform={`rotate(-90 ${mid} ${mid})`}
              />
            ))}
            <circle
              cx={mid}
              cy={mid}
              r={r - thickness / 2 - 4}
              fill="none"
              stroke="var(--grid-line-strong)"
              strokeWidth={1}
            />
          </svg>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
            }}
          >
            <Numeric value={total} size={24} weight={500} />
            <Etch size={8}>Nodes</Etch>
          </div>
        </div>

        {/* Legend */}
        <div
          style={{
            display: 'grid',
            // As many columns as fit, so a long list doesn't stretch the panel.
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 120px), 1fr))',
            columnGap: 18,
            minWidth: 0,
            width: '100%',
          }}
        >
          {segments.map((seg) => (
            <div
              key={seg.name}
              className="mono tnum"
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 7,
                padding: '4px 0',
                borderBottom: '1px solid var(--edge-engrave)',
                fontSize: contentFs(11),
              }}
            >
              <span style={{ width: 7, height: 7, background: seg.color, borderRadius: 1, flexShrink: 0 }} />
              <span
                style={{
                  flex: 1,
                  color: 'var(--fg-1)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {seg.name}
              </span>
              <span style={{ color: 'var(--fg-0)', fontWeight: 500 }}>{seg.count}</span>
              <span style={{ color: 'var(--fg-3)', fontSize: contentFs(9), minWidth: 30, textAlign: 'right' }}>
                {(seg.ratio * 100).toFixed(1)}%
              </span>
            </div>
          ))}
          {slices.length === 0 && <Etch color="var(--fg-3)">No region data</Etch>}
        </div>
      </div>
    </CardFrame>
  )
}
