'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Info,
  ShieldAlert,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { Button } from '@/components/ui/button';
import { requestConfirm } from '@/components/ui/ConfirmDialog';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { requestAutoFit } from '../../lib/planner/viewportIntent';
import { WIRE_COLORS } from '../edges/utils/edgeColors';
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

export const OPEN_EBL_WIZARD_EVENT = 'open-ebl-wizard';

export function openEblRetrofitWizard(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_EBL_WIZARD_EVENT));
}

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
        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{item.detail}</p>
      </div>
    </li>
  );
}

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

  return (
    <div className="rounded-lg border border-border bg-paper p-3" data-testid={testId}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Live-Topologie-Vorschau
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">
          12 V DC{config.keepShorePower || hasInverter ? ' · 230 V AC' : ''}
        </span>
      </div>

      <svg
        viewBox="0 0 360 228"
        className="h-auto w-full rounded border border-border/70 bg-card"
        role="img"
        aria-label={`Schematische Vorschau der Umrüstung für ${modelShortName}`}
      >
        <defs>
          <pattern id="ebl-preview-grid" width="16" height="16" patternUnits="userSpaceOnUse">
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.06"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect x="0" y="0" width="360" height="228" fill="url(#ebl-preview-grid)" />

        {/* Orthogonal DC+ & DC- bus wires */}
        {/* Starter -> Booster -> LiFePO4 */}
        {hasBooster ? (
          <>
            <path d="M 86 34 H 124" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="2.2" />
            <path d="M 86 44 H 124" fill="none" stroke={WIRE_COLORS.dcMinus} strokeWidth="1.6" />
            <path d="M 206 34 H 248" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="2.2" />
            <path d="M 206 44 H 236 V 102 H 248" fill="none" stroke={WIRE_COLORS.dcMinus} strokeWidth="1.6" />
          </>
        ) : (
          <>
            <path d="M 86 34 H 248" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="2.2" />
            <path d="M 86 44 H 236 V 102 H 248" fill="none" stroke={WIRE_COLORS.dcMinus} strokeWidth="1.6" />
          </>
        )}

        {/* Trennrelais loop warning path if active */}
        {hasLoopError && (
          <path
            d="M 48 56 V 146 H 124"
            fill="none"
            stroke={WIRE_COLORS.dcPlus}
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}

        {/* Solar -> MPPT -> Bus */}
        {hasSolar && (
          <>
            <path
              d="M 86 96 H 124"
              fill="none"
              stroke={WIRE_COLORS.solar}
              strokeWidth="2"
              strokeDasharray="3 3"
            />
            <path d="M 206 96 H 230 V 34 H 248" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="1.8" />
          </>
        )}

        {/* LiFePO4 -> Shunt -> Bus -> EBL */}
        <path d="M 294 56 V 86" fill="none" stroke={WIRE_COLORS.dcMinus} strokeWidth="1.8" />
        <path d="M 248 48 H 222 V 144 H 206" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="2.2" />
        <path
          d={hasExternalShunt ? 'M 248 106 H 228 V 156 H 206' : 'M 248 52 H 228 V 156 H 206'}
          fill="none"
          stroke={WIRE_COLORS.dcMinus}
          strokeWidth="1.6"
        />

        {/* EBL -> 12V Loads */}
        <path d="M 206 148 H 248" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="2" />
        <path d="M 206 158 H 248" fill="none" stroke={WIRE_COLORS.dcMinus} strokeWidth="1.5" />

        {/* 230V Shore -> EBL (and optionally NVS) */}
        {config.keepShorePower && (
          <path
            d="M 86 164 H 106 V 126 H 165 V 134"
            fill="none"
            stroke={WIRE_COLORS.acL}
            strokeWidth="1.8"
            strokeDasharray="6 3"
          />
        )}

        {/* Inverter + NVS */}
        {hasInverter && (
          <>
            <path d="M 248 42 H 214 V 198 H 206" fill="none" stroke={WIRE_COLORS.dcPlus} strokeWidth="1.8" />
            <path
              d="M 206 202 H 248"
              fill="none"
              stroke={WIRE_COLORS.acL}
              strokeWidth="1.8"
              strokeDasharray="6 3"
            />
            {hasNvs && (
              <path
                d="M 86 174 H 100 V 214 H 286 V 212"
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
        <g transform="translate(14, 18)">
          <rect width="72" height="38" rx="4" className="fill-card stroke-border" strokeWidth="1.2" />
          <text x="36" y="16" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
            Starter
          </text>
          <text x="36" y="29" textAnchor="middle" className="fill-muted-foreground font-mono text-[7.5px]">
            12V AGM
          </text>
        </g>

        {/* Booster */}
        {hasBooster && (
          <g transform="translate(124, 18)">
            <rect width="82" height="38" rx="4" className="fill-card stroke-primary" strokeWidth="1.3" />
            <text x="41" y="16" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
              Booster
            </text>
            <text
              x="41"
              y="29"
              textAnchor="middle"
              className="fill-primary font-mono text-[8px] font-semibold"
            >
              {config.boosterAmps} A DC-DC
            </text>
          </g>
        )}

        {/* House LiFePO4 */}
        <g transform="translate(248, 18)">
          <rect width="98" height="38" rx="4" className="fill-moss/10 stroke-moss" strokeWidth="1.4" />
          <text x="49" y="16" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
            LiFePO4
          </text>
          <text x="49" y="29" textAnchor="middle" className="fill-moss font-mono text-[8px] font-semibold">
            {config.lifepo4CapacityAh} Ah · BMS
          </text>
        </g>

        {/* Solar + MPPT */}
        {hasSolar && (
          <>
            <g transform="translate(14, 78)">
              <rect
                width="72"
                height="34"
                rx="4"
                className="fill-primary/10 stroke-primary/70"
                strokeWidth="1.1"
              />
              <text x="36" y="15" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
                Solar
              </text>
              <text
                x="36"
                y="26"
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[7.5px]"
              >
                {config.solarWp} Wp
              </text>
            </g>
            <g transform="translate(124, 78)">
              <rect width="82" height="34" rx="4" className="fill-card stroke-primary/70" strokeWidth="1.1" />
              <text x="41" y="15" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
                MPPT
              </text>
              <text
                x="41"
                y="26"
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[7.5px]"
              >
                Solarregler
              </text>
            </g>
          </>
        )}

        {/* SmartShunt */}
        <g transform="translate(248, 86)">
          <rect
            width="98"
            height="32"
            rx="4"
            className={hasExternalShunt ? 'fill-card stroke-primary' : 'fill-muted/50 stroke-border'}
            strokeWidth="1.2"
            strokeDasharray={hasExternalShunt ? undefined : '3 2'}
          />
          <text x="49" y="14" textAnchor="middle" className="fill-foreground text-[8px] font-semibold">
            {hasExternalShunt ? 'SmartShunt' : 'EBL-Shunt'}
          </text>
          <text x="49" y="25" textAnchor="middle" className="fill-muted-foreground font-mono text-[7px]">
            {hasExternalShunt ? '500 A zentral' : 'intern (Achtung)'}
          </text>
        </g>

        {/* Shore Power */}
        {config.keepShorePower && (
          <g transform="translate(14, 148)">
            <rect width="72" height="36" rx="4" className="fill-card stroke-border" strokeWidth="1.2" />
            <text x="36" y="16" textAnchor="middle" className="fill-foreground text-[8px] font-semibold">
              230V CEE
            </text>
            <text x="36" y="28" textAnchor="middle" className="fill-muted-foreground font-mono text-[7px]">
              30mA FI/LS
            </text>
          </g>
        )}

        {/* Electroblock (EBL) */}
        <g transform="translate(124, 134)">
          <rect
            width="82"
            height="38"
            rx="4"
            className={
              hasLoopError ? 'fill-destructive/15 stroke-destructive' : 'fill-card stroke-foreground/60'
            }
            strokeWidth="1.5"
          />
          <text x="41" y="16" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
            {modelShortName}
          </text>
          <text
            x="41"
            y="29"
            textAnchor="middle"
            className={
              hasLoopError
                ? 'fill-destructive font-mono text-[7px] font-semibold'
                : 'fill-muted-foreground font-mono text-[7px]'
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
        <g transform="translate(248, 136)">
          <rect width="98" height="34" rx="4" className="fill-card stroke-border" strokeWidth="1.2" />
          <text x="49" y="15" textAnchor="middle" className="fill-foreground text-[8.5px] font-semibold">
            12V Bordnetz
          </text>
          <text x="49" y="26" textAnchor="middle" className="fill-muted-foreground font-mono text-[7.5px]">
            Licht · Pumpe
          </text>
        </g>

        {/* Inverter + 230V Sockets */}
        {hasInverter && (
          <>
            <g transform="translate(124, 184)">
              <rect width="82" height="34" rx="4" className="fill-card stroke-border" strokeWidth="1.2" />
              <text x="41" y="15" textAnchor="middle" className="fill-foreground text-[8px] font-semibold">
                Wechselr.
              </text>
              <text
                x="41"
                y="26"
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[7.5px]"
              >
                {config.inverterWatts} W
              </text>
            </g>
            <g transform="translate(248, 184)">
              <rect width="98" height="34" rx="4" className="fill-card stroke-border" strokeWidth="1.2" />
              <text x="49" y="15" textAnchor="middle" className="fill-foreground text-[8px] font-semibold">
                {hasNvs ? 'NVS → 230V' : '230V Insel'}
              </text>
              <text
                x="49"
                y="26"
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[7.5px]"
              >
                Steckdosenkreis
              </text>
            </g>
          </>
        )}
      </svg>

      {/* Legend */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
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

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef<EblWizardStep>(initialStep);

  useEffect(() => {
    if (!open) return;
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  const builtPlan = useMemo(() => buildEblOnboardingPlan(config), [config]);
  const { summary } = builtPlan;
  const activeStepMeta = EBL_WIZARD_STEPS.find((entry) => entry.step === step) ?? EBL_WIZARD_STEPS[0]!;
  const okChecklistCount = summary.checklist.filter((item) => item.status === 'ok').length;
  const warningChecklistCount = summary.checklist.filter(
    (item) => item.status === 'warning' || item.status === 'error'
  ).length;
  const applyCustomPlan = usePlannerStore((state) => state.applyCustomPlan);
  const capabilities = usePlannerStore(selectPlannerCapabilities);

  const patchConfig = useCallback((patch: Partial<EblRetrofitConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const hasOwnPlan = () => {
    const state = usePlannerStore.getState();
    if (state.waterNodes.length > 0) return true;
    return (
      state.nodes.length > 0 &&
      !isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending })
    );
  };

  const handleGenerate = async () => {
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
      notifyActionFeedback(
        'error',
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
    onClose();
    requestAutoFit({ delayMs: 50 });
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={onClose}
      title="EBL-Umrüstung planen"
      className="max-w-[920px]"
      showClose
      closeOnBackdrop
      returnFocusRef={returnFocusRef}
    >
      {/* 4-Schritt-Fortschrittsleiste */}
      <nav
        aria-label="Schritte der EBL-Umrüstung"
        data-testid="ebl-wizard-stepper"
        className="shrink-0 border-b border-border bg-card px-4 py-2.5 sm:px-5 sm:py-3"
      >
        {/* Mobile (< 640px): Kompakter Fortschrittskopf mit vollem Schrittnamen */}
        <div className="flex flex-col gap-2 sm:hidden" data-testid="ebl-mobile-stepper">
          <div className="flex items-center justify-between gap-2">
            <span
              data-testid="ebl-mobile-step-label"
              className="text-xs leading-tight font-semibold text-foreground"
            >
              Schritt {step} von {EBL_WIZARD_STEPS.length} · {activeStepMeta.mobileLabel}
            </span>
            <div className="-my-2 -mr-2 flex shrink-0 items-center">
              {EBL_WIZARD_STEPS.map((entry) => {
                const isActive = step === entry.step;
                const isCompleted = step > entry.step;
                return (
                  <button
                    key={entry.step}
                    type="button"
                    data-testid={`ebl-mobile-step-btn-${entry.step}`}
                    onClick={() => setStep(entry.step)}
                    aria-label={`Schritt ${entry.step}: ${entry.mobileLabel}`}
                    aria-current={isActive ? 'step' : undefined}
                    className="-mx-1.5 flex items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-semibold transition-colors ${
                        isActive
                          ? 'bg-primary text-primary-foreground'
                          : isCompleted
                            ? 'bg-moss text-on-signal'
                            : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : entry.step}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${(step / EBL_WIZARD_STEPS.length) * 100}%` }}
            />
          </div>
        </div>

        {/* Desktop (>= 640px): Vollständige 4-Schritt-Leiste */}
        <div className="hidden items-center justify-between gap-3 sm:flex">
          {EBL_WIZARD_STEPS.map((entry, idx) => {
            const isActive = step === entry.step;
            const isCompleted = step > entry.step;
            return (
              <div key={entry.step} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
                <button
                  type="button"
                  data-testid={`ebl-step-btn-${entry.step}`}
                  onClick={() => setStep(entry.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className="flex min-h-9 min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold ${
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : isCompleted
                          ? 'bg-moss text-on-signal'
                          : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : entry.step}
                  </span>
                  <span
                    className={`truncate text-sm font-medium ${
                      isActive ? 'font-semibold text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {entry.title}
                  </span>
                </button>
                {idx < EBL_WIZARD_STEPS.length - 1 && (
                  <div className="h-px flex-1 bg-border" aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </nav>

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
            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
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

                <div
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                  role="radiogroup"
                  aria-label="EBL-Modell"
                >
                  {EBL_MODELS.map((model) => {
                    const selected = config.eblModelId === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`ebl-model-${model.id}`}
                        onClick={() => patchConfig({ eblModelId: model.id as EblModelId })}
                        className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                          selected
                            ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                            : 'border-border bg-card hover:border-foreground/30'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                            <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            {model.shortName}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {model.chargerAmps} A
                          </span>
                        </div>
                        <span className="mt-0.5 text-[11px] text-muted-foreground">{model.manufacturer}</span>
                        <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                          <span className="rounded border border-border bg-paper px-1.5 py-0.5 text-muted-foreground">
                            Internes Trennrelais
                          </span>
                          <span className="rounded border border-border bg-paper px-1.5 py-0.5 text-muted-foreground">
                            {model.hasInternalShunt ? 'Interner Shunt' : 'Kein int. Shunt'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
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
                  <div
                    className="grid grid-cols-3 gap-2 sm:grid-cols-5"
                    role="radiogroup"
                    aria-label="LiFePO4 Kapazität"
                  >
                    {EBL_CAPACITY_OPTIONS.map((ah) => {
                      const selected = config.lifepo4CapacityAh === ah;
                      return (
                        <button
                          key={ah}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-capacity-${ah}`}
                          onClick={() => patchConfig({ lifepo4CapacityAh: ah as EblCapacityAh })}
                          className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? 'border-primary bg-primary/10 font-semibold text-foreground'
                              : 'border-border bg-card text-muted-foreground hover:border-foreground/30'
                          }`}
                        >
                          <span className="font-mono text-sm">{ah} Ah</span>
                          <span className="text-[10px] opacity-80">
                            {((ah * 12.8) / 1000).toFixed(1)} kWh
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
                    DC-DC-Ladebooster (Euro-6-Lichtmaschine)
                  </span>
                  <div
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                    role="radiogroup"
                    aria-label="Ladebooster"
                  >
                    {EBL_BOOSTER_OPTIONS.map((amps) => {
                      const selected = config.boosterAmps === amps;
                      return (
                        <button
                          key={amps}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-booster-${amps}`}
                          onClick={() => patchConfig({ boosterAmps: amps as EblBoosterAmps })}
                          className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? 'border-primary bg-primary/10 font-semibold text-foreground'
                              : 'border-border bg-card text-muted-foreground hover:border-foreground/30'
                          }`}
                        >
                          <span className="font-mono text-sm">{amps === 0 ? 'Ohne' : `${amps} A`}</span>
                          <span className="text-[10px] opacity-80">
                            {amps === 0
                              ? 'Nur EBL'
                              : amps === 30
                                ? 'Standard'
                                : amps === 50
                                  ? 'Schnell'
                                  : 'Hochstrom'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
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
                  <div className="flex flex-col gap-2" role="radiogroup" aria-label="Trennrelais-Modus">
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
                    ).map((opt) => {
                      const selected = config.trennrelaisMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-trennrelais-${opt.value}`}
                          onClick={() => patchConfig({ trennrelaisMode: opt.value as EblTrennrelaisMode })}
                          className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? opt.value === 'active'
                                ? 'border-destructive bg-destructive/10'
                                : 'border-primary bg-primary/5 ring-1 ring-primary/30'
                              : 'border-border bg-card hover:border-foreground/30'
                          }`}
                        >
                          <span className="text-xs font-semibold text-foreground">{opt.title}</span>
                          <span className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="rounded border border-border bg-paper px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                    <strong className="font-semibold text-foreground">Herstellerhinweis:</strong>{' '}
                    {summary.eblModel.trennrelaisHint} Konkrete Stecker-Pinbelegungen und Sicherungsplätze
                    entnimmst du verbindlich dem Herstellerhandbuch.
                  </p>
                </div>

                {/* Shunt-Führung */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-foreground">Minus- &amp; Shunt-Führung</span>
                  <div
                    className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label="Shunt-Führung"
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
                    ).map((opt) => {
                      const selected = config.shuntMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-shunt-${opt.value}`}
                          onClick={() => patchConfig({ shuntMode: opt.value as EblShuntMode })}
                          className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                              : 'border-border bg-card hover:border-foreground/30'
                          }`}
                        >
                          <span className="text-xs font-semibold text-foreground">{opt.title}</span>
                          <span className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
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
                  <div
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                    role="radiogroup"
                    aria-label="Solarleistung"
                  >
                    {EBL_SOLAR_OPTIONS.map((wp) => {
                      const selected = config.solarWp === wp;
                      return (
                        <button
                          key={wp}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-solar-${wp}`}
                          onClick={() => patchConfig({ solarWp: wp as EblSolarWp })}
                          className={`flex min-h-11 items-center justify-center rounded-lg border px-2 py-2 font-mono text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? 'border-primary bg-primary/10 font-semibold text-foreground'
                              : 'border-border bg-card text-muted-foreground hover:border-foreground/30'
                          }`}
                        >
                          {wp === 0 ? 'Ohne Solar' : `${wp} Wp`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground">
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
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Wechselrichter">
                    {EBL_INVERTER_OPTIONS.map((watts) => {
                      const selected = config.inverterWatts === watts;
                      return (
                        <button
                          key={watts}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`ebl-inverter-${watts}`}
                          onClick={() => patchConfig({ inverterWatts: watts as EblInverterWatts })}
                          className={`flex min-h-11 items-center justify-center rounded-lg border px-2 py-2 font-mono text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                            selected
                              ? 'border-primary bg-primary/10 font-semibold text-foreground'
                              : 'border-border bg-card text-muted-foreground hover:border-foreground/30'
                          }`}
                        >
                          {watts === 0 ? 'Ohne' : `${watts} W`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {config.inverterWatts > 0 && config.keepShorePower && (
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground">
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
              className="mt-auto flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground"
            >
              <span className="font-semibold text-foreground">{summary.eblModel.shortName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {config.lifepo4CapacityAh} Ah ({(summary.batteryEnergyWh / 1000).toFixed(2)} kWh)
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
                <span className="font-mono text-[11px] text-muted-foreground">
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
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as EblWizardStep) : s))}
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
              onClick={onClose}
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
              onClick={() => setStep((s) => (s < 4 ? ((s + 1) as EblWizardStep) : s))}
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
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {summary.hasBlockingWarning ? 'Entwurf mit Warnung erzeugen' : 'Geprüften Schaltplan erzeugen'}
          </Button>
        </div>
      </footer>
    </AccessibleDialog>
  );
}
