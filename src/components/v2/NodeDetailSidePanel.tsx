/**
 * NodeDetailSidePanel — inline right-side detail panel for the Nodes page.
 *
 * Differs from NodeDetailDrawer:
 *   - Drawer: full-screen overlay, used on mobile or for explicit "open"
 *   - SidePanel: sits inline next to the node grid, always visible on
 *                desktop, showing the currently-selected node's details
 *
 * If no node is selected, shows a quiet placeholder asking the user to
 * select a node.
 *
 * The readings come from NodeVitals, shared with NodeDetailDrawer.
 *
 * Width is fixed at ~300px so the panel stays predictable on the page —
 * callers shrink the main grid to make room.
 */

import type { KomariNode, KomariRecord } from '@/types/komari'
import { contentFs } from '@/utils/fontScale'
import { hashFor, navigate } from '@/router/route'
import { NodeHeading, NodeVitals } from './NodeVitals'

interface Props {
  node: KomariNode | null
  record?: KomariRecord
  /** Width of the panel in px (default 300) */
  width?: number
}

export function NodeDetailSidePanel({ node, record, width = 300 }: Props) {
  if (!node) {
    return (
      <aside
        className="precision-card"
        style={{
          width,
          flexShrink: 0,
          padding: '40px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'flex-start',
          position: 'sticky',
          top: 12,
        }}
      >
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: contentFs(11),
            color: 'var(--fg-3)',
            textAlign: 'center',
            letterSpacing: '0.06em',
            lineHeight: 1.6,
          }}
        >
          ▸ select a node to view details
        </div>
      </aside>
    )
  }

  return (
    <aside
      className="precision-card"
      style={{
        width,
        flexShrink: 0,
        padding: 0,
        alignSelf: 'flex-start',
        position: 'sticky',
        top: 12,
        maxHeight: 'calc(100vh - 24px)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header className="card-rail" style={{ padding: '10px 14px' }}>
        <NodeHeading node={node} record={record} />
      </header>

      {/* Body */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <NodeVitals node={node} record={record} />
      </div>

      {/* Footer */}
      <footer
        style={{
          padding: '10px 14px',
          borderTop: '1px solid var(--edge-engrave)',
          background: 'var(--bg-1)',
          borderRadius: '0 0 calc(var(--radius-md) - 1px) calc(var(--radius-md) - 1px)',
          display: 'flex',
          gap: 6,
        }}
      >
        <button
          type="button"
          onClick={() => navigate({ name: 'hub', uuid: node.uuid })}
          style={{
            flex: 1,
            padding: '6px 8px',
            background: 'var(--accent)',
            border: '1px solid var(--accent)',
            borderRadius: 3,
            fontFamily: 'var(--font-mono)',
            fontSize: contentFs(9.5),
            letterSpacing: '0.12em',
            color: 'var(--bg-0)',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          VIEW DETAILS →
        </button>
        <a
          href={`./index.html${hashFor({ name: 'nodes', uuid: node.uuid })}`}
          style={{
            padding: '6px 8px',
            background: 'var(--bg-1)',
            border: '1px solid var(--edge-engrave)',
            borderRadius: 3,
            fontFamily: 'var(--font-mono)',
            fontSize: contentFs(9.5),
            letterSpacing: '0.12em',
            color: 'var(--fg-1)',
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          FULL
        </a>
      </footer>
    </aside>
  )
}
