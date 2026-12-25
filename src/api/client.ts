import type { KomariMe, KomariNode, KomariPublicConfig, KomariWSPayload } from '@/types/komari'

/**
 * Resolve API base — defaults to current origin (theme served by Komari).
 * In dev (vite), VITE_KOMARI_BASE can override to point at a real Komari host.
 */
export function apiBase(): string {
  const env = (import.meta as { env?: Record<string, string> }).env?.VITE_KOMARI_BASE
  if (env) return env.replace(/\/+$/, '')
  if (typeof window !== 'undefined') return window.location.origin
  return ''
}

export function wsUrl(path: string): string {
  const base = apiBase()
  if (base.startsWith('http')) {
    return base.replace(/^http/, 'ws') + path
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}${path}`
  }
  return path
}

/** Komari wraps responses in {status, message, data}. Unwrap if present. */
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  const body = await res.json()
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as { data: T }).data
  }
  return body as T
}

/** Installed memory / disk per node, in bytes. */
export type NodeCapacity = Map<string, { mem: number; disk: number }>

let capacity: Promise<NodeCapacity> | null = null

export function fetchNodes(): Promise<KomariNode[]> {
  const nodes = getJson<KomariNode[]>('/api/nodes').then((d) => (Array.isArray(d) ? d : []))
  capacity = nodes.then(
    (list) =>
      new Map(list.map((n) => [n.uuid, { mem: n.mem_total ?? 0, disk: n.disk_total ?? 0 }])),
    () => {
      capacity = null // let the next caller retry
      return new Map()
    },
  )
  return nodes
}

/**
 * Komari 1.4.x stopped storing memory / disk totals with the history: the
 * metric store has no `memory.total` / `disk.total`, and /api/records/load
 * reports `ram_total: 0`. /api/nodes is the only place left that carries them,
 * and without a total every usage curve is stuck at 0%.
 */
export function fetchNodeCapacity(): Promise<NodeCapacity> {
  if (!capacity) void fetchNodes().catch(() => undefined)
  return capacity ?? Promise.resolve(new Map())
}

export async function fetchPublic(): Promise<KomariPublicConfig> {
  try {
    return await getJson<KomariPublicConfig>('/api/public')
  } catch {
    return {}
  }
}

/** /api/me — current session info. Komari returns logged_in: false for
 *  anonymous visitors; admins get logged_in: true plus a username. We use
 *  this to gate visibility of hidden-flagged nodes (admins see everything,
 *  visitors see only public nodes). */
export async function fetchMe(): Promise<KomariMe> {
  try {
    return await getJson<KomariMe>('/api/me')
  } catch {
    return { logged_in: false }
  }
}

/** /api/records/ping?hours=N — global ping records across all nodes & tasks */
export interface PingTask {
  id: number
  name: string
  interval: number
  /** Loss percent (0..100) computed by backend across the queried window. */
  loss: number
  /** Average latency ms across the queried window (when available). */
  avg?: number
  /** Min/max latency ms across the queried window (when available). */
  min?: number
  max?: number
  /** Total samples in the queried window (when available). */
  total?: number
  /** Probe type: usually 'icmp' or 'tcp'. */
  type?: string
}

export interface PingRecord {
  task_id: number
  /** ISO 8601 timestamp */
  time: string
  /** Latency in ms */
  value: number
  /** Optional uuid — present when fetched without uuid filter */
  client?: string
}

export interface PingHistory {
  count: number
  tasks: PingTask[]
  records: PingRecord[]
}

export async function fetchPingHistory(hours = 1): Promise<PingHistory> {
  try {
    return await getJson<PingHistory>(`/api/records/ping?hours=${hours}`)
  } catch {
    return { count: 0, tasks: [], records: [] }
  }
}

/** Per-node ping history — pings for one specific probe over `hours`. */
export async function fetchNodePingHistory(uuid: string, hours = 1): Promise<PingHistory> {
  try {
    return await getJson<PingHistory>(
      `/api/records/ping?uuid=${encodeURIComponent(uuid)}&hours=${hours}`,
    )
  } catch {
    return { count: 0, tasks: [], records: [] }
  }
}

/** /api/records/load?uuid=…&hours=N — flat per-node load history.
 * Each record carries cpu / ram / disk as percent (0..100), bytes for net totals. */
export interface LoadRecord {
  /** ISO 8601 */
  time: string
  cpu?: number
  ram?: number
  ram_total?: number
  disk?: number
  disk_total?: number
  swap?: number
  swap_total?: number
  load?: number
  net_in?: number
  net_out?: number
  net_total_up?: number
  net_total_down?: number
  process?: number
  connections?: number
  connections_udp?: number
}

export interface LoadHistory {
  count: number
  records: LoadRecord[]
}

export async function fetchNodeLoadHistory(uuid: string, hours = 1): Promise<LoadHistory> {
  try {
    const history = await getJson<LoadHistory>(
      `/api/records/load?uuid=${encodeURIComponent(uuid)}&hours=${hours}`,
    )
    if (!history.records?.some((r) => !r.ram_total || !r.disk_total)) return history
    const cap = (await fetchNodeCapacity()).get(uuid)
    if (!cap) return history
    return {
      ...history,
      records: history.records.map((r) => ({
        ...r,
        ram_total: r.ram_total || cap.mem,
        disk_total: r.disk_total || cap.disk,
      })),
    }
  } catch {
    return { count: 0, records: [] }
  }
}

export interface LiveSocket {
  close: () => void
}

/**
 * WebSocket /api/clients — sends "get" on open + every second to poll for updates.
 * Komari's WS is request-response style, not streaming, so we have to poll.
 * Reconnects with exponential backoff up to 15s.
 */
export function openLiveSocket(opts: {
  onMessage: (payload: KomariWSPayload) => void
  onStatus?: (s: 'connecting' | 'open' | 'closed' | 'error') => void
}): LiveSocket {
  let ws: WebSocket | null = null
  let closed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let attempt = 0

  const stopPoll = () => {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  const connect = () => {
    if (closed) return
    opts.onStatus?.('connecting')
    try {
      ws = new WebSocket(wsUrl('/api/clients'))
    } catch (err) {
      console.warn('[ran] ws construct failed', err)
      schedule()
      return
    }
    ws.onopen = () => {
      attempt = 0
      opts.onStatus?.('open')
      try {
        ws?.send('get')
      } catch {
        /* ignore */
      }
      // Poll every 1s — Komari WS doesn't push, it replies on demand.
      stopPoll()
      pollTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('get')
          } catch {
            /* ignore */
          }
        }
      }, 1000)
    }
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { status?: string; data?: KomariWSPayload }
        if (msg?.data) opts.onMessage(msg.data)
      } catch (err) {
        console.warn('[ran] ws parse failed', err)
      }
    }
    ws.onerror = () => opts.onStatus?.('error')
    ws.onclose = () => {
      stopPoll()
      opts.onStatus?.('closed')
      schedule()
    }
  }

  const schedule = () => {
    if (closed) return
    attempt++
    const delay = Math.min(1000 * 2 ** Math.min(attempt, 4), 15000)
    timer = setTimeout(connect, delay)
  }

  connect()

  return {
    close: () => {
      closed = true
      stopPoll()
      if (timer) clearTimeout(timer)
      ws?.close()
    },
  }
}
