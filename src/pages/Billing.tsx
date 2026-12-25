import { useMemo, useState } from 'react'
import { Sidebar } from '@/components/panels/Sidebar'
import { Topbar } from '@/components/panels/Topbar'
import { CardFrame } from '@/components/panels/CardFrame'
import { HeroStats } from '@/components/panels/HeroStats'
import { Footer } from '@/components/panels/Footer'
import { Etch } from '@/components/atoms/Etch'
import { Numeric } from '@/components/atoms/Numeric'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { Segmented } from '@/components/atoms/Segmented'
import { StatusDot } from '@/components/atoms/StatusDot'
import { Icon } from '@/components/atoms/icons'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { StatusBadge } from '@/components/atoms/StatusBadge'
import { ColumnChart } from '@/components/charts/ColumnChart'
import { DialDonut } from '@/components/charts/DialDonut'
import { EmptyNote, GaugeRow, ReadingRow } from '@/components/panels/PanelRows'
import { SystemStatusFooter } from '@/components/v2/SystemStatusFooter'
import { nodeStatus } from '@/hooks/v2'
import { regionToContinent } from '@/utils/continents'
import { formatDate } from '@/utils/format'
import { regionToISO } from '@/utils/region'
import { hashFor } from '@/router/route'
import type { KomariNode, KomariPublicConfig, KomariRecord } from '@/types/komari'
import { useExchangeRates } from '@/hooks/useExchangeRates'
import { useIsMobile, useMobileDrawer } from '@/hooks/useMediaQuery'
import {
  parseBilling,
  symbolToCode,
  convert,
  fmtMoney,
  reconstructMonthlyCosts,
  type ParsedBilling,
} from '@/utils/billing'
import { contentFs } from '@/utils/fontScale'
import { type Theme } from '@/components/atoms/ThemePicker'

type Conn = 'connecting' | 'open' | 'closed' | 'error' | 'idle'
type DisplayCode = 'USD' | 'CNY' | 'EUR' | 'GBP' | 'NATIVE'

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
}

interface BillingRow {
  node: KomariNode
  record?: KomariRecord
  parsed: ParsedBilling
  /** Original currency code resolved from the node's symbol */
  fromCode: string
  online: boolean
}

const CURRENCY_OPTIONS: { value: DisplayCode; label: string }[] = [
  { value: 'USD', label: 'USD' },
  { value: 'CNY', label: 'CNY' },
  { value: 'EUR', label: 'EUR' },
  { value: 'GBP', label: 'GBP' },
  { value: 'NATIVE', label: '原始' },
]

/** Renewal tiers, soonest first. Overdue subscriptions stay in the first one. */
const TIERS: { key: string; label: string; color: string; has: (days?: number) => boolean }[] = [
  { key: 'now', label: '紧急 · <7 days', color: 'var(--signal-bad)', has: (d) => d != null && d < 7 },
  {
    key: 'month',
    label: '临近 · <30 days',
    color: 'var(--signal-warn)',
    has: (d) => d != null && d >= 7 && d < 30,
  },
  {
    key: 'quarter',
    label: '本季 · <90 days',
    color: 'var(--signal-info)',
    has: (d) => d != null && d >= 30 && d < 90,
  },
  { key: 'safe', label: '安全 · ≥90 days', color: 'var(--signal-good)', has: (d) => d != null && d >= 90 },
  { key: 'none', label: '无到期信息', color: 'var(--fg-2)', has: (d) => d == null },
]

function tierColor(days?: number): string {
  return TIERS.find((t) => t.has(days))?.color ?? 'var(--fg-2)'
}

const PALETTE = [
  'var(--accent)',
  'var(--signal-info)',
  'var(--signal-good)',
  'var(--signal-warn)',
  'var(--accent-dim)',
  'var(--signal-bad)',
]
const REST_COLOR = 'var(--fg-3)'

const clip = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const

const SUB_COLUMNS =
  '8px minmax(0, 2fr) minmax(56px, 0.8fr) repeat(4, minmax(90px, 1fr)) minmax(70px, 0.8fr)'

export function BillingPage({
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
  const [displayCode, setDisplayCode] = useState<DisplayCode>('USD')
  const { rates, fallback } = useExchangeRates()

  // Build billing rows — only nodes with priced subscriptions (parseBilling != null)
  const rows = useMemo<BillingRow[]>(() => {
    const list: BillingRow[] = []
    for (const node of nodes) {
      const parsed = parseBilling(node)
      if (!parsed) continue
      const record = records[node.uuid]
      const fromCode = symbolToCode(parsed.currency, parsed.monthly)
      list.push({
        node,
        record,
        parsed,
        fromCode,
        online: record?.online === true,
      })
    }
    return list
  }, [nodes, records])

  // Everything is converted per row before it is summed or compared: amounts in
  // different currencies can't be added. In 原始 mode single rows keep their own
  // currency and the totals are USD equivalents.
  const native = displayCode === 'NATIVE'
  const statCode = native ? 'USD' : displayCode
  const monthlyOf = (row: BillingRow): number =>
    row.parsed.free ? 0 : convert(row.parsed.monthly, row.fromCode, statCode, rates)
  const fmtTotal = (amount: number) => `${native ? '≈' : ''}${fmtMoney(amount, statCode)}`
  const fmtRow = (row: BillingRow, months = 1): string =>
    row.parsed.free
      ? '免费'
      : native
        ? fmtMoney(row.parsed.monthly * months, row.fromCode)
        : fmtMoney(monthlyOf(row) * months, statCode)

  // Stats
  const totalMonthly = useMemo(
    () => rows.reduce((s, r) => s + monthlyOf(r), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, displayCode, rates],
  )
  const totalAnnual = totalMonthly * 12
  const expiring30 = useMemo(
    () => rows.filter((r) => r.parsed.daysLeft != null && r.parsed.daysLeft >= 0 && r.parsed.daysLeft < 30),
    [rows],
  )
  const avgPerNode = rows.length > 0 ? totalMonthly / rows.length : 0
  // Sorted by expiry
  const byExpiry = useMemo(() => {
    return [...rows].sort((a, b) => {
      const da = a.parsed.daysLeft ?? Number.POSITIVE_INFINITY
      const db = b.parsed.daysLeft ?? Number.POSITIVE_INFINITY
      return da - db
    })
  }, [rows])

  const critical = byExpiry.filter((r) => TIERS[0].has(r.parsed.daysLeft))
  const nextDue = byExpiry.find((r) => (r.parsed.daysLeft ?? -1) >= 0)?.parsed.daysLeft

  // Top spenders for cost breakdown donut + Top-5 list
  const byCost = useMemo(() => [...rows].sort((a, b) => monthlyOf(b) - monthlyOf(a)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, displayCode, rates],
  )

  // The five largest, and the others as one slice, so every colour has a legend row.
  const costSlices = useMemo(() => {
    const paid = byCost.filter((r) => monthlyOf(r) > 0)
    const top = paid.slice(0, 5).map((r, i) => ({
      key: r.node.uuid,
      name: r.node.name || r.node.uuid.slice(0, 8),
      cost: monthlyOf(r),
      text: fmtRow(r),
      color: PALETTE[i],
    }))
    const rest = paid.slice(5)
    if (rest.length === 0) return top
    const cost = rest.reduce((n, r) => n + monthlyOf(r), 0)
    return [
      ...top,
      { key: 'rest', name: `其他 ${rest.length} 台`, cost, text: fmtTotal(cost), color: REST_COLOR },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byCost, displayCode, rates])

  // Continent groupby
  const continentRows = useMemo(() => {
    const map = new Map<
      string,
      { zh: string; en: string; cost: number; count: number; countries: Map<string, number> }
    >()
    for (const r of rows) {
      const { zh, en } = regionToContinent(r.node.region)
      const entry = map.get(en) ?? { zh, en, cost: 0, count: 0, countries: new Map() }
      const cost = monthlyOf(r)
      const country = regionToISO(r.node.region) ?? '—'
      entry.cost += cost
      entry.count += 1
      entry.countries.set(country, (entry.countries.get(country) ?? 0) + cost)
      map.set(en, entry)
    }
    return Array.from(map.values()).sort((a, b) => b.cost - a.cost)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, displayCode, rates])

  // 12-month committed-cost trend, reconstructed from current subscriptions.
  // This is honest about what it is — see the caption on the card.
  const costTrend = useMemo(
    () =>
      reconstructMonthlyCosts(
        rows,
        (r) => r.node.expired_at,
        (r) => Number(r.node.billing_cycle) || 30,
        (r) => monthlyOf(r),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, displayCode, rates],
  )
  const trendAvg = costTrend.length > 0
    ? costTrend.reduce((s, p) => s + p.total, 0) / costTrend.length
    : 0
  const trendPeak = costTrend.length > 0
    ? Math.max(...costTrend.map((p) => p.total))
    : 0

  const onlineCount = nodes.filter((n) => records[n.uuid]?.online === true).length

  // Topbar subtitle
  const subtitle =
    rows.length === 0
      ? `${nodes.length} PROBES · NO BILLING DATA`
      : `${rows.length} SUBSCRIPTIONS · ${fmtTotal(totalMonthly)}/MO · NEXT ${
          nextDue != null ? `${nextDue}D` : '—'
        }`

  // Empty state — no priced nodes at all
  if (rows.length === 0) {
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
        active="billing"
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
            online={onlineCount}
            total={nodes.length}
            lastUpdate={lastUpdate}
            conn={conn}
                      onMobileMenu={drawer.onOpen}
                      nodes={nodes}
                      records={records}
          />
          <main className="app-main" style={{ padding: 20, flex: 1 }}>
            <CardFrame title="Billing & Renewal" code="B · 00">
              <div style={{ padding: '60px 20px', textAlign: 'center' }}>
                <Etch size={11}>NO BILLING DATA</Etch>
                <div style={{ marginTop: 12, color: 'var(--fg-2)', fontSize: contentFs(12), lineHeight: 1.7 }}>
                  在 Komari 节点设置里填入 <span style={{ color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)' }}>price</span>
                  {' / '}
                  <span style={{ color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)' }}>billing_cycle</span>
                  {' / '}
                  <span style={{ color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)' }}>currency</span>
                  {' / '}
                  <span style={{ color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)' }}>expired_at</span>
                  ,本页将自动汇总成本与续期。
                </div>
                <div style={{ marginTop: 8, color: 'var(--fg-3)', fontSize: contentFs(11) }}>
                  共扫描 {nodes.length} 个探针 · 0 个含订阅信息
                </div>
              </div>
            </CardFrame>
          </main>
          <Footer config={config} />
        </div>
      </div>
    )
  }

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
        active="billing"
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
          online={onlineCount}
          total={nodes.length}
          lastUpdate={lastUpdate}
          conn={conn}
                  onMobileMenu={drawer.onOpen}
                  nodes={nodes}
                  records={records}
        />

        <main className="app-main" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Currency switcher rail */}
          <div
            className="precision-card"
            style={{
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px' }}>
              <Etch>DISPLAY · CURRENCY</Etch>
              <SerialPlate>FX · 01</SerialPlate>
              <Etch color="var(--fg-3)">
                {fallback ? '使用离线汇率表' : '汇率 · open.er-api.com'}
                {native && ' · 合计折算为美元'}
              </Etch>
            </div>
            <Segmented
              options={CURRENCY_OPTIONS}
              value={displayCode}
              onChange={(v) => setDisplayCode(v as DisplayCode)}
            />
          </div>

          {/* HeroStats — 4 cells */}
          <HeroStats
            stats={[
              {
                label: 'MONTHLY COST',
                code: 'B01',
                value: fmtTotal(totalMonthly),
                unit: '/mo',
              },
              {
                label: 'ANNUAL ESTIMATE',
                code: 'B02',
                value: fmtTotal(totalAnnual),
                unit: '/yr',
              },
              {
                label: 'EXPIRING · 30D',
                code: 'B03',
                value: String(expiring30.length),
                unit: 'svr',
              },
              {
                label: 'AVG / NODE',
                code: 'B04',
                value: fmtTotal(avgPerNode),
                unit: '/mo',
              },
            ]}
          />

          <div
            className="billing-2col-renewal"
            style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)', gap: 16 }}
          >
            <CardFrame title="Renewal Timeline" code="R · 01" inset action={<Etch>BY DAYS LEFT</Etch>}>
              <RenewalTimeline byExpiry={byExpiry} fmtRow={fmtRow} />
            </CardFrame>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
              <CardFrame
                title="Critical · <7 days"
                code="R · 02"
                inset
                action={
                  <StatusBadge
                    status={critical.length ? 'bad' : 'good'}
                    label={critical.length ? `${critical.length} DUE` : 'CLEAR'}
                  />
                }
              >
                {critical.length === 0 && <EmptyNote height={64}>NO IMMEDIATE RENEWALS</EmptyNote>}
                {critical.map((r) => (
                  <a
                    key={r.node.uuid}
                    href={hashFor({ name: 'nodes', uuid: r.node.uuid })}
                    className="panel-row clickable"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '14px minmax(0, 1fr) auto',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 14px',
                      color: 'inherit',
                      textDecoration: 'none',
                    }}
                  >
                    <span style={{ display: 'inline-flex', color: 'var(--signal-bad)' }}>{Icon.alert}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                      <span style={{ fontSize: contentFs(12), color: 'var(--fg-0)', ...clip }}>
                        {r.node.name || r.node.uuid.slice(0, 8)}
                      </span>
                      <span className="mono tnum" style={{ fontSize: contentFs(10), color: 'var(--fg-2)' }}>
                        {r.node.region || '—'} · {formatDate(r.node.expired_at)}
                      </span>
                    </span>
                    <span
                      className="mono tnum"
                      style={{ fontSize: contentFs(13), fontWeight: 500, color: 'var(--signal-bad)' }}
                    >
                      {daysText(r.parsed.daysLeft)}
                    </span>
                  </a>
                ))}
              </CardFrame>

              <CardFrame title="Cost Breakdown" code="R · 03" style={{ flex: 1 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexWrap: 'wrap',
                    gap: '14px 20px',
                    height: '100%',
                  }}
                >
                  <DialDonut
                    size={150}
                    slices={costSlices.map((c) => ({
                      key: c.key,
                      color: c.color,
                      ratio: totalMonthly > 0 ? c.cost / totalMonthly : 0,
                    }))}
                  >
                    <Numeric value={fmtTotal(totalMonthly)} size={20} />
                    <Etch size={8}>MONTHLY</Etch>
                  </DialDonut>
                  <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                    {costSlices.map((c) => (
                      <div
                        key={c.key}
                        className="panel-row mono tnum"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '7px minmax(0, 1fr) auto 32px',
                          alignItems: 'baseline',
                          gap: 8,
                          padding: '5px 0',
                          fontSize: contentFs(11),
                        }}
                      >
                        <span style={{ width: 7, height: 7, borderRadius: 1, background: c.color }} />
                        <span title={c.name} style={{ color: 'var(--fg-1)', ...clip }}>
                          {c.name}
                        </span>
                        <span style={{ color: 'var(--fg-0)' }}>{c.text}</span>
                        <span style={{ textAlign: 'right', fontSize: contentFs(9.5), color: 'var(--fg-3)' }}>
                          {totalMonthly > 0 ? ((c.cost / totalMonthly) * 100).toFixed(0) : 0}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardFrame>
            </div>
          </div>

          <CardFrame title="Subscriptions · Detailed" code="B · 11" inset>
            <div style={{ overflowX: 'auto' }}>
              <div style={{ minWidth: 860 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: SUB_COLUMNS,
                    gap: 14,
                    padding: '7px 14px',
                    background: 'var(--bg-1)',
                    borderBottom: '1px solid var(--edge-engrave)',
                  }}
                >
                  <span />
                  <Etch>HOST</Etch>
                  <Etch>REGION</Etch>
                  <Etch style={{ textAlign: 'right' }}>BILLED</Etch>
                  <Etch style={{ textAlign: 'right' }}>PER MONTH</Etch>
                  <Etch style={{ textAlign: 'right' }}>PER YEAR</Etch>
                  <Etch style={{ textAlign: 'right' }}>EXPIRES</Etch>
                  <Etch style={{ textAlign: 'right' }}>LEFT</Etch>
                </div>
                {byExpiry.map((r) => {
                  const days = r.parsed.daysLeft
                  const soon = days != null && days < 30
                  const cont = regionToContinent(r.node.region)
                  return (
                    <a
                      key={r.node.uuid}
                      href={hashFor({ name: 'nodes', uuid: r.node.uuid })}
                      className="panel-row clickable mono tnum"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: SUB_COLUMNS,
                        gap: 14,
                        alignItems: 'center',
                        minHeight: 44,
                        padding: '0 14px',
                        fontSize: contentFs(11.5),
                        textAlign: 'right',
                        textDecoration: 'none',
                        color: 'var(--fg-1)',
                        // Rows that need attention carry their tier's colour on the edge.
                        boxShadow: soon ? `inset 2px 0 0 ${tierColor(days)}` : undefined,
                      }}
                    >
                      <StatusDot status={nodeStatus(r.record)} size={6} />
                      <span
                        style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, textAlign: 'left' }}
                      >
                        <span
                          style={{
                            fontFamily: 'var(--font-sans)',
                            fontSize: contentFs(12),
                            fontWeight: 500,
                            color: 'var(--fg-0)',
                            ...clip,
                          }}
                        >
                          {r.node.name || r.node.uuid.slice(0, 8)}
                        </span>
                        <span style={{ fontSize: contentFs(9.5), color: 'var(--fg-3)', ...clip }}>
                          {r.node.provider || r.node.group || cont.zh}
                        </span>
                      </span>
                      <span style={{ textAlign: 'left' }}>
                        <SerialPlate>{r.node.region || '—'}</SerialPlate>
                      </span>
                      <span style={{ color: 'var(--fg-2)' }}>{r.parsed.display}</span>
                      <span style={{ color: 'var(--fg-0)', fontWeight: 500 }}>{fmtRow(r)}</span>
                      <span style={{ color: 'var(--fg-2)' }}>{r.parsed.free ? '—' : fmtRow(r, 12)}</span>
                      <span>{formatDate(r.node.expired_at)}</span>
                      <span style={{ color: soon ? tierColor(days) : 'var(--fg-1)', fontWeight: soon ? 600 : 400 }}>
                        {daysText(days)}
                      </span>
                    </a>
                  )
                })}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: SUB_COLUMNS,
                    gap: 14,
                    alignItems: 'center',
                    minHeight: 46,
                    padding: '0 14px',
                    background: 'var(--bg-1)',
                    borderTop: '1px solid var(--edge-mid)',
                    textAlign: 'right',
                  }}
                >
                  <span />
                  <span style={{ gridColumn: 'span 3', textAlign: 'left' }}>
                    <Etch>TOTAL · {rows.length} SUBSCRIPTIONS</Etch>
                  </span>
                  <span>
                    <Numeric value={fmtTotal(totalMonthly)} size={14} />
                  </span>
                  <span>
                    <Numeric value={fmtTotal(totalAnnual)} size={14} color="var(--accent-bright)" />
                  </span>
                </div>
              </div>
            </div>
          </CardFrame>

          <div
            className="billing-2col-trend"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}
          >
            <CardFrame title="Cost Trend · 12M" code="T · 04" action={<Etch>COMMITTED</Etch>}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <ColumnChart
                  data={costTrend.map((p) => p.total)}
                  labels={costTrend.map((p) => p.label)}
                  current={costTrend.length - 1}
                  height={170}
                  formatY={(v) => fmtMoney(trendPeak < 20 ? Math.round(v * 10) / 10 : Math.round(v), statCode)}
                  formatValue={(v) => `${fmtTotal(v)}/mo`}
                />
                <ReadoutGrid
                  columns={3}
                  items={[
                    { label: '12M AVG', value: fmtTotal(trendAvg) },
                    { label: 'PEAK', value: fmtTotal(trendPeak) },
                    { label: 'CURRENT', value: fmtTotal(totalMonthly), color: 'var(--accent-bright)' },
                  ]}
                />
                <Etch size={8.5} color="var(--fg-3)">
                  ※ 由当前订阅状态倒推，反映承诺成本，非真实账单
                </Etch>
              </div>
            </CardFrame>

            <CardFrame
              title="By Continent · Spend"
              code="T · 05"
              inset
              action={<Etch>{continentRows.length} REGIONS</Etch>}
            >
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
                {continentRows.map((cr, i) => {
                  const pct = totalMonthly > 0 ? (cr.cost / totalMonthly) * 100 : 0
                  return (
                    <GaugeRow
                      key={cr.en}
                      label={`${cr.zh} · ${cr.en}`}
                      detail={`${cr.count} 台 · ${pct.toFixed(1)}%`}
                      value={fmtTotal(cr.cost)}
                      pct={pct}
                      blocks={60}
                      color={PALETTE[i % PALETTE.length]}
                      note={Array.from(cr.countries)
                        .sort((a, b) => b[1] - a[1])
                        .map(([iso, cost]) => `${iso} ${fmtTotal(cost)}`)
                        .join(' · ')}
                    />
                  )
                })}
                <div style={{ marginTop: 'auto', borderTop: '1px solid var(--edge-engrave)' }}>
                  <ReadingRow label="MONTHLY TOTAL" value={fmtTotal(totalMonthly)} strong />
                </div>
              </div>
            </CardFrame>
          </div>
        </main>

        <Footer config={config} />
      </div>
    </div>
  )
}

function daysText(days?: number): string {
  if (days == null) return '—'
  return days < 0 ? `逾期 ${-days}d` : `${days}d`
}

const RULER_WEEKS = 52

/** Weeks until expiry, one block a week. */
function weekCells(days: number | undefined): (string | null)[] {
  const lit = days == null ? 0 : Math.min(RULER_WEEKS, Math.max(1, Math.ceil(days / 7)))
  return Array.from({ length: RULER_WEEKS }, (_, i) => (i < lit ? tierColor(days) : null))
}

/**
 * Renewal Timeline — one row per subscription under a ruler of twelve months,
 * grouped by urgency. Long quiet groups start folded.
 */
function RenewalTimeline({
  byExpiry,
  fmtRow,
}: {
  byExpiry: BillingRow[]
  fmtRow: (row: BillingRow) => string
}) {
  const isMobile = useIsMobile()
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  // The ruler and the rows share these columns, so the marks sit over the bars.
  const columns = isMobile
    ? 'minmax(0, 1fr) minmax(0, 1.1fr) 52px'
    : 'minmax(0, 1fr) 44px minmax(0, 2fr) 60px 84px'
  const cell = {
    display: 'grid',
    gridTemplateColumns: columns,
    alignItems: 'center',
    gap: 12,
    padding: '0 14px',
  } as const

  return (
    <>
      <div style={{ ...cell, minHeight: 28, borderBottom: '1px solid var(--edge-engrave)' }}>
        <Etch>HOST</Etch>
        {!isMobile && <span />}
        <span style={{ display: 'flex', justifyContent: 'space-between' }}>
          {['0', '3m', '6m', '9m', '12m'].map((m) => (
            <Etch key={m} size={8.5} color="var(--fg-3)" style={{ textTransform: 'none' }}>
              {m}
            </Etch>
          ))}
        </span>
        <Etch style={{ textAlign: 'right' }}>LEFT</Etch>
        {!isMobile && <Etch style={{ textAlign: 'right' }}>PER MONTH</Etch>}
      </div>
      {TIERS.map((tier) => {
        const list = byExpiry.filter((r) => tier.has(r.parsed.daysLeft))
        if (list.length === 0) return null
        const quiet = tier.key === 'safe' || tier.key === 'none'
        const closed = folded[tier.key] ?? (quiet && list.length > 8)
        return (
          <div key={tier.key} className="panel-row">
            <button
              type="button"
              aria-expanded={!closed}
              onClick={() => setFolded((f) => ({ ...f, [tier.key]: !closed }))}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                minHeight: 26,
                padding: '0 14px',
                background: 'var(--bg-1)',
                border: 'none',
                borderBottom: closed ? 'none' : '1px solid var(--edge-engrave)',
                cursor: 'pointer',
                color: tier.color,
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  transform: closed ? 'rotate(-90deg)' : 'none',
                  transition: 'transform 120ms',
                }}
              >
                {Icon.chevron}
              </span>
              <Etch color={tier.color}>{tier.label}</Etch>
              <Etch color="var(--fg-3)">· {list.length}</Etch>
            </button>
            {!closed &&
              list.map((row) => (
                <a
                  key={row.node.uuid}
                  href={hashFor({ name: 'nodes', uuid: row.node.uuid })}
                  className="panel-row clickable mono tnum"
                  style={{
                    ...cell,
                    minHeight: 30,
                    fontSize: contentFs(11.5),
                    textAlign: 'right',
                    textDecoration: 'none',
                    color: 'var(--fg-1)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <StatusDot status={nodeStatus(row.record)} size={5} />
                    <span
                      title={row.node.name}
                      style={{ fontFamily: 'var(--font-sans)', fontWeight: 500, color: 'var(--fg-0)', ...clip }}
                    >
                      {row.node.name || row.node.uuid.slice(0, 8)}
                    </span>
                  </span>
                  {!isMobile && (
                    <span style={{ textAlign: 'left' }}>
                      <SerialPlate>{row.node.region || '—'}</SerialPlate>
                    </span>
                  )}
                  <BlockMeter cells={weekCells(row.parsed.daysLeft)} gap={1} />
                  <span style={{ color: tier.color, fontWeight: 500 }}>{daysText(row.parsed.daysLeft)}</span>
                  {!isMobile && <span>{fmtRow(row)}</span>}
                </a>
              ))}
          </div>
        )
      })}
    </>
  )
}
