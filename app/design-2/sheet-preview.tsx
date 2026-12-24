'use client';

import { PLAN_EDGES, PLAN_NODES, PLAN_SUMMARY } from './planner-data';

/**
 * Planvorschau der Startseite: derselbe Ausschnitt wie im Planer, als Kontur
 * ohne Bedienelemente. Absichtlich kein Screenshot — die Vorschau folgt dem
 * Raster und bleibt bei einer Layoutrunde aktualisierbar.
 */
export function SheetPreview() {
  const { width, height } = PLAN_SUMMARY.sheet;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Referenzplan ${PLAN_SUMMARY.title} mit ${PLAN_SUMMARY.nodes} Bauteilen und ${PLAN_SUMMARY.edges} Leitungen`}
      style={{ width: '100%', height: 'auto', background: 'var(--d2-canvas)', borderRadius: 2 }}
    >
      {PLAN_EDGES.map((edge) => (
        <path
          key={edge.id}
          className={`d2-wire d2-wire--${edge.wire}`}
          d={edge.path}
          strokeDasharray={edge.assumed ? '4 3' : undefined}
        />
      ))}
      {PLAN_NODES.map((node) => (
        <g key={node.id} data-ds2="preview-node">
          <rect
            x={node.x}
            y={node.y}
            width={node.w}
            height={node.h}
            rx="3"
            fill="var(--d2-raised)"
            stroke="var(--d2-edge)"
            strokeWidth="1"
          />
          <text x={node.x + 10} y={node.y + 22} fontSize="13" fontWeight="600" fill="var(--d2-ink)">
            {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
          </text>
          <text
            x={node.x + 10}
            y={node.y + 40}
            fontSize="11"
            fill="var(--d2-ink-3)"
            fontFamily="var(--d2-mono)"
          >
            {node.code} · {node.values[0] ?? node.group}
          </text>
        </g>
      ))}
    </svg>
  );
}
