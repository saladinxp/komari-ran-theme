import { memo } from 'react'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { ReadoutGrid } from '@/components/atoms/ReadoutGrid'
import { CardFrame } from '@/components/panels/CardFrame'
import type { PingQualityStat } from '@/api/rpc2'
import { contentFs } from '@/utils/fontScale'

/**
 * NetworkQualityPanel — latency distribution, not just its mean.
 *
 * A mean hides the failure mode that actually hurts: a route averaging 46ms
 * with a 312ms p99 stutters badly, while a steady 50ms does not. Komari 1.2.6
 * computes p50/p99/stddev server-side, so the shape of the distribution is
 * finally free to show.
 *
 * `p99_p50_ratio` from the API is a RELATIVE EXCESS — (p99-p50)/p50 — not a
 * multiple. 0.004 means p99 sits 0.4% above p50 (rock steady); 1.0 means it is
 * double. Rendered as a percentage so the number cannot be misread as "×".
 */

/** Jitter bands, in relative excess of p99 over p50. */
function jitterColor(ratio: number): string {
  if (ratio >= 1) return 'var(--signal-bad)' // p99 at least 2× p50
  if (ratio >= 0.3) return 'var(--signal-warn)'
  return 'var(--signal-good)'
}

function fmtMs(v?: number): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v < 10 ? v.toFixed(1) : v.toFixed(0)
}

const BLOCKS = 20

const clip = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const

/** Lit blocks: full scale at 1.0 (p99 double p50), and never fewer than one. */
function jitterCells(ratio: number): (string | null)[] {
  const lit = Math.max(1, Math.round(Math.min(1, ratio) * BLOCKS))
  return Array.from({ length: BLOCKS }, (_, i) => (i < lit ? jitterColor(ratio) : null))
}

/** A dead link: every other block in red, so it can't pass for a steady one. */
const DEAD_CELLS = Array.from({ length: BLOCKS }, (_, i) =>
  i % 2 === 0 ? 'color-mix(in oklab, var(--signal-bad) 45%, transparent)' : null,
)

function NetworkQualityPanel_({
  stats,
  code = 'NET · 09',
  windowLabel,
}: {
  stats: PingQualityStat[]
  code?: string
  windowLabel?: string
}) {
  // Aggregate headline across targets that returned valid samples.
  const valid = stats.filter((s) => s.p50 != null && s.p99 != null)
  const worst = valid.reduce<PingQualityStat | undefined>(
    (acc, s) => (acc == null || (s.p99_p50_ratio ?? 0) > (acc.p99_p50_ratio ?? 0) ? s : acc),
    undefined,
  )
  const p50 = valid.length > 0 ? Math.min(...valid.map((s) => s.p50 as number)) : undefined
  const p99 = valid.length > 0 ? Math.max(...valid.map((s) => s.p99 as number)) : undefined
  const worstRatio = worst?.p99_p50_ratio ?? 0
  const steadiest = valid.reduce<PingQualityStat | undefined>(
    (acc, s) => (acc == null || (s.p99_p50_ratio ?? 0) < (acc.p99_p50_ratio ?? 0) ? s : acc),
    undefined,
  )
  const loss = stats.length > 0 ? stats.reduce((n, s) => n + (s.loss ?? 0), 0) / stats.length : 0

  return (
    <CardFrame
      title="Network Quality"
      code={code}
      inset
      action={windowLabel ? <Etch>{windowLabel}</Etch> : undefined}
    >
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
        <div style={{ padding: 14 }}>
          <ReadoutGrid
            columns={3}
            items={[
              { label: 'P50', value: `${fmtMs(p50)} ms` },
              {
                label: 'P99',
                value: `${fmtMs(p99)} ms`,
                color: p99 != null && p50 != null && p99 > p50 * 2 ? 'var(--signal-warn)' : undefined,
              },
              {
                label: 'JITTER · 抖动',
                value: worst ? `${(worstRatio * 100).toFixed(0)}%` : '—',
                color: worst ? jitterColor(worstRatio) : undefined,
              },
            ]}
          />
        </div>
        <div
          style={{
            padding: '0 14px 6px',
            borderBottom: '1px solid var(--edge-engrave)',
          }}
        >
          <Etch size={8.5}>按线路 · P99 超出 P50</Etch>
        </div>
        {stats.map((s) => {
          const id = String(s.task_id ?? s.tags?.task_id ?? '')
          const dead = s.p50 == null || (s.loss ?? 0) >= 100
          const ratio = s.p99_p50_ratio ?? 0
          return (
            <div
              key={id}
              className="panel-row"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr) 40px',
                alignItems: 'center',
                gap: 12,
                // Few targets: the rows take up the slack instead of leaving it below.
                flex: '1 1 auto',
                maxHeight: 84,
                padding: '7px 14px',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span title={s.name} style={{ fontSize: contentFs(11.5), color: 'var(--fg-1)', ...clip }}>
                  {s.name ?? `Task ${id}`}
                </span>
                <span className="mono tnum" style={{ fontSize: contentFs(9.5), color: 'var(--fg-3)', ...clip }}>
                  {dead ? '无有效样本' : `${fmtMs(s.p50)}→${fmtMs(s.p99)}ms${s.loss ? ` · 丢${s.loss.toFixed(0)}%` : ''}`}
                </span>
              </div>
              <BlockMeter cells={dead ? DEAD_CELLS : jitterCells(ratio)} />
              <span
                className="mono tnum"
                style={{
                  fontSize: contentFs(11),
                  fontWeight: 500,
                  textAlign: 'right',
                  color: dead ? 'var(--signal-bad)' : jitterColor(ratio),
                }}
              >
                {dead ? '断' : `${(ratio * 100).toFixed(0)}%`}
              </span>
            </div>
          )
        })}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            marginTop: 'auto',
            padding: '8px 14px',
            borderTop: '1px solid var(--edge-engrave)',
          }}
        >
          {valid.length > 1 && worstRatio - (steadiest?.p99_p50_ratio ?? 0) < 0.01 ? (
            <Etch style={clip}>各线路稳定度持平</Etch>
          ) : (
            <>
              <Etch style={clip}>最稳 {steadiest?.name ?? '—'}</Etch>
              <Etch style={clip}>最抖 {worst?.name ?? '—'}</Etch>
            </>
          )}
          <Etch style={{ whiteSpace: 'nowrap' }} color={loss > 2 ? 'var(--signal-warn)' : undefined}>
            平均丢包 {loss.toFixed(1)}%
          </Etch>
        </div>
      </div>
    </CardFrame>
  )
}

export const NetworkQualityPanel = memo(NetworkQualityPanel_)
