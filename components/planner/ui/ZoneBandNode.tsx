import type { Node, NodeProps } from '@xyflow/react';

export type ZoneBandNodeType = Node<
  {
    label?: string;
    zoneId?: string;
    zoneIndex?: number;
    isLast?: boolean;
    presentationOnly?: boolean;
  },
  'zoneBand'
>;

/**
 * Presentation-only functional zone band rendered behind nodes in single-line
 * (`Einlinien`) view. Never participates in selection, dragging, or routing.
 */
export function ZoneBandNode({ data }: NodeProps<ZoneBandNodeType>) {
  const isLast = data.isLast === true;
  return (
    <div
      data-testid={data.zoneId ? `zone-band-${data.zoneId}` : 'zone-band'}
      className={`pointer-events-none flex h-full w-full flex-col bg-surface-panel/30 ${
        isLast ? '' : 'border-r border-rule/60'
      }`}
    >
      <div className="border-b border-rule/70 bg-surface-panel/80 px-3 py-1.5 text-xs font-medium tracking-wide text-ink-soft">
        {data.label ?? ''}
      </div>
    </div>
  );
}
