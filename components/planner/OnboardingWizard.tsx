'use client';

import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Cpu, X } from 'lucide-react';
import { useAppStore } from '../../lib/store';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { requestConfirm } from '@/components/ui/ConfirmDialog';
import { RadioCardGroup, RadioCardOption } from '@/components/ui/RadioCardGroup';
import { isStarterPlan, PLANNER_TEMPLATES, STARTER_TEMPLATE_ID } from './templates';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '@/lib/verify/acScope';
import { requestAutoFit } from '../../lib/planner/viewportIntent';
import { vehicleTemplates } from '@/lib/vehicleTemplates';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import {
  buildOnboardingPlan,
  getVoltageOption,
  STROMQUELLEN,
  VERBRAUCHER,
  type SystemVoltage,
} from './onboardingPlanBuilder';
import { EMPTY_SIZING_HANDOFF, type SizingHandoffState } from '../../lib/sizingHandoffCore';
import { verificationReportFor } from './utils/verificationWarnings';

function resolveHandoffSystemVoltage(handoff: SizingHandoffState): SystemVoltage {
  const candidates = [
    handoff.battery?.systemVoltageV,
    handoff.inverter?.systemVoltageV,
    handoff.cable?.systemVoltageV,
    handoff.voltageDrop?.systemVoltageV,
  ];
  for (const voltage of candidates) {
    if (typeof voltage !== 'number' || !Number.isFinite(voltage) || voltage <= 0) continue;
    if (voltage >= 36 && voltage < 72) return 48;
    if (voltage >= 18 && voltage < 36) return 24;
    return 12;
  }
  return 12;
}

export function seedOnboardingFromHandoff(
  handoff: SizingHandoffState | undefined,
  calculatedSolarWatts = 0
): {
  systemVoltage: SystemVoltage;
  sources: Record<string, boolean>;
  consumers: Record<string, boolean>;
  inverterEnabled: boolean;
} {
  const safeHandoff = handoff ?? EMPTY_SIZING_HANDOFF;
  const sources: Record<string, boolean> = {};
  if (safeHandoff.solar || safeHandoff.roofSolar || calculatedSolarWatts > 0) {
    sources.solar = true;
  }
  if (safeHandoff.ladebooster) {
    sources.booster = true;
  }
  const consumers: Record<string, boolean> = {};
  if (safeHandoff.heater) {
    consumers.heizung = true;
  }
  return {
    systemVoltage: resolveHandoffSystemVoltage(safeHandoff),
    sources,
    consumers,
    inverterEnabled: Boolean(safeHandoff.inverter),
  };
}

// Die Ausbaustufen kommen aus derselben Liste wie Toolbar-Auswahl und
// Deep-Links (`PLANNER_TEMPLATES`) — ein Name hier, der dort fehlt, wäre ein
// toter Knopf im Dialog.
const TEMPLATES = PLANNER_TEMPLATES.map((template) => ({
  id: template.id,
  label: template.label,
  desc: template.description,
}));

export type OnboardingOutcome = 'custom' | 'template' | 'dismiss' | 'empty';
export type WizardStep = 1 | 2 | 3;

export interface OnboardingWizardProps {
  onComplete?: (outcome: OnboardingOutcome) => void;
}

const WIZARD_STEPS: readonly { step: WizardStep; title: string; shortTitle: string }[] = [
  { step: 1, title: '1. Fahrzeug & Spannung', shortTitle: 'Fahrzeug' },
  { step: 2, title: '2. Quellen & Geräte', shortTitle: 'Quellen' },
  { step: 3, title: '3. Vorschau & Leitungen', shortTitle: 'Vorschau' },
] as const;

const VEHICLE_BRANDS: readonly string[] = Array.from(
  new Set(vehicleTemplates.map((vehicle) => vehicle.brand))
);

const VEHICLES_BY_BRAND: ReadonlyMap<string, readonly (typeof vehicleTemplates)[number][]> = new Map(
  VEHICLE_BRANDS.map((brand) => [brand, vehicleTemplates.filter((vehicle) => vehicle.brand === brand)])
);

function brandSlug(brand: string): string {
  return brand
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function formatMetersDe(value: number, fractionDigits = 2): string {
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function formatRunMetersDe(value: number): string {
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  });
}

function formatKwhDe(wh: number): string {
  return (wh / 1000).toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Welche feste Vorlage passt zur Auswahl?
 *
 * Regel: Bei 24 V oder 48 V wird direkt die passende Mehrspannungs-Vorlage
 * empfohlen. Bei 12 V muss die Empfehlung jedes angekreuzte Merkmal enthalten:
 * Landstrom gibt es nur in „Autark“, Solar und Ladebooster ab „Kastenwagen“.
 */
export function recommendedTemplateId(
  sources: Record<string, boolean>,
  consumers: Record<string, boolean>,
  systemVoltage: SystemVoltage = 12
): string {
  if (systemVoltage === 48) return 'autark-48v';
  if (systemVoltage === 24) return 'autark-24v';
  const totalSelected =
    Object.values(sources).filter(Boolean).length + Object.values(consumers).filter(Boolean).length;
  if (sources.landstrom) return 'autark';
  if (totalSelected >= 5) return 'autark';
  // „allrounder“ ist auf main der Alias von „kastenwagen“ (die mittlere Vorlage).
  if (sources.solar || sources.booster || totalSelected >= 3) return 'kastenwagen';
  return 'minimalist';
}

function notifyActionFeedback(type: 'success' | 'warning' | 'error' | 'info', message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('planner-action-feedback', { detail: { type, message } }));
}

function dismissEntryNotice(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('planner-dismiss-entry-notice'));
}

export function OnboardingWizard({ onComplete }: OnboardingWizardProps = {}) {
  const storeVehicleTemplateId = usePlannerStore((state) => state.vehicleTemplateId);
  const initialHandoffSeed = useMemo(() => {
    const appState = useAppStore.getState();
    return seedOnboardingFromHandoff(appState.sizingHandoff, appState.calculatedSolarWatts);
  }, []);
  const [view, setView] = useState<'wizard' | 'templates'>('wizard');
  const [step, setStep] = useState<WizardStep>(1);
  const [vehicleTemplateId, setVehicleTemplateId] = useState<string | null>(() => storeVehicleTemplateId);
  const [activeBrand, setActiveBrand] = useState<string>(() => {
    const savedVehicle = storeVehicleTemplateId
      ? vehicleTemplates.find((vehicle) => vehicle.id === storeVehicleTemplateId)
      : undefined;
    return savedVehicle?.brand ?? VEHICLE_BRANDS[0] ?? 'Fiat/PSA';
  });
  const [systemVoltage, setSystemVoltage] = useState<SystemVoltage>(() => initialHandoffSeed.systemVoltage);
  const [sources, setSources] = useState<Record<string, boolean>>(() => initialHandoffSeed.sources);
  const [consumers, setConsumers] = useState<Record<string, boolean>>(() => initialHandoffSeed.consumers);
  const [inverterEnabled, setInverterEnabled] = useState<boolean>(() => initialHandoffSeed.inverterEnabled);
  const [actionError, setActionError] = useState<string | null>(null);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousFocusKeyRef = useRef(`${view}-${step}`);
  const brandTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusKey = `${view}-${step}`;
  useEffect(() => {
    if (previousFocusKeyRef.current === focusKey) return;
    previousFocusKeyRef.current = focusKey;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [focusKey]);

  const voltageOption = useMemo(() => getVoltageOption(systemVoltage), [systemVoltage]);

  const builtPlan = useMemo(
    () =>
      buildOnboardingPlan({
        systemVoltage,
        vehicleTemplateId,
        sources,
        consumers,
        inverter: inverterEnabled,
      }),
    [systemVoltage, vehicleTemplateId, sources, consumers, inverterEnabled]
  );
  const { summary, cableRuns } = builtPlan;
  const recommendedId = recommendedTemplateId(sources, consumers, systemVoltage);

  const setHasOnboarded = useAppStore((state) => state.setHasOnboarded);
  const applyTemplate = usePlannerStore((state) => state.applyTemplate);
  const applyCustomPlan = usePlannerStore((state) => state.applyCustomPlan);
  const clearPlan = usePlannerStore((state) => state.clearPlan);
  const capabilities = usePlannerStore(selectPlannerCapabilities);

  /**
   * Schließen (✕, Esc, Klick daneben) ändert nichts am Plan
   * (Nachtest 2026-10-16: Vorher löste genau das „Plan wird geleert“ aus).
   */
  const dismiss = useCallback(() => {
    setActionError(null);
    setHasOnboarded(true);
    onComplete?.('dismiss');
  }, [onComplete, setHasOnboarded]);

  // Das beim ersten Besuch vorgeladene Beispiel-Setup ist kein eigener Plan:
  // Es zu ersetzen braucht keine Rückfrage.
  const hasOwnPlan = () => {
    const state = usePlannerStore.getState();
    if (state.waterNodes.length > 0) return true;
    return (
      state.nodes.length > 0 &&
      !isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending })
    );
  };

  const startEmpty = async () => {
    setActionError(null);
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) return;
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Der aktuelle Plan wird geleert. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    )
      return;
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) return;
    dismissEntryNotice();
    clearPlan();
    setHasOnboarded(true);
    onComplete?.('empty');
    requestAutoFit();
  };

  const handleApplyTemplate = async (templateId: string) => {
    setActionError(null);
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Die Vorlage ersetzt den aktuellen Plan. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    )
      return;
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    const applied = applyTemplate(templateId, { vehicleTemplateId });
    if (!applied) {
      setActionError(
        'Die Vorlage wurde nicht geladen: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen — oder löse die Fixierung und lade erneut.'
      );
      return;
    }
    dismissEntryNotice();
    const label = PLANNER_TEMPLATES.find((entry) => entry.id === templateId)?.label ?? templateId;
    notifyActionFeedback(
      'success',
      `Vorlage „${label}“ geladen und automatisch verbunden — alle Werte lassen sich direkt anpassen.`
    );
    setHasOnboarded(true);
    onComplete?.('template');
    requestAutoFit({ delayMs: 50 });
  };

  const shouldUseStarterFallback = summary.totalSelected === 0 && vehicleTemplateId !== null;
  const starterFallbackTemplateId =
    systemVoltage === 48 ? 'autark-48v' : systemVoltage === 24 ? 'autark-24v' : STARTER_TEMPLATE_ID;

  const handleStartWithStarter = async () => {
    await handleApplyTemplate(starterFallbackTemplateId);
  };

  const handleBuildCustomPlan = async () => {
    setActionError(null);
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    if (shouldUseStarterFallback) {
      await handleStartWithStarter();
      return;
    }
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Der neue Schaltplan ersetzt den aktuellen Plan. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    )
      return;
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    const applied = applyCustomPlan(builtPlan.nodes, { vehicleTemplateId });
    if (!applied) {
      setActionError(
        'Der Schaltplan wurde nicht erstellt: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen — oder löse die Fixierung und starte erneut.'
      );
      return;
    }
    dismissEntryNotice();
    const { nodes: wiredNodes, edges: wiredEdges } = usePlannerStore.getState();
    const report = verificationReportFor(wiredNodes, wiredEdges);
    const violationCount = report.events.filter((event) => event.kind === 'VIOLATION').length;
    if (report.verdict === 'NON_COMPLIANT' || violationCount > 0) {
      notifyActionFeedback(
        'warning',
        `Individueller ${systemVoltage}V-Schaltplan erstellt — ${violationCount === 1 ? '1 offener Prüfbefund' : `${violationCount} offene Prüfbefunde`} bitte im Warnzentrum prüfen.`
      );
    } else {
      notifyActionFeedback(
        'success',
        `Individueller ${systemVoltage}V-Schaltplan erstellt und automatisch nach DIN VDE 0100-721 verbunden.`
      );
    }
    setHasOnboarded(true);
    onComplete?.('custom');
    requestAutoFit({ delayMs: 50 });
  };

  const handleSkipVehicle = () => {
    setActionError(null);
    setVehicleTemplateId(null);
    setStep(2);
  };

  const handleNextStep = () => {
    setActionError(null);
    if (step === 1) setStep(2);
    else if (step === 2) setStep(3);
  };

  const handlePreviousStep = () => {
    setActionError(null);
    if (step === 3) setStep(2);
    else if (step === 2) setStep(1);
  };

  const handleBrandTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = (currentIndex + 1) % VEHICLE_BRANDS.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex = (currentIndex - 1 + VEHICLE_BRANDS.length) % VEHICLE_BRANDS.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = VEHICLE_BRANDS.length - 1;
        break;
      default:
        return;
    }

    const nextBrand = VEHICLE_BRANDS[nextIndex];
    if (!nextBrand) return;
    event.preventDefault();
    setActiveBrand(nextBrand);
    brandTabRefs.current[nextBrand]?.focus();
  };

  const activeBrandVehicles = VEHICLES_BY_BRAND.get(activeBrand) ?? [];

  const showAcScopeNote = Boolean(sources.landstrom) || inverterEnabled;
  const hasSelectedConsumers = Object.values(consumers).some(Boolean);
  const showBoosterCable = Boolean(sources.booster);
  const showSolarCable = Boolean(sources.solar);
  const showConsumerCable = hasSelectedConsumers;
  const showInverterCable = inverterEnabled;

  return (
    <AccessibleDialog
      open
      onClose={dismiss}
      title="Dein Camper-Energieplan"
      className="max-w-4xl"
      showClose
      closeOnBackdrop
    >
      <div
        data-testid="onboarding-action-error"
        data-empty={actionError ? 'false' : 'true'}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className={actionError ? 'shrink-0 border-b border-border bg-surface-panel px-4 py-2.5 sm:px-5' : ''}
      >
        {actionError && (
          <div className="flex items-start gap-2 border border-l-4 border-border border-l-destructive bg-surface-panel px-3 py-2 text-sm text-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">{actionError}</span>
            <button
              type="button"
              aria-label="Fehlermeldung schließen"
              onClick={() => setActionError(null)}
              className="cad-btn min-h-11 min-w-11 shrink-0 justify-center px-1"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div
        data-testid="onboarding-scroll-body"
        tabIndex={0}
        role="region"
        aria-label="Inhalt des Einrichtungsassistenten"
        className="min-h-0 flex-1 overflow-y-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        {/* Schritt-Fortschrittsanzeige: bleibt bei normaler Höhe oben angeheftet,
            scrollt bei flachen Bildschirmen (≤ 500 px Höhe) mit dem Inhalt mit. */}
        {view === 'wizard' && (
          <div className="sticky top-0 z-10 flex shrink-0 flex-col gap-2 border-b border-border bg-card px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 [@media(max-height:500px)]:static [@media(max-height:500px)]:py-1.5">
            <nav
              aria-label="Fortschritt"
              data-testid="onboarding-stepper"
              className="flex w-full min-w-0 items-center justify-between gap-1.5 sm:w-auto sm:flex-1 sm:gap-4"
            >
              {WIZARD_STEPS.map((entry, index) => {
                const isActive = step === entry.step;
                const isCompleted = step > entry.step;
                return (
                  <div
                    key={entry.step}
                    className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 sm:last:flex-none"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setStep(entry.step);
                      }}
                      aria-current={isActive ? 'step' : undefined}
                      className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-md px-1 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:gap-2"
                    >
                      <span
                        aria-hidden="true"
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
                        className={`truncate text-xs sm:text-sm ${
                          isActive ? 'font-semibold text-foreground' : 'text-muted-foreground'
                        }`}
                      >
                        <span className="sm:hidden">
                          <span className="sr-only">{entry.step}. </span>
                          {entry.shortTitle}
                        </span>
                        <span className="hidden sm:inline">{entry.title}</span>
                      </span>
                      {isCompleted && <span className="sr-only"> (abgeschlossen)</span>}
                    </button>
                    {index < WIZARD_STEPS.length - 1 && (
                      <div className="hidden h-px flex-1 bg-border sm:block" aria-hidden="true" />
                    )}
                  </div>
                );
              })}
            </nav>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="onboarding-open-ebl-wizard"
              onClick={() => {
                dismiss();
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('open-ebl-wizard'));
                }
              }}
              className="min-h-11 w-full shrink-0 justify-center gap-1.5 text-xs sm:min-h-9 sm:w-auto"
            >
              <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              EBL-Umrüstung planen
            </Button>
          </div>
        )}

        <div className="p-4 sm:px-6 sm:py-4 [@media(max-height:500px)]:py-3">
          {view === 'wizard' ? (
            <>
              {step === 1 && (
                <div className="space-y-4" data-testid="onboarding-step-1">
                  <h3 ref={stepHeadingRef} tabIndex={-1} className="sr-only focus:outline-none">
                    1. Fahrzeug &amp; Spannung
                  </h3>

                  {/* Systemspannung wählen */}
                  <section aria-labelledby="onboarding-voltage-title">
                    <h4
                      id="onboarding-voltage-title"
                      className="mb-2 font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                    >
                      Systemspannung wählen
                    </h4>
                    <RadioCardGroup<SystemVoltage>
                      value={systemVoltage}
                      onChange={(nextVoltage) => {
                        setActionError(null);
                        setSystemVoltage(nextVoltage);
                      }}
                      aria-labelledby="onboarding-voltage-title"
                      data-testid="onboarding-voltage-grid"
                      className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                    >
                      {SYSTEM_VOLTAGES.map((voltage) => {
                        const option = getVoltageOption(voltage);
                        return (
                          <RadioCardOption
                            key={voltage}
                            value={voltage}
                            data-testid={`voltage-card-${voltage}v`}
                            className="flex min-h-11 items-start justify-between gap-2.5 rounded-lg border p-3 text-left"
                            selectedClassName="border-2 border-primary bg-primary/8"
                            unselectedClassName="border-control-border bg-card hover:border-foreground hover:bg-accent/50"
                          >
                            {({ selected }) => (
                              <>
                                <span className="flex flex-col gap-0.5">
                                  <span className="text-sm font-semibold text-foreground">
                                    {option.label}
                                  </span>
                                  <span className="text-xs leading-snug text-muted-foreground">
                                    {option.description}
                                  </span>
                                </span>
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                    selected ? 'border-2 border-primary' : 'border-muted-foreground'
                                  }`}
                                >
                                  {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                                </span>
                              </>
                            )}
                          </RadioCardOption>
                        );
                      })}
                    </RadioCardGroup>
                  </section>

                  {/* Fahrzeug-Profil wählen */}
                  <section aria-labelledby="onboarding-vehicle-title">
                    <h4
                      id="onboarding-vehicle-title"
                      className="mb-2 font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                    >
                      Fahrzeug-Profil wählen (für Kabellängen)
                    </h4>

                    <div
                      role="tablist"
                      aria-label="Fahrzeugmarken"
                      data-testid="onboarding-vehicle-brand-tabs"
                      className="mb-2.5 flex flex-wrap items-center gap-2"
                    >
                      {VEHICLE_BRANDS.map((brand, index) => {
                        const slug = brandSlug(brand);
                        const isActive = activeBrand === brand;
                        const count = VEHICLES_BY_BRAND.get(brand)?.length ?? 0;
                        return (
                          <button
                            key={brand}
                            ref={(element) => {
                              brandTabRefs.current[brand] = element;
                            }}
                            id={`vehicle-brand-tab-${slug}`}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            aria-controls="onboarding-vehicle-panel"
                            tabIndex={isActive ? 0 : -1}
                            data-testid={`vehicle-brand-tab-${slug}`}
                            onClick={() => setActiveBrand(brand)}
                            onKeyDown={(event) => handleBrandTabKeyDown(event, index)}
                            className={`min-h-9 rounded-md px-3 py-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                              isActive
                                ? 'bg-primary font-semibold text-primary-foreground shadow-sm'
                                : 'bg-muted font-medium text-muted-foreground hover:bg-accent hover:text-foreground'
                            }`}
                          >
                            {brand} ({count})
                          </button>
                        );
                      })}
                    </div>

                    <div
                      id="onboarding-vehicle-panel"
                      role="tabpanel"
                      aria-labelledby={`vehicle-brand-tab-${brandSlug(activeBrand)}`}
                      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                      data-testid="onboarding-vehicle-grid"
                    >
                      {activeBrandVehicles.map((vehicle) => {
                        const isSelected = vehicleTemplateId === vehicle.id;
                        return (
                          <button
                            key={vehicle.id}
                            type="button"
                            aria-pressed={isSelected}
                            data-testid={`vehicle-card-${vehicle.id}`}
                            onClick={() => {
                              setActionError(null);
                              setVehicleTemplateId(isSelected ? null : vehicle.id);
                            }}
                            className={`relative flex min-h-11 flex-col gap-0.5 rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                              isSelected
                                ? 'border-2 border-primary bg-primary/8'
                                : 'border-control-border bg-card hover:border-foreground hover:bg-accent/50'
                            }`}
                          >
                            {isSelected && (
                              <CheckCircle2
                                className="absolute top-3 right-3 h-4 w-4 text-primary"
                                aria-hidden="true"
                              />
                            )}
                            <span className="pr-6 text-xs font-semibold text-foreground sm:text-sm">
                              {vehicle.brand} {vehicle.model} {vehicle.version}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {formatMetersDe(vehicle.length)} m innen · {formatMetersDe(vehicle.roofLength)}{' '}
                              m Dach
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleSkipVehicle}
                        className="min-h-9 py-1 text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        Ohne Fahrzeug fortfahren
                      </button>
                      <span className="text-xs text-muted-foreground">
                        Fahrzeugprofil bleibt im Planer jederzeit änderbar.
                      </span>
                    </div>
                  </section>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-5" data-testid="onboarding-step-2">
                  <h3
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-sm font-bold tracking-wider text-foreground uppercase focus:outline-none"
                  >
                    2. Quellen &amp; Geräte
                  </h3>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {/* Linke Spalte: Stromquellen & Wechselrichter */}
                    <div className="space-y-5">
                      <section aria-labelledby="onboarding-source-title" className="space-y-2">
                        <h4
                          id="onboarding-source-title"
                          className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                        >
                          Stromquellen
                        </h4>
                        <div className="space-y-2">
                          {STROMQUELLEN.map((source) => {
                            const checked = Boolean(sources[source.id]);
                            return (
                              <label
                                key={source.id}
                                className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors ${
                                  checked
                                    ? 'border-primary/45 bg-primary/8 font-medium text-foreground'
                                    : 'border-border bg-card text-foreground hover:bg-accent'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 shrink-0 rounded accent-primary"
                                  checked={checked}
                                  onChange={(event) => {
                                    setActionError(null);
                                    setSources({ ...sources, [source.id]: event.target.checked });
                                  }}
                                />
                                <span>{source.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </section>

                      <section aria-labelledby="onboarding-inverter-title" className="space-y-2">
                        <h4
                          id="onboarding-inverter-title"
                          className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                        >
                          230-V-Wechselrichter
                        </h4>
                        <label
                          className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm transition-colors ${
                            inverterEnabled
                              ? 'border-primary/45 bg-primary/8 font-medium text-foreground'
                              : 'border-border bg-card text-foreground hover:bg-accent'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary"
                            checked={inverterEnabled}
                            onChange={(event) => {
                              setActionError(null);
                              setInverterEnabled(event.target.checked);
                            }}
                          />
                          <span className="flex flex-col gap-0.5">
                            <span>230-V-Wechselrichter ({voltageOption.defaultInverterW} W)</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              Passend für {systemVoltage} V dimensioniert inkl. 230-V-Steckdose und FI-Schutz.
                            </span>
                          </span>
                        </label>
                      </section>

                      {/* AUD-002: Wer Landstrom oder Wechselrichter plant, plant 230 V.
                        Die Modellgrenze gehört an diese Entscheidung, nicht erst in den Prüfbericht. */}
                      <div role="status" aria-live="polite" aria-atomic="true">
                        {showAcScopeNote && (
                          <p
                            className="rounded-md border border-border bg-accent p-3 text-xs leading-relaxed text-foreground"
                            data-testid="onboarding-ac-scope-note"
                          >
                            <strong className="font-semibold">
                              {sources.landstrom
                                ? 'Landstrom bedeutet 230 V:'
                                : 'Wechselrichter bedeutet 230 V:'}
                            </strong>{' '}
                            {AC_230V_PRODUCT_SCOPE_NOTE}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Rechte Spalte: DC-Geräte */}
                    <section aria-labelledby="onboarding-consumer-title" className="space-y-2">
                      <h4
                        id="onboarding-consumer-title"
                        className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                      >
                        DC-Geräte
                      </h4>
                      <div className="space-y-2">
                        {VERBRAUCHER.map((consumer) => {
                          const checked = Boolean(consumers[consumer.id]);
                          return (
                            <label
                              key={consumer.id}
                              className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors ${
                                checked
                                  ? 'border-primary/45 bg-primary/8 font-medium text-foreground'
                                  : 'border-border bg-card text-foreground hover:bg-accent'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 shrink-0 rounded accent-primary"
                                checked={checked}
                                onChange={(event) => {
                                  setActionError(null);
                                  setConsumers({ ...consumers, [consumer.id]: event.target.checked });
                                }}
                              />
                              <span>{consumer.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-5" data-testid="onboarding-summary">
                  <h3
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="text-sm font-bold tracking-wider text-foreground uppercase focus:outline-none"
                  >
                    3. Vorschau &amp; Leitungen
                  </h3>

                  {/* Kennzahlen-Übersicht */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-border bg-surface-panel p-3">
                      <p className="font-mono text-[11px] text-muted-foreground uppercase">Systemspannung</p>
                      <p
                        className="mt-1 font-mono text-base font-semibold text-foreground"
                        data-testid="preview-voltage"
                      >
                        {summary.systemVoltage} V
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {formatRunMetersDe(summary.batteryNominalVoltage)} V LiFePO4
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-panel p-3">
                      <p className="font-mono text-[11px] text-muted-foreground uppercase">Batterie</p>
                      <p
                        className="mt-1 font-mono text-base font-semibold text-foreground"
                        data-testid="preview-battery"
                      >
                        {summary.batteryCapacityAh} Ah
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {formatKwhDe(summary.batteryEnergyWh)} kWh
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-panel p-3">
                      <p className="font-mono text-[11px] text-muted-foreground uppercase">Wechselrichter</p>
                      <p
                        className="mt-1 font-mono text-base font-semibold text-foreground"
                        data-testid="preview-inverter"
                      >
                        {summary.inverterWatts > 0 ? `${summary.inverterWatts} W` : 'Ohne'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {summary.inverterWatts > 0 ? '230 V inkl. FI' : 'Reines DC-Netz'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-panel p-3">
                      <p className="font-mono text-[11px] text-muted-foreground uppercase">Fahrzeug</p>
                      <p
                        className="mt-1 truncate text-sm font-semibold text-foreground"
                        data-testid="preview-vehicle"
                      >
                        {summary.vehicleTemplate
                          ? `${summary.vehicleTemplate.brand} ${summary.vehicleTemplate.version}`
                          : 'Ohne Fahrzeug'}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {summary.vehicleTemplate
                          ? `${formatMetersDe(summary.vehicleTemplate.length)} m innen`
                          : 'Standardlängen'}
                      </p>
                    </div>
                  </div>

                  {/* Komponenten & Geschätzte Leitungslängen */}
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <section
                      aria-labelledby="onboarding-components-title"
                      className="flex flex-col justify-between rounded-lg border border-border bg-surface-panel p-4"
                    >
                      <div>
                        <h4
                          id="onboarding-components-title"
                          className="mb-3 font-mono text-xs font-semibold tracking-wider text-foreground uppercase"
                        >
                          Komponenten im Schaltplan
                        </h4>
                        <ul className="space-y-2 text-sm text-foreground">
                          {summary.coreAndSourceItems.map((item) => (
                            <li key={item} className="flex items-center gap-2">
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                                aria-hidden="true"
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="mt-3 border-t border-border pt-3">
                          {summary.consumerItems.length > 0 ? (
                            <ul className="space-y-1.5 text-sm text-muted-foreground">
                              {summary.consumerItems.map((item) => (
                                <li key={item} className="flex items-center gap-2">
                                  <Check className="h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {shouldUseStarterFallback
                                ? 'Ohne Geräteauswahl wird die passende Starter-Vorlage mit den Kabellängen deines Fahrzeugs geladen.'
                                : 'Noch keine Geräte gewählt. Du kannst sie im vorherigen Schritt ankreuzen oder später auf der Zeichenfläche ergänzen.'}
                            </p>
                          )}
                        </div>
                      </div>

                      <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                        Automatisch nach DIN VDE 0100-721 dimensioniert und direkt bearbeitbar.
                      </p>
                    </section>

                    <section
                      aria-labelledby="onboarding-cables-title"
                      data-testid="onboarding-cable-runs"
                      className="flex flex-col justify-between rounded-lg border border-border bg-surface-panel p-4"
                    >
                      <div>
                        <h4
                          id="onboarding-cables-title"
                          className="mb-3 font-mono text-xs font-semibold tracking-wider text-foreground uppercase"
                        >
                          Geschätzte Leitungslängen
                        </h4>
                        <dl className="divide-y divide-border text-sm">
                          <div className="flex items-center justify-between gap-3 py-2">
                            <dt className="text-muted-foreground">Batterie → Sammelschiene (Hauptstrang)</dt>
                            <dd className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                              {formatRunMetersDe(cableRuns.backboneM)} m
                            </dd>
                          </div>
                          {showBoosterCable && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <dt className="text-muted-foreground">Starter → Aufbau (Ladebooster)</dt>
                              <dd className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                                {formatRunMetersDe(cableRuns.starterToHouseM)} m
                              </dd>
                            </div>
                          )}
                          {showSolarCable && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <dt className="text-muted-foreground">Dach → MPPT-Regler (Solar)</dt>
                              <dd className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                                {formatRunMetersDe(cableRuns.roofToMpptM)} m
                              </dd>
                            </div>
                          )}
                          {showConsumerCable && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <dt className="text-muted-foreground">Verbraucher-Abzweige</dt>
                              <dd className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                                {formatRunMetersDe(cableRuns.consumerBranchM)} m
                              </dd>
                            </div>
                          )}
                          {showInverterCable && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <dt className="text-muted-foreground">Wechselrichter → Sammelschiene</dt>
                              <dd className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                                {formatRunMetersDe(cableRuns.inverterToBusbarM)} m
                              </dd>
                            </div>
                          )}
                        </dl>
                        {summary.totalSelected === 0 && (
                          <p className="mt-3 border-t border-border pt-2.5 text-xs leading-relaxed text-muted-foreground">
                            Weitere Leitungen erscheinen, sobald Quellen oder Geräte gewählt sind.
                          </p>
                        )}
                      </div>

                      <div className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                        {summary.vehicleTemplate ? (
                          <p>
                            Abgeleitet aus{' '}
                            <strong className="font-medium text-foreground">
                              {summary.vehicleTemplate.brand} {summary.vehicleTemplate.model}{' '}
                              {summary.vehicleTemplate.version}
                            </strong>{' '}
                            — bleibt im Plan für die spätere automatische Verkabelung gespeichert.
                          </p>
                        ) : (
                          <p>
                            Konservative Standardlängen (ohne Fahrzeugprofil). Alle Längen lassen sich später
                            an jeder Leitung anpassen.
                          </p>
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              )}
            </>
          ) : (
            <section aria-labelledby="onboarding-template-title" className="space-y-4">
              <div>
                <h3
                  ref={stepHeadingRef}
                  id="onboarding-template-title"
                  tabIndex={-1}
                  className="text-base font-semibold text-foreground focus:outline-none"
                >
                  Feste Vorlagen
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Die Empfehlung richtet sich nach deiner aktuellen Auswahl ({systemVoltage} V,{' '}
                  {summary.sourceCount} Stromquelle{summary.sourceCount === 1 ? '' : 'n'},{' '}
                  {summary.consumerCount} Gerät{summary.consumerCount === 1 ? '' : 'e'}). Alle Werte lassen
                  sich später anpassen.
                </p>
              </div>
              <div className="space-y-3">
                {[...TEMPLATES]
                  .sort((a, b) => (a.id === recommendedId ? -1 : b.id === recommendedId ? 1 : 0))
                  .map((template) => (
                    <button
                      type="button"
                      key={template.id}
                      disabled={!capabilities.canMutatePlan}
                      onClick={() => void handleApplyTemplate(template.id)}
                      className={`flex min-h-11 w-full flex-col items-start gap-1 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                        template.id === recommendedId
                          ? 'border-moss bg-moss/10 ring-1 ring-moss'
                          : 'border-control-border hover:bg-accent'
                      }`}
                    >
                      <span className="font-semibold text-foreground">
                        {template.label}
                        {template.id === recommendedId && (
                          <>
                            {' '}
                            <span className="ml-2 rounded-full bg-moss px-2 py-1 text-xs font-bold text-on-signal uppercase">
                              Empfohlen
                            </span>
                          </>
                        )}
                      </span>{' '}
                      <span className="text-sm text-muted-foreground">{template.desc}</span>
                    </button>
                  ))}
              </div>
            </section>
          )}

          <div
            data-testid="onboarding-secondary-actions"
            className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border/60 pt-2"
          >
            <Button
              variant="ghost"
              size="sm"
              disabled={!capabilities.canResetPlan}
              onClick={() => void startEmpty()}
              className="min-h-11 px-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Mit leerem Plan beginnen
            </Button>
            {view === 'wizard' && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActionError(null);
                  setView('templates');
                }}
                className="min-h-11 px-1 text-xs text-primary hover:text-primary"
              >
                Feste Vorlagen ansehen
              </Button>
            )}
          </div>
        </div>
      </div>

      <div
        data-testid="onboarding-actions"
        className="sticky bottom-0 flex shrink-0 items-center justify-between gap-2.5 border-t border-border bg-surface-panel px-4 py-3 sm:px-5 [@media(max-height:500px)]:py-2"
      >
        {view === 'wizard' && step > 1 && (
          <Button
            variant="outline"
            onClick={handlePreviousStep}
            className="min-h-11 shrink-0 gap-1.5 px-3 text-[13px] sm:px-4 sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Zurück
          </Button>
        )}
        {view === 'templates' && (
          <Button
            variant="outline"
            onClick={() => {
              setActionError(null);
              setView('wizard');
            }}
            className="min-h-11 gap-1.5"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Zurück zur Konfiguration
          </Button>
        )}

        {view === 'wizard' && step === 1 && (
          <Button
            onClick={handleNextStep}
            className="min-h-11 flex-1 px-4 text-[13px] sm:ml-auto sm:w-auto sm:flex-none sm:px-5 sm:text-sm"
          >
            Weiter zu Quellen &amp; Geräten
          </Button>
        )}
        {view === 'wizard' && step === 2 && (
          <Button
            onClick={handleNextStep}
            className="min-h-11 min-w-0 flex-1 px-3 text-[13px] sm:w-auto sm:flex-none sm:px-5 sm:text-sm"
          >
            <span className="truncate">Weiter zu Vorschau &amp; Leitungen</span>
          </Button>
        )}
        {view === 'wizard' && step === 3 && (
          <Button
            disabled={!capabilities.canMutatePlan}
            onClick={() => void handleBuildCustomPlan()}
            className="min-h-11 flex-1 px-4 text-[13px] sm:w-auto sm:flex-none sm:px-5 sm:text-sm"
          >
            Schaltplan erstellen
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}
