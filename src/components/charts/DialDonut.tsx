import type { ReactNode } from 'react'

export interface DialSlice {
  key: string
  /** Share of the whole, 0..1 */
  ratio: number
  color: string
}

const THICKNESS = 9
/** A hair of track showing between neighbours */
const GAP = 1.5

/** Ring of shares inside a bezel of sixty ticks, with a reading at the centre. */
export function DialDonut({
  slices,
  size = 140,
  children,
}: {
  slices: DialSlice[]
  size?: number
  children: ReactNode
}) {
  const mid = size / 2
  const r = mid - 9 - THICKNESS / 2
  const c = 2 * Math.PI * r
  const gap = slices.length > 1 ? GAP : 0
  return (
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
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--bg-inset)" strokeWidth={THICKNESS + 2} />
        {slices.map((s, i) => {
          const length = Math.max(0.5, s.ratio * c - gap)
          const before = slices.slice(0, i).reduce((n, x) => n + x.ratio, 0)
          return (
            <circle
              key={s.key}
              cx={mid}
              cy={mid}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={THICKNESS}
              strokeDasharray={`${length} ${c - length}`}
              strokeDashoffset={-before * c}
              transform={`rotate(-90 ${mid} ${mid})`}
            />
          )
        })}
        <circle
          cx={mid}
          cy={mid}
          r={r - THICKNESS / 2 - 4}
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
        {children}
      </div>
    </div>
  )
}
