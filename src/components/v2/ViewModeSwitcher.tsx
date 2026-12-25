/**
 * ViewModeSwitcher — 3-way view toggle for the Nodes page.
 *
 *   [GRID | COMPACT | TABLE]
 *
 *   GRID    — the existing rich card layout (classic), one card per node
 *   TABLE   — true tabular row layout (NodeRowTable)
 *   COMPACT — dense small cards (NodeCardCompactV2)
 *
 * Preference is persisted to localStorage under `ran.v2.nodeViewMode`.
 *
 * Replaces the previous CardStyleSwitcher (which only had Classic/Compact).
 */

import { useCallback, useEffect, useState } from 'react'
import { Segmented } from '@/components/atoms/Segmented'

export type NodeViewMode = 'grid' | 'table' | 'compact'

const STORAGE_KEY = 'ran.v2.nodeViewMode'
const DEFAULT_VIEW: NodeViewMode = 'grid'

function loadView(key: string, fallback: NodeViewMode): NodeViewMode {
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'grid' || raw === 'table' || raw === 'compact') return raw
    if (key !== STORAGE_KEY) return fallback
    // Migration: legacy 'classic' → 'grid'
    const legacy = localStorage.getItem('ran.v2.nodeCardStyle')
    if (legacy === 'classic') return 'grid'
    if (legacy === 'compact') return 'compact'
  } catch {
    /* ignore */
  }
  return fallback
}

function saveView(key: string, v: NodeViewMode): void {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* ignore */
  }
}

/** The Nodes page uses the defaults; the home keeps its own choice under its own key. */
export function useNodeViewMode(
  key: string = STORAGE_KEY,
  fallback: NodeViewMode = DEFAULT_VIEW,
): [NodeViewMode, (v: NodeViewMode) => void] {
  const [view, setView] = useState<NodeViewMode>(() => loadView(key, fallback))

  // Cross-tab sync
  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key !== key) return
      const v = e.newValue
      if (v === 'grid' || v === 'table' || v === 'compact') setView(v)
    }
    window.addEventListener('storage', handler)
    return () => window.removeEventListener('storage', handler)
  }, [key])

  const set = useCallback((v: NodeViewMode) => {
    setView(v)
    saveView(key, v)
  }, [key])

  return [view, set]
}

interface Props {
  value: NodeViewMode
  onChange: (v: NodeViewMode) => void
}

const OPTIONS: { value: NodeViewMode; label: string }[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'compact', label: 'Compact' },
  { value: 'table', label: 'Table' },
]

export function ViewModeSwitcher({ value, onChange }: Props) {
  return (
    <Segmented
      size="sm"
      options={OPTIONS}
      value={value}
      onChange={(v) => onChange(v as NodeViewMode)}
    />
  )
}
