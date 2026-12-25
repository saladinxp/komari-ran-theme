/**
 * BlockMeter — segmented gauge with a faint glow on the lit blocks.
 *
 * Two ways to drive it:
 *   value  — 0..100, lights the matching share of `blocks` in one colour
 *   cells  — one entry per block: a colour, or null for an unlit block
 */

interface Props {
  value?: number
  blocks?: number
  color?: string
  cells?: (string | null)[]
  /** Hover text per block */
  titles?: string[]
  height?: number
  /** Gap between blocks in px */
  gap?: number
}

export function BlockMeter({
  value = 0,
  blocks = 20,
  color = 'var(--accent)',
  cells,
  titles,
  height = 6,
  gap = 1.5,
}: Props) {
  const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * blocks)
  const lit = cells ?? Array.from({ length: blocks }, (_, i) => (i < filled ? color : null))
  return (
    <div style={{ display: 'flex', gap }}>
      {lit.map((c, i) => (
        <div
          key={i}
          title={titles?.[i]}
          style={{
            flex: 1,
            height,
            background: c ?? 'var(--bg-inset)',
            border: '1px solid var(--edge-engrave)',
            borderRadius: 1,
            boxShadow: c ? `0 0 3px ${c}` : 'none',
            opacity: c ? 0.95 : 0.6,
          }}
        />
      ))}
    </div>
  )
}
