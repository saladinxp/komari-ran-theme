import { memo } from 'react'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'

type Status = 'good' | 'warn' | 'bad' | 'accent'

interface Props {
  value: number
  max?: number
  size?: number
  label?: string
  unit?: string
  status?: Status
  format?: (v: number) => string
}

const COLOR: Record<Status, string> = {
  good: 'var(--signal-good)',
  warn: 'var(--signal-warn)',
  bad: 'var(--signal-bad)',
  accent: 'var(--accent)',
}

const START = -135
const SWEEP = 270
const TICKS = 60

/**
 * RadialGauge — 270° dial, open at the bottom where the label sits.
 * From the rim inwards: a bezel of 60 ticks lit up to the reading (longer every
 * tenth), the recessed channel with the value arc, then the number.
 */
function RadialGauge_({
  value,
  max = 100,
  size = 140,
  label,
  unit = '%',
  status = 'good',
  format = (v) => v.toFixed(1),
}: Props) {
  const pct = max > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / max)) : 0
  const color = COLOR[status]
  const text = Number.isFinite(value) ? format(value) : '—'
  const mid = size / 2
  const r = mid - 14

  /** Point on the dial; 0° is twelve o'clock, clockwise positive. */
  const at = (deg: number, radius: number): [number, number] => {
    const rad = ((deg - 90) * Math.PI) / 180
    return [mid + radius * Math.cos(rad), mid + radius * Math.sin(rad)]
  }
  const arc = (share: number) => {
    const [sx, sy] = at(START, r)
    const [ex, ey] = at(START + SWEEP * share, r)
    return `M${sx},${sy} A${r},${r} 0 ${SWEEP * share > 180 ? 1 : 0} 1 ${ex},${ey}`
  }

  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} style={{ display: 'block' }}>
        {Array.from({ length: TICKS + 1 }, (_, i) => {
          const deg = START + (i / TICKS) * SWEEP
          const lit = pct > 0 && i / TICKS <= pct
          const major = i % (TICKS / 10) === 0
          const [x1, y1] = at(deg, mid - 2)
          const [x2, y2] = at(deg, mid - (major ? 8 : 6))
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={lit ? color : 'var(--fg-3)'}
              strokeWidth={major ? 1.2 : 0.8}
              opacity={lit ? 0.95 : major ? 0.7 : 0.35}
            />
          )
        })}
        {/* Channel: engraved rim, then the recessed bed */}
        <path d={arc(1)} stroke="var(--edge-engrave)" strokeWidth="7" fill="none" strokeLinecap="round" />
        <path d={arc(1)} stroke="var(--bg-inset)" strokeWidth="5" fill="none" strokeLinecap="round" />
        {pct > 0 && (
          <path
            d={arc(pct)}
            stroke={color}
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 3px ${color})` }}
          />
        )}
        <circle
          cx={mid}
          cy={mid}
          r={r - 9}
          fill="none"
          stroke="var(--grid-line-strong)"
          strokeWidth="1"
          strokeDasharray="1 4"
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        {/* Long units such as MB/s need a smaller figure to clear the arc. */}
        <Numeric value={text} unit={text === '—' ? undefined : unit} size={size * (text.length + unit.length > 6 ? 0.165 : 0.2)} />
      </div>
      {label && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: size * 0.07,
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          <Etch>{label}</Etch>
        </div>
      )}
    </div>
  )
}

export const RadialGauge = memo(RadialGauge_)
