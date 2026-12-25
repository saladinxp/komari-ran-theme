import { useMemo, useState } from 'react'
import { Sidebar } from '@/components/panels/Sidebar'
import { Topbar } from '@/components/panels/Topbar'
import { CardFrame } from '@/components/panels/CardFrame'
import { HeroStats } from '@/components/panels/HeroStats'
import { Footer } from '@/components/panels/Footer'
import { EmptyNote, RailReading } from '@/components/panels/PanelRows'
import { SystemStatusFooter } from '@/components/v2/SystemStatusFooter'
import { Etch } from '@/components/atoms/Etch'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { Segmented } from '@/components/atoms/Segmented'
import { StatusDot } from '@/components/atoms/StatusDot'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { ColumnChart } from '@/components/charts/ColumnChart'
import { DualSeriesChart } from '@/components/charts/DualSeriesChart'
import type { KomariNode, KomariPublicConfig, KomariRecord } from '@/types/komari'
import type { GlobalHistoryState } from '@/hooks/useGlobalHistory'
import { useGlobalHistory } from '@/hooks/useGlobalHistory'
import { nodeStatus } from '@/hooks/v2'
import { formatBps, formatBytes } from '@/utils/format'
import { regionToISO } from '@/utils/region'
import { timeAxisLabels } from '@/utils/timeAxis'
import { filterWindowsByRetention, getRecordRetentionHours } from '@/utils/retention'
import { contentFs } from '@/utils/fontScale'
import { hashFor } from '@/router/route'
import { useMobileDrawer } from '@/hooks/useMediaQuery'
import { type Theme } from '@/components/atoms/ThemePicker'

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'
type SortBy = 'total' | 'tx' | 'rx' | 'live'
type TimeKey = '1h' | '6h' | '24h' | '7d'

interface TimeWindow {
  key: TimeKey
  label: string
  hours: number
  titleSuffix: string
}

const TIME_WINDOWS: TimeWindow[] = [
  {
    key: '1h',
    label: '1H',
    hours: 1,
    titleSuffix: '1H',
  },
  {
    key: '6h',
    label: '6H',
    hours: 6,
    titleSuffix: '6H',
  },
  {
    key: '24h',
    label: '24H',
    hours: 24,
    titleSuffix: '24H',
  },
  {
    key: '7d',
    label: '7D',
    hours: 168,
    titleSuffix: '7D',
  },
]

interface Props {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  theme: Theme
  onTheme: (t: Theme) => void
  siteName?: string
  conn?: Conn
  lastUpdate?: number | null
  history?: GlobalHistoryState
  config?: KomariPublicConfig
  hubTargetUuid?: string
}

interface NodeTraffic {
  node: KomariNode
  record?: KomariRecord
  /** Cumulative since-boot tx bytes */
  tx: number
  /** Cumulative since-boot rx bytes */
  rx: number
  total: number
  /** Live throughput bytes/s */
  liveTx: number
  liveRx: number
  liveBps: number
  online: boolean
}

const TALKER_COLUMNS =
  '24px minmax(0, 1.1fr) 56px 84px 84px 92px minmax(0, 1.6fr)'

export function TrafficPage({
  nodes,
  records,
  theme,
  onTheme,
  siteName = '岚 · Komari',
  conn = 'idle',
  lastUpdate,
  history,
  config,
  hubTargetUuid,
}: Props) {
  const drawer = useMobileDrawer()
  const [sortBy, setSortBy] = useState<SortBy>('total')
  const [timeKey, setTimeKey] = useState<TimeKey>('1h')

  // Filter time windows by Komari's record retention (record_preserve_time, in hours).
  // If retention is e.g. 24h, the 7D option simply isn't offered.
  const retentionHours = getRecordRetentionHours(config)
  const availableWindows = useMemo(
    () => filterWindowsByRetention(TIME_WINDOWS, retentionHours),
    [retentionHours],
  )
  // Clamp the active key to whatever's available (handles config arriving late).
  const activeKey: TimeKey = availableWindows.some((w) => w.key === timeKey)
    ? timeKey
    : availableWindows[0].key
  const win = TIME_WINDOWS.find((w) => w.key === activeKey) ?? TIME_WINDOWS[0]

  // Pull our own windowed history (independent of the global 1H one).
  // For 1H we still use the prop-supplied global history (shared with Overview, no extra fetch).
  // For 6H/24H/7D we fetch our own windowed slice.
  const ownHistory = useGlobalHistory(
    activeKey === '1h' ? [] : nodes.map((n) => n.uuid),
    win.hours,
    60_000,
    true,
    true, // liveOnly
    true, // skipPing — traffic charts never plot ping
    true, // skipDiskLoad — nor disk or load
  )
  const effectiveHistory: GlobalHistoryState | undefined =
    activeKey === '1h' ? history : ownHistory

  // Per-node traffic snapshot — pulled straight from live records.
  const nodeTraffic: NodeTraffic[] = useMemo(() => {
    return nodes.map((n) => {
      const r = records[n.uuid]
      const tx = r?.network_total_up ?? 0
      const rx = r?.network_total_down ?? 0
      return {
        node: n,
        record: r,
        tx,
        rx,
        total: tx + rx,
        liveTx: r?.network_tx ?? 0,
        liveRx: r?.network_rx ?? 0,
        liveBps: (r?.network_tx ?? 0) + (r?.network_rx ?? 0),
        online: r?.online === true,
      }
    })
  }, [nodes, records])

  // Top talkers by the chosen reading. The bar, the scale and the share all
  // follow that reading, so the list always descends.
  const { topTalkers, topMax, topSum } = useMemo(() => {
    const ranked = nodeTraffic
      .map((t) => {
        const up = sortBy === 'rx' ? 0 : sortBy === 'live' ? t.liveTx : t.tx
        const down = sortBy === 'tx' ? 0 : sortBy === 'live' ? t.liveRx : t.rx
        return { ...t, up, down, metric: up + down }
      })
      .sort((a, b) => b.metric - a.metric)
    return {
      topTalkers: ranked.slice(0, 10),
      topMax: ranked[0]?.metric || 1,
      topSum: ranked.reduce((sum, t) => sum + t.metric, 0) || 1,
    }
  }, [nodeTraffic, sortBy])

  // Aggregate stats
  const stats = useMemo(() => {
    let totalTx = 0
    let totalRx = 0
    let liveTx = 0
    let liveRx = 0
    let online = 0
    for (const t of nodeTraffic) {
      totalTx += t.tx
      totalRx += t.rx
      liveTx += t.liveTx
      liveRx += t.liveRx
      if (t.online) online++
    }
    const total = totalTx + totalRx
    return { total, totalTx, totalRx, liveTx, liveRx, liveBps: liveTx + liveRx, online }
  }, [nodeTraffic])

  // Hero stats — sparklines are derived from the global 1H history aggregate.
  const heroStats = useMemo(() => {
    const totalStr = formatBytes(stats.total).split(' ')
    const txStr = formatBytes(stats.totalTx).split(' ')
    const rxStr = formatBytes(stats.totalRx).split(' ')
    const liveStr = formatBps(stats.liveBps).split(' ')
    const agg = effectiveHistory?.aggregate
    const txSpark = agg?.netOut ?? []
    const rxSpark = agg?.netIn ?? []
    const totalSpark = agg ? agg.netOut.map((v, i) => v + (agg.netIn[i] ?? 0)) : []
    return [
      {
        label: 'CUMULATIVE TOTAL',
        code: 'T01',
        value: totalStr[0] || '0',
        unit: totalStr[1] || 'B',
        spark: totalSpark,
        sparkColor: 'var(--accent)',
      },
      {
        label: 'UPLOAD ↑',
        code: 'T02',
        value: txStr[0] || '0',
        unit: txStr[1] || 'B',
        spark: txSpark,
        sparkColor: 'var(--accent-bright)',
      },
      {
        label: 'DOWNLOAD ↓',
        code: 'T03',
        value: rxStr[0] || '0',
        unit: rxStr[1] || 'B',
        spark: rxSpark,
        sparkColor: 'var(--signal-good)',
      },
      {
        label: 'LIVE THROUGHPUT',
        code: 'T04',
        value: liveStr[0] || '0',
        unit: liveStr[1] || 'B/s',
        spark: totalSpark,
        sparkColor: 'var(--signal-info)',
      },
    ]
  }, [stats, effectiveHistory])

  const trend = effectiveHistory?.aggregate
  const trendMax = trend ? Math.max(1024, ...trend.netOut, ...trend.netIn) * 1.2 : 1024

  // Per-bucket midpoint timestamps for the selected window (60 buckets).
  const bucketTimes = useMemo(() => {
    const now = Date.now()
    const windowMs = win.hours * 60 * 60 * 1000
    const start = now - windowMs
    const stepMs = windowMs / 60
    return Array.from({ length: 60 }, (_, i) => Math.round(start + (i + 0.5) * stepMs))
  }, [win.hours])

  const subtitle = useMemo(() => {
    return `${nodes.length} PROBES · ${formatBytes(stats.total)} CUMULATIVE`
  }, [nodes.length, stats.total])

  // Topbar online count
  const globalOnline = stats.online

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
        active="traffic"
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

        <main className="app-main" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 10px' }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: contentFs(20),
                  fontWeight: 600,
                  letterSpacing: '-0.02em',
                  color: 'var(--fg-0)',
                }}
              >
                Traffic
              </h2>
              <SerialPlate>NETWORK · WIDE</SerialPlate>
              <Etch>SINCE BOOT · UPDATED LIVE</Etch>
            </div>
          </div>

          <HeroStats stats={heroStats} wideSpark />

          {/* Trend — windowed aggregate from per-node history */}
          <CardFrame
            title={`全网流量趋势 · ${win.titleSuffix}`}
            code="T · 06"
            action={
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 10px' }}>
                <RailReading>↑ {formatBps(stats.liveTx)}</RailReading>
                <RailReading color="var(--signal-good)">↓ {formatBps(stats.liveRx)}</RailReading>
                <Segmented
                  size="sm"
                  value={activeKey}
                  onChange={(v) => setTimeKey(v as TimeKey)}
                  options={availableWindows.map((w) => ({ value: w.key, label: w.label }))}
                />
              </div>
            }
          >
            {trend ? (
              <DualSeriesChart
                height={210}
                series={[
                  { data: trend.netOut, label: '↑ TX', color: 'var(--accent-bright)', formatGradId: 'traffic-tx' },
                  { data: trend.netIn, label: '↓ RX', color: 'var(--signal-good)', formatGradId: 'traffic-rx' },
                ]}
                times={bucketTimes}
                xLabels={timeAxisLabels(win.hours)}
                yMax={trendMax}
              />
            ) : (
              <EmptyNote height={210}>LOADING</EmptyNote>
            )}
          </CardFrame>

          {/* Top Talkers */}
          <CardFrame
            title="Top Talkers"
            code={`N · ${String(topTalkers.length).padStart(2, '0')}`}
            action={
              <div style={{ display: 'flex', gap: 8 }}>
                <Segmented
                  size="sm"
                  value={sortBy}
                  onChange={(v) => setSortBy(v as SortBy)}
                  options={[
                    { value: 'total', label: 'TOTAL' },
                    { value: 'tx', label: '↑ TX' },
                    { value: 'rx', label: '↓ RX' },
                    { value: 'live', label: 'LIVE' },
                  ]}
                />
              </div>
            }
            inset
          >
            {topTalkers.length === 0 ? (
              <EmptyNote>NO PROBES</EmptyNote>
            ) : (
              <div>
                <div
                  className="traffic-talkers-header"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: TALKER_COLUMNS,
                    gap: 14,
                    padding: '7px 14px',
                    borderBottom: '1px solid var(--edge-engrave)',
                    background: 'var(--bg-1)',
                  }}
                >
                  <Etch>#</Etch>
                  <Etch>NODE</Etch>
                  <Etch>REGION</Etch>
                  <Etch style={{ textAlign: 'right' }}>↑ TX</Etch>
                  <Etch style={{ textAlign: 'right' }}>↓ RX</Etch>
                  <Etch style={{ textAlign: 'right' }}>LIVE</Etch>
                  <Etch>
                    SHARE · {{ total: 'TOTAL', tx: '↑ TX', rx: '↓ RX', live: 'LIVE' }[sortBy]}
                  </Etch>
                </div>
                {topTalkers.map((t, i) => (
                  <a
                    key={t.node.uuid}
                    href={hashFor({ name: 'nodes', uuid: t.node.uuid })}
                    className="traffic-talkers-row panel-row clickable mono tnum"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: TALKER_COLUMNS,
                      gap: 14,
                      minHeight: 36,
                      padding: '0 14px',
                      alignItems: 'center',
                      textDecoration: 'none',
                      color: 'var(--fg-1)',
                      fontSize: contentFs(12),
                    }}
                  >
                    <span className="traffic-col-rank" style={{ fontSize: contentFs(10.5), color: 'var(--fg-3)' }}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span
                      className="traffic-col-node"
                      style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}
                    >
                      <StatusDot status={nodeStatus(t.record)} size={6} />
                      <span
                        title={t.node.name}
                        style={{
                          fontFamily: 'var(--font-sans)',
                          fontWeight: 500,
                          color: 'var(--fg-0)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {t.node.name}
                      </span>
                    </span>
                    <span className="traffic-col-region">
                      <SerialPlate>{t.node.region || '—'}</SerialPlate>
                    </span>
                    <span
                      className="traffic-col-tx"
                      style={{ textAlign: 'right', color: 'var(--accent-bright)' }}
                    >
                      {formatBytes(t.tx)}
                    </span>
                    <span
                      className="traffic-col-rx"
                      style={{ textAlign: 'right', color: 'var(--signal-good)' }}
                    >
                      {formatBytes(t.rx)}
                    </span>
                    <span
                      className="traffic-col-live"
                      style={{ textAlign: 'right', color: t.online ? 'var(--fg-1)' : 'var(--fg-3)' }}
                    >
                      {t.online ? formatBps(t.liveBps) : '—'}
                    </span>
                    <span
                      className="traffic-col-share"
                      style={{ display: 'grid', gridTemplateColumns: '1fr 44px', alignItems: 'center', gap: 10 }}
                    >
                      <BlockMeter cells={shareCells(t.up, t.down, topMax)} />
                      <span style={{ textAlign: 'right', fontSize: contentFs(10.5), color: 'var(--fg-2)' }}>
                        {((t.metric / topSum) * 100).toFixed(1)}%
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            )}
          </CardFrame>

          {/* Per-region distribution */}
          <RegionDistribution traffic={nodeTraffic} />
        </main>

        <Footer config={config} />
      </div>
    </div>
  )
}

const SHARE_BLOCKS = 36

/** TX blocks followed by RX blocks, together scaled to the top entry. */
function shareCells(up: number, down: number, max: number): (string | null)[] {
  const total = up + down
  const lit = total > 0 ? Math.max(1, Math.round((total / max) * SHARE_BLOCKS)) : 0
  const upLit = total > 0 ? Math.round((up / total) * lit) : 0
  return Array.from({ length: SHARE_BLOCKS }, (_, i) =>
    i < upLit ? 'var(--accent-bright)' : i < lit ? 'var(--signal-good)' : null,
  )
}

const REGION_ROWS = 9

/** Traffic by country: level meters on the left, the figures on the right. */
function RegionDistribution({ traffic }: { traffic: NodeTraffic[] }) {
  const regions = useMemo(() => {
    const map = new Map<string, { flag?: string; total: number; nodes: number }>()
    for (const t of traffic) {
      const key = regionToISO(t.node.region) ?? t.node.region ?? '—'
      const entry = map.get(key) ?? { flag: t.node.region, total: 0, nodes: 0 }
      entry.total += t.total
      entry.nodes += 1
      map.set(key, entry)
    }
    return Array.from(map, ([code, data]) => ({ code, ...data })).sort((a, b) => b.total - a.total)
  }, [traffic])

  if (regions.length === 0) return null

  const sum = regions.reduce((n, r) => n + r.total, 0) || 1
  const rest = regions.slice(REGION_ROWS)
  const rows = [
    ...regions.slice(0, REGION_ROWS),
    ...(rest.length
      ? [
          {
            code: `其他 ${rest.length} 个地区`,
            flag: undefined,
            total: rest.reduce((n, r) => n + r.total, 0),
            nodes: rest.reduce((n, r) => n + r.nodes, 0),
          },
        ]
      : []),
  ]

  return (
    <CardFrame title="按区域分布" code="R · 06" inset action={<Etch>{regions.length} REGIONS</Etch>}>
      <div className="traffic-regions">
        <div style={{ padding: 14, minWidth: 0 }}>
          <ColumnChart
            data={regions.map((r) => r.total)}
            labels={regions.map((r) => r.code)}
            height={Math.max(200, rows.length * 29 - 28)}
            formatY={(v) => formatBytes(v, v >= 1024 ** 4 ? 1 : 0)}
            formatValue={(v) => formatBytes(v)}
          />
        </div>
        <div className="traffic-region-list">
          {rows.map((r) => (
            <div
              key={r.code}
              className="panel-row mono tnum"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 52px minmax(0, 1fr) 72px 44px',
                alignItems: 'center',
                gap: 10,
                minHeight: 29,
                padding: '0 14px',
                fontSize: contentFs(11),
                color: 'var(--fg-1)',
              }}
            >
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {r.flag && r.flag !== r.code ? `${r.flag} ` : ''}
                {r.code}
              </span>
              <span style={{ fontSize: contentFs(9.5), color: 'var(--fg-3)' }}>
                {r.nodes} 节点
              </span>
              <BlockMeter value={(r.total / (rows[0].total || 1)) * 100} blocks={16} />
              <span style={{ textAlign: 'right', color: 'var(--fg-0)' }}>{formatBytes(r.total)}</span>
              <span style={{ textAlign: 'right', fontSize: contentFs(10), color: 'var(--fg-2)' }}>
                {((r.total / sum) * 100).toFixed(1)}%
              </span>
            </div>
          ))}
        </div>
      </div>
    </CardFrame>
  )
}
