import type { MetricSeries } from '@/api/rpc2'
import type { LoadSeries } from '@/utils/load'
import type { NodeCapacity } from '@/api/client'

/**
 * Pivot a bulk metric-store response into the per-node bucketed shape the
 * charts already expect.
 *
 * The server has done the bucketing: every series comes back on the same
 * interval with the same point count, so this is a reshape rather than an
 * aggregation. That is the whole point — the browser previously re-bucketed
 * ~2.25MB of raw records by hand on every open.
 *
 * Values, per the metric definitions:
 *   cpu.usage      percent
 *   memory.used/total, disk.used/total   bytes  → converted to percent here,
 *                                                 since that is what the charts
 *                                                 plot (and what the legacy
 *                                                 records/load path produced)
 *   net.in.rate / net.out.rate           bytes/sec
 *   load.average                         float
 */
export function pivotFleetLoad(
  series: MetricSeries[],
  buckets: number,
  windowMs: number,
  /** Fallback totals for servers that no longer store memory.total / disk.total. */
  capacity: NodeCapacity,
): Record<string, LoadSeries> {
  const empty = (): number[] => new Array(buckets).fill(0)
  const bucketMs = windowMs / buckets
  const start = Date.now() - windowMs

  // metric -> entity -> values, resampled onto `buckets` slots.
  const byMetric = new Map<string, Map<string, number[]>>()

  for (const s of series) {
    if (!s.entity_id) continue
    let m = byMetric.get(s.metric_key)
    if (!m) {
      m = new Map()
      byMetric.set(s.metric_key, m)
    }

    // Place points by timestamp: the server only returns buckets that hold data,
    // so a node added an hour ago has a handful of points, not a full window.
    // Gaps carry the last known value; anything before the first point stays 0.
    const sum = empty()
    const n = empty()
    for (const p of s.points ?? []) {
      const i = Math.floor((new Date(p.time).getTime() - start) / bucketMs)
      if (p.value == null || !(i >= -1 && i <= buckets)) continue
      const slot = Math.min(buckets - 1, Math.max(0, i))
      sum[slot] += p.value
      n[slot] += 1
    }
    let carry = 0
    const out = sum.map((v, i) => (carry = n[i] > 0 ? v / n[i] : carry))
    m.set(s.entity_id, out)
  }

  const get = (metric: string, uuid: string): number[] | undefined =>
    byMetric.get(metric)?.get(uuid)

  // Every entity that reported anything at all.
  const uuids = new Set<string>()
  for (const m of byMetric.values()) for (const id of m.keys()) uuids.add(id)

  const result: Record<string, LoadSeries> = {}

  for (const uuid of uuids) {
    const cpu = get('cpu.usage', uuid) ?? empty()
    const memUsed = get('memory.used', uuid)
    const flat = (total?: number) => (total ? new Array<number>(buckets).fill(total) : undefined)
    const memTotal = get('memory.total', uuid) ?? flat(capacity.get(uuid)?.mem)
    const diskUsed = get('disk.used', uuid)
    const diskTotal = get('disk.total', uuid) ?? flat(capacity.get(uuid)?.disk)

    // bytes → percent, guarding division by a zero/absent total.
    const pct = (used?: number[], total?: number[]): number[] => {
      if (!used || !total) return empty()
      return used.map((u, i) => {
        const t = total[i]
        return t > 0 ? Math.min(100, (u / t) * 100) : 0
      })
    }

    result[uuid] = {
      cpu,
      ram: pct(memUsed, memTotal),
      disk: pct(diskUsed, diskTotal),
      netIn: get('net.in.rate', uuid) ?? empty(),
      netOut: get('net.out.rate', uuid) ?? empty(),
      load: get('load.average', uuid) ?? empty(),
    }
  }

  return result
}
