/**
 * HubPage — single-node cockpit / "control hub".
 *
 * Positioning: the high-density "show me everything about this one node"
 * view, in contrast to NodeDetail which is the standard everyday detail
 * page. Hub is the brag-mode page — laid out for maximum information
 * density and a vaguely mil-spec / instrument-cluster feel.
 *
 * Data honesty: every cell is driven by real Komari API data. Modules
 * that can't be backed by the API right now (geographic map; per-core
 * CPU; live process list; live socket table) are either omitted or
 * shown as a labeled PLANNED placeholder — never with fabricated data.
 */

import { useEffect, useMemo, useState } from 'react'
import { Sidebar } from '@/components/panels/Sidebar'
import { Topbar } from '@/components/panels/Topbar'
import { CardFrame } from '@/components/panels/CardFrame'
import { Footer } from '@/components/panels/Footer'
import { NodeSwitcher } from '@/components/panels/NodeSwitcher'
import { type AlertItem } from '@/components/panels/AlertsList'
import { EmptyNote, GaugeRow, RailReading, ReadingRow } from '@/components/panels/PanelRows'
import { SpecStrip, type Spec } from '@/components/panels/SpecStrip'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Icon } from '@/components/atoms/icons'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { Etch } from '@/components/atoms/Etch'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { Segmented } from '@/components/atoms/Segmented'
import { StatusDot } from '@/components/atoms/StatusDot'
import { StatusBadge } from '@/components/atoms/StatusBadge'
import { AreaChart } from '@/components/charts/AreaChart'
import { DualSeriesChart } from '@/components/charts/DualSeriesChart'
import { PingChart } from '@/components/charts/PingChart'
import type { KomariNode, KomariPublicConfig, KomariRecord } from '@/types/komari'
import type { PingHistory } from '@/api/client'
import {
  formatBytes,
  formatBps,
  formatUptime,
  parseLabels,
  daysUntil,
  resolveRamPercent,
} from '@/utils/format'
import { bucketLoadHistory, highLoadLimit } from '@/utils/load'
import { regionToISO } from '@/utils/region'
import { nodeToCityLabel, nodeToLonLat } from '@/utils/cities'
import { expiryLevel, LEVEL_COLOR, loadLevel, usageLevel, type Level } from '@/utils/status'
import { timeAxisLabels } from '@/utils/timeAxis'
import { nodeStatus } from '@/hooks/v2'
import { aggregatePingByTarget, hasPingData } from '@/utils/ping'
import { contentFs } from '@/utils/fontScale'
import { filterWindowsByRetention, getRecordRetentionHours } from '@/utils/retention'
import { useNodeHistory } from '@/hooks/useNodeHistory'
import { useNodeTelemetry } from '@/hooks/useNodeTelemetry'
import { NetworkQualityPanel } from '@/components/v2/NetworkQualityPanel'
import { ConnectionsPanel } from '@/components/v2/ConnectionsPanel'
import { SystemStatusFooter } from '@/components/v2/SystemStatusFooter'
import { useElementWidth } from '@/hooks/useElementWidth'
import { hashFor } from '@/router/route'
import { useMobileDrawer } from '@/hooks/useMediaQuery'
import { type Theme } from '@/components/atoms/ThemePicker'

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'

type WindowKey = '1h' | '6h' | '24h' | '7d'
interface WindowSpec {
  key: WindowKey
  label: string
  hours: number
  buckets: number
}
const WINDOWS: WindowSpec[] = [
  { key: '1h', label: '1H', hours: 1, buckets: 60 },
  { key: '6h', label: '6H', hours: 6, buckets: 72 },
  { key: '24h', label: '24H', hours: 24, buckets: 96 },
  { key: '7d', label: '7D', hours: 24 * 7, buckets: 84 },
]

interface Props {
  uuid: string
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  theme: Theme
  onTheme: (t: Theme) => void
  siteName?: string
  conn?: Conn
  lastUpdate?: number | null
  config?: KomariPublicConfig
  /** Site-wide ping history (used for ping-to-targets summary). */
  ping?: PingHistory
  hubTargetUuid?: string
}

/* ─────────────────────────────────────────────────────────────────────────
   Helpers
   ───────────────────────────────────────────────────────────────────────── */

function formatPctValue(v: number): string {
  return `${v.toFixed(1)}%`
}

/** Build a synthetic Heartbeat 7d series from ping history.
 *
 * The "30-cell heatmap" in the design comp would normally come from a
 * dedicated uptime/heartbeat endpoint. Komari doesn't expose one yet,
 * so we derive it: each cell is a window in the past 7 days, marked
 * green if at least one ping succeeded in that window, gray if no
 * data, red if every ping in the window failed.
 *
 * This is honest about what we have — the cell title text says where
 * the data came from. Cells fall back to "no data" when the retention
 * window is shorter than 7 days. */
type HeartbeatCell = {
  /** -1 = no data, 0 = all losses, 1 = at least one success. */
  state: -1 | 0 | 1
  /** Time label for tooltips. */
  label: string
}

function deriveHeartbeat7d(pingHistory: PingHistory): HeartbeatCell[] {
  const CELLS = 28 // 7 days × 4 windows/day = 6h windows
  const now = Date.now()
  const windowMs = 7 * 24 * 60 * 60 * 1000
  const start = now - windowMs
  const cellMs = windowMs / CELLS

  const cells: HeartbeatCell[] = Array.from({ length: CELLS }, (_, i) => {
    const cellStart = start + i * cellMs
    const date = new Date(cellStart)
    const day = date.getMonth() + 1 + '/' + date.getDate()
    const hour = String(date.getHours()).padStart(2, '0')
    return { state: -1 as -1 | 0 | 1, label: `${day} ${hour}:00` }
  })

  if (!pingHistory.records?.length) return cells

  for (const rec of pingHistory.records) {
    const t = new Date(rec.time).getTime()
    if (!Number.isFinite(t) || t < start || t >= now) continue
    const idx = Math.min(CELLS - 1, Math.floor((t - start) / cellMs))
    const success = rec.value > 0 // ping value 0 or negative is loss in komari
    if (cells[idx].state === -1) {
      cells[idx].state = success ? 1 : 0
    } else if (success && cells[idx].state === 0) {
      cells[idx].state = 1
    }
  }
  return cells
}

/** Recent alerts derived from current node state. Mirrors the Overview-page
 *  derivation but limited to one node, with a few extra signals (disk, mem). */
function deriveAlertsForNode(
  node: KomariNode,
  record: KomariRecord | undefined,
): AlertItem[] {
  const out: AlertItem[] = []
  let i = 1
  const target = node.region ?? node.uuid.slice(0, 8)
  const hostName = node.name ?? node.uuid.slice(0, 8)

  const push = (
    level: AlertItem['level'],
    levelLabel: string,
    message: string,
  ) => {
    out.push({
      code: `H·${String(i++).padStart(2, '0')}`,
      level,
      levelLabel,
      message,
      target,
      time: 'live',
    })
  }

  if (!record || record.online === false) {
    push('bad', 'OFFLINE', `${hostName} · 探针离线`)
    return out
  }
  if ((record.cpu ?? 0) > 90) push('bad', 'CRIT', `CPU ${Math.round(record.cpu ?? 0)}%`)
  else if ((record.cpu ?? 0) > 80) push('warn', 'WARN', `CPU ${Math.round(record.cpu ?? 0)}%`)

  const memPct = resolveRamPercent(record.memory_used, record.memory_total) ?? 0
  if (memPct > 90) push('bad', 'CRIT', `MEM ${memPct.toFixed(0)}%`)
  else if (memPct > 80) push('warn', 'WARN', `MEM ${memPct.toFixed(0)}%`)

  const diskPct =
    record.disk_used != null && record.disk_total
      ? (record.disk_used / record.disk_total) * 100
      : 0
  if (diskPct > 90) push('bad', 'CRIT', `DISK ${diskPct.toFixed(0)}%`)
  else if (diskPct > 80) push('warn', 'WARN', `DISK ${diskPct.toFixed(0)}%`)

  if ((record.loss ?? 0) > 5) push('warn', 'LOSS', `丢包 ${(record.loss ?? 0).toFixed(1)}%`)

  const expDays = node.expired_at ? daysUntil(node.expired_at) : undefined
  if (expDays != null) {
    if (expDays < 0) push('warn', 'EXPIRED', `订阅已过期 ${-expDays} 天`)
    else if (expDays < 7) push('warn', 'EXPIRE', `订阅 ${expDays} 天后到期`)
    else if (expDays < 30) push('info', 'EXPIRE', `订阅 ${expDays} 天后到期`)
  }

  if (out.length === 0) {
    out.push({
      code: 'H·00',
      level: 'good',
      levelLabel: 'OK',
      message: '所有指标正常',
      target,
      time: 'live',
    })
  }
  return out
}

/* ─────────────────────────────────────────────────────────────────────────
   Sub-components
   ───────────────────────────────────────────────────────────────────────── */

const ALERT_COLOR: Record<AlertItem['level'], string> = {
  good: 'var(--signal-good)',
  warn: 'var(--signal-warn)',
  bad: 'var(--signal-bad)',
  info: 'var(--signal-info)',
}

/** Counts by severity over the alerts themselves; the badge is the worst one. */
function AlertCenter({ alerts, stretch }: { alerts: AlertItem[]; stretch: boolean }) {
  const count = (level: AlertItem['level']) => alerts.filter((a) => a.level === level).length
  const critical = count('bad')
  const warning = count('warn')
  const info = count('info')
  const cell = (label: string, n: number, color: string) => ({
    label,
    value: <span style={{ fontSize: contentFs(20), lineHeight: 1.2 }}>{n}</span>,
    color: n > 0 ? color : 'var(--fg-3)',
  })
  return (
    <CardFrame
      title="Alert Center"
      code="ALT · 10"
      inset
      style={stretch ? { flex: '1 0 auto' } : undefined}
      action={
        <StatusBadge
          status={critical ? 'bad' : warning ? 'warn' : info ? 'info' : 'good'}
          label={
            critical
              ? `${critical} CRIT`
              : warning
                ? `${warning} WARN`
                : info
                  ? `${info} INFO`
                  : 'OK'
          }
        />
      }
    >
      <div style={{ padding: 14, borderBottom: '1px solid var(--edge-engrave)' }}>
        <ReadoutGrid
          columns={3}
          items={[
            cell('CRITICAL', critical, ALERT_COLOR.bad),
            cell('WARNING', warning, ALERT_COLOR.warn),
            cell('INFO', info, ALERT_COLOR.info),
          ]}
        />
      </div>
      {alerts.map((a) => (
        <div
          key={a.code}
          className="panel-row"
          style={{
            display: 'grid',
            gridTemplateColumns: '14px auto minmax(0, 1fr) auto',
            alignItems: 'center',
            gap: 10,
            minHeight: 34,
            padding: '0 14px',
          }}
        >
          <span style={{ display: 'inline-flex', color: ALERT_COLOR[a.level] }}>
            {a.level === 'good' ? <StatusDot status="good" size={6} /> : Icon.alert}
          </span>
          <SerialPlate>{a.code}</SerialPlate>
          <span
            title={a.message}
            style={{
              fontSize: contentFs(11.5),
              color: 'var(--fg-0)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {a.message}
          </span>
          <StatusBadge status={a.level} label={a.levelLabel} dense />
        </div>
      ))}
    </CardFrame>
  )
}

/** Heartbeat strip — 28 cells of six hours, ruled off by day. */
function HeartbeatStrip({ cells }: { cells: HeartbeatCell[] }) {
  const known = cells.filter((c) => c.state !== -1)
  const up = known.filter((c) => c.state === 1).length
  const perDay = cells.length / 7
  return (
    <>
      <BlockMeter
        height={16}
        gap={2}
        cells={cells.map((c) =>
          c.state === 1 ? 'var(--signal-good)' : c.state === 0 ? 'var(--signal-bad)' : null,
        )}
        titles={cells.map(
          (c) => `${c.label} · ${c.state === 1 ? 'OK' : c.state === 0 ? 'LOSS' : 'no data'}`,
        )}
      />
      <div
        className="mono tnum"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: 2,
          marginTop: 3,
          fontSize: contentFs(8.5),
          color: 'var(--fg-3)',
        }}
      >
        {Array.from({ length: 7 }, (_, d) => (
          <span
            key={d}
            style={{ borderLeft: '1px solid var(--grid-line-strong)', paddingLeft: 4, paddingTop: 2 }}
          >
            {cells[d * perDay].label.split(' ')[0]}
          </span>
        ))}
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 10,
          paddingTop: 9,
          borderTop: '1px solid var(--edge-engrave)',
        }}
      >
        <Etch color={known.length > 0 && up === known.length ? 'var(--signal-good)' : undefined}>
          UPTIME {known.length > 0 ? `${((up / known.length) * 100).toFixed(1)}%` : '—'}
        </Etch>
        <Etch>FAILS · {known.length - up}</Etch>
        <Etch>FROM PING</Etch>
      </div>
    </>
  )
}

/** Average latency from this node to each target; full scale is 300 ms. */
function TargetLatencyList({
  targets,
}: {
  targets: { name: string; value: number; loss: number }[]
}) {
  if (targets.length === 0) return <EmptyNote>NO PING TARGETS</EmptyNote>
  return (
    <>
      {targets.slice(0, 8).map((t) => {
        const dead = t.loss >= 100
        const color = LEVEL_COLOR[t.value > 200 || dead ? 'bad' : t.value > 100 ? 'warn' : 'good']
        return (
          <div
            key={t.name}
            className="panel-row mono tnum"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) 84px 44px 34px',
              alignItems: 'center',
              gap: 10,
              minHeight: 28,
              padding: '0 14px',
              fontSize: contentFs(11),
              textAlign: 'right',
            }}
          >
            <span
              title={t.name}
              style={{
                textAlign: 'left',
                fontFamily: 'var(--font-sans)',
                color: 'var(--fg-1)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {t.name}
            </span>
            <BlockMeter value={dead ? 0 : Math.max(8, t.value / 3)} blocks={12} color={color} />
            <span style={{ color, fontWeight: 500 }}>{dead ? '—' : `${t.value.toFixed(0)}ms`}</span>
            <span style={{ fontSize: contentFs(9.5), color: t.loss > 5 ? 'var(--signal-warn)' : 'var(--fg-3)' }}>
              {t.loss.toFixed(0)}%
            </span>
          </div>
        )
      })}
    </>
  )
}

/** Bottom-of-page mini telemetry strip — 8 cells, instant snapshot. */
function TelemetryBar({ record, online }: { record?: KomariRecord; online: boolean }) {
  const memPct = resolveRamPercent(record?.memory_used, record?.memory_total)
  const diskPct =
    record?.disk_used != null && record?.disk_total
      ? (record.disk_used / record.disk_total) * 100
      : undefined
  const pct = (label: string, v: number | undefined) => {
    const level = usageLevel(v)
    return {
      label,
      value: online && v != null ? `${v.toFixed(0)}%` : '—',
      color: level === 'good' ? 'var(--fg-0)' : LEVEL_COLOR[level],
    }
  }
  const cells: { label: string; value: string; color: string }[] = [
    pct('CPU', record?.cpu),
    pct('MEM', memPct),
    pct('DISK', diskPct),
    {
      label: 'NET ↑',
      value: online ? formatBps(record?.network_tx ?? 0) : '—',
      color: 'var(--accent-bright)',
    },
    {
      label: 'NET ↓',
      value: online ? formatBps(record?.network_rx ?? 0) : '—',
      color: 'var(--signal-good)',
    },
    {
      label: 'PING',
      value: online && record?.ping != null ? `${record.ping.toFixed(0)}ms` : '—',
      color: (record?.ping ?? 0) > 200 ? 'var(--signal-warn)' : 'var(--fg-0)',
    },
    {
      label: 'LOSS',
      value: online && record?.loss != null ? `${record.loss.toFixed(1)}%` : '—',
      color: (record?.loss ?? 0) > 5 ? 'var(--signal-warn)' : 'var(--fg-0)',
    },
    {
      label: 'PROC',
      value: online && record?.process != null ? String(record.process) : '—',
      color: 'var(--fg-0)',
    },
  ]

  return (
    <div
      className="precision-card hub-telemetry-bar"
      style={{ display: 'grid', gridTemplateColumns: 'repeat(var(--telemetry-cols, 8), 1fr)' }}
    >
      {cells.map((c, i) => (
        <div
          key={c.label}
          className="hub-telemetry-cell"
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '2px 8px',
            padding: '10px 14px',
            // On phones the stylesheet switches to four columns and moves the cuts.
            borderRight: i < 7 ? '1px solid var(--edge-engrave)' : 'none',
          }}
        >
          <Etch>{c.label}</Etch>
          <span
            className="mono tnum"
            style={{ fontSize: contentFs(12.5), fontWeight: 500, color: c.color, whiteSpace: 'nowrap' }}
          >
            {c.value}
          </span>
        </div>
      ))}
    </div>
  )
}

const column = { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } as const
/** Cards side by side while each has room, stacked when not. */
const stack = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
  gap: 14,
} as const

function formatLonLat([lon, lat]: [number, number]): string {
  const part = (v: number, pos: string, neg: string) =>
    `${Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`
  return `${part(lat, 'N', 'S')} ${part(lon, 'E', 'W')}`
}

/* ─────────────────────────────────────────────────────────────────────────
   Page
   ───────────────────────────────────────────────────────────────────────── */

export function HubPage({
  uuid,
  nodes,
  records,
  theme,
  onTheme,
  siteName = '岚 · Komari',
  conn = 'idle',
  lastUpdate,
  config,
  hubTargetUuid,
}: Props) {
  const drawer = useMobileDrawer()
  // Live UTC clock for the command bar.
  const [now, setNow] = useState<number>(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Per-node history for the four charts — selectable time window. Mirrors
  // the WINDOWS spec used on NodeDetail so the same retention-aware
  // filtering applies here too.
  const [windowKey, setWindowKey] = useState<WindowKey>('1h')
  const retentionHours = getRecordRetentionHours(config)
  const availableWindows = useMemo(
    () => filterWindowsByRetention(WINDOWS, retentionHours),
    [retentionHours],
  )
  const activeWindowKey: WindowKey = availableWindows.some((w) => w.key === windowKey)
    ? windowKey
    : availableWindows[0].key
  const windowSpec = WINDOWS.find((w) => w.key === activeWindowKey) ?? WINDOWS[0]
  const HOURS = windowSpec.hours
  const BUCKETS = windowSpec.buckets

  const history = useNodeHistory(uuid, HOURS)
  // Latency distribution + connection/process counts — surfaced by the 1.2.6
  // metric store, and previously invisible in the dashboard entirely.
  const telemetry = useNodeTelemetry(uuid, windowSpec.hours)
  const node = useMemo(() => nodes.find((n) => n.uuid === uuid), [nodes, uuid])
  const record = node ? records[node.uuid] : undefined
  const online = record?.online === true

  const windowMs = HOURS * 60 * 60 * 1000
  const buckets = useMemo(
    () => bucketLoadHistory(history.load, BUCKETS, windowMs),
    [history.load, BUCKETS, windowMs],
  )
  const bucketTimes = useMemo(() => {
    const start = Date.now() - windowMs
    const bucketMs = windowMs / BUCKETS
    return Array.from({ length: BUCKETS }, (_, i) =>
      Math.round(start + (i + 0.5) * bucketMs),
    )
  }, [windowMs, BUCKETS])

  const labels = node ? parseLabels(node.tags) : { raw: [] }

  // Ping series for chart 4 — current node to all its targets.
  const pingTargetsAgg = useMemo(
    () =>
      hasPingData(history.ping)
        ? aggregatePingByTarget(history.ping, BUCKETS, windowMs)
        : [],
    [history.ping, BUCKETS, windowMs],
  )
  const pingSeries = useMemo(
    () => pingTargetsAgg.map((t) => ({ data: t.data, label: t.task.name })),
    [pingTargetsAgg],
  )

  // Latency-list summary: most recent value per target (not bucketed).
  const targetSummaries = useMemo(() => {
    const byTask = new Map<
      number,
      { name: string; values: number[]; total: number; lost: number }
    >()
    // Defensive — Komari can return null for tasks/records when a node has no
    // ping configuration. Guard against that before iterating.
    const tasks = Array.isArray(history.ping?.tasks) ? history.ping.tasks : []
    const records = Array.isArray(history.ping?.records) ? history.ping.records : []
    for (const task of tasks) {
      if (task?.id == null) continue
      byTask.set(task.id, { name: task.name ?? '—', values: [], total: 0, lost: 0 })
    }
    for (const r of records) {
      if (r?.task_id == null) continue
      const slot = byTask.get(r.task_id)
      if (!slot) continue
      slot.total += 1
      if (r.value > 0) slot.values.push(r.value)
      else slot.lost += 1
    }
    const out: { name: string; value: number; loss: number }[] = []
    for (const [, s] of byTask) {
      if (s.total === 0) continue
      const avg = s.values.length === 0 ? 0 : s.values.reduce((a, b) => a + b, 0) / s.values.length
      out.push({ name: s.name, value: avg, loss: s.total > 0 ? (s.lost / s.total) * 100 : 0 })
    }
    out.sort((a, b) => a.value - b.value)
    return out
  }, [history.ping])

  // Heartbeat 7d. Pulled separately at 7-day window so we don't disturb the
  // 1H load fetch above. `useNodeHistory` recomputes when hours changes.
  const heartbeat7d = useNodeHistory(uuid, 24 * 7)
  const heartbeatCells = useMemo(
    () => deriveHeartbeat7d(heartbeat7d.ping),
    [heartbeat7d.ping],
  )

  // Alerts derived from current state.
  const alerts = useMemo(
    () => (node ? deriveAlertsForNode(node, record) : []),
    [node, record],
  )

  // Global stats for the topbar.
  const globalOnline = useMemo(() => {
    let n = 0
    for (const x of nodes) if (records[x.uuid]?.online) n++
    return n
  }, [nodes, records])

  // The layout follows the width of the content area, not of the window.
  const [mainRef, mainWidth] = useElementWidth<HTMLDivElement>(1400)
  const layoutMode: 'wide' | 'mid' | 'narrow' =
    mainWidth >= 1500 ? 'wide' : mainWidth >= 1080 ? 'mid' : 'narrow'

  // Roster-load-vs-uuid-not-found discrimination (same pattern as NodeDetail).
  if (!node) {
    const stillLoading = nodes.length === 0
    return (
      <div
        style={{
          display: 'flex',
          background: 'var(--bg-0)',
          color: 'var(--fg-0)',
          fontFamily: 'var(--font-sans)',
          minHeight: '100vh',
        }}
      >
        <Sidebar
        active="hub"
        mobileOpen={drawer.open}
        onMobileClose={drawer.onClose}
        hubTargetUuid={hubTargetUuid}
        status={<SystemStatusFooter conn={conn} lastUpdate={lastUpdate} />}
      />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <Topbar
            title={siteName}
            subtitle={stillLoading ? 'LOADING PROBE …' : 'UNKNOWN PROBE'}
            theme={theme}
            onTheme={onTheme}
            online={globalOnline}
            total={nodes.length}
            lastUpdate={lastUpdate}
            conn={conn}
                      onMobileMenu={drawer.onOpen}
                      nodes={nodes}
                      records={records}
          />
          <main style={{ padding: 24 }}>
            <CardFrame title={stillLoading ? 'Loading hub …' : 'Node not found'} code="…">
              <div
                style={{
                  padding: '40px 16px',
                  textAlign: 'center',
                  color: 'var(--fg-3)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {stillLoading
                  ? 'WAITING FOR PROBE ROSTER …'
                  : `UUID ${uuid.slice(0, 8)} · NOT IN ROSTER`}
              </div>
            </CardFrame>
          </main>
          <Footer config={config} />
        </div>
      </div>
    )
  }

  const memPct = resolveRamPercent(record?.memory_used, record?.memory_total) ?? 0
  const diskPct =
    record?.disk_used != null && record?.disk_total
      ? (record.disk_used / record.disk_total) * 100
      : 0

  const status = nodeStatus(record)
  const xLabels = timeAxisLabels(HOURS)
  const level = {
    cpu: usageLevel(record?.cpu),
    mem: usageLevel(memPct),
    disk: usageLevel(diskPct),
    load: loadLevel(record?.load1, highLoadLimit(node)),
  }
  const days = daysUntil(node.expired_at)
  const usage = (used?: number, total?: number) =>
    online && used != null && total ? `${formatBytes(used, 1)} / ${formatBytes(total, 1)}` : ''

  // Tags are a flat list; an admin can mark a tier with "tier-…" or "tier:…".
  const tierTag = labels.raw.find((l) => /^tier[-:]/i.test(l.value))?.value
  const uplink: { text: string; dot: Level } =
    conn === 'open'
      ? { text: 'ACTIVE', dot: 'good' }
      : conn === 'connecting' || conn === 'idle'
        ? { text: 'LINKING', dot: 'warn' }
        : { text: 'LOST', dot: 'bad' }
  const states: Spec[] = [
    {
      label: 'STATE',
      value: { good: 'STABLE', warn: 'DEGRADED', bad: 'OFFLINE' }[status],
      dot: status,
      sub: online ? undefined : 'NO SIGNAL',
    },
    { label: 'UPLINK', value: uplink.text, dot: uplink.dot },
    { label: 'UPTIME', value: online ? formatUptime(record?.uptime) : '—' },
    {
      label: 'TRAFFIC ↑',
      value: record?.network_total_up ? formatBytes(record.network_total_up) : '—',
    },
    {
      label: 'TRAFFIC ↓',
      value: record?.network_total_down ? formatBytes(record.network_total_down) : '—',
    },
    {
      label: 'EXPIRES',
      value: days != null ? (days < 0 ? '已过期' : `${days} 天`) : '—',
      color: expiryLevel(days) === 'good' ? undefined : LEVEL_COLOR[expiryLevel(days)],
    },
  ]
  if (tierTag) {
    states.push({ label: 'NODE TIER', value: tierTag.replace(/^tier[-:]\s*/i, 'TIER-').toUpperCase() })
  }

  const os = record?.os || node.os || '—'
  const cpuName = node.cpu_name || record?.cpu_model || node.cpu_model || '—'
  const iso = regionToISO(node.region)
  const city = nodeToCityLabel(node)
  const lonLat = nodeToLonLat(node)

  const identity = (
    <CardFrame title="System Identity" code="SYS · 01" inset>
      <ReadingRow label="Host" value={node.name ?? '—'} title={node.name} />
      {node.ip && <ReadingRow label="IPv4" value={node.ip} />}
      <ReadingRow
        label="Region"
        value={node.region ? [node.region, iso].filter((v, i, a) => v && a.indexOf(v) === i).join(' ') : '—'}
      />
      <ReadingRow label="OS" value={os} title={os} />
      <ReadingRow label="CPU" value={cpuName} title={cpuName} />
      <ReadingRow label="Cores" value={node.cpu_cores ?? '—'} unit="threads" />
      <ReadingRow label="Arch" value={node.arch ?? '—'} />
    </CardFrame>
  )
  const resources = (
    <CardFrame title="Resources" code="RES · 02" inset>
      <GaugeRow
        label="CPU"
        value={online ? (record?.cpu ?? 0).toFixed(1) : '—'}
        unit="%"
        pct={online ? (record?.cpu ?? 0) : 0}
        detail={node.cpu_cores ? `${node.cpu_cores} cores` : ''}
        level={online ? level.cpu : 'good'}
        color="var(--signal-info)"
      />
      <GaugeRow
        label="Memory"
        value={online && record?.memory_total ? memPct.toFixed(1) : '—'}
        unit="%"
        pct={online ? memPct : 0}
        detail={usage(record?.memory_used, record?.memory_total)}
        level={online ? level.mem : 'good'}
      />
      <GaugeRow
        label="Disk"
        value={online && record?.disk_total ? diskPct.toFixed(1) : '—'}
        unit="%"
        pct={online ? diskPct : 0}
        detail={usage(record?.disk_used, record?.disk_total)}
        level={online ? level.disk : 'good'}
        color="var(--signal-warn)"
      />
      {!!record?.swap_total && (
        <GaugeRow
          label="Swap"
          value={online ? (((record.swap_used ?? 0) / record.swap_total) * 100).toFixed(1) : '—'}
          unit="%"
          pct={online ? ((record.swap_used ?? 0) / record.swap_total) * 100 : 0}
          detail={usage(record.swap_used ?? 0, record.swap_total)}
          color="var(--accent-dim)"
        />
      )}
      <GaugeRow
        label="Load"
        value={online ? (record?.load1 ?? 0).toFixed(2) : '—'}
        pct={online ? ((record?.load1 ?? 0) / highLoadLimit(node)) * 100 : 0}
        detail={`limit ${highLoadLimit(node)}`}
        level={online ? level.load : 'good'}
        color="var(--signal-good)"
      />
    </CardFrame>
  )
  const heartbeat = (
    <CardFrame title="Heartbeat · 7D" code="HRT · 03">
      <HeartbeatStrip cells={heartbeatCells} />
    </CardFrame>
  )
  const pings = (
    <CardFrame
      title="Ping Targets"
      code="LAT · 04"
      inset
      style={layoutMode === 'wide' ? { flex: '1 0 auto' } : undefined}
      action={<Etch>AVG · LOSS</Etch>}
    >
      <TargetLatencyList targets={targetSummaries} />
    </CardFrame>
  )
  const alertCenter = <AlertCenter alerts={alerts} stretch={layoutMode === 'mid'} />
  // These two need Komari 1.2.6+, and hide when the node never reports the data.
  const quality = telemetry.supported && telemetry.quality.length > 0 && (
    <NetworkQualityPanel stats={telemetry.quality} code="NET · 11" windowLabel={windowSpec.label} />
  )
  const connections = telemetry.supported && telemetry.tcp.length > 0 && (
    <ConnectionsPanel
      tcp={telemetry.tcp}
      tcpNow={telemetry.tcpNow}
      udpNow={telemetry.udpNow}
      procNow={telemetry.procNow}
      tcpMean={telemetry.tcpMean}
      xLabels={xLabels}
      chartHeight={layoutMode === 'wide' ? 240 : 150}
      code="CON · 12"
      windowLabel={windowSpec.label}
    />
  )

  const subtitle = `${
    labels.raw.length > 0 ? labels.raw.map((l) => l.value).join(' · ') + ' · ' : ''
  }HUB · COCKPIT VIEW`
  const utcTime = new Date(now).toISOString().slice(11, 19) + ' UTC'

  return (
    <div
      style={{
        display: 'flex',
        background: 'var(--bg-0)',
        color: 'var(--fg-0)',
        fontFamily: 'var(--font-sans)',
        minHeight: '100vh',
      }}
    >
      <Sidebar
        active="hub"
        mobileOpen={drawer.open}
        onMobileClose={drawer.onClose}
        hubTargetUuid={hubTargetUuid}
        status={<SystemStatusFooter conn={conn} lastUpdate={lastUpdate} />}
      />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Topbar
          title={siteName}
          subtitle={subtitle}
          theme={theme}
          onTheme={onTheme}
          online={globalOnline}
          total={nodes.length}
          lastUpdate={lastUpdate}
          conn={conn}
                  onMobileMenu={drawer.onOpen}
                  nodes={nodes}
                  records={records}
        />

        {/* Command bar — hostname / uuid / state / clock. The cockpit identity strip. */}
        <div
          className="hub-command-bar"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
            padding: '10px 20px',
            background: 'var(--bg-1)',
            borderBottom: '1px solid var(--edge-mid)',
            boxShadow:
              'inset 0 1px 0 var(--edge-bright), inset 0 -1px 0 var(--edge-engrave)',
            flexShrink: 0,
          }}
        >
          {/* Status + hostname (clickable node switcher) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <StatusDot status={status} size={8} pulse={online} />
            <NodeSwitcher
              current={node}
              nodes={nodes}
              records={records}
              targetRoute="hub"
            />
            {node.region && <SerialPlate>{node.region}</SerialPlate>}
            {node.group && <Etch>{node.group}</Etch>}
          </div>

          {/* Breadcrumb — flex-1 takes the remaining space on desktop;
              on mobile this wraps to its own row via the parent flex-wrap. */}
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: contentFs(10),
              color: 'var(--fg-3)',
              letterSpacing: '0.15em',
              textTransform: 'uppercase',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: '1 1 200px',
              minWidth: 0,
            }}
          >
            UUID · {uuid}
          </div>

          {/* Live clock */}
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: contentFs(11),
              color: 'var(--accent-bright)',
              letterSpacing: '0.15em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {utcTime}
          </div>

          {/* Back to detail */}
          <a
            href={hashFor({ name: 'nodes', uuid })}
            title="返回标准详情"
            className="rail-btn"
          >
            ← DETAIL
          </a>
        </div>

        <main
          ref={mainRef}
          className="app-main"
          style={{
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <SpecStrip items={states} />

          {/* wide   → identity, reachability | charts and map | alerts, telemetry
              mid    → identity, reachability, alerts | charts and map; telemetry below
              narrow → stacked, small cards pairing up where they fit
              The map is the elastic card: it takes up any difference in height. */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                layoutMode === 'wide'
                  ? 'minmax(280px, 320px) minmax(0, 1fr) minmax(300px, 340px)'
                  : layoutMode === 'mid'
                    ? 'minmax(280px, 320px) minmax(0, 1fr)'
                    : 'minmax(0, 1fr)',
              gap: 14,
            }}
          >
            <div style={layoutMode === 'narrow' ? stack : column}>
              {identity}
              {resources}
              {heartbeat}
              {pings}
              {layoutMode === 'mid' && alertCenter}
              {/* Fifth of five: full width, so no cell is left empty beside it */}
              {layoutMode === 'narrow' && <div style={{ gridColumn: '1 / -1' }}>{alertCenter}</div>}
            </div>

            {/* ── Charts and map ── */}
            <div style={column}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  minHeight: 30,
                }}
              >
                <Etch>
                  {history.loading
                    ? 'LOADING'
                    : `${history.load.count ?? history.load.records?.length ?? 0} SAMPLES`}
                </Etch>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Etch>WINDOW</Etch>
                  <Segmented
                    size="sm"
                    value={activeWindowKey}
                    onChange={(v) => setWindowKey(v as WindowKey)}
                    options={availableWindows.map((w) => ({ value: w.key, label: w.label }))}
                  />
                </span>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: mainWidth < 640 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
                  gap: 14,
                }}
              >
                <CardFrame
                  title={`CPU · ${windowSpec.label}`}
                  code="C · 05"
                  action={
                    <RailReading color={level.cpu === 'good' ? 'var(--signal-info)' : LEVEL_COLOR[level.cpu]}>
                      {online ? `${(record?.cpu ?? 0).toFixed(1)}%` : '—'}
                    </RailReading>
                  }
                >
                  <AreaChart
                    data={buckets.cpu}
                    height={140}
                    color="var(--signal-info)"
                    times={bucketTimes}
                    xLabels={xLabels}
                    formatValue={formatPctValue}
                    yMax={100}
                    threshold={80}
                  />
                </CardFrame>
                <CardFrame
                  title={`Memory · ${windowSpec.label}`}
                  code="C · 06"
                  action={
                    <RailReading color={level.mem === 'good' ? undefined : LEVEL_COLOR[level.mem]}>
                      {online ? `${memPct.toFixed(1)}%` : '—'}
                    </RailReading>
                  }
                >
                  <AreaChart
                    data={buckets.ram}
                    height={140}
                    times={bucketTimes}
                    xLabels={xLabels}
                    formatValue={formatPctValue}
                    yMax={100}
                    threshold={80}
                  />
                </CardFrame>
                <CardFrame
                  title={`Net · ${windowSpec.label}`}
                  code="C · 07"
                  action={
                    online ? (
                      <span style={{ display: 'inline-flex', gap: 10 }}>
                        <RailReading>↑ {formatBps(record?.network_tx ?? 0)}</RailReading>
                        <RailReading color="var(--signal-good)">
                          ↓ {formatBps(record?.network_rx ?? 0)}
                        </RailReading>
                      </span>
                    ) : null
                  }
                >
                  <DualSeriesChart
                    height={140}
                    series={[
                      { data: buckets.netOut, label: '↑ TX', color: 'var(--accent-bright)', formatGradId: 'hub-tx' },
                      { data: buckets.netIn, label: '↓ RX', color: 'var(--signal-good)', formatGradId: 'hub-rx' },
                    ]}
                    times={bucketTimes}
                    xLabels={xLabels}
                    yMax={Math.max(1024, ...buckets.netIn, ...buckets.netOut) * 1.2}
                  />
                </CardFrame>
                <CardFrame
                  title={`Latency · ${windowSpec.label}`}
                  code="C · 08"
                  action={
                    online && record?.ping != null ? (
                      <RailReading>{record.ping.toFixed(0)} ms</RailReading>
                    ) : null
                  }
                >
                  {pingSeries.length > 0 ? (
                    <PingChart
                      series={pingSeries}
                      height={140}
                      times={bucketTimes}
                      xLabels={xLabels}
                    />
                  ) : (
                    <EmptyNote height={140}>NO PING DATA</EmptyNote>
                  )}
                </CardFrame>
              </div>

              {/* The map lives in its own document, so index.html doesn't carry its
                  code. The preview takes no input: a click opens the full map. */}
              <CardFrame
                title="Geographic Position"
                code="GEO · 09"
                inset
                style={{ flex: 1 }}
                action={
                  <a href="./map.html" className="rail-btn">
                    OPEN MAP →
                  </a>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                  <a
                    href="./map.html"
                    title="打开完整地图"
                    style={{
                      position: 'relative',
                      flex: '1 0 auto',
                      aspectRatio: layoutMode === 'wide' ? '1000 / 360' : '1000 / 430',
                    }}
                  >
                    <iframe
                      key={uuid}
                      src={`./map.html?embed=1&uuid=${encodeURIComponent(uuid)}`}
                      title="Geographic Position Preview"
                      loading="lazy"
                      tabIndex={-1}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        background: 'var(--bg-1)',
                        pointerEvents: 'none',
                      }}
                    />
                  </a>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '9px 14px',
                      borderTop: '1px solid var(--edge-engrave)',
                    }}
                  >
                    <Etch>{[iso ?? node.region, city].filter(Boolean).join(' · ') || 'UNMAPPED'}</Etch>
                    <Etch>{lonLat ? formatLonLat(lonLat) : 'NO COORDINATES'}</Etch>
                  </div>
                </div>
              </CardFrame>
            </div>

            {layoutMode === 'wide' && (
              <div style={column}>
                {alertCenter}
                {quality}
                {connections}
              </div>
            )}
          </div>

          {layoutMode !== 'wide' && (quality || connections) && (
            <div style={stack}>
              {quality}
              {connections}
            </div>
          )}

          {/* Bottom telemetry bar — instant snapshot */}
          <TelemetryBar record={record} online={online} />
        </main>

        <Footer config={config} />
      </div>
    </div>
  )
}
