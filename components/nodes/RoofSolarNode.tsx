'use client';
import React from 'react';

import { NodeResizer } from '@xyflow/react';
import { cn } from '@/lib/utils';
import { type RoofSolarNodeData } from './types';
import { formatNumberDe } from './formatNumber';

const RoofSolarNode = function ({
  id,
  data,
  selected,
}: {
  id: string;
  data: RoofSolarNodeData;
  selected: boolean;
}) {
  const width = data.width || 100;
  const height = data.height || 60;
  const watts = data.watts || 100;
  const vmp =
    typeof data.vmp === 'number' && Number.isFinite(data.vmp) && data.vmp > 0 ? data.vmp : undefined;
  const isInvalid = data.isInvalid || false;
  const isOverlapping = data.isOverlapping || false;
  const state = isInvalid ? 'invalid' : isOverlapping ? 'overlap' : 'ok';
  const onNodeResize = data.onNodeResize;

  return (
    <>
      <NodeResizer
        minWidth={30}
        minHeight={30}
        isVisible={selected}
        lineClassName="!border-copper"
        handleClassName="!h-6 !w-6 !bg-bone !border-2 !border-copper rounded-full"
        onResize={(event, params) => {
          if (onNodeResize) {
            onNodeResize(event, { id, ...params });
          }
        }}
      />
      <div
        data-testid="roof-solar-card"
        className={cn(
          'relative flex h-full w-full items-center justify-center overflow-hidden border-2 bg-surface-inverted text-ink-on-inverted transition-colors',
          selected ? 'ring-2 ring-copper ring-offset-2 ring-offset-paper' : '',
          state === 'invalid' && 'border-warn-critical bg-warn-critical-bg text-warn-critical',
          state === 'overlap' && 'border-warn-warning ring-2 ring-warn-warning/40',
          state === 'ok' && 'border-ink'
        )}
        style={{ width: '100%', height: '100%' }}
      >
        <div
          className="custom-drag-handle roof-solar-grid pointer-events-none absolute inset-0 opacity-25"
          aria-hidden="true"
        />

        <div className="z-10 rounded-none bg-surface-inverted/90 px-2 py-1 text-center text-xs font-semibold text-ink-on-inverted">
          {data.label || 'Solarpanel'}
          <br />
          <span className="measure text-warn-on-inverted">
            {formatNumberDe(watts, 0)} W{vmp !== undefined ? ` · ${formatNumberDe(vmp)} V` : ''}
          </span>
          <br />
          <span className="caption-xs text-ink-on-inverted-muted">
            {Math.round(width)}x{Math.round(height)}cm
          </span>
        </div>

        {isInvalid && (
          <div
            className="pointer-events-none absolute inset-0 border-4 border-warn-critical"
            aria-hidden="true"
          />
        )}
        {(isInvalid || isOverlapping) && (
          <div
            className={cn(
              'caption-xs absolute top-1 left-1 z-10 rounded-[2px] border px-2 py-0.5 font-bold text-on-signal',
              isInvalid ? 'border-warn-critical bg-warn-critical' : 'border-warn-warning bg-warn-warning'
            )}
            aria-hidden="true"
          >
            !
          </div>
        )}
      </div>
    </>
  );
};
export default React.memo(RoofSolarNode);
