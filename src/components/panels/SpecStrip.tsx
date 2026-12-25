import type { ReactNode } from 'react'
import { Etch } from '@/components/atoms/Etch'
import { StatusDot } from '@/components/atoms/StatusDot'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { contentFs } from '@/utils/fontScale'
import type { Level } from '@/utils/status'

export interface Spec {
  label: string
  value: ReactNode
  sub?: ReactNode
  title?: string
  dot?: Level
  color?: string
}

/**
 * SpecStrip — one plate cut into compartments: etched label, reading, footnote.
 * A single row on desktop, two columns on phones, where values may wrap.
 */
export function SpecStrip({ items }: { items: Spec[] }) {
  const isMobile = useIsMobile()
  const cols = isMobile ? 2 : items.length
  const lastRow = Math.floor((items.length - 1) / cols)
  return (
    <div
      className="precision-card"
      style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {items.map((s, i) => {
        const col = i % cols
        const row = Math.floor(i / cols)
        const alone = isMobile && i === items.length - 1 && col === 0
        return (
          <div
            key={s.label}
            style={{
              gridColumn: alone ? '1 / -1' : undefined,
              padding: '12px 16px',
              borderRight: col < cols - 1 && !alone ? '1px solid var(--edge-engrave)' : 'none',
              // The lit lip on the far side of each cut
              boxShadow: col > 0 ? 'inset 1px 0 0 var(--edge-mid)' : 'none',
              borderBottom: row < lastRow ? '1px solid var(--edge-engrave)' : 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              minWidth: 0,
            }}
          >
            <Etch style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</Etch>
            <span
              className="mono tnum"
              title={s.title ?? (typeof s.value === 'string' ? s.value : undefined)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: contentFs(13),
                fontWeight: 500,
                letterSpacing: '-0.01em',
                lineHeight: 1.3,
                color: s.color ?? 'var(--fg-0)',
              }}
            >
              {s.dot && <StatusDot status={s.dot} size={6} />}
              <span
                style={
                  isMobile
                    ? { overflowWrap: 'anywhere' }
                    : { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                }
              >
                {s.value}
              </span>
            </span>
            {s.sub && <Etch size={8}>{s.sub}</Etch>}
          </div>
        )
      })}
    </div>
  )
}
