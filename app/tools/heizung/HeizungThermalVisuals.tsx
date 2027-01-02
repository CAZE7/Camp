'use client';

import { formatNumberDe } from '@/components/nodes/formatNumber';
import type { HeaterModel } from '@/lib/heaterCatalog';
import { cn } from '@/lib/utils';

const SVG_WIDTH = 320;
const TRACK_PADDING_X = 6;
const TRACK_WIDTH = SVG_WIDTH - TRACK_PADDING_X * 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Datengetriebene SVG-Modulationsskala: zeigt den Modulationsbereich
 * (minPower–maxPower) des gewählten Heizgeräts sowie die berechnete
 * Auslegungslast (Q_total) und die Referenzlast bei −10 °C.
 */
export function HeaterModulationBar({
  heater,
  designLoadW,
  referenceLoadAtMinus10CW,
  isStale = false,
}: {
  heater: HeaterModel;
  designLoadW: number;
  referenceLoadAtMinus10CW: number;
  isStale?: boolean;
}) {
  const maxRaw = Math.max(heater.maxPower, designLoadW, referenceLoadAtMinus10CW, 100);
  const scaleMax = Math.ceil((maxRaw * 1.08) / 100) * 100;

  const toX = (watts: number) => TRACK_PADDING_X + clamp(watts / scaleMax, 0, 1) * TRACK_WIDTH;

  const minBandX = toX(heater.minPower);
  const maxBandX = toX(heater.maxPower);
  const bandWidth = Math.max(2, maxBandX - minBandX);

  const designX = toX(designLoadW);
  const refX = toX(referenceLoadAtMinus10CW);
  const showDistinctRef = Math.abs(referenceLoadAtMinus10CW - designLoadW) >= 25;

  const isUnderpowered = designLoadW > heater.maxPower;
  const isOverpowered = referenceLoadAtMinus10CW < heater.minPower;

  const designFormatted = `${formatNumberDe(designLoadW, 0)} W`;
  const refFormatted = `${formatNumberDe(referenceLoadAtMinus10CW, 0)} W`;
  const bandFormatted = `${formatNumberDe(heater.minPower, 0)}–${formatNumberDe(heater.maxPower, 0)} W`;

  const ariaLabel = `Modulationsbereich ${heater.name}: ${bandFormatted}. Berechnete Heizlast ${designFormatted}, Referenzlast bei minus 10 Grad Celsius ${refFormatted}.`;

  return (
    <div
      data-testid="heizung-modulation-bar"
      className={cn('space-y-2 border-t border-rule pt-3.5', isStale && 'opacity-70')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="text-xs font-semibold text-ink">Modulationsbereich: {heater.name}</span>
        <span className="caption-xs font-mono text-ink-soft tabular-nums">{bandFormatted}</span>
      </div>

      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${SVG_WIDTH} 36`}
        className="block h-9 w-full overflow-visible"
      >
        {/* Grundspur (0 W bis Skalenende) */}
        <rect
          x={TRACK_PADDING_X}
          y={12}
          width={TRACK_WIDTH}
          height={16}
          rx={2}
          className="fill-paper stroke-rule"
          strokeWidth={1}
        />

        {/* Modulationsband (minPower bis maxPower) */}
        <rect x={minBandX} y={13} width={bandWidth} height={14} className="fill-moss/20" />
        <line x1={minBandX} y1={12} x2={minBandX} y2={28} className="stroke-moss" strokeWidth={1.5} />
        <line x1={maxBandX} y1={12} x2={maxBandX} y2={28} className="stroke-moss" strokeWidth={1.5} />

        {/* Referenzlast bei −10 °C (wenn abweichend von der Auslegungslast) */}
        {showDistinctRef && (
          <g>
            <line
              x1={refX}
              y1={10}
              x2={refX}
              y2={30}
              className={isOverpowered ? 'stroke-warn' : 'stroke-ink-soft'}
              strokeWidth={1.5}
              strokeDasharray="3 2"
            />
            <circle cx={refX} cy={30} r={2.5} className={isOverpowered ? 'fill-warn' : 'fill-ink-soft'} />
          </g>
        )}

        {/* Berechnete Auslegungslast (Bedarf) */}
        <g>
          <polygon
            points={`${designX - 4},4 ${designX + 4},4 ${designX},10`}
            className={isUnderpowered ? 'fill-signal' : 'fill-oxide'}
          />
          <line
            x1={designX}
            y1={10}
            x2={designX}
            y2={30}
            className={isUnderpowered ? 'stroke-signal' : 'stroke-oxide'}
            strokeWidth={2}
          />
        </g>
      </svg>

      {/* Skalenwerte & Legende (≥ 12 px, tabular-nums) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="caption-xs inline-flex items-center gap-1.5 text-ink-soft tabular-nums">
          <span
            aria-hidden="true"
            className={cn(
              'inline-block h-2.5 w-2.5 shrink-0 rounded-none',
              isUnderpowered ? 'bg-signal' : 'bg-oxide'
            )}
          />
          <span>
            Bedarf: <strong className="font-mono font-semibold text-ink">{designFormatted}</strong>
          </span>
        </span>
        <span className="caption-xs inline-flex items-center gap-1.5 text-ink-soft tabular-nums">
          <span
            aria-hidden="true"
            className={cn(
              'inline-block h-2.5 w-2.5 shrink-0 rounded-none border',
              isOverpowered ? 'border-warn bg-warn/30' : 'border-ink-soft bg-paper'
            )}
          />
          <span>
            −10 °C Ref.: <strong className="font-mono font-semibold text-ink">{refFormatted}</strong>
          </span>
        </span>
      </div>
    </div>
  );
}

/**
 * Datengetriebener SVG-Anteilbalken für Transmissions- vs. Lüftungswärmeverlust.
 */
export function HeatLossSplitBar({
  transmissionW,
  ventilationW,
  totalW,
  isStale = false,
}: {
  transmissionW: number;
  ventilationW: number;
  totalW: number;
  isStale?: boolean;
}) {
  const lossSum = transmissionW + ventilationW;
  if (lossSum <= 0) return null;

  const transShare = clamp(transmissionW / lossSum, 0, 1);
  const transPct = Math.round(transShare * 100);
  const luftPct = 100 - transPct;

  const transBarWidth = Math.max(0, Math.round(transShare * SVG_WIDTH));
  const luftBarWidth = Math.max(0, SVG_WIDTH - transBarWidth);

  const transFormatted = `${formatNumberDe(transmissionW, 0)} W`;
  const luftFormatted = `${formatNumberDe(ventilationW, 0)} W`;
  const totalFormatted = `${formatNumberDe(totalW, 0)} W`;

  const ariaLabel = `Wärmeverlust-Aufteilung: ${transPct} Prozent Transmission (${transFormatted}) und ${luftPct} Prozent Lüftung (${luftFormatted}), gesamt ${totalFormatted}.`;

  return (
    <div
      data-testid="heizung-loss-split-bar"
      className={cn('space-y-2 border-t border-rule pt-3.5', isStale && 'opacity-70')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="text-xs font-semibold text-ink">Wärmeverlust-Aufteilung</span>
        <span className="caption-xs font-mono text-ink-soft tabular-nums">{totalFormatted} gesamt</span>
      </div>

      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${SVG_WIDTH} 12`}
        className="block h-3 w-full"
        preserveAspectRatio="none"
      >
        <rect
          x={0}
          y={0}
          width={SVG_WIDTH}
          height={12}
          rx={2}
          className="fill-paper stroke-rule"
          strokeWidth={1}
        />
        {transBarWidth > 0 && (
          <rect x={0.5} y={0.5} width={Math.max(0, transBarWidth - 0.5)} height={11} className="fill-oxide" />
        )}
        {luftBarWidth > 0 && (
          <rect
            x={transBarWidth}
            y={0.5}
            width={Math.max(0, luftBarWidth - 0.5)}
            height={11}
            className="fill-clay"
          />
        )}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="caption-xs inline-flex items-center gap-1.5 text-ink-soft tabular-nums">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 bg-oxide" />
          <span>
            {transPct} % Transmission ({transFormatted})
          </span>
        </span>
        <span className="caption-xs inline-flex items-center gap-1.5 text-ink-soft tabular-nums">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 bg-clay" />
          <span>
            {luftPct} % Lüftung ({luftFormatted})
          </span>
        </span>
      </div>
    </div>
  );
}
