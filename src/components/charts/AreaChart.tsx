import { memo, useCallback, useId } from 'react'
import { useElementWidth } from '@/hooks/useElementWidth'
import {
  ChartTooltipOverlay,
  formatTipTime,
  useChartTooltip,
  type TooltipPoint,
} from './ChartTooltip'
import { linePath, nearestReading, seriesRuns, type Point } from './seriesPath'

interface Props {
  /** One reading per bucket; NaN where there was none. */
  data: number[]
  /** Initial / fallback width — actual width adapts to parent via ResizeObserver. */
  width?: number
  height?: number
  color?: string
  yMin?: number
  yMax?: number
  /** Threshold line (e.g. 80% danger). Drawn as dashed warn-color line. */
  threshold?: number
  gridY?: number
  gridX?: number
  /** Optional unique gradient id seed (avoid duplicate ids on the page). */
  gradientId?: string
  /** Format the y-axis label given the value */
  formatY?: (v: number) => string
  /** Optional per-point unix-ms timestamps; enables hover tooltip with time. */
  times?: number[]
  /** Optional formatter for the tooltip value (gets units etc). Defaults to v.toFixed(1). */
  formatValue?: (v: number) => string
  /** Labels spread evenly under the plot; the vertical grid follows them. */
  xLabels?: string[]
}

/**
 * AreaChart — full chart with grid, y-axis labels on the right,
 * area fill gradient, current-value dot, optional threshold dashed line,
 * and a hover tooltip showing value (+ time when `times` is provided).
 */
function AreaChart_({
  data,
  width: initialWidth = 400,
  height = 140,
  color = 'var(--accent)',
  yMin = 0,
  yMax = 100,
  threshold,
  gridY = 4,
  gridX: gridXProp = 6,
  gradientId,
  formatY,
  times,
  formatValue,
  xLabels,
}: Props) {
  const [wrapRef, w] = useElementWidth<HTMLDivElement>(initialWidth)
  const autoId = useId()

  const formatLabel = formatY ?? ((v: number) => v.toFixed(0))
  const yLabels = Array.from({ length: gridY + 1 }, (_, i) =>
    formatLabel(yMax - (i / gridY) * (yMax - yMin)),
  )
  const gridX = xLabels ? Math.max(1, xLabels.length - 1) : gridXProp
  // The right margin holds the y labels: 9px mono plus tracking is ~6px a glyph.
  const pad = {
    top: 12,
    right: Math.max(26, Math.max(...yLabels.map((l) => l.length)) * 6 + 10),
    bottom: xLabels ? 20 : 8,
    left: 8,
  }
  const innerW = Math.max(0, w - pad.left - pad.right)
  const innerH = height - pad.top - pad.bottom
  const range = yMax - yMin || 1
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0

  const id = gradientId ?? `grad-${autoId.replace(/\W/g, '')}`

  const fmt = formatValue ?? ((v: number) => v.toFixed(1))

  const resolve = useCallback(
    (svgX: number): TooltipPoint | null => {
      if (data.length === 0 || stepX === 0) return null
      const localX = svgX - pad.left
      const idx = nearestReading(
        data,
        Math.max(0, Math.min(data.length - 1, Math.round(localX / stepX))),
      )
      if (idx < 0) return null
      const v = data[idx]
      const cx = pad.left + idx * stepX
      const cy =
        pad.top + innerH - ((Math.max(yMin, Math.min(yMax, v)) - yMin) / range) * innerH
      const t = times?.[idx]
      return {
        cx,
        cy,
        color,
        valueText: fmt(v),
        subText: t ? formatTipTime(t) : undefined,
      }
    },
    [data, stepX, pad.left, pad.top, innerH, yMin, yMax, range, times, color, fmt],
  )

  const tooltip = useChartTooltip({
    width: w,
    height,
    innerLeft: pad.left,
    innerRight: pad.left + innerW,
    innerTop: pad.top,
    innerBottom: pad.top + innerH,
    resolve,
  })

  if (data.length === 0) {
    return (
      <div
        ref={wrapRef}
        style={{
          width: '100%',
          height,
          background: 'var(--bg-inset)',
          border: '1px solid var(--edge-engrave)',
          borderRadius: 2,
        }}
      />
    )
  }

  const floor = pad.top + innerH
  const lines = seriesRuns(data).map((run) =>
    run.map(
      (i): Point => [
        pad.left + i * stepX,
        floor - ((Math.max(yMin, Math.min(yMax, data[i])) - yMin) / range) * innerH,
      ],
    ),
  )
  const last = lines[lines.length - 1]?.at(-1)

  // Combine refs: useElementWidth and useChartTooltip both want the wrapper.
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
        {/* horizontal grid */}
        {Array.from({ length: gridY + 1 }, (_, i) => {
          const y = pad.top + (i / gridY) * innerH
          const isEdge = i === 0 || i === gridY
          return (
            <line
              key={`gy${i}`}
              x1={pad.left}
              x2={pad.left + innerW}
              y1={y}
              y2={y}
              stroke="var(--grid-line-strong)"
              strokeWidth={1}
              strokeDasharray={isEdge ? '0' : '2 3'}
              opacity={isEdge ? 1 : 0.6}
            />
          )
        })}
        {/* vertical grid */}
        {Array.from({ length: gridX + 1 }, (_, i) => {
          const x = pad.left + (i / gridX) * innerW
          return (
            <line
              key={`gx${i}`}
              x1={x}
              x2={x}
              y1={pad.top}
              y2={pad.top + innerH}
              stroke="var(--grid-line)"
              strokeWidth={1}
            />
          )
        })}
        {/* threshold */}
        {threshold != null && threshold >= yMin && threshold <= yMax && (
          <line
            x1={pad.left}
            x2={pad.left + innerW}
            y1={pad.top + innerH - ((threshold - yMin) / range) * innerH}
            y2={pad.top + innerH - ((threshold - yMin) / range) * innerH}
            stroke="var(--signal-warn)"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.7}
          />
        )}
        {/* fill */}
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {lines.map((pts, i) => (
          <g key={`run${i}`}>
            <path
              d={`${linePath(pts)} L${pts[pts.length - 1][0]},${floor} L${pts[0][0]},${floor} Z`}
              fill={`url(#${id})`}
            />
            {pts.length > 1 ? (
              <path d={linePath(pts)} stroke={color} strokeWidth={1.4} fill="none" strokeLinejoin="round" />
            ) : (
              <circle cx={pts[0][0]} cy={pts[0][1]} r={1.4} fill={color} />
            )}
          </g>
        ))}
        {/* current dot */}
        {last && (
          <>
            <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />
            <circle cx={last[0]} cy={last[1]} r="5" fill={color} opacity="0.2" />
          </>
        )}
        {xLabels?.map((label, i) => (
          <text
            key={`xt${i}`}
            x={pad.left + (i / gridX) * innerW}
            y={height - 4}
            textAnchor={i === 0 ? 'start' : i === gridX ? 'end' : 'middle'}
            fontSize="9"
            fill="var(--fg-3)"
            fontFamily="var(--font-mono)"
            letterSpacing="0.1em"
          >
            {label}
          </text>
        ))}
        {/* y-axis labels (right side) */}
        {yLabels.map((label, i) => {
          const y = pad.top + (i / gridY) * innerH
          return (
            <text
              key={`yt${i}`}
              x={pad.left + innerW + 5}
              y={y + 3}
              fontSize="9"
              fill="var(--fg-3)"
              fontFamily="var(--font-mono)"
              letterSpacing="0.1em"
            >
              {label}
            </text>
          )
        })}
      </svg>
      <ChartTooltipOverlay hover={tooltip.hover} width={w} height={height} />
    </div>
  )
}

export const AreaChart = memo(AreaChart_)
