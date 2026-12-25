/**
 * OverviewV2 — the v2 home.
 *
 * Layout (top to bottom):
 *
 *   1. StatusStripe
 *      LIVE · 16 ONLINE · 2 OFFLINE · 1 DEGRADED · 5 REGIONS · 3 ALERTS · AVG LAT · SYNC
 *   2. SummaryStrip: health, alerts, traffic, packet loss, expiring
 *   3. HomeNodeSection: every node, with group / status filters and three views
 *   4. Fleet throughput chart (2/3) + alert summary (1/3)
 *   5. Region donut + packet-loss map, plus recent incidents once there are any
 *
 * Every panel shows data the server holds. Anything that could only be sampled
 * in the visitor's own browser is empty on a first visit, so it stays off this
 * page; recent incidents is the exception and appears only when it has entries.
 *
 * Clicking a node or an alert opens NodeDetailDrawer on the same page.
 */

import { useMemo, useState } from 'react'
import { Sidebar } from '@/components/panels/Sidebar'
import { Topbar } from '@/components/panels/Topbar'
import { Footer } from '@/components/panels/Footer'
import { VisitorAlert } from '@/components/panels/VisitorAlert'
import type { Theme } from '@/components/atoms/ThemePicker'
import type {
  KomariNode,
  KomariRecord,
  KomariPublicConfig,
} from '@/types/komari'
import { daysUntil } from '@/utils/format'
import { useMobileDrawer, useIsMobile } from '@/hooks/useMediaQuery'
import { useGlobalHistory } from '@/hooks/useGlobalHistory'

import {
  useAggregateStats,
  useClusterHealth,
  useAlertSummary,
  useRegionDistribution,
  useRecentEvents,
} from '@/hooks/v2'

import {
  StatusStripe,
  SummaryStrip,
  RegionDistributionDonut,
  GlobalThroughput24hChart,
  AlertSummaryPanel,
  RecentEventsPanel,
  HomeNodeSection,
  NodeDetailDrawer,
  NetworkLossHeatmap,
  SystemStatusFooter,
} from '@/components/v2'

const EXPIRY_WINDOW_DAYS = 30

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'

interface Props {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  theme: Theme
  onTheme: (t: Theme) => void
  siteName?: string
  conn?: Conn
  lastUpdate?: number | null
  config?: KomariPublicConfig
  hubTargetUuid?: string
  viewVersion?: 'v1' | 'v2'
  onViewVersionChange?: (v: 'v1' | 'v2') => void
}

export function OverviewV2Page({
  nodes,
  records,
  theme,
  onTheme,
  siteName = '岚',
  conn = 'idle',
  lastUpdate,
  hubTargetUuid,
  config,
  viewVersion,
  onViewVersionChange,
}: Props) {
  // ── Data layer ──
  const stats = useAggregateStats(nodes, records, { expiringWithinDays: EXPIRY_WINDOW_DAYS })
  const health = useClusterHealth(stats)
  const alertSummary = useAlertSummary(nodes, records, { topN: 6 })
  const hiddenAlerts = alertSummary.counts.total - alertSummary.alerts.length
  const regions = useRegionDistribution(nodes)
  // Not regions.length: the donut folds small regions into one "其他" slice.
  const regionCount = useMemo(
    () => new Set(nodes.map((n) => (n.region ?? '').trim()).filter(Boolean)).size,
    [nodes],
  )
  const events = useRecentEvents(nodes, records)
  const drawer = useMobileDrawer()
  const isMobile = useIsMobile()

  const uuids = useMemo(() => nodes.map((n) => n.uuid), [nodes])

  // One request for the whole fleet: feeds the traffic cell, the chart and the
  // compact cards' sparklines. Ping is skipped because none of those draw it.
  const history24 = useGlobalHistory(uuids, 24, 60_000, true, true, true, true)

  // Time window for the GLOBAL THROUGHPUT chart. 24h is the default; we
  // expose 1d / 3d / 7d / 30d to let the user zoom out for trend spotting.
  // The choice is local to this session (not persisted) — users usually
  // want a fresh "last 24h" view on each visit.
  //
  // When the chart's window is 24h, we reuse history24 instead of issuing
  // a second identical pull. When the user picks a longer window we issue
  // a parallel hook call for that range — it's a bigger fetch (more nodes
  // × more buckets) so we do it on demand only.
  const [chartHours, setChartHours] = useState(24)
  const extendedHistory = useGlobalHistory(
    uuids,
    chartHours,
    60_000,
    chartHours !== 24, // gate: only fetch when actually zoomed out
    true, // liveOnly
    true, // skipPing — this page never plots ping
    true, // skipDiskLoad — nor disk/load series
  )
  const historyChart = chartHours === 24 ? history24 : extendedHistory

  const throughputSpark = useMemo(
    () => history24.aggregate.netIn.map((v, i) => v + history24.aggregate.netOut[i]),
    [history24.aggregate],
  )

  const losses = useMemo(
    () =>
      nodes.flatMap((n) => {
        const r = records[n.uuid]
        return r?.online && typeof r.loss === 'number'
          ? [{ uuid: n.uuid, name: n.name ?? n.uuid.slice(0, 8), loss: r.loss }]
          : []
      }),
    [nodes, records],
  )
  const expiring = useMemo(
    () =>
      nodes
        .flatMap((n) => {
          const days = daysUntil(n.expired_at)
          return typeof days === 'number' && days >= 0 && days <= EXPIRY_WINDOW_DAYS
            ? [{ uuid: n.uuid, name: n.name ?? n.uuid.slice(0, 8), days }]
            : []
        })
        .sort((a, b) => a.days - b.days),
    [nodes],
  )

  // Drawer state
  const [drawerUuid, setDrawerUuid] = useState<string | null>(null)
  const drawerNode = drawerUuid
    ? nodes.find((n) => n.uuid === drawerUuid) ?? null
    : null
  const drawerRecord = drawerUuid ? records[drawerUuid] : undefined

  const isLive = conn === 'open'
  const gap = 12
  const sidePad = isMobile ? 12 : 20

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
        active="overview"
        mobileOpen={drawer.open}
        onMobileClose={drawer.onClose}
        hubTargetUuid={hubTargetUuid}
        status={<SystemStatusFooter conn={conn} lastUpdate={lastUpdate} />}
      />

      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
        }}
      >
        <Topbar
          title={siteName}
          subtitle={`CLUSTER · ${stats.total} NODES · ${regionCount} REGIONS`}
          theme={theme}
          onTheme={onTheme}
          online={stats.online}
          total={stats.total}
          conn={conn}
          lastUpdate={lastUpdate}
          onMobileMenu={drawer.onOpen}
          nodes={nodes}
          records={records}
          viewVersion={viewVersion}
          onViewVersionChange={onViewVersionChange}
        />
        <main
          className="app-main"
          style={{
            padding: sidePad,
            display: 'flex',
            flexDirection: 'column',
            gap,
          }}
        >
          {/* ── 1. Status Stripe ── */}
          <StatusStripe
            stats={stats}
            alertCount={alertSummary.counts.total}
            regionCount={regionCount}
            isLive={isLive}
            lastUpdate={lastUpdate}
          />

          {/* ── 2. Instrument strip ── */}
          <SummaryStrip
            health={health}
            alerts={alertSummary}
            onAlertsClick={() =>
              document
                .getElementById('alert-summary')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
            totalBytes={stats.totalNetUp + stats.totalNetDown}
            rx={stats.totalRx}
            tx={stats.totalTx}
            spark={history24.loading ? undefined : throughputSpark}
            avgLoss={stats.avgLoss}
            losses={losses}
            expiring={expiring}
            windowDays={EXPIRY_WINDOW_DAYS}
          />

          {/* ── 3. Nodes ── */}
          <HomeNodeSection
            nodes={nodes}
            records={records}
            series24h={history24.byNode}
            isLive={isLive}
            onNodeClick={setDrawerUuid}
          />

          {/* ── 4. Throughput + alerts ── */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr)',
              gap,
            }}
          >
            <GlobalThroughput24hChart
              netIn={historyChart.aggregate.netIn}
              netOut={historyChart.aggregate.netOut}
              totalIn={stats.totalNetDown}
              totalOut={stats.totalNetUp}
              timeWindow={chartHours}
              onTimeWindowChange={setChartHours}
            />
            <AlertSummaryPanel
              summary={alertSummary}
              onAlertClick={setDrawerUuid}
              footerLink={
                hiddenAlerts > 0
                  ? { label: `${hiddenAlerts} more · View All Nodes`, href: '#/nodes' }
                  : undefined
              }
            />
          </div>

          {/* ── 5. Regions + loss map ── */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap }}>
            <div style={{ flex: '1 1 280px', minWidth: 0 }}>
              <RegionDistributionDonut slices={regions} />
            </div>
            <div style={{ flex: '2 1 320px', minWidth: 0 }}>
              <NetworkLossHeatmap nodes={nodes} records={records} />
            </div>
            {events.length > 0 && (
              <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                <RecentEventsPanel
                  events={events}
                  title="Recent Incidents"
                  onEventClick={setDrawerUuid}
                />
              </div>
            )}
          </div>
        </main>
        <Footer />
      </div>

      <NodeDetailDrawer
        node={drawerNode}
        record={drawerRecord}
        onClose={() => setDrawerUuid(null)}
      />

      {/* 访客信息浮卡 — 同 v1 Overview 行为:本会话首次访问右下角浮出,
          10s 后自动消失。后台 theme_settings.visitor_alert='off' 可关闭。 */}
      {nodes.length > 0 && (
        <VisitorAlert
          enabled={
            (config?.theme_settings?.visitor_alert as string | undefined) !== 'off'
          }
        />
      )}
    </div>
  )
}
