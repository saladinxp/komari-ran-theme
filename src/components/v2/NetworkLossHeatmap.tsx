/**
 * NetworkLossHeatmap — world map showing per-node packet loss as colored
 * bubbles. Uses the same world-atlas / d3-geo pipeline as VisitorFocusMap,
 * so the geography looks real instead of hand-drawn polygons.
 *
 * Bubble color and size scale with loss percent:
 *
 *   < 0.1%    healthy green, small
 *   0.1 – 0.5 lime
 *   0.5 – 1   yellow
 *   1   – 2   amber
 *   > 2%      red, large
 *
 * Offline nodes show as red bubbles regardless of loss.
 *
 * Projection: Natural Earth — better for compact aspect ratios than
 * equirectangular (continents aren't stretched at the top/bottom).
 */

import { useMemo } from 'react'
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { FeatureCollection, Geometry, GeoJsonProperties } from 'geojson'
import topo from 'world-atlas/land-110m.json'

import type { KomariNode, KomariRecord } from '@/types/komari'
import { Etch } from '@/components/atoms/Etch'
import { CardFrame } from '@/components/panels/CardFrame'
import { nodeToLonLat } from '@/utils/cities'

// Coastlines only: at this size country borders are sub-pixel, and the land file
// is half the bytes and one <path> instead of 177.
const LAND = feature(
  topo as unknown as Topology,
  (topo as unknown as Topology).objects.land,
) as FeatureCollection<Geometry, GeoJsonProperties>

const GRATICULE = geoGraticule10()

// Steps between the theme's own signal colours, so the scale follows the theme.
const LOSS_MILD = 'color-mix(in oklab, var(--signal-good) 50%, var(--signal-warn))'
const LOSS_HIGH = 'color-mix(in oklab, var(--signal-warn) 50%, var(--signal-bad))'

const SCALE = [
  { color: 'var(--signal-good)', label: '<0.1%' },
  { color: LOSS_MILD, label: '0.1–0.5' },
  { color: 'var(--signal-warn)', label: '0.5–1' },
  { color: LOSS_HIGH, label: '1–2' },
  { color: 'var(--signal-bad)', label: '>2%' },
]

interface Props {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  title?: string
  code?: string
}

interface Bubble {
  uuid: string
  name: string
  cx: number
  cy: number
  loss: number
  online: boolean
  size: number
  color: string
}

function colorForLoss(loss: number, online: boolean): string {
  if (!online) return 'var(--signal-bad)'
  if (loss > 2) return 'var(--signal-bad)'
  if (loss > 1) return LOSS_HIGH
  if (loss > 0.5) return 'var(--signal-warn)'
  if (loss > 0.1) return LOSS_MILD
  return 'var(--signal-good)'
}

function sizeForLoss(loss: number, online: boolean): number {
  if (!online || loss > 2) return 5.5
  if (loss > 0.5) return 4.5
  return 3.5
}

export function NetworkLossHeatmap({
  nodes,
  records,
  title = 'Packet Loss Map',
  code = 'L · 02',
}: Props) {
  const width = 760
  const height = 340

  // Natural Earth projection — fitted to the SVG canvas
  const projection = useMemo(
    () => geoNaturalEarth1().fitWidth(width, { type: 'Sphere' }),
    [width, height],
  )
  const path = useMemo(() => geoPath(projection), [projection])

  // The page re-renders every second; the geography does not change.
  const base = useMemo(
    () => (
      <>
        <path
          d={path(GRATICULE) ?? undefined}
          fill="none"
          stroke="var(--map-graticule)"
          strokeWidth={0.6}
        />
        <path
          d={path({ type: 'Sphere' }) ?? undefined}
          fill="none"
          stroke="var(--grid-line-strong)"
          strokeWidth={0.8}
        />
        {LAND.features.map((c, i) => (
          <path
            key={i}
            d={path(c) ?? undefined}
            fill="var(--map-land)"
            stroke="var(--map-border)"
            strokeWidth={0.5}
          />
        ))}
      </>
    ),
    [path],
  )

  const bubbles: Bubble[] = useMemo(() => {
    const out: Bubble[] = []
    for (const n of nodes) {
      const lonLat = nodeToLonLat(n)
      if (!lonLat) continue
      const projected = projection(lonLat)
      if (!projected) continue
      const [cx, cy] = projected
      const r = records[n.uuid]
      const online = !!r?.online
      const loss = typeof r?.loss === 'number' ? r.loss : 0
      out.push({
        uuid: n.uuid,
        name: n.name ?? n.uuid.slice(0, 8),
        cx,
        cy,
        loss,
        online,
        size: sizeForLoss(loss, online),
        color: colorForLoss(loss, online),
      })
    }
    // Render highest-loss bubbles last so they sit on top
    out.sort((a, b) => a.loss - b.loss)
    return out
  }, [nodes, records, projection])

  return (
    <CardFrame
      title={title}
      code={code}
      inset
      style={{ height: '100%' }}
      action={
        <a href="#/map" style={{ textDecoration: 'none' }}>
          <Etch>Geo Map →</Etch>
        </a>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <svg
          viewBox={`0 6 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ width: '100%', height: 'auto', display: 'block', flex: 1, padding: '8px 8px 4px' }}
        >
          {base}

          {bubbles.map((b) => (
            <g key={b.uuid}>
              <circle
                cx={b.cx}
                cy={b.cy}
                r={b.size + 4}
                fill="none"
                stroke={b.color}
                strokeWidth={0.8}
                opacity={0.55}
              />
              <circle cx={b.cx} cy={b.cy} r={b.size} fill={b.color}>
                <title>
                  {b.name} · {b.online ? `loss ${b.loss.toFixed(2)}%` : 'offline'}
                </title>
              </circle>
            </g>
          ))}

          {bubbles.length === 0 && (
            <text
              x={width / 2}
              y={height / 2}
              textAnchor="middle"
              fontFamily="var(--font-mono)"
              fontSize={13}
              fill="var(--fg-3)"
              letterSpacing="0.1em"
            >
              no node coordinates available
            </text>
          )}
        </svg>

        {/* Scale */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${SCALE.length}, 1fr)`,
            gap: 3,
            padding: '8px 14px 10px',
            borderTop: '1px solid var(--edge-engrave)',
            boxShadow: '0 1px 0 var(--edge-mid) inset',
          }}
        >
          {SCALE.map((row) => (
            <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ height: 3, background: row.color, borderRadius: 0.5 }} />
              <Etch size={8} color="var(--fg-3)" style={{ letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                {row.label}
              </Etch>
            </div>
          ))}
        </div>
      </div>
    </CardFrame>
  )
}
