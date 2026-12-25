import { memo } from 'react'
import { useElementWidth } from '@/hooks/useElementWidth'
import { ChartTooltipOverlay, useChartTooltip } from './ChartTooltip'

interface Props {
  data: number[]
  /** One label per column; '' skips it. */
  labels: string[]
  width?: number
  height?: number
  color?: string
  /** Per-column colour, for charts whose columns are categories. */
  colors?: string[]
  /** Index of the column to mark as the current one. */
  current?: number
  formatY: (v: number) => string
  formatValue?: (v: number) => string
}

const BLOCK = 3
const SEAM = 1.5
const TIERS = 4

/**
 * ColumnChart — columns built from stacked blocks on a ruled ground, like a
 * bank of level meters. Slim columns centred in their slots; the grid, the y
 * scale and the baseline match AreaChart.
 */
function ColumnChart_({
  data,
  labels,
  width: initialWidth = 360,
  height = 140,
  color = 'var(--accent)',
  colors,
  current,
  formatY,
  formatValue = formatY,
}: Props) {
  const [wrapRef, w] = useElementWidth<HTMLDivElement>(initialWidth)

  const peak = Math.max(...data, 0)
  const top = peak > 0 ? peak * 1.12 : 1
  const yLabels = Array.from({ length: TIERS + 1 }, (_, i) => formatY(top * (1 - i / TIERS)))
  const pad = {
    top: 10,
    right: Math.max(26, Math.max(...yLabels.map((l) => l.length)) * 6 + 10),
    bottom: 20,
    left: 8,
  }
  const innerW = Math.max(0, w - pad.left - pad.right)
  const innerH = height - pad.top - pad.bottom
  const floor = pad.top + innerH
  const slot = data.length > 0 ? innerW / data.length : 0
  const barW = Math.max(2, Math.min(18, slot * 0.6))
  const centre = (i: number) => pad.left + (i + 0.5) * slot

  const tooltip = useChartTooltip({
    width: w,
    height,
    innerLeft: pad.left,
    innerRight: pad.left + innerW,
    innerTop: pad.top,
    innerBottom: floor,
    resolve: (x) => {
      if (slot === 0) return null
      const i = Math.max(0, Math.min(data.length - 1, Math.floor((x - pad.left) / slot)))
      return {
        cx: centre(i),
        cy: floor - (data[i] / top) * innerH,
        color: colors?.[i] ?? color,
        valueText: formatValue(data[i]),
        subText: labels[i] || undefined,
      }
    },
  })

  const setRefs = (el: HTMLDivElement | null) => {
    ;(wrapRef as { current: HTMLDivElement | null }).current = el
    ;(tooltip.wrapRef as { current: HTMLDivElement | null }).current = el
  }

  return (
    <div
      ref={setRefs}
      onMouseMove={tooltip.bind.onMouseMove}
      onMouseLeave={tooltip.bind.onMouseLeave}
      style={{ width: '100%', height, position: 'relative', cursor: 'crosshair' }}
    >
      <svg width={w} height={height} style={{ display: 'block' }}>
        {yLabels.map((label, i) => {
          const y = pad.top + (i / TIERS) * innerH
          const edge = i === 0 || i === TIERS
          return (
            <g key={`y${i}`}>
              <line
                x1={pad.left}
                x2={pad.left + innerW}
                y1={y}
                y2={y}
                stroke="var(--grid-line-strong)"
                strokeDasharray={edge ? '0' : '2 3'}
                opacity={edge ? 1 : 0.6}
              />
              <text
                x={pad.left + innerW + 5}
                y={y + 3}
                fontSize="9"
                fill="var(--fg-3)"
                fontFamily="var(--font-mono)"
                letterSpacing="0.1em"
              >
                {label}
              </text>
            </g>
          )
        })}
        {data.map((v, i) => {
          const c = colors?.[i] ?? color
          // Whole blocks only; any reading above zero lights at least one.
          const blocks = v > 0 ? Math.max(1, Math.round(((v / top) * innerH) / (BLOCK + SEAM))) : 0
          return (
            <g key={`c${i}`} opacity={current == null || current === i ? 1 : 0.72}>
              {Array.from({ length: blocks }, (_, b) => (
                <rect
                  key={b}
                  x={centre(i) - barW / 2}
                  y={floor - 1 - (b + 1) * BLOCK - b * SEAM}
                  width={barW}
                  height={BLOCK}
                  rx={0.5}
                  fill={c}
                  // The cap block is brightest, so the level reads at a glance.
                  opacity={b === blocks - 1 ? 1 : 0.62}
                />
              ))}
              <line x1={centre(i)} x2={centre(i)} y1={floor} y2={floor + 3} stroke="var(--grid-line-strong)" />
              {labels[i] && (
                <text
                  x={centre(i)}
                  y={height - 5}
                  textAnchor="middle"
                  fontSize="9"
                  fill={current === i ? 'var(--fg-1)' : 'var(--fg-3)'}
                  fontFamily="var(--font-mono)"
                  letterSpacing="0.06em"
                >
                  {labels[i]}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <ChartTooltipOverlay hover={tooltip.hover} width={w} height={height} />
    </div>
  )
}

export const ColumnChart = memo(ColumnChart_)
