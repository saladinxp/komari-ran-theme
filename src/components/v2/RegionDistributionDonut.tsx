/**
 * RegionDistributionDonut — multi-slice donut chart showing region split,
 * plus a labeled legend to the right.
 *
 * Layout:
 *   ╭───╮   深圳   8  (44.4%)
 *   │ 5 │   香港   3  (16.7%)
 *   ╰───╯   ...
 */

import type { RegionSlice } from '@/hooks/v2'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { DialDonut } from '@/components/charts/DialDonut'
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
        <DialDonut slices={slices.map((x) => ({ key: x.name, ratio: x.ratio, color: x.color }))} size={size}>
          <Numeric value={total} size={24} weight={500} />
          <Etch size={8}>Nodes</Etch>
        </DialDonut>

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
          {slices.map((seg) => (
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
