/**
 * AlertSummaryPanel — alert counts on the title rail, one row per alert below.
 *
 *   ┌ Alerts [A·05] ──────────── 1 CRIT  3 WARN  1 INFO ┐
 *   │ ⚠ [A·01]  Toronto 16                     ● CRIT   │
 *   │           节点离线                                 │
 *   ├───────────────────────────────────────────────────┤
 *   │ ⚠ [A·02]  Moscow 17                      ● WARN   │
 */

import type { AlertLevel, AlertSummary } from '@/hooks/v2'
import { CardFrame } from '@/components/panels/CardFrame'
import { Etch } from '@/components/atoms/Etch'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { StatusBadge } from '@/components/atoms/StatusBadge'
import { Icon } from '@/components/atoms/icons'
import { contentFs } from '@/utils/fontScale'
import { PanelFooterLink } from './PanelFooterLink'

interface Props {
  summary: AlertSummary
  title?: string
  /** Click handler for an alert row */
  onAlertClick?: (uuid: string) => void
  /** Optional footer "View All →" link config. Renders at the bottom of the panel. */
  footerLink?: { label: string; href?: string; onClick?: () => void }
}

const LEVEL: Record<AlertLevel, { status: 'bad' | 'warn' | 'info'; label: string; color: string }> = {
  critical: { status: 'bad', label: 'CRIT', color: 'var(--signal-bad)' },
  warning: { status: 'warn', label: 'WARN', color: 'var(--signal-warn)' },
  info: { status: 'info', label: 'INFO', color: 'var(--signal-info)' },
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function AlertSummaryPanel({ summary, title = 'Alerts', onAlertClick, footerLink }: Props) {
  const { counts, alerts } = summary
  return (
    <CardFrame
      id="alert-summary"
      title={title}
      code={`A · ${pad2(counts.total)}`}
      inset
      style={{ height: '100%' }}
      action={
        <div style={{ display: 'flex', gap: 10 }}>
          {(Object.keys(LEVEL) as AlertLevel[]).map((lv) => (
            <Etch key={lv} color={counts[lv] > 0 ? LEVEL[lv].color : 'var(--fg-3)'}>
              {counts[lv]} {LEVEL[lv].label}
            </Etch>
          ))}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {alerts.length === 0 && (
          <div style={{ padding: '28px 16px', textAlign: 'center' }}>
            <Etch color="var(--fg-3)">No active alerts</Etch>
          </div>
        )}
        {alerts.map((a, i) => (
          <div
            key={a.uuid + a.title}
            className={`panel-row${onAlertClick ? ' clickable' : ''}`}
            onClick={onAlertClick ? () => onAlertClick(a.uuid) : undefined}
            style={{
              display: 'grid',
              gridTemplateColumns: '14px auto minmax(0, 1fr) auto',
              alignItems: 'center',
              gap: 10,
              padding: '7px 14px',
            }}
          >
            <span style={{ display: 'inline-flex', color: LEVEL[a.level].color }}>{Icon.alert}</span>
            <SerialPlate>A·{pad2(i + 1)}</SerialPlate>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
              <span
                title={a.name}
                style={{
                  fontSize: contentFs(12),
                  color: 'var(--fg-0)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {a.name}
              </span>
              <span className="mono tnum" style={{ fontSize: contentFs(10), color: 'var(--fg-2)' }}>
                {a.title}
                {a.detail ? ` ${a.detail}` : ''}
              </span>
            </div>
            <StatusBadge status={LEVEL[a.level].status} label={LEVEL[a.level].label} dense />
          </div>
        ))}
        {footerLink && (
          <div style={{ marginTop: 'auto', padding: '0 14px 10px' }}>
            <PanelFooterLink {...footerLink} />
          </div>
        )}
      </div>
    </CardFrame>
  )
}
