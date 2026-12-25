import { memo } from 'react'
import { BlockMeter } from '@/components/atoms/BlockMeter'
import { Etch } from '@/components/atoms/Etch'
import { contentFs } from '@/utils/fontScale'
import { formatBytes } from '@/utils/format'
import { formatTrafficPercent, trafficColor, type TrafficQuota } from '@/utils/traffic'

/**
 * TrafficBar — usage against Komari's per-node traffic threshold.
 *
 *   流量阈值  求和                 3.7 TB / 10.0 TB   37%
 *   ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯
 *
 * Shown when a threshold is configured (Komari: 0 = disabled). In a list where
 * only some nodes have one, the others keep the slot with an unlit bar.
 */
type Variant = 'grid' | 'compact'

interface Props {
  /** Undefined draws an unlit bar, so cards with and without a limit line up. */
  quota?: TrafficQuota
  variant?: Variant
}

function TrafficBar_({ quota, variant = 'grid' }: Props) {
  const compact = variant === 'compact'
  const color = quota ? trafficColor(quota.level) : undefined
  // Any use at all lights the first block.
  const value = quota && quota.used > 0 ? Math.max(quota.ratio * 100, 2.5) : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 3 : 4 }}>
      <div
        className="mono tnum"
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 6,
          fontSize: contentFs(10),
          color: 'var(--fg-2)',
          whiteSpace: 'nowrap',
        }}
      >
        {compact ? <Etch>QUOTA</Etch> : <span style={{ fontSize: contentFs(11) }}>流量阈值</span>}
        {quota && !compact && (
          <Etch color="var(--fg-3)">{quota.mode === 'sum' ? '求和' : '取最大'}</Etch>
        )}
        {quota ? (
          <>
            <span style={{ marginLeft: 'auto' }}>
              {formatBytes(quota.used)} / {formatBytes(quota.limit)}
            </span>
            <span
              style={{
                fontSize: contentFs(11),
                fontWeight: 500,
                color: quota.level === 'ok' ? 'var(--fg-0)' : color,
              }}
            >
              {formatTrafficPercent(quota.percent)}
            </span>
          </>
        ) : (
          <span style={{ marginLeft: 'auto', fontSize: contentFs(11), color: 'var(--fg-3)' }}>—</span>
        )}
      </div>
      <BlockMeter value={value} blocks={40} color={color} height={compact ? 5 : 6} />
    </div>
  )
}

export const TrafficBar = memo(TrafficBar_)
