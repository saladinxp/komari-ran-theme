/**
 * RecentEventsPanel — chronological list of node status transitions.
 *
 *   RECENT EVENTS                     [VIEW ALL →]
 *   ● 香港HKT KAZE  节点恢复在线           2m ago
 *   ● 广州腾讯      节点带宽恢复正常       7m ago
 *   ● 深圳无忧佛山  节点延迟恢复正常       12m ago
 *   ● 云悠香港      节点配置更新           18m ago
 *   ● 上海腾讯      节点异常已恢复         25m ago
 *
 * Empty state encourages first-run users: "Events appear here as nodes
 * transition state." The list is fed by useRecentEvents().
 */

import type { EventKind, NodeEvent } from '@/hooks/v2'
import { CardFrame } from '@/components/panels/CardFrame'
import { Etch } from '@/components/atoms/Etch'
import { StatusDot } from '@/components/atoms/StatusDot'
import { contentFs } from '@/utils/fontScale'
import { PanelFooterLink } from './PanelFooterLink'

interface Props {
  events: NodeEvent[]
  title?: string
  /** Click handler for an event row */
  onEventClick?: (uuid: string) => void
  /** Optional footer "View All →" link config */
  footerLink?: { label: string; href?: string; onClick?: () => void }
  /** Max visible (default 5) */
  limit?: number
}

const KIND_STATUS: Record<EventKind, 'good' | 'warn' | 'bad'> = {
  up: 'good',
  down: 'bad',
  degraded: 'warn',
  recovered: 'good',
}

function fmtAgo(t: number): string {
  const dt = Date.now() - t
  if (dt < 60_000) return 'just now'
  const m = Math.floor(dt / 60_000)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export function RecentEventsPanel({
  events,
  title = 'Recent Events',
  onEventClick,
  footerLink,
  limit = 5,
}: Props) {
  const visible = events.slice(0, limit)

  return (
    <CardFrame
      title={title}
      code={`E · ${String(events.length).padStart(2, '0')}`}
      inset
      style={{ height: '100%' }}
    >
      {visible.length === 0 && (
        <div style={{ padding: '28px 16px', textAlign: 'center' }}>
          <Etch color="var(--fg-3)">No changes since you opened this page</Etch>
        </div>
      )}
      {visible.map((e, i) => (
        <div
          key={i + e.uuid + e.t}
          className={`panel-row${onEventClick ? ' clickable' : ''}`}
          onClick={onEventClick ? () => onEventClick(e.uuid) : undefined}
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr) auto',
            alignItems: 'center',
            gap: 10,
            padding: '7px 14px',
          }}
        >
          <StatusDot status={KIND_STATUS[e.kind]} size={6} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <span
              style={{
                fontSize: contentFs(12),
                color: 'var(--fg-0)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {e.name}
            </span>
            <span className="mono" style={{ fontSize: contentFs(10), color: 'var(--fg-2)' }}>
              {e.message}
            </span>
          </div>
          <Etch color="var(--fg-3)">{fmtAgo(e.t)}</Etch>
        </div>
      ))}
      {footerLink && (
        <div style={{ padding: '0 14px 10px' }}>
          <PanelFooterLink {...footerLink} />
        </div>
      )}
    </CardFrame>
  )
}
