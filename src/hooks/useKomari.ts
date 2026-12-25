import { useEffect, useMemo, useState } from 'react'
import { fetchMe, fetchNodes, fetchPingHistory, fetchPublic, openLiveSocket } from '@/api/client'
import type { PingHistory } from '@/api/client'
import { fetchFleetPing, supportsMetricStore, type NodePingSummary } from '@/api/rpc2'
import { makeOfflineRecord, normalizeNode, normalizeWsRecord, wsRecordEqual } from '@/api/normalize'
import type {
  KomariMe,
  KomariNode,
  KomariPublicConfig,
  KomariRecord,
  KomariRecordRaw,
} from '@/types/komari'

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'error' | 'idle'

interface KomariState {
  nodes: KomariNode[]
  records: Record<string, KomariRecord>
  config: KomariPublicConfig
  /** Current session — logged_in determines whether hidden nodes appear. */
  me: KomariMe
  conn: ConnStatus
  error: string | null
  /** Raw global history on Komari < 1.2.6; only `count` is filled above that. */
  ping: PingHistory
  /** Per-node latency / loss over the last hour. */
  pingByNode: Map<string, NodePingSummary>
  /** Timestamp of the most recent successful WS message (ms). */
  lastUpdate: number | null
}

const INITIAL: KomariState = {
  nodes: [],
  records: {},
  config: {},
  me: { logged_in: false },
  conn: 'idle',
  error: null,
  ping: { count: 0, tasks: [], records: [] },
  pingByNode: new Map(),
  lastUpdate: null,
}

/**
 * Per-node latency / loss from a global ping history (Komari < 1.2.6). Each
 * record carries `client = uuid`; `value <= 0` means a lost probe.
 */
function summarizePing(ping: PingHistory): Map<string, NodePingSummary> {
  const acc = new Map<string, { ms: number; valid: number; total: number }>()
  for (const r of Array.isArray(ping?.records) ? ping.records : []) {
    if (!r?.client) continue
    const a = acc.get(r.client) ?? { ms: 0, valid: 0, total: 0 }
    a.total += 1
    if (r.value > 0) {
      a.ms += r.value
      a.valid += 1
    }
    acc.set(r.client, a)
  }
  return new Map(
    [...acc].map(([uuid, a]) => [
      uuid,
      { ping: a.valid > 0 ? a.ms / a.valid : undefined, loss: (1 - a.valid / a.total) * 100 },
    ]),
  )
}

/**
 * mergePingIntoRecords — fold per-node ping latency + loss into the live
 * records map (the WS payload doesn't carry them).
 *
 * Ping data is fetched separately on a 60s interval, so this folds in
 * lazily — first paint may show '—' for ping/loss for a beat. That's fine.
 */
function mergePingIntoRecords(
  records: Record<string, KomariRecord>,
  pingByNode: Map<string, NodePingSummary>,
): Record<string, KomariRecord> {
  // Allocate a new map only when a value actually changes — and only replace
  // a node's record object when its ping/loss differs. This keeps referential
  // equality for unchanged nodes so memoized consumers skip re-rendering.
  let out: Record<string, KomariRecord> | null = null
  for (const [uuid, { ping, loss }] of pingByNode) {
    const existing = records[uuid]
    if (!existing) continue
    if (existing.ping === ping && existing.loss === loss) continue
    if (!out) out = { ...records }
    out[uuid] = { ...existing, ping, loss }
  }
  return out ?? records
}

/**
 * useKomari — wires REST node list + WS live records + periodic ping fetch.
 * - WS reconnects automatically. Nodes not in `online[]` are marked offline.
 * - Ping history refreshes every 60s; covers the last 1 hour of all targets.
 * - `records` returned from this hook has per-node ping/loss merged in
 *   from the ping history endpoint (WS itself doesn't carry these).
 */
export function useKomari(): KomariState {
  const [state, setState] = useState<KomariState>(INITIAL)

  useEffect(() => {
    let cancelled = false

    Promise.all([fetchNodes(), fetchPublic(), fetchMe()])
      .then(([rawNodes, config, me]) => {
        if (cancelled) return
        // Sort by `weight` ascending — Komari's admin drag-to-reorder writes
        // the resulting position into this field (weight 0 = top of list).
        // Nodes without a weight fall back to the end, then by name to keep
        // the order stable across renders.
        //
        // Hidden filter: nodes flagged hidden are visible only when the
        // viewer is logged in (i.e. an admin reviewing their fleet).
        // Anonymous visitors get only the public set.
        const isLoggedIn = me.logged_in === true
        const nodes = rawNodes
          .map(normalizeNode)
          .filter((n) => !n.hidden || isLoggedIn)
          .sort((a, b) => {
            const aw = a.weight ?? Number.POSITIVE_INFINITY
            const bw = b.weight ?? Number.POSITIVE_INFINITY
            if (aw !== bw) return aw - bw
            return (a.name ?? '').localeCompare(b.name ?? '')
          })
        setState((prev) => ({ ...prev, nodes, config, me }))
      })
      .catch((err) => {
        if (cancelled) return
        setState((prev) => ({ ...prev, error: String(err) }))
      })

    const refreshPing = async () => {
      let ping: PingHistory
      let pingByNode: Map<string, NodePingSummary>
      if (await supportsMetricStore()) {
        const fleet = await fetchFleetPing(1).catch(() => null)
        if (!fleet) return // keep the last good numbers, try again next minute
        ping = { count: fleet.samples, tasks: [], records: [] }
        pingByNode = fleet.byNode
      } else {
        ping = await fetchPingHistory(1)
        pingByNode = summarizePing(ping)
      }
      if (cancelled) return
      setState((prev) => ({ ...prev, ping, pingByNode }))
    }
    refreshPing()
    const pingTimer = setInterval(refreshPing, 60_000)

    const sock = openLiveSocket({
      onStatus: (conn) => {
        if (cancelled) return
        setState((prev) => ({ ...prev, conn }))
      },
      onMessage: (payload) => {
        if (cancelled) return
        setState((prev) => {
          const records: Record<string, KomariRecord> = { ...prev.records }
          const onlineSet = new Set(payload.online ?? [])

          for (const [uuid, raw] of Object.entries(payload.data ?? {})) {
            const next = normalizeWsRecord(uuid, raw as KomariRecordRaw, onlineSet.has(uuid))
            const prevRec = prev.records[uuid]
            // Preserve referential equality when nothing visible changed, so
            // memoized cards/charts can skip re-rendering this node.
            records[uuid] = prevRec && wsRecordEqual(prevRec, next) ? prevRec : next
          }
          for (const n of prev.nodes) {
            if (!onlineSet.has(n.uuid)) {
              const prevRec = prev.records[n.uuid]
              // Already-offline node: reuse the prior placeholder reference
              // (makeOfflineRecord only carries totals copied from prev).
              records[n.uuid] =
                prevRec && prevRec.online === false
                  ? prevRec
                  : makeOfflineRecord(n.uuid, prevRec)
            }
          }
          return { ...prev, records, lastUpdate: Date.now() }
        })
      },
    })

    return () => {
      cancelled = true
      clearInterval(pingTimer)
      sock.close()
    }
  }, [])

  // Fold per-node ping/loss into the records before exposing them. We do
  // this in a memo (not in the WS handler) so a fresh ping fetch updates
  // every consumer without needing to re-derive WS state.
  const recordsWithPing = useMemo(
    () => mergePingIntoRecords(state.records, state.pingByNode),
    [state.records, state.pingByNode],
  )

  return { ...state, records: recordsWithPing }
}
