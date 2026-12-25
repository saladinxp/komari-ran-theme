import type { CSSProperties, ReactNode } from 'react'
import { SerialPlate } from '@/components/atoms/SerialPlate'

interface Props {
  title: string
  code?: string
  action?: ReactNode
  children: ReactNode
  /** Remove inner padding (for tables / lists that fill edge-to-edge) */
  inset?: boolean
  style?: CSSProperties
  id?: string
}

/**
 * CardFrame — chamfered card with a title rail at the top.
 * Every titled panel uses it, so rails, plates and cut lines match across pages.
 */
export function CardFrame({ title, code, action, children, inset = false, style, id }: Props) {
  return (
    <div
      id={id}
      className="precision-card"
      style={{ display: 'flex', flexDirection: 'column', ...style }}
    >
      <div className="card-rail">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
          <span
            className="engraved"
            style={{
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: '-0.01em',
              color: 'var(--fg-0)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {title}
          </span>
          {code && <SerialPlate>{code}</SerialPlate>}
        </div>
        {action}
      </div>
      <div style={{ padding: inset ? 0 : 14, flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  )
}
