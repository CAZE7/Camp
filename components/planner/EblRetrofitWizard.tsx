'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Info,
  ShieldAlert,
  Sun,
  Zap,
} from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { Button } from '@/components/ui/button';
import { requestConfirm } from '@/components/ui/ConfirmDialog';
import { RadioCardGroup, RadioCardOption } from '@/components/ui/RadioCardGroup';
import { CadWizardStepper } from './ui/CadWizardStepper';
import { InlineFeedbackBanner } from './ui/InlineFeedbackBanner';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { requestAutoFit } from '../../lib/planner/viewportIntent';
import { WIRE_COLORS } from '../edges/utils/edgeColors';
import { formatFixedDe } from '../nodes/formatNumber';
import { isStarterPlan } from './templates';
import {
  buildEblOnboardingPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
  type EblBoosterAmps,
  type EblCapacityAh,
  type EblChecklistItem,
  type EblInverterWatts,
  type EblModelId,
  type EblRetrofitConfig,
  type EblShuntMode,
  type EblSolarWp,
  type EblTrennrelaisMode,
} from './onboardingPlanBuilder';

export type EblWizardStep = 1 | 2 | 3 | 4;

const EBL_WIZARD_STEPS: readonly { step: EblWizardStep; title: string; mobileLabel: string }[] = [
  { step: 1, title: '1. EBL-Modell', mobileLabel: 'EBL-Modell' },
  { step: 2, title: '2. LiFePO4 & Booster', mobileLabel: 'LiFePO4 & Booster' },
  { step: 3, title: '3. Trennrelais & Shunt', mobileLabel: 'Trennrelais & Shunt' },
  { step: 4, title: '4. Solar & 230 V', mobileLabel: 'Solar & 230 V' },
] as const;

export interface EblRetrofitWizardProps {
  open: boolean;
  onClose: () => void;
  initialStep?: EblWizardStep;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

function notifyActionFeedback(type: 'success' | 'warning' | 'error' | 'info', message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('planner-action-feedback', { detail: { type, message } }));
}

function dismissEntryNotice(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('planner-dismiss-entry-notice'));
}

function ChecklistRow({ item, testIdPrefix = '' }: { item: EblChecklistItem; testIdPrefix?: string }) {
  const palette =
    item.status === 'ok'
      ? {
          box: 'border-moss/35 bg-moss/10 text-foreground',
          icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />,
        }
      : item.status === 'error'
        ? {
            box: 'border-destructive/40 bg-destructive/10 text-foreground',
            icon: <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />,
          }
        : item.status === 'warning'
          ? {
              box: 'border-primary/40 bg-primary/10 text-foreground',
              icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />,
            }
          : {
              box: 'border-border bg-muted/40 text-foreground',
              icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />,
            };

  return (
    <li
      data-testid={`${testIdPrefix}ebl-checklist-${item.id}`}
      data-status={item.status}
      className={`flex items-start gap-2.5 rounded-md border px-3 py-2 text-xs leading-relaxed ${palette.box}`}
    >
      {palette.icon}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-foreground">{item.title}</p>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{item.detail}</p>
      </div>
    </li>
  );
}

const PREVIEW_SVG_WIDTH = 296;
const PREVIEW_COL_LEFT = 12;
const PREVIEW_COL_RIGHT = 156;
const PREVIEW_NODE_W = 128;
const PREVIEW_NODE_H = 42;
const PREVIEW_ROW_GAP = 18;
const PREVIEW_ROW_STEP = PREVIEW_NODE_H + PREVIEW_ROW_GAP;
const PREVIEW_PAD_Y = 10;

/**
 * Kompakte, deterministische Live-Schaltplan-Vorschau im rechten Panel.
 * Zeigt exakt die gewählten Komponenten und die orthogonale Leitungsführung
 * (inkl. Warnpfad bei aktiver Trennrelais-Schleife).
 */
function LiveEblSchematicPreview({
  config,
  modelShortName,
  testId = 'ebl-live-preview',
}: {
  config: EblRetrofitConfig;
  modelShortName: string;
  testId?: string;
}) {
  const hasBooster = config.boosterAmps > 0;
  const hasLoopError = hasBooster && config.trennrelaisMode === 'active';
  const hasExternalShunt = config.shuntMode === 'external';
  const hasSolar = config.solarWp > 0;
  const hasInverter = config.inverterWatts > 0;
  const hasNvs = hasInverter && config.enableNvs && config.keepShorePower;
  const gridPatternId = `${testId}-grid`;

  // Dynamische 2-Spalten-Zeilen von oben (Quellen) nach unten (Verteilung/230 V),
  // sodass deaktivierte Optionen ohne vertikale Leerzeilen einklappen.
  let nextRowY = PREVIEW_PAD_Y;
  const starterRowY = nextRowY;
  nextRowY += PREVIEW_ROW_STEP;

  const solarRowY = hasSolar ? nextRowY : null;
  if (hasSolar) nextRowY += PREVIEW_ROW_STEP;

  const batteryRowY = nextRowY;
  nextRowY += PREVIEW_ROW_STEP;

  const eblRowY = nextRowY;
  nextRowY += PREVIEW_ROW_STEP;

  const shoreRowY = config.keepShorePower ? nextRowY : null;
  if (config.keepShorePower) nextRowY += PREVIEW_ROW_STEP;

  const inverterRowY = hasInverter ? nextRowY : null;
  if (hasInverter) nextRowY += PREVIEW_ROW_STEP;

  const svgHeight = nextRowY - PREVIEW_ROW_GAP + PREVIEW_PAD_Y;
  const leftRightEdge = PREVIEW_COL_LEFT + PREVIEW_NODE_W; // 140
  const rightRightEdge = PREVIEW_COL_RIGHT + PREVIEW_NODE_W; // 284
  const leftCenterX = PREVIEW_COL_LEFT + PREVIEW_NODE_W / 2; // 76
  const rightCenterX = PREVIEW_COL_RIGHT + PREVIEW_NODE_W / 2; // 220

  return (
    <div className="overflow-hidden rounded border border-border bg-paper" data-testid={testId}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          Live-Topologie-Vorschau
        </span>
        <span className="shrink-0 font-mono text-xs whitespace-nowrap text-muted-foreground">
          12 V DC{config.keepShorePower || hasInverter ? ' · 230 V AC' : ''}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${PREVIEW_SVG_WIDTH} ${svgHeight}`}
        className="block h-auto w-full bg-card"
        role="img"
        aria-label={`Schematische Vorschau der Umrüstung für ${modelShortName}`}
      >
        <defs>
          <pattern id={gridPatternId} width="16" height="16" patternUnits="userSpaceOnUse">
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.06"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect x="0" y="0" width={PREVIEW_SVG_WIDTH} height={svgHeight} fill={`url(#${gridPatternId})`} />

        {/* Orthogonal DC+ & DC- bus wires */}
        {/* Starter -> Booster -> LiFePO4 / Shunt */}
        {hasBooster ? (
          <>
            <path
              d={`M ${leftRightEdge} ${starterRowY + 16} H ${PREVIEW_COL_RIGHT}`}
              fill="none"
              stroke={WIRE_COLORS.dcPlus}
              strokeWidth="2.2"
            />
            <path
              d={`M ${leftRightEdge} ${starterRowY + 26} H ${PREVIEW_COL_RIGHT}`}
              fill="none"
              stroke={WIRE_COLORS.dcMinus}
              strokeWidth="1.6"
            />
            {hasSolar ? (
              <>
                <path
                  d={`M 180 ${starterRowY + PREVIEW_NODE_H} V ${starterRowY + PREVIEW_NODE_H + 7} H 145 V ${batteryRowY - 12} H ${leftCenterX} V ${batteryRowY}`}
                  fill="none"
                  stroke={WIRE_COLORS.dcPlus}
                  strokeWidth="2.2"
                />
                <path
                  d={`M ${rightRightEdge} ${starterRowY + 26} H 290 V ${batteryRowY + 21} H ${rightRightEdge}`}
                  fill="none"
                  stroke={WIRE_COLORS.dcMinus}
                  strokeWidth="1.6"
                />
              </>
            ) : (
              <>
                <path
                  d={`M 200 ${starterRowY + PREVIEW_NODE_H} V ${starterRowY + PREVIEW_NODE_H + 9} H ${leftCenterX} V ${batteryRowY}`}
                  fill="none"
                  stroke={WIRE_COLORS.dcPlus}
                  strokeWidth="2.2"
                />
                <path
                  d={`M ${rightCenterX} ${starterRowY + PREVIEW_NODE_H} V ${batteryRowY}`}
                  fill="none"
                  stroke={WIRE_COLORS.dcMinus}
                  strokeWidth="1.6"
                />
              </>
            )}
          </>
        ) : hasSolar ? (
          <>
            <path
              d={`M ${leftRightEdge} ${starterRowY + 16} H 145 V ${batteryRowY - 12} H ${leftCenterX} V ${batteryRowY}`}
              fill="none"
              stroke={WIRE_COLORS.dcPlus}
              strokeWidth="2.2"
            />
            <path
              d={`M ${leftRightEdge} ${starterRowY + 26} H 290 V ${batteryRowY + 21} H ${rightRightEdge}`}
              fill="none"
              stroke={WIRE_COLORS.dcMinus}
              strokeWidth="1.6"
            />
          </>
        ) : (
          <>
            <path
              d={`M 70 ${starterRowY + PREVIEW_NODE_H} V ${batteryRowY}`}
              fill="none"
              stroke={WIRE_COLORS.dcPlus}
              strokeWidth="2.2"
            />
            <path
              d={`M 82 ${starterRowY + PREVIEW_NODE_H} V ${starterRowY + PREVIEW_NODE_H + 9} H ${rightCenterX} V ${batteryRowY}`}
              fill="none"
              stroke={WIRE_COLORS.dcMinus}
              strokeWidth="1.6"
            />
          </>
        )}

        {/* Trennrelais loop warning path if active */}
        {hasLoopError && (
          <path
            d={`M ${PREVIEW_COL_LEFT} ${starterRowY + 21} H 6 V ${eblRowY + 16} H ${PREVIEW_COL_LEFT}`}
            fill="none"
            stroke={WIRE_COLORS.dcPlus}
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}

        {/* Solar -> MPPT -> LiFePO4 */}
        {solarRowY !== null && (
          <>
            <path
              d={`M ${leftRightEdge} ${solarRowY + 21} H ${PREVIEW_COL_RIGHT}`}
              fill="none"
              stroke={WIRE_COLORS.solar}
              strokeWidth="2"
              strokeDasharray="3 3"
            />
            <path
              d={`M 200 ${solarRowY + PREVIEW_NODE_H} V ${batteryRowY - 6} H 96 V ${batteryRowY}`}
              fill="none"
              stroke={WIRE_COLORS.dcPlus}
              strokeWidth="1.8"
            />
          </>
        )}

        {/* LiFePO4 <-> Shunt -> EBL */}
        <path
          d={`M ${leftRightEdge} ${batteryRowY + 21} H ${PREVIEW_COL_RIGHT}`}
          fill="none"
          stroke={WIRE_COLORS.dcMinus}
          strokeWidth="1.8"
        />
        <path
          d={`M 70 ${batteryRowY + PREVIEW_NODE_H} V ${eblRowY}`}
          fill="none"
          stroke={WIRE_COLORS.dcPlus}
          strokeWidth="2.2"
        />
        <path
          d={
            hasExternalShunt
              ? `M 200 ${batteryRowY + PREVIEW_NODE_H} V ${batteryRowY + PREVIEW_NODE_H + 11} H 86 V ${eblRowY}`
              : `M 86 ${batteryRowY + PREVIEW_NODE_H} V ${eblRowY}`
          }
          fill="none"
          stroke={WIRE_COLORS.dcMinus}
          strokeWidth="1.6"
        />

        {/* EBL -> 12V Loads */}
        <path
          d={`M ${leftRightEdge} ${eblRowY + 16} H ${PREVIEW_COL_RIGHT}`}
          fill="none"
          stroke={WIRE_COLORS.dcPlus}
          strokeWidth="2"
        />
        <path
          d={`M ${leftRightEdge} ${eblRowY + 26} H ${PREVIEW_COL_RIGHT}`}
          fill="none"
          stroke={WIRE_COLORS.dcMinus}
          strokeWidth="1.5"
        />

        {/* 230V Shore -> EBL */}
        {shoreRowY !== null && (
          <path
            d={`M ${leftCenterX} ${shoreRowY} V ${eblRowY + PREVIEW_NODE_H}`}
            fill="none"
            stroke={WIRE_COLORS.acL}
            strokeWidth="1.8"
            strokeDasharray="6 3"
          />
        )}

        {/* Inverter + NVS */}
        {inverterRowY !== null && (
          <>
            <path
              d={`M 124 ${batteryRowY + PREVIEW_NODE_H} V ${batteryRowY + PREVIEW_NODE_H + 6} H 148 V ${inverterRowY - 9} H ${leftCenterX} V ${inverterRowY}`}
              fill="none"
              stroke={WIRE_COLORS.dcPlus}
              strokeWidth="1.8"
            />
            <path
              d={`M ${leftRightEdge} ${inverterRowY + 21} H ${PREVIEW_COL_RIGHT}`}
              fill="none"
              stroke={WIRE_COLORS.acL}
              strokeWidth="1.8"
              strokeDasharray="6 3"
            />
            {hasNvs && shoreRowY !== null && (
              <path
                d={`M ${leftRightEdge} ${shoreRowY + 21} H ${rightCenterX} V ${inverterRowY}`}
                fill="none"
                stroke={WIRE_COLORS.acL}
                strokeWidth="1.4"
                strokeDasharray="6 3"
              />
            )}
          </>
        )}

        {/* Nodes */}
        {/* Starter Battery */}
        <g transform={`translate(${PREVIEW_COL_LEFT}, ${starterRowY})`}>
          <rect
            width={PREVIEW_NODE_W}
            height={PREVIEW_NODE_H}
            rx="4"
            className="fill-card stroke-border"
            strokeWidth="1.2"
          />
          <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
            Starter
          </text>
          <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
            12V AGM
          </text>
        </g>

        {/* Booster */}
        {hasBooster && (
          <g transform={`translate(${PREVIEW_COL_RIGHT}, ${starterRowY})`}>
            <rect
              width={PREVIEW_NODE_W}
              height={PREVIEW_NODE_H}
              rx="4"
              className="fill-card stroke-primary"
              strokeWidth="1.3"
            />
            <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
              Booster
            </text>
            <text x="64" y="34" textAnchor="middle" className="fill-primary font-mono text-xs font-semibold">
              {config.boosterAmps} A DC-DC
            </text>
          </g>
        )}

        {/* Solar + MPPT */}
        {solarRowY !== null && (
          <>
            <g transform={`translate(${PREVIEW_COL_LEFT}, ${solarRowY})`}>
              <rect
                width={PREVIEW_NODE_W}
                height={PREVIEW_NODE_H}
                rx="4"
                className="fill-primary/10 stroke-primary/70"
                strokeWidth="1.1"
              />
              <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
                Solar
              </text>
              <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
                {config.solarWp} Wp
              </text>
            </g>
            <g transform={`translate(${PREVIEW_COL_RIGHT}, ${solarRowY})`}>
              <rect
                width={PREVIEW_NODE_W}
                height={PREVIEW_NODE_H}
                rx="4"
                className="fill-card stroke-primary/70"
                strokeWidth="1.1"
              />
              <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
                MPPT
              </text>
              <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
                Solarregler
              </text>
            </g>
          </>
        )}

        {/* House LiFePO4 */}
        <g transform={`translate(${PREVIEW_COL_LEFT}, ${batteryRowY})`}>
          <rect
            width={PREVIEW_NODE_W}
            height={PREVIEW_NODE_H}
            rx="4"
            className="fill-moss/10 stroke-moss"
            strokeWidth="1.4"
          />
          <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
            LiFePO4
          </text>
          <text x="64" y="34" textAnchor="middle" className="fill-moss font-mono text-xs font-semibold">
            {config.lifepo4CapacityAh} Ah · BMS
          </text>
        </g>

        {/* SmartShunt */}
        <g transform={`translate(${PREVIEW_COL_RIGHT}, ${batteryRowY})`}>
          <rect
            width={PREVIEW_NODE_W}
            height={PREVIEW_NODE_H}
            rx="4"
            className={hasExternalShunt ? 'fill-card stroke-primary' : 'fill-muted/50 stroke-border'}
            strokeWidth="1.2"
            strokeDasharray={hasExternalShunt ? undefined : '3 2'}
          />
          <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
            {hasExternalShunt ? 'SmartShunt' : 'EBL-Shunt'}
          </text>
          <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
            {hasExternalShunt ? '500 A zentral' : 'intern (Achtung)'}
          </text>
        </g>

        {/* Electroblock (EBL) */}
        <g transform={`translate(${PREVIEW_COL_LEFT}, ${eblRowY})`}>
          <rect
            width={PREVIEW_NODE_W}
            height={PREVIEW_NODE_H}
            rx="4"
            className={
              hasLoopError ? 'fill-destructive/15 stroke-destructive' : 'fill-card stroke-foreground/60'
            }
            strokeWidth="1.5"
          />
          <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
            {modelShortName}
          </text>
          <text
            x="64"
            y="34"
            textAnchor="middle"
            className={
              hasLoopError
                ? 'fill-destructive font-mono text-xs font-semibold'
                : 'fill-muted-foreground font-mono text-xs'
            }
          >
            {hasLoopError
              ? 'TR-Schleife!'
              : config.trennrelaisMode === 'booster-loop'
                ? 'TR Bypass'
                : 'TR inaktiv'}
          </text>
        </g>

        {/* 12V Loads */}
        <g transform={`translate(${PREVIEW_COL_RIGHT}, ${eblRowY})`}>
          <rect
            width={PREVIEW_NODE_W}
            height={PREVIEW_NODE_H}
            rx="4"
            className="fill-card stroke-border"
            strokeWidth="1.2"
          />
          <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
            12V Bordnetz
          </text>
          <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
            Licht · Pumpe
          </text>
        </g>

        {/* Shore Power */}
        {shoreRowY !== null && (
          <g transform={`translate(${PREVIEW_COL_LEFT}, ${shoreRowY})`}>
            <rect
              width={PREVIEW_NODE_W}
              height={PREVIEW_NODE_H}
              rx="4"
              className="fill-card stroke-border"
              strokeWidth="1.2"
            />
            <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
              230V CEE
            </text>
            <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
              30mA FI/LS
            </text>
          </g>
        )}

        {/* Inverter + 230V Sockets */}
        {inverterRowY !== null && (
          <>
            <g transform={`translate(${PREVIEW_COL_LEFT}, ${inverterRowY})`}>
              <rect
                width={PREVIEW_NODE_W}
                height={PREVIEW_NODE_H}
                rx="4"
                className="fill-card stroke-border"
                strokeWidth="1.2"
              />
              <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
                Wechselr.
              </text>
              <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
                {config.inverterWatts} W
              </text>
            </g>
            <g transform={`translate(${PREVIEW_COL_RIGHT}, ${inverterRowY})`}>
              <rect
                width={PREVIEW_NODE_W}
                height={PREVIEW_NODE_H}
                rx="4"
                className="fill-card stroke-border"
                strokeWidth="1.2"
              />
              <text x="64" y="18" textAnchor="middle" className="fill-foreground text-xs font-semibold">
                {hasNvs ? 'NVS → 230V' : '230V Insel'}
              </text>
              <text x="64" y="34" textAnchor="middle" className="fill-muted-foreground font-mono text-xs">
                Steckdosenkreis
              </text>
            </g>
          </>
        )}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <svg className="h-1.5 w-3.5 shrink-0" viewBox="0 0 14 4" aria-hidden="true">
            <line x1="0" y1="2" x2="14" y2="2" stroke={WIRE_COLORS.dcPlus} strokeWidth="2.5" />
          </svg>
          12V Plus
        </span>
        <span className="inline-flex items-center gap-1">
          <svg className="h-1.5 w-3.5 shrink-0" viewBox="0 0 14 4" aria-hidden="true">
            <line x1="0" y1="2" x2="14" y2="2" stroke={WIRE_COLORS.dcMinus} strokeWidth="2.5" />
          </svg>
          12V Minus
        </span>
        <span className="inline-flex items-center gap-1">
          <svg className="h-1.5 w-3.5 shrink-0" viewBox="0 0 14 4" aria-hidden="true">
            <line
              x1="0"
              y1="2"
              x2="14"
              y2="2"
              stroke={WIRE_COLORS.acL}
              strokeWidth="2.5"
              strokeDasharray="4 2"
            />
          </svg>
          230V AC
        </span>
        {hasSolar && (
          <span className="inline-flex items-center gap-1">
            <svg className="h-1.5 w-3.5 shrink-0" viewBox="0 0 14 4" aria-hidden="true">
              <line
                x1="0"
                y1="2"
                x2="14"
                y2="2"
                stroke={WIRE_COLORS.solar}
                strokeWidth="2.5"
                strokeDasharray="2 2"
              />
            </svg>
            Solar
          </span>
        )}
      </div>
    </div>
  );
}

export function EblRetrofitWizard({
  open,
  onClose,
  initialStep = 1,
  returnFocusRef,
}: EblRetrofitWizardProps) {
  const [step, setStep] = useState<EblWizardStep>(initialStep);
  const [config, setConfig] = useState<EblRetrofitConfig>(DEFAULT_EBL_RETROFIT_CONFIG);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [checklistStatusMessage, setChecklistStatusMessage] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef<EblWizardStep>(initialStep);
  const resolveErrorDismissFocus = useCallback(() => stepHeadingRef.current, []);

  useEffect(() => {
    if (!open) return;
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  const builtPlan = useMemo(() => buildEblOnboardingPlan(config), [config]);
  const { summary } = builtPlan;
  const okChecklistCount = summary.checklist.filter((item) => item.status === 'ok').length;
  const warningChecklistCount = summary.checklist.filter(
    (item) => item.status === 'warning' || item.status === 'error'
  ).length;
  const applyCustomPlan = usePlannerStore((state) => state.applyCustomPlan);
  const capabilities = usePlannerStore(selectPlannerCapabilities);

  const blockingAlertMessage = useMemo(
    () =>
      summary.checklist
        .filter((item) => item.status === 'error')
        .map((item) => `${item.title}. ${item.detail}`)
        .join(' '),
    [summary.checklist]
  );

  const handleClose = useCallback(() => {
    setActionError(null);
    onClose();
  }, [onClose]);

  const goToStep = useCallback((nextStep: EblWizardStep) => {
    setActionError(null);
    setStep(nextStep);
  }, []);

  const patchConfig = useCallback(
    (patch: Partial<EblRetrofitConfig>) => {
      setActionError(null);
      const nextConfig: EblRetrofitConfig = { ...config, ...patch };
      const nextChecklist = buildEblOnboardingPlan(nextConfig).summary.checklist;
      const changedNonBlocking = nextChecklist.filter((nextItem) => {
        if (nextItem.status === 'error') return false;
        const prevItem = summary.checklist.find((item) => item.id === nextItem.id);
        return (
          !prevItem ||
          prevItem.status !== nextItem.status ||
          prevItem.title !== nextItem.title ||
          prevItem.detail !== nextItem.detail
        );
      });
      if (changedNonBlocking.length > 0) {
        setChecklistStatusMessage(
          changedNonBlocking.map((item) => `${item.title}. ${item.detail}`).join(' ')
        );
      }
      setConfig(nextConfig);
    },
    [config, summary.checklist]
  );

  const hasOwnPlan = () => {
    const state = usePlannerStore.getState();
    if (state.waterNodes.length > 0) return true;
    return (
      state.nodes.length > 0 &&
      !isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending })
    );
  };

  const handleGenerate = async () => {
    setActionError(null);
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Der erzeugte EBL-Umrüstungsplan ersetzt den aktuellen Plan. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    ) {
      return;
    }
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;

    const applied = applyCustomPlan(builtPlan.nodes, { edges: builtPlan.edges });
    if (!applied) {
      setActionError(
        'Der EBL-Plan wurde nicht erzeugt: Der aktuelle Plan enthält fest verdrahtete Leitungen. Löse die Fixierung und versuche es erneut.'
      );
      return;
    }
    dismissEntryNotice();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('planner-template-loaded', {
          detail: { source: 'ebl-wizard', eblModelId: config.eblModelId },
        })
      );
    }
    notifyActionFeedback(
      summary.hasBlockingWarning ? 'warning' : 'success',
      summary.hasBlockingWarning
        ? `EBL-Plan (${summary.eblModel.shortName}) erzeugt — bitte offene Trennrelais-Warnung im Warnzentrum beheben.`
        : `Geprüfter EBL-Umrüstungsplan (${summary.eblModel.shortName} + ${config.lifepo4CapacityAh} Ah LiFePO4) erzeugt.`
    );
    handleClose();
    requestAutoFit({ delayMs: 50 });
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={handleClose}
      title="EBL-Umrüstung planen"
      className="max-w-[920px]"
      showClose
      closeOnBackdrop
      returnFocusRef={returnFocusRef}
    >
      {/* Persistente Live-Regions für blockierende Warnungen (assertive) und Checklisten-Änderungen (polite) */}
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="ebl-blocking-alert"
        className="sr-only"
      >
        {blockingAlertMessage}
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="ebl-checklist-status"
        className="sr-only"
      >
        {checklistStatusMessage}
      </div>

      {/* 4-Schritt-Fortschrittsleiste */}
      <CadWizardStepper
        steps={EBL_WIZARD_STEPS}
        activeStep={step}
        onSelectStep={goToStep}
        ariaLabel="Schritte der EBL-Umrüstung"
        variant="stacked-mobile"
        testId="ebl-wizard-stepper"
        navClassName="shrink-0 border-b border-border bg-card px-4 py-2.5 sm:px-5 sm:py-3"
        mobileTestId="ebl-mobile-stepper"
        mobileLabelTestId="ebl-mobile-step-label"
        stepButtonTestIdPrefix="ebl-step-btn"
        mobileStepButtonTestIdPrefix="ebl-mobile-step-btn"
      />

      <InlineFeedbackBanner
        testId="ebl-action-error"
        message={actionError}
        tone="error"
        dismissLabel="Fehlermeldung schließen"
        onDismiss={() => setActionError(null)}
        resolveDismissFocus={resolveErrorDismissFocus}
        className="shrink-0 border-b border-border bg-surface-panel px-4 py-2.5 sm:px-5"
      />

      {/* 2-Spalten-Hauptbereich */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {/* Mobile/Tablet (< 1024px): Einklappbare Vorschau- & Prüf-Statusleiste oberhalb des Formulars */}
        <div className="mb-4 lg:hidden" data-testid="ebl-mobile-preview-bar">
          <button
            type="button"
            data-testid="ebl-mobile-preview-toggle"
            aria-expanded={mobilePreviewOpen}
            aria-controls="ebl-mobile-preview-panel"
            onClick={() => setMobilePreviewOpen((prev) => !prev)}
            className={`flex w-full items-center justify-between gap-2 rounded border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
              summary.hasBlockingWarning
                ? 'border-destructive/40 bg-destructive/10 text-foreground'
                : warningChecklistCount > 0
                  ? 'border-primary/40 bg-primary/10 text-foreground'
                  : 'border-moss/35 bg-moss/10 text-foreground'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              {summary.hasBlockingWarning ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              ) : warningChecklistCount > 0 ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
              )}
              <span className="truncate font-semibold">
                Vorschau &amp; Prüfung · {okChecklistCount}/{summary.checklist.length} OK
                {summary.hasBlockingWarning
                  ? ' · Warnung'
                  : warningChecklistCount > 0
                    ? ` · ${warningChecklistCount} Hinweis`
                    : ''}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 font-semibold">
              <span>{mobilePreviewOpen ? 'Ausblenden' : 'Anzeigen'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${mobilePreviewOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </span>
          </button>

          {mobilePreviewOpen && (
            <div id="ebl-mobile-preview-panel" className="mt-2.5 flex flex-col gap-3">
              <LiveEblSchematicPreview
                config={config}
                modelShortName={summary.eblModel.shortName}
                testId="ebl-mobile-live-preview"
              />
              <ul className="flex flex-col gap-2" aria-label="Prüf-Checkliste">
                {summary.checklist.map((item) => (
                  <ChecklistRow key={item.id} item={item} testIdPrefix="mobile-" />
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Linke Spalte: Konfigurationsschritt */}
          <div className="flex flex-col gap-4 lg:col-span-7">
            {step === 1 && (
              <section aria-labelledby="ebl-step-1-heading" className="flex flex-col gap-3">
                <div>
                  <h2
                    id="ebl-step-1-heading"
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-base font-semibold text-foreground focus:outline-none"
                  >
                    Welcher Elektroblock (EBL) ist verbaut?
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Wähle dein Serien-Verteilermodul. Ladeleistung, internes Trennrelais und Shunt-Topologie
                    werden automatisch vorbelegt.
                  </p>
                </div>

                <RadioCardGroup
                  value={config.eblModelId}
                  onChange={(eblModelId) => patchConfig({ eblModelId })}
                  aria-label="EBL-Modell"
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                >
                  {EBL_MODELS.map((model) => (
                    <RadioCardOption
                      key={model.id}
                      value={model.id as EblModelId}
                      data-testid={`ebl-model-${model.id}`}
                      className="flex flex-col items-start rounded border p-3 text-left"
                      selectedClassName="border-primary bg-primary/5 ring-1 ring-primary/30"
                      unselectedClassName="border-control-border bg-card hover:border-foreground"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          {model.shortName}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                          {model.chargerAmps} A
                        </span>
                      </div>
                      <span className="mt-0.5 text-xs text-muted-foreground">{model.manufacturer}</span>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                        <span className="rounded border border-border bg-paper px-1.5 py-0.5 text-muted-foreground">
                          Internes Trennrelais
                        </span>
                        <span className="rounded border border-border bg-paper px-1.5 py-0.5 text-muted-foreground">
                          {model.hasInternalShunt ? 'Interner Shunt' : 'Kein int. Shunt'}
                        </span>
                      </div>
                    </RadioCardOption>
                  ))}
                </RadioCardGroup>
              </section>
            )}

            {step === 2 && (
              <section aria-labelledby="ebl-step-2-heading" className="flex flex-col gap-4">
                <div>
                  <h2
                    id="ebl-step-2-heading"
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-base font-semibold text-foreground focus:outline-none"
                  >
                    LiFePO4-Aufbaubatterie &amp; DC-DC-Ladebooster
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Bestimme Batteriekapazität und Ladestrom während der Fahrt. Leitungsquerschnitte und
                    Hauptsicherung werden passend ausgelegt.
                  </p>
                </div>

                <div>
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <BatteryCharging className="h-4 w-4 text-primary" aria-hidden="true" />
                    LiFePO4-Kapazität (12,8 V)
                  </span>
                  <RadioCardGroup
                    value={config.lifepo4CapacityAh}
                    onChange={(lifepo4CapacityAh) => patchConfig({ lifepo4CapacityAh })}
                    aria-label="LiFePO4 Kapazität"
                    className="grid grid-cols-3 gap-2 sm:grid-cols-5"
                  >
                    {EBL_CAPACITY_OPTIONS.map((ah) => (
                      <RadioCardOption
                        key={ah}
                        value={ah as EblCapacityAh}
                        data-testid={`ebl-capacity-${ah}`}
                        className="flex min-h-12 flex-col items-center justify-center rounded border px-2 py-2 text-center"
                        selectedClassName="border-primary bg-primary/10 font-semibold text-foreground"
                        unselectedClassName="border-control-border bg-card text-muted-foreground hover:border-foreground"
                      >
                        <span className="font-mono text-sm">{ah} Ah</span>
                        <span className="text-xs">{formatFixedDe((ah * 12.8) / 1000, 1)} kWh</span>
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                </div>

                <div>
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
                    DC-DC-Ladebooster (Euro-6-Lichtmaschine)
                  </span>
                  <RadioCardGroup
                    value={config.boosterAmps}
                    onChange={(boosterAmps) => patchConfig({ boosterAmps })}
                    aria-label="Ladebooster"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {EBL_BOOSTER_OPTIONS.map((amps) => (
                      <RadioCardOption
                        key={amps}
                        value={amps as EblBoosterAmps}
                        data-testid={`ebl-booster-${amps}`}
                        className="flex min-h-12 flex-col items-center justify-center rounded border px-2 py-2 text-center"
                        selectedClassName="border-primary bg-primary/10 font-semibold text-foreground"
                        unselectedClassName="border-control-border bg-card text-muted-foreground hover:border-foreground"
                      >
                        <span className="font-mono text-sm">{amps === 0 ? 'Ohne' : `${amps} A`}</span>
                        <span className="text-xs">
                          {amps === 0
                            ? 'Nur EBL'
                            : amps === 30
                              ? 'Standard'
                              : amps === 50
                                ? 'Schnell'
                                : 'Hochstrom'}
                        </span>
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                </div>
              </section>
            )}

            {step === 3 && (
              <section aria-labelledby="ebl-step-3-heading" className="flex flex-col gap-4">
                <div>
                  <h2
                    id="ebl-step-3-heading"
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-base font-semibold text-foreground focus:outline-none"
                  >
                    Trennrelais &amp; Batteriemonitor-Shunt
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Entscheidender Sicherheitspunkt bei jeder EBL-Umrüstung: Rückspeiseschleifen ausschließen
                    und Massepfade sauber über einen zentralen Shunt führen.
                  </p>
                </div>

                {/* Trennrelais-Auswahl */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Internes Trennrelais im {summary.eblModel.shortName}
                  </span>
                  <RadioCardGroup
                    value={config.trennrelaisMode}
                    onChange={(trennrelaisMode) => patchConfig({ trennrelaisMode })}
                    aria-label="Trennrelais-Modus"
                    className="flex flex-col gap-2"
                  >
                    {(
                      [
                        {
                          value: 'disabled',
                          title: 'Internes Trennrelais deaktivieren (empfohlen)',
                          desc: 'Trennrelais laut Herstellerhandbuch stilllegen; Ladebooster übernimmt die Ladung definiert.',
                        },
                        {
                          value: 'booster-loop',
                          title: 'Bypass-Schaltung (Booster direkt Starter → LiFePO4)',
                          desc: 'Ladebooster direkt zwischen Starter- und Aufbaubatterie; EBL-Trennrelais umgangen.',
                        },
                        {
                          value: 'active',
                          title: 'Aktiv belassen (Testmodus: Rückspeisung)',
                          desc: 'Warnung: Bei laufendem Motor schließt das Trennrelais parallel zum Ladebooster.',
                        },
                      ] as const
                    ).map((opt) => (
                      <RadioCardOption
                        key={opt.value}
                        value={opt.value as EblTrennrelaisMode}
                        data-testid={`ebl-trennrelais-${opt.value}`}
                        className="flex flex-col items-start rounded border px-3 py-2.5 text-left"
                        selectedClassName={
                          opt.value === 'active'
                            ? 'border-destructive bg-destructive/10'
                            : 'border-primary bg-primary/5 ring-1 ring-primary/30'
                        }
                        unselectedClassName="border-control-border bg-card hover:border-foreground"
                      >
                        <span className="text-xs font-semibold text-foreground">{opt.title}</span>
                        <span className="mt-0.5 text-xs leading-snug text-muted-foreground">{opt.desc}</span>
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                  <p className="rounded border border-border bg-paper px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    <strong className="font-semibold text-foreground">Herstellerhinweis:</strong>{' '}
                    {summary.eblModel.trennrelaisHint} Konkrete Stecker-Pinbelegungen und Sicherungsplätze
                    entnimmst du verbindlich dem Herstellerhandbuch.
                  </p>
                </div>

                {/* Shunt-Führung */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-foreground">Minus- &amp; Shunt-Führung</span>
                  <RadioCardGroup
                    value={config.shuntMode}
                    onChange={(shuntMode) => patchConfig({ shuntMode })}
                    aria-label="Shunt-Führung"
                    className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                  >
                    {(
                      [
                        {
                          value: 'external',
                          title: 'Externer SmartShunt (empfohlen)',
                          desc: 'Einzige Messgrenze direkt an Batterie-Minus; alle Rückleiter an der Lastseite.',
                        },
                        {
                          value: 'internal',
                          title: 'Interner EBL-Shunt',
                          desc: 'Kein externer SmartShunt; Hochstromlasten direkt an Batterie werden nicht erfasst.',
                        },
                      ] as const
                    ).map((opt) => (
                      <RadioCardOption
                        key={opt.value}
                        value={opt.value as EblShuntMode}
                        data-testid={`ebl-shunt-${opt.value}`}
                        className="flex flex-col items-start rounded border px-3 py-2.5 text-left"
                        selectedClassName="border-primary bg-primary/5 ring-1 ring-primary/30"
                        unselectedClassName="border-control-border bg-card hover:border-foreground"
                      >
                        <span className="text-xs font-semibold text-foreground">{opt.title}</span>
                        <span className="mt-0.5 text-xs leading-snug text-muted-foreground">{opt.desc}</span>
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                </div>
              </section>
            )}

            {step === 4 && (
              <section aria-labelledby="ebl-step-4-heading" className="flex flex-col gap-4">
                <div>
                  <h2
                    id="ebl-step-4-heading"
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-base font-semibold text-foreground focus:outline-none"
                  >
                    Solaranlage &amp; 230-V-Integration
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Ergänze optional einen eigenen MPPT-Solarregler (direkt an der Sammelschiene) sowie
                    Wechselrichter und Netzvorrangschaltung (NVS).
                  </p>
                </div>

                <div>
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Sun className="h-4 w-4 text-primary" aria-hidden="true" />
                    Solaranlage + MPPT-Regler
                  </span>
                  <RadioCardGroup
                    value={config.solarWp}
                    onChange={(solarWp) => patchConfig({ solarWp })}
                    aria-label="Solarleistung"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {EBL_SOLAR_OPTIONS.map((wp) => (
                      <RadioCardOption
                        key={wp}
                        value={wp as EblSolarWp}
                        data-testid={`ebl-solar-${wp}`}
                        className="flex min-h-11 items-center justify-center rounded border px-2 py-2 font-mono text-xs"
                        selectedClassName="border-primary bg-primary/10 font-semibold text-foreground"
                        unselectedClassName="border-control-border bg-card text-muted-foreground hover:border-foreground"
                      >
                        {wp === 0 ? 'Ohne Solar' : `${wp} Wp`}
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                </div>

                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded border border-border bg-card px-3 py-2.5 text-xs text-foreground">
                  <input
                    type="checkbox"
                    data-testid="ebl-shore-toggle"
                    checked={config.keepShorePower}
                    onChange={(e) => patchConfig({ keepShorePower: e.target.checked })}
                    className="rounded border-control-border text-primary focus:ring-ring"
                  />
                  <span>
                    <strong className="font-semibold">230-V-Landstrom (CEE + 30 mA FI/LS)</strong> an{' '}
                    {summary.eblModel.shortName} beibehalten
                  </span>
                </label>

                <div>
                  <span className="mb-2 block text-xs font-semibold text-foreground">
                    230-V-Wechselrichter (autarke Steckdosen)
                  </span>
                  <RadioCardGroup
                    value={config.inverterWatts}
                    onChange={(inverterWatts) => patchConfig({ inverterWatts })}
                    aria-label="Wechselrichter"
                    className="grid grid-cols-3 gap-2"
                  >
                    {EBL_INVERTER_OPTIONS.map((watts) => (
                      <RadioCardOption
                        key={watts}
                        value={watts as EblInverterWatts}
                        data-testid={`ebl-inverter-${watts}`}
                        className="flex min-h-11 items-center justify-center rounded border px-2 py-2 font-mono text-xs"
                        selectedClassName="border-primary bg-primary/10 font-semibold text-foreground"
                        unselectedClassName="border-control-border bg-card text-muted-foreground hover:border-foreground"
                      >
                        {watts === 0 ? 'Ohne' : `${watts} W`}
                      </RadioCardOption>
                    ))}
                  </RadioCardGroup>
                </div>

                {config.inverterWatts > 0 && config.keepShorePower && (
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded border border-border bg-card px-3 py-2.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      data-testid="ebl-nvs-toggle"
                      checked={config.enableNvs}
                      onChange={(e) => patchConfig({ enableNvs: e.target.checked })}
                      className="rounded border-control-border text-primary focus:ring-ring"
                    />
                    <span>
                      <strong className="font-semibold">Netzvorrangschaltung (NVS)</strong> zwischen Landstrom
                      und Wechselrichter einbinden
                    </span>
                  </label>
                )}
              </section>
            )}

            {/* Kompakte Konfigurations-Zusammenfassung */}
            <div
              data-testid="ebl-summary-pill"
              className="mt-auto flex flex-wrap items-center gap-2 rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <span className="font-semibold text-foreground">{summary.eblModel.shortName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {config.lifepo4CapacityAh} Ah ({formatFixedDe(summary.batteryEnergyWh / 1000, 2)} kWh)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {config.boosterAmps > 0 ? `${config.boosterAmps} A Booster` : 'Kein Booster'}
              </span>
              {config.solarWp > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{config.solarWp} Wp Solar</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono">F1: {summary.mainFuseAmps} A</span>
              <span aria-hidden="true">·</span>
              <span>
                {summary.nodeCount} Bauteile / {summary.edgeCount} Leitungen
              </span>
            </div>
          </div>

          {/* Rechte Spalte (Desktop): Live-Vorschau + 3-Punkte-Prüf-Checkliste */}
          <div className="hidden flex-col gap-3 lg:col-span-5 lg:flex">
            <LiveEblSchematicPreview config={config} modelShortName={summary.eblModel.shortName} />

            <section aria-labelledby="ebl-checklist-heading" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="ebl-checklist-heading"
                  className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  Prüf-Checkliste
                </h3>
                <span className="font-mono text-xs text-muted-foreground">
                  {okChecklistCount}/{summary.checklist.length} OK
                </span>
              </div>
              <ul className="flex flex-col gap-2">
                {summary.checklist.map((item) => (
                  <ChecklistRow key={item.id} item={item} />
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer
        data-testid="ebl-wizard-footer"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-2 sm:px-5 sm:py-3"
      >
        <div className="flex shrink-0 items-center gap-2">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="ebl-wizard-back"
              onClick={() => goToStep(step > 1 ? ((step - 1) as EblWizardStep) : step)}
              className="gap-1.5 text-xs sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Zurück
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="ebl-wizard-cancel"
              onClick={handleClose}
              className="text-xs sm:text-sm"
            >
              Abbrechen
            </Button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {step < 4 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="ebl-wizard-next"
              onClick={() => goToStep(step < 4 ? ((step + 1) as EblWizardStep) : step)}
              className="gap-1.5 bg-primary text-xs text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground sm:bg-surface-raised sm:text-sm sm:text-ink sm:hover:bg-surface-hover sm:hover:text-ink"
            >
              Weiter
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <Button
            type="button"
            variant={summary.hasBlockingWarning ? 'destructive' : 'default'}
            size="sm"
            data-testid="ebl-wizard-generate"
            disabled={!capabilities.canMutatePlan}
            onClick={() => void handleGenerate()}
            className={`gap-1.5 text-xs sm:text-sm ${step < 4 ? 'hidden sm:inline-flex' : 'inline-flex'}`}
          >
            {summary.hasBlockingWarning ? (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {summary.hasBlockingWarning ? 'Entwurf mit Warnung erzeugen' : 'Geprüften Schaltplan erzeugen'}
          </Button>
        </div>
      </footer>
    </AccessibleDialog>
  );
}
