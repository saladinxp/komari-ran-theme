/**
 * NodeDetailDrawer — slide-in panel from the right showing a node's
 * key metrics without leaving the Nodes page.
 *
 * Behavior:
 *  - Click node card / row → drawer opens with that node's data
 *  - Click outside (overlay) or press Esc → drawer closes
 *  - "View Details" link → navigates to the full Hub page for deeper dives
 *
 * The readings come from NodeVitals, shared with the inline side panel.
 *
 * The drawer is fixed-position with a translateX animation. Width is
 * responsive — on mobile it takes 90vw, on desktop a comfortable 380px.
 */

import { useEffect, useState } from 'react'
import type { KomariNode, KomariRecord } from '@/types/komari'
import { contentFs } from '@/utils/fontScale'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { hashFor, navigate } from '@/router/route'
import { NodeHeading, NodeVitals } from './NodeVitals'

interface Props {
  node: KomariNode | null
  record?: KomariRecord
  onClose: () => void
}

export function NodeDetailDrawer({ node, record, onClose }: Props) {
  const isMobile = useIsMobile()
  const [mounted, setMounted] = useState(false)

  // Lock body scroll while open
  useEffect(() => {
    if (!node) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    setMounted(true)
    return () => {
      document.body.style.overflow = prev
      setMounted(false)
    }
  }, [node])

  // Esc to close
  useEffect(() => {
    if (!node) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [node, onClose])

  if (!node) return null

  const width = isMobile ? '90vw' : 380

  return (
    <>
      {/* Overlay */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(20,17,11,0.32)',
          backdropFilter: 'blur(2px)',
          zIndex: 100,
          opacity: mounted ? 1 : 0,
          transition: 'opacity 0.2s ease',
        }}
        aria-hidden="true"
      />
      {/* Drawer */}
      <aside
        role="dialog"
        aria-label={`Node ${node.name ?? node.uuid}`}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width,
          maxWidth: '95vw',
          background: 'var(--bg-2)',
          borderLeft: '1px solid var(--edge-engrave)',
          boxShadow: '1px 0 0 var(--edge-bright) inset, -6px 0 20px rgba(0,0,0,0.18)',
          zIndex: 101,
          display: 'flex',
          flexDirection: 'column',
          transform: mounted ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.24s ease',
        }}
      >
        <header className="card-rail" style={{ padding: '12px 16px', borderRadius: 0, flexWrap: 'nowrap' }}>
          <NodeHeading node={node} record={record} />
          <button
            type="button"
            onClick={onClose}
            aria-label="close"
            style={{
              width: 26,
              height: 26,
              padding: 0,
              background: 'var(--bg-2)',
              border: '1px solid var(--edge-engrave)',
              borderRadius: 3,
              fontSize: contentFs(13),
              color: 'var(--fg-2)',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </header>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <NodeVitals node={node} record={record} />
        </div>

        {/* Footer actions */}
        <footer
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--edge-engrave)',
            background: 'var(--bg-1)',
            display: 'flex',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={() => {
              onClose()
              navigate({ name: 'hub', uuid: node.uuid })
            }}
            style={{
              flex: 1,
              padding: '7px 10px',
              background: 'var(--accent)',
              border: '1px solid var(--accent)',
              borderRadius: 3,
              fontFamily: 'var(--font-mono)',
              fontSize: contentFs(10),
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
              padding: '7px 10px',
              background: 'var(--bg-1)',
              border: '1px solid var(--edge-engrave)',
              borderRadius: 3,
              fontFamily: 'var(--font-mono)',
              fontSize: contentFs(10),
              letterSpacing: '0.12em',
              color: 'var(--fg-1)',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            FULL PAGE
          </a>
        </footer>
      </aside>
    </>
  )
}
