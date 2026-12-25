'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Info } from 'lucide-react';
import { useAppStore } from '../../lib/store';
import { usePlannerStore } from '../../store/usePlannerStore';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { requestConfirm } from '@/components/ui/ConfirmDialog';
import { isStarterPlan, PLANNER_TEMPLATES, STARTER_TEMPLATE_ID } from './templates';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '@/lib/verify/acScope';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { formatVehicleShortLabel, groupVehicleTemplatesByBrand } from '@/lib/vehicleCableLengths';
import { requestAutoFit } from '../../lib/planner/viewportIntent';
import {
  buildOnboardingPlan,
  DEFAULT_INVERTER_WATTS,
  STROMQUELLEN,
  VERBRAUCHER,
  type OnboardingSystemVoltage,
} from './onboardingPlanBuilder';
import { verificationReportFor } from './utils/verificationWarnings';

// Die Ausbaustufen kommen aus derselben Liste wie Toolbar-Auswahl und
// Deep-Links (`PLANNER_TEMPLATES`) — ein Name hier, der dort fehlt, wäre ein
// toter Knopf im Dialog.
const TEMPLATES = PLANNER_TEMPLATES.map((template) => ({
  id: template.id,
  label: template.label,
  desc: template.description,
}));

const VEHICLE_BRAND_GROUPS = groupVehicleTemplatesByBrand();

function formatDeDecimal(value: number, fractionDigits = 1): string {
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export type OnboardingOutcome = 'custom' | 'template' | 'dismiss' | 'empty';

export interface OnboardingWizardProps {
  onComplete?: (outcome: OnboardingOutcome) => void;
}

/**
 * Welche feste Vorlage passt zur Auswahl?
 *
 * Regel: Bei 24 V oder 48 V wird direkt die passende Hochvolt-Vorlage empfohlen.
 * Bei 12 V muss die Empfehlung jedes angekreuzte Merkmal enthalten: Landstrom
 * gibt es nur in „Autark“, Solar und Ladebooster ab „Kastenwagen“. Erst danach
 * entscheidet der Umfang der Auswahl.
 */
export function recommendedTemplateId(
  sources: Record<string, boolean>,
  consumers: Record<string, boolean>,
  systemVoltage: OnboardingSystemVoltage = 12
): string {
  if (systemVoltage === 24) return 'autark-24v';
  if (systemVoltage === 48) return 'autark-48v';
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
  const [view, setView] = useState<'configurator' | 'templates'>('configurator');
  const [systemVoltage, setSystemVoltage] = useState<OnboardingSystemVoltage>(12);
  const [vehicleTemplateId, setVehicleTemplateId] = useState<string>('');
  const [includeInverter, setIncludeInverter] = useState<boolean>(false);
  const [sources, setSources] = useState<Record<string, boolean>>({});
  const [consumers, setConsumers] = useState<Record<string, boolean>>({});
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousViewRef = useRef(view);

  useEffect(() => {
    if (previousViewRef.current === view) return;
    previousViewRef.current = view;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [view]);

  const builtPlan = useMemo(
    () =>
      buildOnboardingPlan({
        sources,
        consumers,
        systemVoltage,
        includeInverter,
        vehicleTemplateId: vehicleTemplateId || undefined,
      }),
    [sources, consumers, systemVoltage, includeInverter, vehicleTemplateId]
  );
  const { summary } = builtPlan;
  const recommendedId = recommendedTemplateId(sources, consumers, systemVoltage);
  const inverterWattsForVoltage = DEFAULT_INVERTER_WATTS[systemVoltage];
  const hasCustomConfiguration =
    summary.totalSelected > 0 || systemVoltage !== 12 || Boolean(vehicleTemplateId);

  const setHasOnboarded = useAppStore((state) => state.setHasOnboarded);
  const applyTemplate = usePlannerStore((state) => state.applyTemplate);
  const applyCustomPlan = usePlannerStore((state) => state.applyCustomPlan);
  const clearPlan = usePlannerStore((state) => state.clearPlan);

  /**
   * Schließen (✕, Esc, Klick daneben) ändert nichts am Plan
   * (Nachtest 2026-10-16: Vorher löste genau das „Plan wird geleert“ aus).
   */
  const dismiss = useCallback(() => {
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
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Der aktuelle Plan wird geleert. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    )
      return;
    dismissEntryNotice();
    clearPlan();
    setHasOnboarded(true);
    onComplete?.('empty');
    requestAutoFit();
  };

  const handleApplyTemplate = async (templateId: string) => {
    if (
      hasOwnPlan() &&
      !(await requestConfirm(
        'Die Vorlage ersetzt den aktuellen Plan. Du kannst das anschließend rückgängig machen. Fortfahren?'
      ))
    )
      return;
    const applied = applyTemplate(templateId);
    if (!applied) {
      notifyActionFeedback(
        'error',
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

  const handleStartWithStarter = async () => {
    const state = usePlannerStore.getState();
    const alreadyStarter =
      state.nodes.length > 0 &&
      isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending });
    if (alreadyStarter) {
      setHasOnboarded(true);
      onComplete?.('template');
      requestAutoFit({ delayMs: 50 });
      return;
    }
    await handleApplyTemplate(STARTER_TEMPLATE_ID);
  };

  const handleBuildCustomPlan = async () => {
    if (!hasCustomConfiguration) {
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
    const applied = applyCustomPlan(builtPlan.nodes, builtPlan.seededEdges);
    if (!applied) {
      notifyActionFeedback(
        'error',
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
        `Individueller Schaltplan erstellt — ${violationCount === 1 ? '1 offener Prüfbefund' : `${violationCount} offene Prüfbefunde`} bitte im Warnzentrum prüfen.`
      );
    } else {
      notifyActionFeedback(
        'success',
        'Individueller Schaltplan erstellt und automatisch nach DIN VDE 0100-721 verbunden.'
      );
    }
    setHasOnboarded(true);
    onComplete?.('custom');
    requestAutoFit({ delayMs: 50 });
  };

  return (
    <AccessibleDialog
      open
      onClose={dismiss}
      title="Dein Camper-Energieplan"
      description="Wähle Systemspannung, Fahrzeug, Stromquellen und Geräte für deinen passenden 12V-, 24V- oder 48V-Schaltplan."
      className="max-w-4xl"
      showClose
      closeOnBackdrop
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {view === 'configurator' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Linke Spalte: Systemspannung, Fahrzeug, Stromquellen & Geräte */}
            <div className="space-y-4 lg:col-span-7">
              <h3
                ref={stepHeadingRef}
                tabIndex={-1}
                className="text-xs font-bold tracking-wider text-foreground uppercase focus:outline-none"
              >
                1. Stromquellen &amp; Geräte
              </h3>

              <section aria-labelledby="onboarding-voltage-title" className="space-y-1.5">
                <h4
                  id="onboarding-voltage-title"
                  className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  Systemspannung
                </h4>
                <div
                  role="group"
                  aria-labelledby="onboarding-voltage-title"
                  className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-surface-panel p-1"
                >
                  {SYSTEM_VOLTAGES.map((voltage) => {
                    const active = systemVoltage === voltage;
                    return (
                      <button
                        key={voltage}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSystemVoltage(voltage)}
                        className={`min-h-11 rounded-md px-3 py-2 font-mono text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                          active
                            ? 'bg-primary font-semibold text-primary-foreground'
                            : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                        }`}
                      >
                        {voltage} V
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="space-y-1.5">
                <label
                  htmlFor="onboarding-vehicle-select"
                  className="block text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  Fahrzeug (optional)
                </label>
                <select
                  id="onboarding-vehicle-select"
                  value={vehicleTemplateId}
                  onChange={(event) => setVehicleTemplateId(event.target.value)}
                  className="min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <option value="">Kein Fahrzeug (Standard-Leitungslängen)</option>
                  {VEHICLE_BRAND_GROUPS.map((group) => (
                    <optgroup key={group.brand} label={group.brand}>
                      {group.vehicles.map((vehicle) => (
                        <option key={vehicle.id} value={vehicle.id}>
                          {vehicle.brand} {vehicle.model} {vehicle.version} ·{' '}
                          {formatDeDecimal(vehicle.length, 2)} m Innenlänge
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <section aria-labelledby="onboarding-source-title" className="space-y-1.5">
                <h4
                  id="onboarding-source-title"
                  className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  Stromquellen
                </h4>
                <div className="space-y-1.5">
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
                          onChange={(event) => setSources({ ...sources, [source.id]: event.target.checked })}
                        />
                        <span>{source.label}</span>
                      </label>
                    );
                  })}
                </div>
                {/* AUD-002: Wer Landstrom plant, plant 230 V. Die Modellgrenze
                    gehört an diese Entscheidung, nicht erst in den Prüfbericht.
                    Wortlaut: lib/verify/acScope.ts (eine Quelle mit der Engine). */}
                {sources.landstrom && (
                  <p
                    className="rounded-md border border-border bg-accent p-3 text-xs leading-relaxed text-foreground"
                    data-testid="onboarding-ac-scope-note"
                  >
                    <strong className="font-semibold">Landstrom bedeutet 230 V:</strong>{' '}
                    {AC_230V_PRODUCT_SCOPE_NOTE}
                  </p>
                )}
              </section>

              <section aria-labelledby="onboarding-consumer-title" className="space-y-1.5">
                <h4
                  id="onboarding-consumer-title"
                  className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  Geräte
                </h4>
                <div className="space-y-1.5">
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
                          onChange={(event) =>
                            setConsumers({ ...consumers, [consumer.id]: event.target.checked })
                          }
                        />
                        <span>{consumer.label}</span>
                      </label>
                    );
                  })}

                  <div
                    className={`overflow-hidden rounded-md border transition-colors ${
                      includeInverter ? 'border-primary/45 bg-primary/8' : 'border-border bg-card'
                    }`}
                  >
                    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-foreground hover:bg-accent">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 rounded accent-primary"
                        checked={includeInverter}
                        onChange={(event) => setIncludeInverter(event.target.checked)}
                      />
                      <span className={includeInverter ? 'font-medium' : ''}>
                        230 V Wechselrichter ({inverterWattsForVoltage} W)
                      </span>
                    </label>
                    {includeInverter && (
                      <div
                        data-testid="onboarding-inverter-ac-scope-note"
                        className="flex items-start gap-2 border-t border-border bg-accent p-3 text-xs leading-relaxed text-foreground"
                      >
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <p>
                          <strong className="font-semibold">230 V Hinweis:</strong>{' '}
                          {AC_230V_PRODUCT_SCOPE_NOTE}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* Rechte Spalte: Live-Vorschau des maßgeschneiderten Schaltplans */}
            <section
              aria-labelledby="onboarding-summary-title"
              data-testid="onboarding-summary"
              className="flex flex-col justify-between rounded-lg border border-border bg-surface-panel p-4 lg:sticky lg:top-0 lg:col-span-5 lg:self-start"
            >
              <div>
                <h3
                  id="onboarding-summary-title"
                  className="mb-2.5 text-xs font-bold tracking-wider text-foreground uppercase"
                >
                  Dein maßgeschneiderter Schaltplan
                </h3>
                <div className="mb-3 flex flex-wrap gap-2">
                  <span
                    data-testid="onboarding-voltage-badge"
                    className="inline-flex items-center rounded border border-border bg-card px-2.5 py-1 font-mono text-xs font-medium text-foreground tabular-nums"
                  >
                    {summary.systemVoltage} V System
                  </span>
                  {summary.vehicleTemplate && (
                    <span
                      data-testid="onboarding-vehicle-badge"
                      className="inline-flex items-center rounded border border-border bg-card px-2.5 py-1 font-mono text-xs font-medium text-foreground tabular-nums"
                    >
                      {formatVehicleShortLabel(summary.vehicleTemplate)} (
                      {formatDeDecimal(summary.vehicleTemplate.length, 2)} m)
                    </span>
                  )}
                </div>
                <ul className="space-y-2 text-sm text-foreground">
                  {summary.coreAndSourceItems.map((item, index) => (
                    <li key={item} className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                      <span>{item}</span>
                      {index === 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          ({formatDeDecimal(summary.nominalVoltage, 1)} V)
                        </span>
                      )}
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
                      {!hasCustomConfiguration
                        ? 'Wähle links deine Stromquellen und Geräte — oder starte direkt mit dem Beispielplan.'
                        : 'Noch keine 12V/DC-Geräte gewählt. Du kannst sie jetzt ankreuzen oder später auf der Fläche ergänzen.'}
                    </p>
                  )}
                </div>
              </div>

              <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                {summary.vehicleTemplate && summary.estimatedMainCableLengthM !== null ? (
                  <>
                    Geschätzte Hauptleitungslänge:{' '}
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {formatDeDecimal(summary.estimatedMainCableLengthM, 1)} m
                    </span>{' '}
                    (aus {formatVehicleShortLabel(summary.vehicleTemplate)}). Automatisch nach DIN VDE
                    0100-721 dimensioniert und direkt bearbeitbar.
                  </>
                ) : (
                  'Automatisch nach DIN VDE 0100-721 dimensioniert und direkt bearbeitbar.'
                )}
              </p>
            </section>
          </div>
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
                Die Empfehlung richtet sich nach deiner aktuellen Auswahl ({summary.systemVoltage} V,{' '}
                {summary.sourceCount} Stromquelle
                {summary.sourceCount === 1 ? '' : 'n'}, {summary.consumerCount} Gerät
                {summary.consumerCount === 1 ? '' : 'e'}). Alle Werte lassen sich später anpassen.
              </p>
            </div>
            <div className="space-y-3">
              {[...TEMPLATES]
                .sort((a, b) => (a.id === recommendedId ? -1 : b.id === recommendedId ? 1 : 0))
                .map((template) => (
                  <button
                    type="button"
                    key={template.id}
                    onClick={() => void handleApplyTemplate(template.id)}
                    // Ohne aria-label hieße die Schaltfläche „Wochenend-Camper
                    // Empfohlen Ein Wochenende mit …“ — Name, Abzeichen und
                    // Ganztext verschmolzen. Der Name bleibt kurz, der Text wird
                    // über aria-describedby separat angesagt.
                    aria-label={
                      template.id === recommendedId ? `${template.label}, empfohlen` : template.label
                    }
                    aria-describedby={`onboarding-template-desc-${template.id}`}
                    className={`flex min-h-11 w-full flex-col items-start gap-1 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      template.id === recommendedId
                        ? 'border-moss bg-moss/10 ring-1 ring-moss'
                        : 'border-border hover:bg-accent'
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
                    </span>
                    <span
                      id={`onboarding-template-desc-${template.id}`}
                      className="text-sm text-muted-foreground"
                    >
                      {template.desc}
                    </span>
                  </button>
                ))}
            </div>
          </section>
        )}
      </div>

      <div
        data-testid="onboarding-actions"
        className="sticky bottom-0 flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-surface-panel px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start">
          <Button variant="ghost" size="sm" onClick={() => void startEmpty()} className="min-h-11 px-2">
            Mit leerem Plan beginnen
          </Button>
          {view === 'configurator' ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setView('templates')}
              className="min-h-11 px-2 text-primary hover:text-primary"
            >
              Feste Vorlagen ansehen
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setView('configurator')} className="min-h-11 gap-1.5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Zurück zur Konfiguration
            </Button>
          )}
        </div>

        {view === 'configurator' && (
          <Button onClick={() => void handleBuildCustomPlan()} className="min-h-11 w-full px-5 sm:w-auto">
            {hasCustomConfiguration ? 'Schaltplan erstellen' : 'Mit Beispielplan starten'}
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}
