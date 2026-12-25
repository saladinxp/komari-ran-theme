import { useMemo, useState } from 'react'
import { Sidebar } from '@/components/panels/Sidebar'
import { Topbar } from '@/components/panels/Topbar'
import { CardFrame } from '@/components/panels/CardFrame'
import { Footer } from '@/components/panels/Footer'
import { RailReading, ReadingRow } from '@/components/panels/PanelRows'
import { SpecStrip, type Spec } from '@/components/panels/SpecStrip'
import { SystemStatusFooter } from '@/components/v2/SystemStatusFooter'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { Segmented } from '@/components/atoms/Segmented'
import { StatusBadge } from '@/components/atoms/StatusBadge'
import { StatusDot } from '@/components/atoms/StatusDot'
import { Tabs } from '@/components/atoms/Tabs'
import { AreaChart } from '@/components/charts/AreaChart'
import { DualSeriesChart } from '@/components/charts/DualSeriesChart'
import { RadialGauge } from '@/components/charts/RadialGauge'
import { seriesMax } from '@/components/charts/seriesPath'
import type { KomariNode, KomariPublicConfig, KomariRecord } from '@/types/komari'
import {
  formatBps,
  formatBytes,
  formatPercent,
  formatUptime,
  parseLabels,
  daysUntil,
  resolveRamPercent,
} from '@/utils/format'
import { bucketLoadHistory, hasLoadData, highLoadLimit } from '@/utils/load'
import { aggregatePingByTarget, hasPingData, type PingTargetSeries } from '@/utils/ping'
import { parseBilling } from '@/utils/billing'
import { nodeToCityLabel } from '@/utils/cities'
import { regionToISO } from '@/utils/region'
import { expiryLevel, LEVEL_COLOR, loadLevel, usageLevel, type Level } from '@/utils/status'
import { timeAxisLabels } from '@/utils/timeAxis'
import { nodeStatus } from '@/hooks/v2'
import { getRecordRetentionHours } from '@/utils/retention'
import { contentFs } from '@/utils/fontScale'
import { parseMetricsDisplay, resolveMetricsForm } from '@/utils/metricsDisplay'
import { useNodeHistory } from '@/hooks/useNodeHistory'
import { hashFor } from '@/router/route'
import { useMobileDrawer, useIsMobile } from '@/hooks/useMediaQuery'
import { type Theme } from '@/components/atoms/ThemePicker'

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'
type WindowKey = string

interface WindowSpec {
  key: WindowKey
  label: string
  hours: number
  buckets: number
  /** X-axis tick labels, evenly spaced, oldest → newest. */
  xLabels: string[]
  /** Title suffix shown on the chart cards. */
  titleSuffix: string
}

function fWindowLabel(hours: number): string {
  if (hours < 24) return `${hours}H`
  const d = Math.round(hours / 24)
  return `${d}D`
}

function buildWindows(retentionHours: number): WindowSpec[] {
  const candidates = [1, 6, 24, 24 * 7, 24 * 30]
  const ceil = Math.floor(retentionHours)
  if (!candidates.includes(ceil) && ceil > 1) candidates.push(ceil)
  candidates.sort((a, b) => a - b)
  const filtered = candidates.filter((h) => h <= retentionHours)
  if (filtered.length === 0) filtered.push(1)
  return filtered.map((h) => ({
    key: `${h}h`,
    label: fWindowLabel(h),
    hours: h,
    buckets: Math.min(120, Math.max(60, Math.round(h * 2))),
    xLabels: timeAxisLabels(h),
    titleSuffix: fWindowLabel(h),
  }))
}

interface Props {
  uuid: string
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  theme: Theme
  onTheme: (t: Theme) => void
  conn?: Conn
  lastUpdate?: number | null
  siteName?: string
  config?: KomariPublicConfig
  hubTargetUuid?: string
}

export function NodeDetailPage({
  uuid,
  nodes,
  records,
  theme,
  onTheme,
  conn = 'idle',
  lastUpdate,
  siteName = '岚 · Komari',
  config,
  hubTargetUuid,
}: Props) {
  const drawer = useMobileDrawer()
  const isMobile = useIsMobile()
  const metricsForm = resolveMetricsForm(
    parseMetricsDisplay(config?.theme_settings?.metrics_display),
    isMobile,
  )
  // Hooks must be called before any early return.
  const [windowKey, setWindowKey] = useState<WindowKey>('1h')

  // Filter windows by Komari record retention (record_preserve_time, in hours).
  const retentionHours = getRecordRetentionHours(config)
  const availableWindows = useMemo(
    () => buildWindows(retentionHours),
    [retentionHours],
  )
  const activeWindowKey: WindowKey = availableWindows.some((w) => w.key === windowKey)
    ? windowKey
    : availableWindows[0].key
  const windowSpec = availableWindows.find((w) => w.key === activeWindowKey) ?? availableWindows[0]
  const history = useNodeHistory(uuid, windowSpec.hours)
  const [tab, setTab] = useState<'overview' | 'latency'>('overview')

  const node = useMemo(() => nodes.find((n) => n.uuid === uuid), [nodes, uuid])
  const record = node ? records[node.uuid] : undefined
  const labels = node ? parseLabels(node.tags) : { raw: [] }

  const windowMs = windowSpec.hours * 60 * 60 * 1000
  // Bucketed real history (zero-filled when there's no data yet).
  const buckets = useMemo(
    () => bucketLoadHistory(history.load, windowSpec.buckets, windowMs),
    [history.load, windowSpec.buckets, windowMs],
  )
  // Per-point timestamps for chart tooltips. Same scheme as bucketLoadHistory:
  // bucketMs * (i + 0.5) gives the slot midpoint.
  const bucketTimes = useMemo(() => {
    const now = Date.now()
    const start = now - windowMs
    const bucketMs = windowMs / windowSpec.buckets
    return Array.from({ length: windowSpec.buckets }, (_, i) =>
      Math.round(start + (i + 0.5) * bucketMs),
    )
  }, [windowSpec.buckets, windowMs])
  const pingTargets = useMemo(
    () =>
      hasPingData(history.ping)
        ? aggregatePingByTarget(history.ping, windowSpec.buckets, windowMs)
        : [],
    [history.ping, windowSpec.buckets, windowMs],
  )
  const pingSeries = useMemo(
    () => pingTargets.map((t) => ({ data: t.data, label: t.task.name })),
    [pingTargets],
  )

  // Global stats for the topbar (must run before any early return — Rules of Hooks).
  const globalOnline = useMemo(() => {
    let n = 0
    for (const x of nodes) if (records[x.uuid]?.online) n++
    return n
  }, [nodes, records])

  // Distinguish "still loading the node roster" from "uuid genuinely not found".
  // On a hard refresh of #/nodes/UUID, nodes is briefly [] before /api/nodes responds.
  const rosterLoaded = nodes.length > 0
  if (!node) {
    const stillLoading = !rosterLoaded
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
        active="nodes"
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
            online={0}
            total={0}
            lastUpdate={lastUpdate}
            conn={conn}
                      onMobileMenu={drawer.onOpen}
                      nodes={nodes}
                      records={records}
          />
          <main className="app-main" style={{ flex: 1, padding: 20 }}>
            {stillLoading ? (
              <CardFrame title="Loading probe …" code="…">
                <div
                  style={{
                    padding: 40,
                    textAlign: 'center',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--fg-3)',
                    fontSize: contentFs(11),
                    letterSpacing: '0.16em',
                    textTransform: 'uppercase',
                  }}
                >
                  Fetching node roster
                  <br />
                  <span style={{ fontSize: contentFs(9), opacity: 0.7 }}>
                    UUID · {uuid.slice(0, 8).toUpperCase()}
                  </span>
                </div>
              </CardFrame>
            ) : (
              <CardFrame title="Node not found" code="404">
                <div style={{ padding: 40, textAlign: 'center' }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--fg-2)',
                      fontSize: contentFs(12),
                      letterSpacing: '0.1em',
                      marginBottom: 16,
                    }}
                  >
                    PROBE [{uuid.slice(0, 8)}…] NOT IN ROSTER
                  </div>
                  <a
                    href={hashFor({ name: 'nodes' })}
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: contentFs(11),
                      color: 'var(--accent-bright)',
                      letterSpacing: '0.1em',
                    }}
                  >
                    ← BACK TO NODES
                  </a>
                </div>
              </CardFrame>
            )}
          </main>
          <Footer config={config} />
        </div>
      </div>
    )
  }

  const online = record?.online === true
  const cpu = record?.cpu ?? 0
  const ramPct = resolveRamPercent(record?.memory_used, record?.memory_total) ?? 0
  const diskPct =
    record?.disk_used != null && record?.disk_total
      ? (record.disk_used / record.disk_total) * 100
      : 0
  const days = daysUntil(node.expired_at)

  const status = nodeStatus(record)
  const loadLimit = highLoadLimit(node)

  // Guests don't get the address, so the line is built from what is there.
  const subtitle = [
    regionToISO(node.region) ?? node.region,
    nodeToCityLabel(node),
    node.ip,
    online ? `UP ${formatUptime(record?.uptime)}` : 'OFFLINE',
  ]
    .filter(Boolean)
    .join(' · ')

  const haveLoadHistory = hasLoadData(history.load)
  const totalUp = record?.network_total_up ?? 0
  const totalDown = record?.network_total_down ?? 0
  const count = (v?: number) => (online && v != null ? v.toLocaleString('en-US') : '—')

  // Older backends send no ping in the live frame. Fall back to the primary
  // target: the lowest task id, which is the first row of the admin's list.
  const primary = pingTargets[0]
  const latency = record?.ping ?? primary?.task.avg ?? primary?.latest
  const loss = record?.loss ?? primary?.task.loss
  const primaryName = record?.ping == null && primary ? primary.task.name : 'LIVE'

  // Specs strip
  // Try to extract kernel from os string (e.g. "Debian GNU/Linux 13 · 6.1.0-26 · amd64").
  const osStr = record?.os ?? node.os ?? ''
  const osParts = osStr.split(/[·•]/).map((s) => s.trim()).filter(Boolean)
  const osBase = osParts[0] || '—'
  const kernel = node.kernel_version || osParts.find((p) => /^\d+\.\d+/.test(p))

  const specs: Spec[] = [
    {
      label: 'CPU',
      value: node.cpu_name || record?.cpu_model || '—',
      sub: node.cpu_cores ? `${node.cpu_cores} CORES` : undefined,
    },
    {
      label: 'MEMORY',
      value: record?.memory_total ? formatBytes(record.memory_total) : '—',
      sub: record?.swap_total ? `SWAP ${formatBytes(record.swap_total)}` : undefined,
    },
    {
      label: 'STORAGE',
      value: record?.disk_total ? formatBytes(record.disk_total) : '—',
      sub: node.arch ?? undefined,
    },
    {
      label: 'NETWORK',
      value: labels.bandwidth?.value ?? '—',
      sub: labels.traffic ? `LIMIT ${labels.traffic.value}` : undefined,
    },
    {
      label: 'OS · KERNEL',
      value: osBase,
      sub: kernel,
    },
    {
      label: 'EXPIRE',
      value: days == null ? '—' : days < 0 ? '已过期' : `${days} 天`,
      sub: parseBilling(node)?.display,
      color: expiryLevel(days) === 'good' ? undefined : LEVEL_COLOR[expiryLevel(days)],
    },
  ]

  return (
    <div
      style={{
        display: 'flex',
        background: 'var(--bg-0)',
        color: 'var(--fg-0)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <Sidebar
        active="nodes"
        mobileOpen={drawer.open}
        onMobileClose={drawer.onClose}
        hubTargetUuid={hubTargetUuid}
        status={<SystemStatusFooter conn={conn} lastUpdate={lastUpdate} />}
      />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Topbar
          title={`${node.flag ?? ''} ${node.name}`}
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

        <main className="app-main" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <a href={hashFor({ name: 'nodes' })} className="rail-btn">
              ← All nodes
            </a>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <SerialPlate>UUID · {uuid.slice(0, 8).toUpperCase()}</SerialPlate>
              <StatusBadge
                status={status}
                label={{ good: 'ONLINE', warn: 'DEGRADED', bad: 'OFFLINE' }[status]}
              />
              <a
                href={hashFor({ name: 'hub', uuid })}
                title="HUB · 单节点驾驶舱视图"
                className="rail-btn"
              >
                Hub →
              </a>
            </div>
          </div>

          <SpecStrip items={specs} />

          {/* Dials on desktop, large numbers on phones, unless the admin fixed one form. */}
          {(() => {
            // Offline nodes keep their last record; NaN shows as "—" with an unlit dial.
            const live = (v: number) => (online ? v : NaN)
            const pct1 = (v: number) => v.toFixed(1)
            const metrics: {
              label: string
              value: number
              unit: string
              max: number
              fmt: (v: number) => string
              level: Level
            }[] = [
              { label: 'CPU', value: live(cpu), unit: '%', max: 100, fmt: pct1, level: usageLevel(cpu) },
              {
                label: 'MEMORY',
                value: live(ramPct),
                unit: '%',
                max: 100,
                fmt: pct1,
                level: usageLevel(ramPct),
              },
              {
                label: 'DISK',
                value: live(diskPct),
                unit: '%',
                max: 100,
                fmt: pct1,
                level: usageLevel(diskPct),
              },
              {
                // Both directions together
                label: 'NETWORK',
                value: live(((record?.network_tx ?? 0) + (record?.network_rx ?? 0)) / 1024 / 1024),
                unit: 'MB/s',
                max: 100,
                fmt: (v) => v.toFixed(v < 10 ? 2 : 1),
                level: 'good',
              },
              {
                label: 'LOAD AVG',
                value: live(record?.load1 ?? 0),
                unit: '',
                max: loadLimit * 1.5,
                fmt: (v) => v.toFixed(2),
                level: loadLevel(record?.load1, loadLimit),
              },
            ]
            // Two columns on phones; the fifth reading takes the last row to itself.
            const cols = isMobile ? 2 : metrics.length
            const numeric = metricsForm === 'numeric'
            return (
              <div
                className="precision-card"
                style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {metrics.map((m, i) => {
                  const col = i % cols
                  const alone = col === 0 && i === metrics.length - 1
                  return (
                    <div
                      key={m.label}
                      style={{
                        gridColumn: alone ? '1 / -1' : undefined,
                        padding: numeric ? '14px 16px' : '18px 8px 6px',
                        borderRight:
                          col < cols - 1 && !alone ? '1px solid var(--edge-engrave)' : 'none',
                        borderTop: i >= cols ? '1px solid var(--edge-engrave)' : 'none',
                        boxShadow: col > 0 ? 'inset 1px 0 0 var(--edge-mid)' : 'none',
                        minWidth: 0,
                      }}
                    >
                      {numeric ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <Etch>{m.label}</Etch>
                          <Numeric
                            value={Number.isFinite(m.value) ? m.fmt(m.value) : '—'}
                            unit={m.unit || undefined}
                            size={28}
                            color={m.level === 'good' ? 'var(--fg-0)' : LEVEL_COLOR[m.level]}
                          />
                          <BlockMeter
                            value={Number.isFinite(m.value) ? (m.value / m.max) * 100 : 0}
                            blocks={alone ? 48 : 24}
                            height={5}
                            color={LEVEL_COLOR[m.level]}
                          />
                        </div>
                      ) : (
                        <div style={{ display: 'flex', justifyContent: 'center' }}>
                          <RadialGauge
                            value={m.value}
                            max={m.max}
                            size={isMobile ? 128 : 148}
                            label={m.label}
                            unit={m.unit}
                            status={m.level}
                            format={m.fmt}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })()}

          {/* Tabs + window selector */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <Tabs
              tabs={[
                { id: 'overview', label: 'Overview' },
                {
                  id: 'latency',
                  label: '测速点延迟',
                  badge:
                    pingSeries.length > 0 ? (
                      <SerialPlate>{pingSeries.length}</SerialPlate>
                    ) : null,
                },
              ]}
              active={tab}
              onChange={(t) => setTab(t as 'overview' | 'latency')}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Etch>WINDOW</Etch>
              <Segmented
                size="sm"
                value={activeWindowKey}
                onChange={(v) => setWindowKey(v as WindowKey)}
                options={availableWindows.map((w) => ({ value: w.key, label: w.label }))}
              />
            </div>
          </div>

          {tab === 'overview' && (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
                  gap: 16,
                }}
              >
                <CardFrame
                  title={`CPU · ${windowSpec.titleSuffix}`}
                  code="C · 01"
                  action={
                    <RailReading color={usageLevel(cpu) === 'bad' ? LEVEL_COLOR.bad : 'var(--signal-info)'}>
                      {online ? `${cpu.toFixed(1)}%` : '—'}
                    </RailReading>
                  }
                >
                  <ChartOrEmpty empty={!haveLoadHistory}>
                    <AreaChart
                      data={buckets.cpu}
                      times={bucketTimes}
                      xLabels={windowSpec.xLabels}
                      formatValue={(v) => `${v.toFixed(1)}%`}
                      height={160}
                      color="var(--signal-info)"
                      yMax={100}
                      threshold={80}
                      gradientId="ndt-cpu"
                    />
                  </ChartOrEmpty>
                </CardFrame>
                <CardFrame
                  title={`Memory · ${windowSpec.titleSuffix}`}
                  code="C · 02"
                  action={
                    <RailReading color={usageLevel(ramPct) === 'bad' ? LEVEL_COLOR.bad : 'var(--accent)'}>
                      {online ? `${ramPct.toFixed(1)}%` : '—'}
                    </RailReading>
                  }
                >
                  <ChartOrEmpty empty={!haveLoadHistory}>
                    <AreaChart
                      data={buckets.ram}
                      times={bucketTimes}
                      xLabels={windowSpec.xLabels}
                      formatValue={(v) => `${v.toFixed(1)}%`}
                      height={160}
                      color="var(--accent)"
                      yMax={100}
                      threshold={80}
                      gradientId="ndt-mem"
                    />
                  </ChartOrEmpty>
                </CardFrame>
                <CardFrame
                  title={`Disk · ${windowSpec.titleSuffix}`}
                  code="C · 03"
                  action={
                    <RailReading color={usageLevel(diskPct) === 'bad' ? LEVEL_COLOR.bad : 'var(--signal-warn)'}>
                      {online ? `${diskPct.toFixed(1)}%` : '—'}
                    </RailReading>
                  }
                >
                  <ChartOrEmpty empty={!haveLoadHistory}>
                    <AreaChart
                      data={buckets.disk}
                      times={bucketTimes}
                      xLabels={windowSpec.xLabels}
                      formatValue={(v) => `${v.toFixed(1)}%`}
                      height={160}
                      color="var(--signal-warn)"
                      yMax={100}
                      threshold={80}
                      gradientId="ndt-disk"
                    />
                  </ChartOrEmpty>
                </CardFrame>
                <CardFrame
                  title={`Network · ${windowSpec.titleSuffix}`}
                  code="C · 04"
                  action={
                    <span style={{ display: 'inline-flex', gap: 10 }}>
                      <RailReading>↑ {online ? formatBps(record?.network_tx ?? 0) : '—'}</RailReading>
                      <RailReading color="var(--signal-good)">
                        ↓ {online ? formatBps(record?.network_rx ?? 0) : '—'}
                      </RailReading>
                    </span>
                  }
                >
                  <ChartOrEmpty empty={!haveLoadHistory}>
                    <DualSeriesChart
                      height={160}
                      series={[
                        {
                          data: buckets.netOut,
                          label: '↑ TX',
                          color: 'var(--accent-bright)',
                          formatGradId: 'ndt-netup',
                        },
                        {
                          data: buckets.netIn,
                          label: '↓ RX',
                          color: 'var(--signal-good)',
                          formatGradId: 'ndt-netdown',
                        },
                      ]}
                      times={bucketTimes}
                      xLabels={windowSpec.xLabels}
                      yMax={Math.max(1024, ...buckets.netOut, ...buckets.netIn) * 1.2}
                    />
                  </ChartOrEmpty>
                </CardFrame>
              </div>

              {/* Three cards on one rhythm: three readings, then the headline */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
                  gap: 16,
                }}
              >
                <CardFrame title="Connections" code="P · 11" inset action={<Etch>BY KIND</Etch>}>
                  <ReadingRow label="TCP" dot="good" value={count(record?.tcp)} />
                  <ReadingRow label="UDP" dot="info" value={count(record?.udp)} />
                  <ReadingRow label="PROCESSES" dot="good" value={count(record?.process)} />
                  <ReadingRow
                    strong
                    label="SOCKETS"
                    value={
                      record?.tcp == null && record?.udp == null
                        ? '—'
                        : count((record?.tcp ?? 0) + (record?.udp ?? 0))
                    }
                  />
                </CardFrame>

                <CardFrame title="Traffic" code="T · 11" inset action={<Etch>SINCE BOOT</Etch>}>
                  <ReadingRow label="↑ TX" value={online ? formatBytes(totalUp) : '—'} />
                  <ReadingRow label="↓ RX" value={online ? formatBytes(totalDown) : '—'} />
                  <ReadingRow
                    label="↑ SHARE"
                    value={
                      online && totalUp + totalDown > 0
                        ? `${((totalUp / (totalUp + totalDown)) * 100).toFixed(1)}%`
                        : '—'
                    }
                  />
                  <ReadingRow strong label="TOTAL" value={online ? formatBytes(totalUp + totalDown) : '—'} />
                </CardFrame>

                <CardFrame title="Latency" code="L · 11" inset action={<Etch>{primaryName}</Etch>}>
                  <ReadingRow
                    label="LATENCY"
                    value={online && latency != null ? Math.round(latency) : '—'}
                    unit="ms"
                  />
                  <ReadingRow
                    label="PACKET LOSS"
                    value={formatPercent(loss, 1)}
                    color={(loss ?? 0) > 5 ? 'var(--signal-warn)' : undefined}
                  />
                  <ReadingRow label="TARGETS" value={pingTargets.length || '—'} />
                  <ReadingRow strong label="UPTIME" value={online ? formatUptime(record?.uptime) : '—'} />
                </CardFrame>
              </div>
            </>
          )}

          {tab === 'latency' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: contentFs(14),
                      fontWeight: 600,
                      letterSpacing: '-0.01em',
                    }}
                  >
                    测速点延迟 · {windowSpec.titleSuffix}
                  </h3>
                  <SerialPlate>
                    {pingTargets.length > 0
                      ? `${pingTargets.length} TARGET${pingTargets.length === 1 ? '' : 'S'}`
                      : history.loading
                        ? 'LOADING'
                        : 'NO TARGETS'}
                  </SerialPlate>
                </div>
                <Etch>SAMPLED FROM THIS PROBE</Etch>
              </div>

              {pingTargets.length === 0 ? (
                <CardFrame title="No ping data" code="∅">
                  <div
                    style={{
                      padding: '60px 16px',
                      textAlign: 'center',
                      color: 'var(--fg-3)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: contentFs(11),
                      letterSpacing: '0.14em',
                      textTransform: 'uppercase',
                      lineHeight: 1.8,
                    }}
                  >
                    {history.loading ? '加载中…' : '该节点无测速点数据'}
                    {!history.loading && (
                      <>
                        <br />
                        <span style={{ fontSize: contentFs(9), color: 'var(--fg-3)', opacity: 0.7 }}>
                          configure ping tasks in komari admin
                        </span>
                      </>
                    )}
                  </div>
                </CardFrame>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    // Threes fill a row of three where it fits; anything else pairs up.
                    gridTemplateColumns: isMobile
                      ? 'minmax(0, 1fr)'
                      : pingTargets.length % 3 === 0
                        ? 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))'
                        : 'repeat(2, minmax(0, 1fr))',
                    gap: 16,
                  }}
                >
                  {pingTargets.map((t, i) => (
                    <PingTargetCard
                      key={t.task.id}
                      target={t}
                      index={i}
                      times={bucketTimes}
                      xLabels={windowSpec.xLabels}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </main>

        <Footer config={config} />
      </div>
    </div>
  )
}

function ChartOrEmpty({ empty, children }: { empty: boolean; children: React.ReactNode }) {
  if (empty) {
    return (
      <div
        style={{
          height: 160,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--fg-3)',
          fontFamily: 'var(--font-mono)',
          fontSize: contentFs(10),
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          background: 'var(--bg-inset)',
          border: '1px solid var(--edge-engrave)',
          borderRadius: 2,
        }}
      >
        NO HISTORY DATA
      </div>
    )
  }
  return <>{children}</>
}

/** One ping target: live, average and loss readings over its own latency curve. */
function PingTargetCard({
  target,
  index,
  times,
  xLabels,
}: {
  target: PingTargetSeries
  index: number
  times?: number[]
  xLabels: string[]
}) {
  const colors = ['var(--accent)', 'var(--signal-info)', 'var(--signal-good)', 'var(--accent-bright)']
  const color = colors[index % colors.length]
  const { task, data, latest } = target
  const loss = task.loss ?? 0
  const readings = data.filter(Number.isFinite)
  const avg = task.avg ?? (readings.length ? readings.reduce((a, b) => a + b, 0) / readings.length : undefined)
  const ms = (v?: number) => (v != null ? `${Math.round(v)} ms` : '—')

  return (
    <CardFrame
      title={task.name}
      code={`${task.interval}s`}
      action={<StatusDot status={loss > 10 ? 'bad' : loss > 2 ? 'warn' : 'good'} size={6} />}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ReadoutGrid
          columns={3}
          items={[
            { label: 'NOW', value: ms(latest) },
            { label: 'AVG', value: ms(avg) },
            {
              label: 'LOSS',
              value: `${loss.toFixed(1)}%`,
              color: loss > 10 ? 'var(--signal-bad)' : loss > 2 ? 'var(--signal-warn)' : 'var(--signal-good)',
            },
          ]}
        />
        <AreaChart
          data={data}
          times={times}
          xLabels={xLabels}
          height={120}
          color={color}
          yMax={Math.ceil((seriesMax(data, 10) * 1.3) / 10) * 10}
          gridY={2}
          gradientId={`pt-${task.id}`}
          formatValue={ms}
          formatY={ms}
        />
      </div>
    </CardFrame>
  )
}
