/**
 * SummaryStrip — the instrument row at the top of the v2 home.
 *
 *   ┌────────────┬────────────┬────────────┬────────────┬────────────┐
 *   │ HEALTH H01 │ ALERTS A01 │ THRU…  T01 │ LOSS   L01 │ EXPIRING   │
 *   │ 92 /100    │ 5          │ 68.2 TB    │ 0.98 %     │ 2          │
 *   │ LOAD −3.4  │ 1 CRIT · … │ ↓ … ↑ …    │ Worst …    │ Next …     │
 *   │ ▮▮▮▮▮▮▮▮▯▯ │ ▮▮▮▮▮▯▯▯▯▯ │ ╱╲╱╲╱╲╱╲╱╲ │ ▁▁▂▁▇▁▁▁▁▁ │ ▯▯▯▮▯▯▯▮▯▯ │
 *   └────────────┴────────────┴────────────┴────────────┴────────────┘
 *
 * One plate, cells split by cut lines. Each cell ends in a gauge of real data:
 * the score, one block per alert, the 24h trend, one bar per node, one block
 * per day. When the page is too narrow for five cells the row scrolls.
 */

import type { ReactNode } from 'react'
import type { AlertSummary, ClusterHealth } from '@/hooks/v2'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Sparkline } from '@/components/charts/Sparkline'
import { contentFs } from '@/utils/fontScale'
import { formatBps, formatBytes } from '@/utils/format'

export interface NodeLoss {
  uuid: string
  name: string
  /** Percent, 0..100 */
  loss: number
}

export interface NodeExpiry {
  uuid: string
  name: string
  /** Whole days left; 0 or less is due now */
  days: number
}

interface Props {
  health: ClusterHealth
  alerts: AlertSummary
  onAlertsClick: () => void
  /** Cumulative traffic of the fleet, bytes */
  totalBytes: number
  /** Live fleet rates, bytes/s */
  rx: number
  tx: number
  /** Fleet throughput over the last 24h */
  spark?: number[]
  /** Mean loss as a fraction 0..1 */
  avgLoss?: number
  /** Online nodes with ping data, in display order */
  losses: NodeLoss[]
  /** Nodes expiring inside the window, soonest first */
  expiring: NodeExpiry[]
  windowDays?: number
}

const GRADE_COLOR: Record<ClusterHealth['grade'], string> = {
  excellent: 'var(--signal-good)',
  good: 'var(--accent-bright)',
  fair: 'var(--signal-warn)',
  poor: 'var(--signal-bad)',
}

const lossColor = (pct: number) =>
  pct > 5 ? 'var(--signal-bad)' : pct > 1 ? 'var(--signal-warn)' : 'var(--signal-good)'

const MAX_BARS = 60

function Cell({
  label,
  code,
  value,
  unit,
  note,
  noteColor,
  sub,
  gauge,
  last,
}: {
  label: string
  code: string
  value: ReactNode
  unit?: string
  note?: string
  noteColor?: string
  sub: ReactNode
  gauge: ReactNode
  last?: boolean
}) {
  return (
    <div
      style={{
        padding: '13px 16px 14px',
        borderRight: last ? 'none' : '1px solid var(--edge-engrave)',
        // The lit lip of the cut line, one pixel to its right.
        boxShadow: last ? 'none' : '1px 0 0 var(--edge-mid)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Etch style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </Etch>
        <SerialPlate>{code}</SerialPlate>
      </div>
      <div
        style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}
      >
        <Numeric value={value} unit={unit} size={26} weight={500} />
        {note && <Etch color={noteColor}>{note}</Etch>}
      </div>
      <div
        className="mono tnum"
        style={{
          fontSize: contentFs(10),
          color: 'var(--fg-2)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {sub}
      </div>
      <div
        style={{
          height: 22,
          marginTop: 2,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
        }}
      >
        {gauge}
      </div>
    </div>
  )
}

/** One block per alert, worst first; scaled down once they stop fitting. */
function alertCells({ critical, warning, info, total }: AlertSummary['counts']): (string | null)[] {
  const blocks = Math.max(20, Math.min(MAX_BARS, total))
  const k = total > blocks ? blocks / total : 1
  const lit = [
    ...Array<string>(Math.round(critical * k)).fill('var(--signal-bad)'),
    ...Array<string>(Math.round(warning * k)).fill('var(--signal-warn)'),
    ...Array<string>(Math.round(info * k)).fill('var(--signal-info)'),
  ].slice(0, blocks)
  return [...lit, ...Array<null>(blocks - lit.length).fill(null)]
}

/** One bar per node, height and colour by loss. Keeps the worst when crowded. */
function LossBars({ losses }: { losses: NodeLoss[] }) {
  let shown = losses
  if (losses.length > MAX_BARS) {
    const cut = [...losses].sort((a, b) => b.loss - a.loss)[MAX_BARS - 1].loss
    shown = losses.filter((n) => n.loss >= cut).slice(0, MAX_BARS)
  }
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: shown.length > 1 ? 'space-between' : 'flex-start',
        alignItems: 'flex-end',
        height: 22,
        borderBottom: '1px solid var(--grid-line-strong)',
      }}
    >
      {shown.map((n) => {
        const color = lossColor(n.loss)
        return (
          <div
            key={n.uuid}
            title={`${n.name} ${n.loss.toFixed(1)}%`}
            style={{
              flex: '0 1 4px',
              marginRight: 1,
              // Square root, so 1% is still visible next to 20%.
              height: 3 + Math.min(1, Math.sqrt(n.loss / 20)) * 19,
              background: color,
              boxShadow: `0 0 3px ${color}`,
              borderRadius: 0.5,
            }}
          />
        )
      })}
    </div>
  )
}

export function SummaryStrip({
  health,
  alerts,
  onAlertsClick,
  totalBytes,
  rx,
  tx,
  spark,
  avgLoss,
  losses,
  expiring,
  windowDays = 30,
}: Props) {
  const gradeColor = GRADE_COLOR[health.grade]
  // Where the missing points went, largest first. Maxima: see useClusterHealth.
  const b = health.breakdown
  const deductions = (
    [
      ['OFFLINE', 40 - b.online],
      ['LOSS', 30 - b.loss],
      ['LOAD', 20 - b.load],
      ['DEGRADED', 10 - b.degraded],
    ] as [string, number][]
  )
    .filter(([, lost]) => lost >= 0.5)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 2)

  const { counts } = alerts
  const [, total = '—', unit] = formatBytes(totalBytes, 1).match(/^(\S+)\s*(\S*)$/) ?? []
  const pct = typeof avgLoss === 'number' ? avgLoss * 100 : undefined
  const worst = losses.reduce<NodeLoss | undefined>((m, n) => (!m || n.loss > m.loss ? n : m), undefined)

  const dayCells = Array<string | null>(windowDays).fill(null)
  // Soonest last, so it wins a shared day.
  for (const n of [...expiring].reverse()) {
    dayCells[Math.max(0, Math.min(windowDays - 1, n.days - 1))] =
      n.days < 7 ? 'var(--signal-bad)' : 'var(--signal-warn)'
  }

  return (
    <div
      className="precision-card"
      style={{
        display: 'grid',
        gridAutoFlow: 'column',
        gridAutoColumns: 'minmax(168px, 1fr)',
        overflowX: 'auto',
        overflowY: 'hidden',
      }}
    >
      <Cell
        label="Health"
        code="H01"
        value={health.score}
        unit="/100"
        note={health.grade}
        noteColor={gradeColor}
        sub={
          deductions.length > 0
            ? deductions.map(([label, lost]) => `${label} −${lost.toFixed(1)}`).join(' · ')
            : 'NO DEDUCTIONS'
        }
        gauge={<BlockMeter value={health.score} blocks={25} color={gradeColor} />}
      />
      <Cell
        label="Alerts"
        code="A01"
        value={counts.total}
        sub={
          counts.total === 0 ? (
            'ALL CLEAR'
          ) : (
            <button
              type="button"
              onClick={onAlertsClick}
              title="VIEW ALERTS"
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                font: 'inherit',
                color: 'inherit',
                padding: 0,
                border: 0,
                background: 'none',
                cursor: 'pointer',
              }}
            >
              {counts.critical > 0 && (
                <span style={{ color: 'var(--signal-bad)' }}>{counts.critical} CRIT · </span>
              )}
              {counts.warning > 0 && (
                <span style={{ color: 'var(--signal-warn)' }}>{counts.warning} WARN · </span>
              )}
              {counts.info > 0 && (
                <span style={{ color: 'var(--signal-info)' }}>{counts.info} INFO · </span>
              )}
              VIEW →
            </button>
          )
        }
        gauge={<BlockMeter cells={alertCells(counts)} />}
      />
      <Cell
        label="Traffic"
        code="T01"
        value={total}
        unit={unit}
        sub={
          <>
            <span style={{ color: 'var(--signal-good)' }}>↓ {formatBps(rx)}</span>
            {'  '}
            <span style={{ color: 'var(--accent-bright)' }}>↑ {formatBps(tx)}</span>
          </>
        }
        gauge={
          <Sparkline data={spark ?? []} height={22} color="var(--accent)" fillOpacity={0.15} responsive />
        }
      />
      <Cell
        label="Packet Loss"
        code="L01"
        value={pct != null ? pct.toFixed(2) : '—'}
        unit={pct != null ? '%' : undefined}
        sub={
          pct == null ? (
            'NO PING DATA'
          ) : worst && worst.loss > 0 ? (
            <>
              {worst.name} <span style={{ color: lossColor(worst.loss) }}>{worst.loss.toFixed(1)}%</span>
            </>
          ) : (
            'NO LOSS ON ANY NODE'
          )
        }
        gauge={<LossBars losses={losses} />}
      />
      <Cell
        last
        label={`Expiring · ${windowDays}D`}
        code="E01"
        value={expiring.length}
        sub={
          <a href="#/billing" style={{ color: 'inherit', textDecoration: 'none' }}>
            {expiring.length > 0 ? `${expiring[0].name} ${Math.max(0, expiring[0].days)}D · ` : ''}
            BILLING →
          </a>
        }
        gauge={<BlockMeter cells={dayCells} gap={1} />}
      />
    </div>
  )
}
