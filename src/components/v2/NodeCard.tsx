import { memo } from 'react'
/**
 * NodeCard — style-aware node card dispatcher.
 *
 * Renders either NodeCardClassic or NodeCardCompactV2 depending on the
 * card style preference. Callers pass props once; this component picks
 * the right component to render.
 *
 *   <NodeCard style="compact" node={n} record={r} onClick={openDrawer} />
 *
 * For the classic style, click-to-open-drawer is wired by wrapping the
 * classic card in a clickable div (the classic card itself doesn't take
 * onClick — it's a pure visual). This keeps both styles consistent for
 * the consumer.
 */

import { useCallback } from 'react'
import type { KomariNode, KomariRecord } from '@/types/komari'
import { nodeStatus } from '@/hooks/v2'
import type { NodeCardStyle } from './CardStyleSwitcher'
import { NodeCardClassic } from './NodeCardClassic'
import { NodeCardCompactV2 } from './NodeCardCompactV2'

interface Props {
  style: NodeCardStyle
  node: KomariNode
  record?: KomariRecord
  /** Combined throughput — drawn by the compact variant. */
  netSpark?: number[]
  /** Split by direction — drawn by the classic variant. */
  netInSpark?: number[]
  netOutSpark?: number[]
  pingSpark?: number[]
  pingLoss?: number[]
  pingStats?: { avg?: number; loss: number; taskName?: string }
  onClick?: (uuid: string) => void
  selected?: boolean
  /** Keep room for the quota bar even without a threshold */
  quotaSlot?: boolean
}

function NodeCard_({
  style,
  node,
  record,
  netSpark,
  netInSpark,
  netOutSpark,
  pingSpark,
  pingLoss,
  pingStats,
  onClick,
  selected,
  quotaSlot,
}: Props) {
  const handleClick = useCallback(() => {
    if (onClick) onClick(node.uuid)
  }, [onClick, node.uuid])

  if (style === 'compact') {
    return (
      <NodeCardCompactV2
        node={node}
        record={record}
        netSpark={netSpark}
        onClick={onClick}
        selected={selected}
        quotaSlot={quotaSlot}
      />
    )
  }

  // Classic: wrap in clickable div since the legacy card is a pure visual
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : -1}
      onClick={onClick ? handleClick : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                handleClick()
              }
            }
          : undefined
      }
      style={{
        cursor: onClick ? 'pointer' : 'default',
        outline: selected ? '1px solid var(--accent)' : 'none',
        outlineOffset: 0,
        borderRadius: 'var(--radius-md)',
      }}
    >
      <NodeCardClassic
        node={node}
        record={record}
        netInSpark={netInSpark}
        netOutSpark={netOutSpark}
        pingSpark={pingSpark}
        pingLoss={pingLoss}
        pingStats={pingStats}
        status={nodeStatus(record)}
        quotaSlot={quotaSlot}
      />
    </div>
  )
}

export const NodeCard = memo(NodeCard_)
