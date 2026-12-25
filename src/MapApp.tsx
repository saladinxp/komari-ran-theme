/**
 * MapApp — 独立 HTML 入口(map.html → src/map-entry.tsx)
 *
 * 跟主 App.tsx 平行,共享 useKomari 数据流和所有 chrome 组件,但只渲染
 * Geo Map 一种视图。这样首屏(index.html)不背地图代码体积,
 * 同时地图自己能放开膀子做"华丽版"(d3-geo + natural-earth + 缩放等)。
 *
 * 跨页跳转:Sidebar 设置 crossPage=true,所有非 map 链接都会带上
 * `./index.html#/...` 前缀,确保浏览器跳回主 app 而不是只更新 map.html
 * 自己的 hash。
 *
 * 主题持久化:跟主 app 共用 localStorage 的 `ran.theme` key —— 用户在
 * index.html 切到 Mist,跳到 map.html 时也是 Mist。
 */

import { useEffect, useMemo, useState } from 'react'
import { Topbar } from '@/components/panels/Topbar'
import { Sidebar } from '@/components/panels/Sidebar'
import { Footer } from '@/components/panels/Footer'
import { CardFrame } from '@/components/panels/CardFrame'
import { EmptyNote } from '@/components/panels/PanelRows'
import { SpecStrip } from '@/components/panels/SpecStrip'
import { SystemStatusFooter } from '@/components/v2/SystemStatusFooter'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { Icon } from '@/components/atoms/icons'
import { WorldMapPro } from '@/components/charts/WorldMapPro'
import { VisitorFocusMap } from '@/components/charts/VisitorFocusMap'
import { useKomari } from '@/hooks/useKomari'
import { useTheme } from '@/hooks/useTheme'
import { nodeStatus } from '@/hooks/v2'
import { useIsMobile, useMobileDrawer } from '@/hooks/useMediaQuery'
import { MOCK_NODES, MOCK_RECORDS } from '@/data/mock'
import { regionToContinent } from '@/utils/continents'
import { regionToISO } from '@/utils/region'
import { LEVEL_COLOR } from '@/utils/status'
import type { KomariNode, KomariRecord } from '@/types/komari'
import { nodeToCityLabel } from '@/utils/cities'
import { applyFontScale, contentFs, parseFontScale } from '@/utils/fontScale'
import { setBpsUnitMode, parseBpsUnitMode } from '@/utils/format'

export default function MapApp() {
  const drawer = useMobileDrawer()
  const isMobile = useIsMobile()
  const { nodes, records, config, conn, lastUpdate } = useKomari()

  // embed 模式:被 iframe 嵌入时的精简渲染。
  //   ?embed=1&uuid=           — Hub 卡片用,完整 WorldMapPro,高亮 uuid 对应的节点
  //   ?embed=visitor&lat=&lon= — VisitorAlert 用,纯静态地图 + 一个高亮焦点
  //                               不调 useKomari、不画节点,零额外开销
  // 用 useState 一次性读取(URL 不会变),避免每次渲染都查 location。
  const [embedConfig] = useState(() => {
    if (typeof window === 'undefined') return null
    const sp = new URLSearchParams(window.location.search)
    const v = sp.get('embed')
    if (v === '1') return { mode: 'hub' as const, uuid: sp.get('uuid') ?? undefined }
    if (v === 'visitor') {
      const lat = parseFloat(sp.get('lat') ?? '')
      const lon = parseFloat(sp.get('lon') ?? '')
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return { mode: 'visitor' as const, lat, lon }
      }
    }
    return null
  })
  const embed = embedConfig !== null
  // The preview is as wide as its card, not as the screen: judge it by its own width.
  const tiny = typeof window !== 'undefined' && window.innerWidth < 420

  // The embedded map follows the page around it when the theme changes there.
  const [theme, setTheme] = useTheme(config?.theme_settings?.default_theme, embed)

  // 字号档位 — 跟主页面 App.tsx 同样的 theme_settings.font_scale 接入,
  // 让 map.html 与首页字号体感一致。
  useEffect(() => {
    const raw = config?.theme_settings?.font_scale
    applyFontScale(parseFontScale(raw))
  }, [config?.theme_settings?.font_scale])

  // 流量单位策略 — 同首页一致
  useEffect(() => {
    const raw = config?.theme_settings?.bps_unit
    setBpsUnitMode(parseBpsUnitMode(raw))
  }, [config?.theme_settings?.bps_unit])

  // Hide the `.html` suffix from the URL bar — same trick NanoMuse's
  // nexus.html uses. The page itself is still served from /map.html;
  // this is purely cosmetic. Skipped in file:// previews and embed mode.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.protocol === 'file:') return
    if (embed) return
    const path = window.location.pathname
    if (path.endsWith('/map.html')) {
      const cleaned = path.replace(/\/map\.html$/, '/map')
      window.history.replaceState(null, '', cleaned + window.location.search + window.location.hash)
    }
  }, [embed])

  // 跟主 app 一致:本地 file:// 预览时降级到 mock
  const isDevPreview =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' || window.location.origin === 'null')
  const useMockFallback = isDevPreview && nodes.length === 0
  const displayNodes = useMockFallback ? MOCK_NODES : nodes
  const displayRecords = useMockFallback ? MOCK_RECORDS : records

  const onlineCount = displayNodes.reduce(
    (acc, n) => acc + (displayRecords[n.uuid]?.online ? 1 : 0),
    0,
  )
  const regionCount = useMemo(
    () => new Set(displayNodes.map((n) => n.region).filter(Boolean)).size,
    [displayNodes],
  )
  const cityCount = useMemo(() => {
    const s = new Set<string>()
    for (const n of displayNodes) {
      const c = nodeToCityLabel(n)
      if (c) s.add(c)
    }
    return s.size
  }, [displayNodes])
  const continentCount = useMemo(
    () => new Set(displayNodes.filter((n) => regionToISO(n.region)).map((n) => regionToContinent(n.region).en)).size,
    [displayNodes],
  )
  const offlineCount = displayNodes.length - onlineCount
  const onlinePct = displayNodes.length ? Math.round((onlineCount / displayNodes.length) * 100) : 0

  const hubTargetUuid = useMemo(() => {
    const firstOnline = displayNodes.find((n) => displayRecords[n.uuid]?.online)
    return firstOnline?.uuid ?? displayNodes[0]?.uuid
  }, [displayNodes, displayRecords])

  const siteName = (config?.theme_settings?.site_name as string | undefined) || config?.sitename || '岚 · Komari'
  const subtitle = `${displayNodes.length} NODES · ${regionCount} REGIONS · GEO TRACKING`

  // embed 模式短路:只渲染地图本体,无 sidebar/topbar/footer/底部 stats。
  //   - hub:   Hub 卡片用,完整 WorldMapPro
  //   - visitor: VisitorAlert 用,纯静态轻量地图 + 单个高亮焦点
  if (embedConfig?.mode === 'visitor') {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: 'var(--bg-1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 4,
        }}
      >
        <VisitorFocusMap lat={embedConfig.lat} lon={embedConfig.lon} />
      </div>
    )
  }

  if (embed) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: 'var(--bg-1)',
          color: 'var(--fg-1)',
          fontFamily: 'var(--font-sans)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {tiny ? (
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              color: 'var(--fg-3)',
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              padding: '24px 12px',
              textAlign: 'center',
            }}
          >
            DESKTOP RECOMMENDED · TAP TO OPEN
          </div>
        ) : (
          <WorldMapPro
            nodes={displayNodes}
            records={displayRecords}
            activeUuid={embedConfig?.mode === 'hub' ? (embedConfig.uuid ?? hubTargetUuid) : hubTargetUuid}
            preview
          />
        )}
      </div>
    )
  }

  return (
    <div
      style={{
        display: 'flex',
        minHeight: '100vh',
        background: 'var(--bg-0)',
        color: 'var(--fg-1)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <Sidebar
        active="map"
        hubTargetUuid={hubTargetUuid}
        crossPage
        mobileOpen={drawer.open}
        onMobileClose={drawer.onClose}
        status={<SystemStatusFooter conn={conn} lastUpdate={lastUpdate} />}
      />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Topbar
          title={siteName}
          subtitle={subtitle}
          theme={theme}
          onTheme={setTheme}
          online={onlineCount}
          total={displayNodes.length}
          conn={conn}
          lastUpdate={lastUpdate}
          onMobileMenu={drawer.onOpen}
          nodes={displayNodes}
          records={records}
        />

        <main
          className="app-main"
          style={{
            flex: 1,
            padding: '20px 24px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            minWidth: 0,
          }}
        >
          <SpecStrip
            items={[
              { label: 'NODES', value: displayNodes.length },
              { label: 'ONLINE', value: `${onlineCount} · ${onlinePct}%`, dot: onlineCount ? 'good' : 'bad' },
              {
                label: 'OFFLINE',
                value: offlineCount,
                color: offlineCount > 0 ? 'var(--signal-bad)' : undefined,
              },
              { label: 'REGIONS', value: regionCount },
              { label: 'CONTINENTS', value: continentCount },
              { label: 'CITIES', value: cityCount },
            ]}
          />

          <CardFrame title="Global Fleet Map" code="GEO · 01" inset action={<Etch>NATURAL EARTH</Etch>}>
            {isMobile ? (
              // Dragging the map would fight the page scroll on a touch screen,
              // and the markers are too dense to read there.
              <div
                style={{
                  padding: '28px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 12,
                  textAlign: 'center',
                }}
              >
                <span style={{ display: 'inline-flex', color: 'var(--accent-bright)' }}>{Icon.globe}</span>
                <Etch>DESKTOP RECOMMENDED</Etch>
                <span style={{ maxWidth: 280, fontSize: 12, lineHeight: 1.6, color: 'var(--fg-2)' }}>
                  地图需要拖拽和缩放，在桌面端查看更合适。各地区的节点见下方。
                </span>
                <a href="./" className="rail-btn">
                  ← Overview
                </a>
              </div>
            ) : (
              <WorldMapPro
                nodes={displayNodes}
                records={displayRecords}
                activeUuid={hubTargetUuid}
              />
            )}
          </CardFrame>

          <CardFrame title="Nodes by Region" code="GEO · 02" inset action={<Etch>ONLINE / TOTAL</Etch>}>
            <NodesByRegion nodes={displayNodes} records={displayRecords} />
          </CardFrame>
        </main>

        <Footer config={config} />
      </div>
    </div>
  )
}

/** One cell per region, one block per node: a dark spot is easy to find. */
function NodesByRegion({
  nodes,
  records,
}: {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
}) {
  const groups = useMemo(() => {
    const m = new Map<string, KomariNode[]>()
    for (const n of nodes) {
      const region = n.region || '—'
      m.set(region, [...(m.get(region) ?? []), n])
    }
    return Array.from(m, ([region, members]) => ({ region, members })).sort(
      (a, b) => b.members.length - a.members.length,
    )
  }, [nodes])

  if (groups.length === 0) return <EmptyNote>NO PROBES</EmptyNote>

  return (
    <div style={{ overflow: 'hidden', borderRadius: '0 0 var(--radius-md) var(--radius-md)' }}>
      {/* The outermost cut lines fall outside the wrapper. */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          margin: '0 -1px -1px 0',
        }}
      >
        {groups.map(({ region, members }) => {
          const online = members.filter((n) => records[n.uuid]?.online).length
          const names = members.map((n) => n.name || n.uuid.slice(0, 8))
          const shown = members.slice(0, 10)
          return (
            <div
              key={region}
              className="mono tnum"
              style={{
                display: 'grid',
                gridTemplateColumns: '20px 26px minmax(0, 1fr) auto 40px',
                alignItems: 'center',
                gap: 10,
                minHeight: 38,
                padding: '0 14px',
                borderRight: '1px solid var(--edge-engrave)',
                borderBottom: '1px solid var(--edge-engrave)',
                fontSize: contentFs(11),
              }}
            >
              <span style={{ fontSize: 15 }}>{region}</span>
              <span style={{ color: 'var(--fg-1)' }}>{regionToISO(region) ?? '—'}</span>
              <span
                title={names.join('、')}
                style={{
                  fontFamily: 'var(--font-sans)',
                  color: 'var(--fg-3)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {names.join('、')}
              </span>
              <div style={{ width: shown.length * 11 }}>
                <BlockMeter
                  cells={shown.map((n) => LEVEL_COLOR[nodeStatus(records[n.uuid])])}
                  titles={names}
                  height={8}
                />
              </div>
              <span style={{ textAlign: 'right', color: online < members.length ? 'var(--signal-bad)' : 'var(--fg-0)' }}>
                {online}
                <span style={{ color: 'var(--fg-3)' }}> / {members.length}</span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
