/**
 * HomeNodeSection — the node list on the v2 Overview.
 *
 *   Nodes [N·18]   GROUP [ALL|…]  [ALL 18|ONLINE 17|DEGR 3|OFF 1]  [GRID|COMPACT|TABLE]
 *   ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐
 *   │ node   │ │ node   │ │ node   │ │ node   │
 *   └────────┘ └────────┘ └────────┘ └────────┘
 *
 * Shows every node in the order the admin set, like the v1 home. Paging,
 * export and the finer filters stay on the Nodes page. Clicking a node calls
 * `onNodeClick` (the page opens its drawer).
 */

import { useMemo, useState, type ReactNode } from 'react'
import type { KomariNode, KomariRecord } from '@/types/komari'
import type { LoadSeries } from '@/utils/load'
import { nodeStatus } from '@/hooks/v2'
import { useGlobalHistory } from '@/hooks/useGlobalHistory'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { useSearchQuery, nodeMatchesQuery } from '@/hooks/useSearchQuery'
import { Etch } from '@/components/atoms/Etch'
import { SerialPlate } from '@/components/atoms/SerialPlate'
import { Segmented } from '@/components/atoms/Segmented'
import { contentFs } from '@/utils/fontScale'
import { NodeCard } from './NodeCard'
import { NodeRowTable } from './NodeRowTable'
import { ViewModeSwitcher, useNodeViewMode } from './ViewModeSwitcher'

type StatusFilter = 'all' | 'on' | 'warn' | 'off'

interface Props {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  /** Per-node 24h series the page already holds; feeds the compact sparklines. */
  series24h: Record<string, LoadSeries>
  /** WebSocket is up — tells "still connecting" from "nothing configured". */
  isLive: boolean
  onNodeClick: (uuid: string) => void
}

const UNGROUPED = '未分组'
const groupOf = (n: KomariNode) => (n.group ?? '').trim() || UNGROUPED

/** Lets a long segmented control scroll instead of widening the page. */
function Scrollable({ children }: { children: ReactNode }) {
  return <div style={{ maxWidth: '100%', overflowX: 'auto', display: 'flex' }}>{children}</div>
}

export function HomeNodeSection({ nodes, records, series24h, isLive, onNodeClick }: Props) {
  const [viewMode, setViewMode] = useNodeViewMode('ran.v2.homeViewMode', 'grid')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [pickedGroup, setGroup] = useState('ALL')
  const [searchQuery] = useSearchQuery()
  const isMobile = useIsMobile()

  const groups = useMemo(() => {
    const names = [...new Set(nodes.map(groupOf))]
    return names.sort((a, b) =>
      a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : a.localeCompare(b),
    )
  }, [nodes])
  // The picked group can vanish when the admin renames it.
  const group = groups.includes(pickedGroup) ? pickedGroup : 'ALL'

  // Status counts follow the group and the search, so each label says how many
  // cards that button will show.
  const inScope = useMemo(
    () =>
      nodes.filter(
        (n) => (group === 'ALL' || groupOf(n) === group) && nodeMatchesQuery(n, searchQuery),
      ),
    [nodes, group, searchQuery],
  )
  const byStatus = useMemo(() => {
    const out: Record<StatusFilter, KomariNode[]> = { all: inScope, on: [], warn: [], off: [] }
    for (const n of inScope) {
      const s = nodeStatus(records[n.uuid])
      if (s === 'bad') out.off.push(n)
      else out.on.push(n)
      if (s === 'warn') out.warn.push(n)
    }
    return out
  }, [inScope, records])
  const visible = byStatus[status]
  const anyQuota = visible.some((n) => (n.traffic_limit ?? 0) > 0)

  // Only the full card draws the 1h strips, so the other views skip the query.
  const uuids = useMemo(() => nodes.map((n) => n.uuid), [nodes])
  const history1h = useGlobalHistory(uuids, 1, 60_000, viewMode === 'grid', true, false, true)

  // Stable array per refresh: NodeCard is memoised and re-renders on a new ref.
  const netSparks = useMemo(() => {
    const out: Record<string, number[]> = {}
    for (const [uuid, s] of Object.entries(series24h)) {
      out[uuid] = s.netIn.map((v, i) => v + (s.netOut[i] ?? 0))
    }
    return out
  }, [series24h])

  // Phones put the switcher on the title row, which saves a line above the cards.
  const viewSwitcher = <ViewModeSwitcher value={viewMode} onChange={setViewMode} />

  return (
    <section id="home-nodes" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px 12px',
          marginTop: 4,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2
            style={{
              margin: 0,
              fontSize: contentFs(16),
              fontWeight: 600,
              letterSpacing: '-0.01em',
              color: 'var(--fg-0)',
            }}
          >
            Nodes
          </h2>
          <SerialPlate>N · {nodes.length}</SerialPlate>
        </div>
        {isMobile && viewSwitcher}
        <div
          style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, minWidth: 0 }}
        >
          {groups.length > 1 && (
            <Scrollable>
              <Segmented
                size="sm"
                value={group}
                onChange={setGroup}
                options={[
                  { value: 'ALL', label: 'ALL GROUPS' },
                  ...groups.map((g) => ({ value: g, label: g })),
                ]}
              />
            </Scrollable>
          )}
          <Scrollable>
            <Segmented
              size="sm"
              value={status}
              onChange={(v) => setStatus(v as StatusFilter)}
              options={[
                { value: 'all', label: `ALL ${byStatus.all.length}` },
                { value: 'on', label: `ONLINE ${byStatus.on.length}` },
                { value: 'warn', label: `DEGR ${byStatus.warn.length}` },
                { value: 'off', label: `OFF ${byStatus.off.length}` },
              ]}
            />
          </Scrollable>
          {!isMobile && viewSwitcher}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="precision-card" style={{ padding: 40, textAlign: 'center' }}>
          <Etch>
            {nodes.length > 0
              ? 'NO NODES MATCH'
              : isLive
                ? 'NO NODES CONFIGURED'
                : 'CONNECTING …'}
          </Etch>
        </div>
      ) : viewMode === 'table' ? (
        <NodeRowTable nodes={visible} records={records} onNodeClick={onNodeClick} />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${
              viewMode === 'compact' ? 270 : 320
            }px), 1fr))`,
            gap: 12,
          }}
        >
          {visible.map((n) => (
            <NodeCard
              key={n.uuid}
              style={viewMode === 'compact' ? 'compact' : 'classic'}
              node={n}
              record={records[n.uuid]}
              netSpark={netSparks[n.uuid]}
              netInSpark={history1h.byNode[n.uuid]?.netIn}
              netOutSpark={history1h.byNode[n.uuid]?.netOut}
              pingSpark={history1h.pingByNode[n.uuid]}
              pingLoss={history1h.pingLossByNode[n.uuid]}
              pingStats={history1h.pingStatsByNode[n.uuid]}
              onClick={onNodeClick}
              quotaSlot={anyQuota}
            />
          ))}
        </div>
      )}
    </section>
  )
}
