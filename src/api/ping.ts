/**
 * Ping history — metric store first, legacy REST as fallback.
 *
 * Shapes the new metric-store series back into the existing `PingHistory`
 * contract so every consumer upstream stays untouched. Two things come for
 * free once we are on the new store:
 *
 *   - `hours` is honoured again (the legacy endpoint returns only "today"
 *     after a 1.2.6 migration, whatever window you ask for),
 *   - `ping.loss` arrives as a real server-side series, so we no longer have
 *     to reverse-derive per-bucket loss from sample density.
 *
 * Loss is exposed separately in `lossByTask` rather than smuggled into the
 * latency records: a bucket's loss ratio is not a latency sample, and past
 * versions conflated the two out of necessity.
 */
import { fetchNodePingHistory, type PingHistory, type PingTask } from '@/api/client'
import { queryMetrics, rpc2, supportsMetricStore, type MetricSeries } from '@/api/rpc2'

/** Per-task loss ratio series, aligned to the latency buckets. */
export interface LossPoint {
  time: string
  /** Loss as a percentage (0..100); null for empty buckets. */
  loss: number | null
}

export interface PingHistoryPlus extends PingHistory {
  /** task_id -> loss series, aligned to `records`. Empty on the legacy path. */
  lossByTask: Record<number, LossPoint[]>
  /**
   * Un-aggregated samples over the live meter's short window only.
   *
   * Kept strictly apart from `records`: the two are at different grains (raw
   * 30s probes vs. server buckets of 60s or wider) and merging them produces a
   * visibly uneven bar strip — dense where the raw samples land, gappy where
   * only aggregated buckets exist. Charts read `records`; the live meter reads
   * `liveRecords`. Empty when raw data was not requested or unavailable.
   */
  liveRecords: PingHistory['records']
  /** task_id -> loss series aligned to `liveRecords`. */
  liveLossByTask: Record<number, LossPoint[]>
  /** True when the data came from the 1.2.6+ metric store. */
  fromMetricStore: boolean
}

interface PublicPingTask {
  id: number
  name: string
  type?: string
  interval?: number
}

/** Task names live outside the metric series (which only carry task_id tags). */
let taskCache: Promise<PublicPingTask[]> | null = null
function fetchPingTasks(): Promise<PublicPingTask[]> {
  if (!taskCache) {
    taskCache = rpc2<PublicPingTask[]>('public:getPublicPingTasks', {}).catch(() => [])
  }
  return taskCache
}

const EMPTY: PingHistoryPlus = {
  count: 0,
  tasks: [],
  records: [],
  lossByTask: {},
  liveRecords: [],
  liveLossByTask: {},
  fromMetricStore: false,
}

/**
 * Fetch ping history for one node over `hours`.
 *
 * `maxPoints` caps each task's series; the server downsamples to fit, so a
 * 7-day window costs no more than an hour.
 */
export async function fetchNodePing(
  uuid: string,
  hours = 1,
  maxPoints = 500,
  opts?: {
    /**
     * Fetch un-aggregated samples over an explicit window (minutes back from
     * now). The metric store's minimum bucket is 60s, so the 30-min live meter
     * — which wants one bar per 30s probe — must bypass aggregation or it can
     * only ever fill half its slots.
     */
    rawWindowMinutes?: number
    /**
     * Skip the aggregated range entirely. The node list draws only the live
     * meter; the charted series is a detail-page concern, and pulling it for
     * every card costs ~48KB and a server-side time-series aggregation each,
     * which is precisely what makes the first paint stall.
     */
    liveOnly?: boolean
  },
): Promise<PingHistoryPlus> {
  if (await supportsMetricStore()) {
    try {
      return await fetchFromMetricStore(uuid, hours, maxPoints, opts?.rawWindowMinutes, opts?.liveOnly)
    } catch {
      // fall through to legacy
    }
  }
  // Legacy REST returns raw per-probe records, so they serve both consumers —
  // that grain is exactly what the live meter wants.
  const legacy = await fetchNodePingHistory(uuid, hours)
  return {
    ...legacy,
    lossByTask: {},
    liveRecords: legacy.records,
    liveLossByTask: {},
    fromMetricStore: false,
  }
}

interface PingTaskStats {
  task_id?: string | number
  tags?: Record<string, string>
  loss?: number
  avg?: number
  min?: number
  max?: number
}

async function fetchFromMetricStore(
  uuid: string,
  hours: number,
  maxPoints: number,
  rawWindowMinutes?: number,
  liveOnly?: boolean,
): Promise<PingHistoryPlus> {
  const wantsRaw = rawWindowMinutes != null && rawWindowMinutes > 0

  const [series, liveSeries, taskDefs, stats] = await Promise.all([
    // Full requested range, server-aggregated — what the charts plot. Skipped
    // for list views, which draw no chart: each of these is a server-side
    // aggregation returning ~48KB, and fanning one out per card is precisely
    // what stalls the first paint.
    liveOnly
      ? Promise.resolve([] as MetricSeries[])
      : queryMetrics({
          metricKeys: ['ping.latency_ms', 'ping.loss'],
          entityId: uuid,
          hours,
          maxPoints,
        }),
    // The live meter needs un-aggregated 30s samples, but only over its own
    // short window. That is a *separate* query — folding it into the one above
    // (by passing `start`) would truncate the charts to 30 minutes, which is
    // exactly the regression this replaces.
    wantsRaw
      ? queryMetrics({
          metricKeys: ['ping.latency_ms', 'ping.loss'],
          entityId: uuid,
          start: new Date(Date.now() - rawWindowMinutes * 60_000).toISOString(),
          downsample: false,
          maxPoints: 500,
        }).catch(() => [] as MetricSeries[])
      : Promise.resolve([] as MetricSeries[]),
    fetchPingTasks(),
    // Server-computed avg/loss per task. The headline latency/loss readout on
    // each card reads these off the task objects, so they must be populated —
    // otherwise loss silently reports 0.
    rpc2<{ stats?: PingTaskStats[] }>('public:getPingMetricStats', { uuid, hours })
      .then((r) => r.stats ?? [])
      .catch(() => [] as PingTaskStats[]),
  ])

  const statsByTask = new Map<number, PingTaskStats>()
  for (const st of stats) {
    const id = Number(st.task_id ?? st.tags?.task_id)
    if (Number.isFinite(id)) statsByTask.set(id, st)
  }

  if (series.length === 0 && liveSeries.length === 0) {
    throw new Error('metric store returned no ping series')
  }

  const nameById = new Map(taskDefs.map((t) => [t.id, t]))
  const seenTasks = new Set<number>()

  /** Split one query's series into latency records + per-task loss. */
  const parse = (list: MetricSeries[]) => {
    const records: PingHistory['records'] = []
    const lossByTask: Record<number, LossPoint[]> = {}

    // Komari stores a timed-out probe as latency -1 and averages it in with the
    // real samples, so a bucket with loss ratio L and mean A really answered in
    // (A + L) / (1 - L). Uncorrected, lossy links read faster than they are.
    const lossAt = new Map<string, number>()
    for (const s of list) {
      if (s.metric_key !== 'ping.loss') continue
      for (const p of s.points ?? []) {
        if (p.value != null) lossAt.set(`${s.tags?.task_id}|${p.time}`, p.value)
      }
    }

    for (const s of list) {
      const taskId = Number(s.tags?.task_id)
      if (!Number.isFinite(taskId)) continue
      seenTasks.add(taskId)

      if (s.metric_key === 'ping.latency_ms') {
        for (const p of s.points ?? []) {
          // A null bucket means the server aggregated no sample into that slot
          // — "no data", NOT "the probe failed". Emitting the legacy -1
          // sentinel here would paint every empty bucket as a dropped packet.
          if (p.value == null) continue
          const l = lossAt.get(`${s.tags?.task_id}|${p.time}`) ?? 0
          const value = l > 0 && l < 1 ? (p.value + l) / (1 - l) : p.value
          records.push({ task_id: taskId, time: p.time, value })
        }
      } else if (s.metric_key === 'ping.loss') {
        // Aggregated: a 0..1 ratio per bucket. Raw: 0 or 1 per probe. Both
        // scale to percent identically — a raw failure is 100% loss for that
        // one probe.
        lossByTask[taskId] = (s.points ?? []).map((p) => ({
          time: p.time,
          loss: p.value == null ? null : p.value * 100,
        }))
      }
    }

    records.sort((a, b) => a.time.localeCompare(b.time))
    return { records, lossByTask }
  }

  const charted = parse(series)
  const live = parse(liveSeries)

  const tasks: PingTask[] = [...seenTasks].map((id) => {
    const def = nameById.get(id)
    const st = statsByTask.get(id)
    return {
      id,
      name: def?.name ?? `Task ${id}`,
      type: def?.type,
      interval: def?.interval,
      avg: st?.avg,
      loss: st?.loss,
      min: st?.min,
      max: st?.max,
    } as PingTask
  })

  return {
    count: charted.records.length,
    tasks,
    records: charted.records,
    lossByTask: charted.lossByTask,
    liveRecords: live.records,
    liveLossByTask: live.lossByTask,
    fromMetricStore: true,
  }
}

/** What a card's latency strip and its two readouts need for one node. */
export interface LivePing {
  /** Latency (ms) per probe bucket, oldest first; 0 where nothing answered. */
  values: number[]
  /** Loss percent aligned to `values`. */
  loss: number[]
  avg?: number
  lossPct: number
  taskName?: string
}

/**
 * Latency strips for the whole fleet: one stats query, then one series query
 * per distinct primary task (usually a single one). The per-node route costs
 * two requests for every card.
 *
 * The window is an hour because the store's finest bucket is 60s and Komari
 * 1.7.0 ignores `downsample: false`: half an hour can only ever give 30 bars.
 */
export async function fetchFleetLivePing(points = 60): Promise<Record<string, LivePing>> {
  const [stats, defs] = await Promise.all([
    rpc2<{ stats?: (PingTaskStats & { entity_id?: string; total?: number; valid?: number })[] }>(
      'public:getPingMetricStats',
      { hours: 1 },
    ).then((r) => r.stats ?? []),
    fetchPingTasks(),
  ])

  // A node's headline task is its lowest-id one that has samples.
  const primary = new Map<string, { task: number; stat: (typeof stats)[number] }>()
  for (const stat of stats) {
    const task = Number(stat.task_id ?? stat.tags?.task_id)
    if (!stat.entity_id || !stat.total || !Number.isFinite(task)) continue
    const cur = primary.get(stat.entity_id)
    if (!cur || task < cur.task) primary.set(stat.entity_id, { task, stat })
  }

  const byTask = new Map<number, string[]>()
  for (const [uuid, { task }] of primary) byTask.set(task, [...(byTask.get(task) ?? []), uuid])
  const series = (
    await Promise.all(
      [...byTask].map(([task, entityIds]) =>
        queryMetrics({
          metricKeys: ['ping.latency_ms', 'ping.loss'],
          entityIds,
          tags: { task_id: String(task) },
          hours: 1,
          maxPoints: points,
        }),
      ),
    )
  ).flat()

  const nameById = new Map(defs.map((t) => [t.id, t.name]))
  const lossAt = new Map<string, number>()
  for (const s of series) {
    if (s.metric_key !== 'ping.loss') continue
    for (const p of s.points ?? []) {
      if (p.value != null) lossAt.set(`${s.entity_id}|${p.time}`, p.value)
    }
  }

  const out: Record<string, LivePing> = {}
  for (const s of series) {
    if (s.metric_key !== 'ping.latency_ms' || !s.entity_id) continue
    const head = primary.get(s.entity_id)
    if (!head) continue
    const probes = (s.points ?? []).filter((p) => p.value != null).slice(-points)
    const { stat, task } = head
    out[s.entity_id] = {
      values: probes.map((p) => {
        const l = lossAt.get(`${s.entity_id}|${p.time}`) ?? 0
        // Same correction as above: timeouts are averaged in as -1.
        const ms = l > 0 && l < 1 ? (p.value! + l) / (1 - l) : p.value!
        return Math.max(0, ms)
      }),
      loss: probes.map((p) => (lossAt.get(`${s.entity_id}|${p.time}`) ?? (p.value! > 0 ? 0 : 1)) * 100),
      avg: stat.valid ? stat.avg : undefined,
      lossPct: (1 - (stat.valid ?? 0) / stat.total!) * 100,
      taskName: nameById.get(task),
    }
  }
  return out
}

export { EMPTY as EMPTY_PING_PLUS }
