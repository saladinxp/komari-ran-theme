/**
 * GlobalThroughput24hChart — fleet throughput with an IN / OUT / BOTH toggle and
 * an optional time-window switcher on the title rail.
 *
 * The plot carries scales on both axes and a hover readout; the strip below it
 * lists the live, peak and cumulative figures per direction. Presentation only:
 * the caller passes the series and totals.
 */

import { useMemo, useState } from 'react'
import { CardFrame } from '@/components/panels/CardFrame'
import { Etch } from '@/components/atoms/Etch'
import { Segmented } from '@/components/atoms/Segmented'
import { DualSeriesChart } from '@/components/charts/DualSeriesChart'
import { TimeWindowSwitcher } from './TimeWindowSwitcher'
import { contentFs } from '@/utils/fontScale'
import { formatBytes, formatBps } from '@/utils/format'
import { useIsMobile } from '@/hooks/useMediaQuery'

export type ThroughputView = 'in' | 'out' | 'both'

interface Props {
  /** Bytes/sec series, one entry per bucket, ending now */
  netIn: number[]
  netOut: number[]
  /** Cumulative totals, in bytes */
  totalIn?: number
  totalOut?: number
  title?: string
  code?: string
  /** Hours the series cover */
  timeWindow?: number
  /** Shows the [24H | 3D | 7D | 30D] switcher when given */
  onTimeWindowChange?: (hours: number) => void
}

const IN_COLOR = 'var(--signal-good)'
const OUT_COLOR = 'var(--accent)'

/** Labels at round steps: hours up to three days, whole days beyond. */
function axisLabels(hours: number, coarse: boolean): string[] {
  const divs = coarse ? 4 : hours === 168 ? 7 : 6
  return Array.from({ length: divs + 1 }, (_, i) => {
    const ago = hours * (1 - i / divs)
    if (i === divs) return 'now'
    return hours <= 72 ? `-${Math.round(ago)}h` : `-${Math.round(ago / 24)}d`
  })
}

function Readout({
  arrow,
  label,
  color,
  series,
  total,
}: {
  arrow: string
  label: string
  color: string
  series: number[]
  total?: number
}) {
  const cells = [
    ['Now', formatBps(series[series.length - 1])],
    ['Peak', formatBps(series.reduce((m, v) => Math.max(m, v), 0))],
    ['Total', total !== undefined ? formatBytes(total) : '—'],
  ]
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 14px', minWidth: 0 }}>
      <Etch color={color} style={{ whiteSpace: 'nowrap' }}>
        {arrow} {label}
      </Etch>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, flex: 1 }}>
        {cells.map(([k, v]) => (
          <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Etch size={8} color="var(--fg-3)">
              {k}
            </Etch>
            <span
              className="mono tnum"
              style={{ fontSize: contentFs(11), color: 'var(--fg-0)', whiteSpace: 'nowrap' }}
            >
              {v}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function GlobalThroughput24hChart({
  netIn,
  netOut,
  totalIn,
  totalOut,
  title = 'Throughput',
  code = 'T · 01',
  timeWindow = 24,
  onTimeWindowChange,
}: Props) {
  const [view, setView] = useState<ThroughputView>('both')
  const isMobile = useIsMobile()

  const { series, times, yMax } = useMemo(() => {
    const shown = [
      ...(view !== 'out' ? [{ data: netIn, label: '↓ IN', color: IN_COLOR, formatGradId: 'fleetRx' }] : []),
      ...(view !== 'in' ? [{ data: netOut, label: '↑ OUT', color: OUT_COLOR, formatGradId: 'fleetTx' }] : []),
    ]
    const end = Date.now()
    const step = (timeWindow * 3600_000) / Math.max(1, netIn.length - 1)
    const peak = shown.reduce((m, s) => s.data.reduce((a, v) => Math.max(a, v), m), 0)
    return {
      series: shown,
      times: netIn.map((_, i) => end - (netIn.length - 1 - i) * step),
      yMax: Math.max(1024, peak * 1.15),
    }
  }, [netIn, netOut, view, timeWindow])

  return (
    <CardFrame
      title={title}
      code={code}
      inset
      style={{ height: '100%' }}
      action={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {onTimeWindowChange && (
            <TimeWindowSwitcher value={timeWindow} onChange={onTimeWindowChange} />
          )}
          <Segmented
            size="sm"
            value={view}
            onChange={(v) => setView(v as ThroughputView)}
            options={[
              { value: 'in', label: 'In' },
              { value: 'out', label: 'Out' },
              { value: 'both', label: 'Both' },
            ]}
          />
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '6px 8px 4px 6px', flex: 1 }}>
          <DualSeriesChart
            series={series}
            times={times}
            yMax={yMax}
            height={isMobile ? 160 : 214}
            formatValue={formatBps}
            xLabels={axisLabels(timeWindow, isMobile)}
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
            borderTop: '1px solid var(--edge-engrave)',
            boxShadow: '0 1px 0 var(--edge-mid) inset',
          }}
        >
          <Readout arrow="↓" label="In" color={IN_COLOR} series={netIn} total={totalIn} />
          <div
            style={
              isMobile
                ? { borderTop: '1px solid var(--edge-engrave)' }
                : { borderLeft: '1px solid var(--edge-engrave)' }
            }
          >
            <Readout
              arrow="↑"
              label="Out"
              color="var(--accent-bright)"
              series={netOut}
              total={totalOut}
            />
          </div>
        </div>
      </div>
    </CardFrame>
  )
}
