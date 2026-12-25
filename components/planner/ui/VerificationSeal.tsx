'use client';

import type React from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, ChevronDown, Info, ShieldAlert, ShieldQuestion, X } from 'lucide-react';
import type { VerificationSummary } from '../utils/verificationWarnings';

/**
 * Prüfsiegel — der Bericht der Verifikations-Engine, sichtbar neben der
 * Warn-Zentrale.
 *
 * Die Warn-Zentrale zeigt die BEHEB BAREN Befunde. Sie kann aber nicht zeigen,
 * was sie NICHT geprüft hat: »keine Hinweise« sah bisher aus wie »alles in
 * Ordnung«, auch wenn die Engine gerade einen Grenzwert nicht entscheiden
 * konnte oder die Hälfte der Regeln im Plan keinen Gegenstand hatte. Dieses
 * Siegel macht den Unterschied sichtbar — Verdikt, Abdeckung, Modellgrenzen
 * und Zertifikat stehen im selben Feld wie die Zahl der Befunde.
 *
 * Es rechnet nichts nach: Alle Zahlen kommen aus `verificationSummary`.
 */
interface VerificationSealProps {
  summary: VerificationSummary;
  /**
   * Ein Satz, was als Nächstes zu tun ist (`nextStepSummary`).
   *
   * Warum als Prop und nicht hier berechnet: Das Siegel soll nichts nachrechnen
   * (ARCH-Regel D). Der Text entsteht aus dem Bericht, den auch die
   * Warn-Zentrale benutzt — eine zweite Herleitung wäre eine zweite Wahrheit.
   * Fehlt der Text, bleibt das Siegel wie bisher; er ist eine Ergänzung, kein
   * Pflichtfeld, damit bestehende Aufrufer nicht brechen.
   */
  nextStep?: string;
}

const TONE: Record<
  VerificationSummary['tone'],
  { badge: string; border: string; icon: React.ReactNode; label: string }
> = {
  ok: {
    // Status als Tönung + Symbol, nicht als gefüllte Pille (Konzept, Farbe).
    badge: 'border border-moss/40 bg-moss/10 text-ink',
    border: 'border-moss',
    icon: <BadgeCheck className="h-4 w-4 shrink-0 text-moss" aria-hidden="true" />,
    label: 'Prüfbericht',
  },
  warn: {
    badge: 'border border-warn-warning-border bg-warn-warning-bg text-ink',
    border: 'border-warn-warning',
    icon: <ShieldQuestion className="h-4 w-4 shrink-0 text-warn-warning" aria-hidden="true" />,
    label: 'Prüfbericht',
  },
  bad: {
    badge: 'border border-warn-critical-border bg-warn-critical-bg text-ink',
    border: 'border-warn-critical',
    icon: <ShieldAlert className="h-4 w-4 shrink-0 text-warn-critical" aria-hidden="true" />,
    label: 'Prüfbericht',
  },
};

const PASS_STATUS_LABEL = {
  PASS: 'erfüllt',
  FAIL: 'nicht erfüllt',
  UNPROVABLE: 'Angaben fehlen',
  NOT_APPLIED: 'kommt in diesem Plan nicht vor',
} as const;

function Stat({ value, label, hint }: { value: number; label: string; hint: string }) {
  return (
    <div className="rounded border border-border bg-card px-2 py-1.5" title={hint}>
      <div className="text-sm font-bold text-foreground">{value}</div>
      <div className="text-xs leading-tight text-muted-foreground">{label}</div>
    </div>
  );
}

export function VerificationSeal({ summary, nextStep }: VerificationSealProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const tone = TONE[summary.tone];
  const percent = Math.round(summary.decisionRatio * 100);
  // Der Katalog ist die Summe der Regeln, die die Engine überhaupt kennt:
  // ausgeführte plus die, die im Plan keinen Gegenstand hatten. Ohne diese
  // Größe liest „29 Regeln" als wären 29 Prüfungen durchgeführt worden.
  const katalogRegeln = summary.exercised + summary.notApplicable;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  // Dynamische Verankerung unter dem Auslöser und allen sichtbaren Leisten
  // (Werkzeugleiste, ReadOnlyShareBanner, PlannerMessageSlot), analog zu
  // `TemplateMenuButton`. Unter 768 px übernimmt das mobile Blatt-Layout.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = buttonRef.current;
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      let anchorBottom = trigger.getBoundingClientRect().bottom;
      const chromeSelectors = [
        '[data-testid="planner-toolbar"]',
        '[data-testid="readonly-share-banner"]',
        '[data-testid="planner-message-slot"]',
      ];
      for (const selector of chromeSelectors) {
        const elements = document.querySelectorAll<HTMLElement>(selector);
        for (const el of elements) {
          const rect = el.getBoundingClientRect();
          if (rect.height > 0 && rect.bottom > anchorBottom) {
            anchorBottom = rect.bottom;
          }
        }
      }
      panel.style.setProperty('--planner-verification-top', `${Math.round(anchorBottom + 6)}px`);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const mutationObserver = new MutationObserver(place);
    mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(place);
      const chromeTargets = document.querySelectorAll<HTMLElement>(
        '[data-testid="planner-toolbar"], [data-testid="readonly-share-banner"], [data-testid="planner-message-slot"]'
      );
      chromeTargets.forEach((el) => resizeObserver?.observe(el));
    }
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="verification-seal-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        // Der zugängliche Name sagt auf jeder Breite dasselbe. Auf schmalen
        // Geräten ist nur das Symbol sichtbar (Platz in der Kopfzeile, wie
        // beim Speicher-Indikator); die Bewertung selbst steht im Bericht.
        aria-label={`Prüfbericht: ${summary.label}. ${summary.exercised} von ${katalogRegeln} Regeln des Katalogs angewandt, ${percent} % entschieden.`}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex min-h-11 max-w-full min-w-0 shrink items-center gap-2 rounded border bg-card px-2 py-1 text-xs font-semibold text-foreground ${tone.border}`}
        title="Bericht der Verifikations-Engine: Verdikt, Abdeckung, Modellgrenzen und Zertifikat"
      >
        {/* Siegel in drei Stufen (M12, gemessen in der Werkzeugleiste):
            ganz schmal nur Symbol + Klapppfeil (~50 px), ab `xl` mit
            Verdikt-Abzeichen (~120 px), ab `2xl` mit der vollen Zeile
            (~500 px). Die langen Formen waren bei 1440 px der Grund, dass die
            Aktionsgruppe auf 145 px zusammengedrückt wurde und „Automatisch
            verbinden“ hinter dem Rand lag — die Angaben selbst sind weiter
            vollständig im `aria-label`, im Tooltip und im Bericht. */}
        {tone.icon}
        <span className="cad-tb-explain">{tone.label}:</span>{' '}
        {/* `cad-seal-badge` ist der Haken für die Werkzeugleiste: Die
            Tönungsklassen des Verdikts sind für helle Flächen gemischt und
            setzen dunkle Schrift (`text-ink`). Auf Graphit bleibt nur die
            Farbe des Rahmens stehen, die Schrift kommt aus dem Konzept
            (Designkonzept 2026-12, Chrome-Token). */}
        <span
          className={`cad-seal-badge hidden truncate rounded px-1.5 py-0.5 text-xs font-bold 2xl:inline ${tone.badge}`}
        >
          {summary.label}
        </span>{' '}
        {/* „{n} Regeln angewandt · {x} % entschieden“ bleibt im DOM (Teil des
            zugänglichen Textes und im `aria-label` des Knopfes), aber ohne
            eigene Breite: Die Zeile war 314 px breit und ließ in der
            Werkzeugleiste bei 1920 px keine Aktionsgruppe mehr übrig. Die
            vollständige Aussage steht im Tooltip, im `aria-label` und im
            Bericht darunter. */}
        <span className="sr-only">
          {summary.exercised} von {katalogRegeln} Regeln angewandt · {percent} % entschieden
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <button
              type="button"
              className="planner-sheet-backdrop"
              aria-label="Prüfbericht zuklappen"
              onClick={() => setOpen(false)}
            />
            <div
              ref={panelRef}
              id={panelId}
              data-testid="verification-seal-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Prüfbericht"
              /* Portal am `body` mit gemessener Verankerung unter dem Auslöser
                 und aktiven Hinweisleisten (`--planner-verification-top`), analog
                 zu `TemplateMenuButton`. Unter 768 px bleibt das Blatt über der
                 Fußleiste erhalten. */
              className="planner-verification-panel fixed inset-x-2 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-sheet flex max-h-[60dvh] min-w-0 flex-col overflow-hidden overscroll-contain rounded border border-rule-strong bg-surface-panel text-xs shadow-[var(--cad-shadow-overlay)] md:inset-x-auto md:right-3 md:bottom-auto md:w-[min(92vw,30rem)]"
            >
              <div className="planner-layer-header">
                <h3 className="text-sm font-bold text-foreground">Prüfbericht</h3>
                <button
                  type="button"
                  data-testid="verification-seal-close"
                  onClick={() => setOpen(false)}
                  className="planner-layer-close"
                  aria-label="Prüfbericht schließen"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <p className="planner-sheet-header px-3 pt-2 font-semibold text-foreground">
                {summary.headline}
              </p>

              <div
                data-testid="verification-sheet-body"
                className="planner-sheet-body min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-3"
              >
                <div className="mb-3 grid grid-cols-2 gap-1.5">
                  <Stat
                    value={summary.passed}
                    label="erfüllt"
                    hint="Prüfungen, deren Bedingung im Plan eingehalten ist."
                  />
                  <Stat
                    value={summary.failed}
                    label="nicht erfüllt"
                    hint="Prüfungen, deren Bedingung im Plan nicht eingehalten ist. Diese Punkte müssen korrigiert werden."
                  />
                  <Stat
                    value={summary.unprovable}
                    label="Angaben fehlen"
                    hint="Für diese Prüfungen fehlen Werte im Plan — sie konnten noch nicht beurteilt werden."
                  />
                  <Stat
                    value={summary.notApplicable}
                    label="kommt nicht vor"
                    hint="Prüfungen ohne passendes Bauteil im Plan (z. B. Solar-Regeln ohne Solarmodul). Sie zählen NICHT als erfüllt."
                  />
                </div>

                <div className="mb-3">
                  <div className="mb-1 font-semibold text-foreground">Prüfungen (5 Durchgänge)</div>
                  <p className="mb-1.5 text-xs text-muted-foreground">
                    Der Katalog umfasst {katalogRegeln} Regeln; in diesem Plan hatten {summary.exercised}{' '}
                    davon einen Gegenstand.
                  </p>
                  <ul className="space-y-0.5">
                    {summary.passes.map((pass) => (
                      <li
                        key={pass.pass}
                        className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                      >
                        <span className="min-w-0 text-muted-foreground">
                          {pass.pass}. {pass.name}
                        </span>
                        <span
                          className="text-xs text-foreground"
                          title={`${pass.appliedCount} von ${pass.ruleCount} Regeln des Katalogs hatten in diesem Plan einen Gegenstand.`}
                        >
                          {PASS_STATUS_LABEL[pass.displayStatus]}
                          {' · '}
                          {pass.appliedCount === pass.ruleCount
                            ? `${pass.ruleCount} Regeln`
                            : `${pass.appliedCount} von ${pass.ruleCount} Regeln`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {summary.notAppliedRules.length > 0 && (
                  <p className="mb-3 text-muted-foreground">
                    {summary.notAppliedRules.length} Prüfung(en) sind für dieses Profil nicht vorgesehen und
                    wurden nicht angewendet (Liste unter „Technische Details“). Prüfungen ohne passendes
                    Bauteil stehen unter „Modellgrenzen“.
                  </p>
                )}

                <div className="mb-3">
                  <div className="mb-1 flex items-center gap-1 font-semibold text-foreground">
                    <Info className="h-3.5 w-3.5" aria-hidden="true" /> Modellgrenzen
                  </div>
                  <ul
                    className="list-disc space-y-0.5 pl-4 text-muted-foreground"
                    data-testid="verification-limitations"
                  >
                    {summary.limitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                </div>

                {/* Nachtest Bug 4: Hashes, Engine-Version und Regel-Codes sind
              für Laien unverständliches Rauschen — sie bleiben für
              Nachweise verfügbar, aber hinter einem Aufklapp-Bereich. */}
                <details className="border-t border-border pt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-foreground">
                    Technische Details
                  </summary>
                  <p className="text-[10px] leading-relaxed break-words text-muted-foreground">
                    Zertifikat {summary.certificateHash} · Plan {summary.planFingerprintHash}
                    <br />
                    Engine {summary.engineVersion} · Profil {summary.profile} · Kontext {summary.context}
                  </p>
                  {summary.notAppliedRules.length > 0 && (
                    <p className="mt-1 text-[10px] leading-relaxed break-words text-muted-foreground">
                      Nicht angewandte Regeln: {summary.notAppliedRules.join(', ')}
                    </p>
                  )}
                </details>
                {/* Der nächste Schritt steht am ENDE des Fließtexts, nicht am
              klebenden Kopf: `planner-sheet-header` ist auf schmalen Viewports
              `position: sticky` und gehört der Überschrift; ein zweites sticky
              Element verschöbe den Text beim Scrollen. Inhaltlich gehört die
              Handlungsaufforderung ohnehin hinter die Begründung. */}
                {nextStep && (
                  <p
                    className="mt-2 rounded border border-rule-strong px-2 py-1.5 leading-relaxed text-foreground"
                    data-testid="verification-next-step"
                  >
                    <strong className="font-semibold">Nächster Schritt: </strong>
                    {nextStep}
                  </p>
                )}
                <p className="mt-1 leading-relaxed text-muted-foreground">
                  Das Siegel bewertet nur, was die Engine prüfen konnte. Die behebbaren Befunde stehen in den
                  Prüfhinweisen. Planungshilfe — ersetzt keine Prüfung oder Abnahme durch eine
                  Elektrofachkraft.
                </p>
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
}
