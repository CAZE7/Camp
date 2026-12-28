'use client';
import React from 'react';
import { type RoofNodeData } from './types';

const RoofBackgroundNode = function ({ data }: { data: RoofNodeData }) {
  const { width, height, safeMargins } = data;

  const pxWidth = (width || 0) * 2;
  const pxHeight = (height || 0) * 2;

  const marginFront = (safeMargins?.front || 15) * 2;
  const marginRear = (safeMargins?.rear || 5) * 2;
  const marginLeft = (safeMargins?.left || 5) * 2;
  const marginRight = (safeMargins?.right || 5) * 2;

  return (
    <div
      className="relative border-2 border-dashed border-copper bg-paper/40"
      style={{ width: pxWidth, height: pxHeight, pointerEvents: 'none' }}
    >
      {/* Front Indicator (Windshield) */}
      <div
        data-testid="roof-front-indicator"
        className="pointer-events-none absolute -top-11 left-1/2 flex -translate-x-1/2 flex-col items-center pb-1"
      >
        <div className="h-4 w-24 rounded-t-full border border-rule bg-bone opacity-75" aria-hidden="true" />
        <span className="kicker mt-1 whitespace-nowrap text-copper">Fahrtrichtung</span>
      </div>

      {/* Safe Zone Boundary */}
      <div
        className="absolute flex items-center justify-center border-2 border-dashed border-oxide"
        style={{
          top: marginFront,
          bottom: marginRear,
          left: marginLeft,
          right: marginRight,
        }}
      >
        <div className="kicker rotate-90 text-oxide select-none md:rotate-0">Safe Zone</div>
      </div>

      {/* Dot grid */}
      <div className="roof-dot-grid absolute inset-0 opacity-10" aria-hidden="true" />

      {/* Dimensions Info */}
      <div className="caption-xs absolute -bottom-10 left-1/2 -translate-x-1/2 font-semibold whitespace-nowrap text-ink">
        Nutzbare Dachfläche: {width}cm x {height}cm
      </div>
    </div>
  );
};

export default React.memo(RoofBackgroundNode);
