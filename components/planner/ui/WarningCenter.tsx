'use client';

import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  OctagonAlert,
  Info,
  ChevronDown,
  Check,
  Crosshair,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import {
  AUTO_FIXABLE_RULE_IDS,
  computeAutoFixPlan,
  type AutoFixEdgePatch,
} from '../../../lib/verify/autoFixPlan';
import { type ValidationWarning, SEVERITY_ORDER } from '../hooks/useLiveValidation';
import { usePlannerFindingCounts } from '../hooks/usePlannerValidation';
import { PLANNER_VERIFICATION_OPTIONS } from '../utils/verificationWarnings';
import { toPlainGerman } from '../utils/plainGerman';
import { useRoutingStatusView } from './routingStatusView';
import { AC_ASSESSMENT_LABEL } from '../../../lib/verify/acScope';
import { RoutingStatusSummary } from './RoutingStatusSummary';
import { AutoFixReviewDialog } from './AutoFixReviewDialog';

interface WarningCenterProps {
  warnings: ValidationWarning[];
  onFix?: (warning: ValidationWarning) => void;
  /**
   * Kabeltrassen-Befunde mitzählen und im Bericht zeigen (Elektrikplan).
   *
   * Vorher war das eine eigene Plakette neben dieser: „2 Regelverl.“ und „20“
   * standen als zwei gleich aussehende Zahl-Plaketten mit Warndreieck
   * nebeneinander (Nutzer-Rückmeldung 2026-10-26). Beides sind Prüfbefunde —
   * jetzt EIN Einstieg mit EINER Zahl und zwei Abschnitten im Bericht.
   */
  includeRouting?: boolean;
}

const TYPE_STYLES: Record<
  ValidationWarning['type'],
  { badge: string; card: string; icon: React.ReactNode; label: string }
> = {
  critical: {
    // `badge` ist die Farbe des Symbols, nicht einer gefüllten Fläche.
    badge: 'text-warn-critical',
    card: 'bg-warn-critical-bg border-warn-critical-border',
    icon: <AlertTriangle className="h-5 w-5 shrink-0 text-warn-critical" />,
    label: 'Kritisch',
  },
  warning: {
    badge: 'text-warn-warning',
    card: 'bg-warn-warning-bg border-warn-warning-border',
    icon: <AlertCircle className="h-5 w-5 shrink-0 text-warn-warning" />,
    label: 'Warnung',
  },
  info: {
    badge: 'text-warn-info',
    card: 'bg-warn-info-bg border-warn-info-border',
    icon: <Info className="h-5 w-5 shrink-0 text-warn-info" />,
    label: 'Hinweis',
  },
};

// \p{Extended_Pictographic} erfasst alle Emoji inkl. Surrogate-Paare; die
// Separat-Bereiche der alten Klasse waren bei /g ohne /u fehleranfällig.
const EMOJI_PATTERN = /[\p{Extended_Pictographic}\uFE0F]/gu;
function toPlainExplanation(message: string) {
  return toPlainGerman(
    message
      .replace(EMOJI_PATTERN, '')
      .replace(/^\s*(Kritisch|Hinweis|Warnung|Tipp)\s*:\s*/i, '')
      .trim()
  );
}

/**
 * Befunde, die keine Verletzung melden, sondern eine **Lücke**: Sie sagen
 * „nicht geprüft“, nicht „kaputt“. Für sie ist die Folge-Zeile der Kategorie
 * falsch — der Prüfbericht zeigte bei „AC-Schutzorgan ohne Datenblatt“ und
 * „MPPT-Eingangsspannung nicht angegeben“ die Zeile „Folge: Reichweite,
 * Ladezeit oder Leistung können schlechter sein als erwartet.“ (Kategorie
 * `estimation`). Das ist die Folge eines falsch geschätzten Verbrauchs, nicht
 * die einer fehlenden Eingabe; die echte Folge ist, dass der Plan den Punkt
 * nicht bewertet hat — und das darf er nicht als „in Ordnung“ aussehen lassen
 * (Regel M: fehlende Eingabe ⇒ UNKNOWN, niemals PASS).
 *
 * Bewusst eine benannte Liste statt einer Muster-Heuristik: „missing-“
 * (Sicherung/FI fehlt) ist ein DEFEKT und behält seine Sicherheits-Folge,
 * „…-missing-…“ (Datenblattwert fehlt) dagegen ist eine Lücke.
 */
const UNVERIFIED_WARNING_PREFIXES = [
  'mixed-voltage-unknown',
  'solar-voc-window-unknown',
  'solar-voc-missing',
  'solar-voc-uncomputable',
  'solar-isc-limit-unknown',
  'solar-topology-ambiguous',
  'ac-descriptor-assumed',
  'ac-protection-not-modeled',
  'ac-breaking-capacity-reach',
  'ac-missing-input-',
  'sc-bank-unknown',
  'sc-fuse-type-unknown',
  'battery-bank-missing-counts-',
];

export function isUnverifiedFinding(warning: ValidationWarning): boolean {
  // Engine-Befunde tragen die Aussage »nicht entscheidbar« ausdrücklich mit
  // sich (`unverified`); die Präfixliste bleibt für die Altbefunde, deren
  // Semantik an ihrer ID hing.
  return (
    warning.unverified === true || UNVERIFIED_WARNING_PREFIXES.some((prefix) => warning.id.startsWith(prefix))
  );
}

export function consequence(warning: ValidationWarning) {
  if (isUnverifiedFinding(warning))
    return 'Folge: Dieser Punkt ist ungeprüft — der Plan weist ihn weder als erfüllt noch als verletzt aus.';
  if (warning.category === 'safety')
    return 'Folge: Leitung oder Gerät kann überhitzen; bei 230 V besteht zusätzlich Stromschlaggefahr.';
  if (warning.category === 'topology')
    return 'Folge: Das System kann unvollständig sein oder nicht wie geplant funktionieren.';
  if (warning.category === 'monitoring')
    return 'Folge: Der Batteriestand wird falsch berechnet und ist nicht verlässlich.';
  if (warning.category === 'routing')
    return 'Folge: Die Leitung ist nicht routing-verifiziert; eine fixierte Trasse wird nicht automatisch verschoben.';
  return 'Folge: Reichweite, Ladezeit oder Leistung können schlechter sein als erwartet.';
}

/**
 * Messwert-Zeile ohne doppelte Einheit.
 *
 * Bis hierher hing die Warn-Zentrale `warning.unit` unbedingt an `measuredValue`
 * an. Die Melder schreiben die Einheit aber längst in den Wert selbst
 * („306 A“, „≈ 0,83 kA“, „70 mm²“) — auf dem Bildschirm stand dann
 * **„Ist: 306 A A“**, „Ist: LS C, 6 kA (Annahme) Ω“ oder „Ist: maxPvVoltage
 * fehlt V“. Dieselbe Doppelung betraf den Soll-Wert.
 *
 * `unit` bleibt damit, was die Dokumentation (UX-001) verspricht: das
 * maschinenlesbare Feld. Angehängt wird es in der Anzeige nur dann, wenn der
 * Wert wirklich eine nackte Zahl ist (optional mit „≈/≤/<“-Präfix) — bei
 * jedem beschreibenden Text („Voc fehlt“, „kein FI“) hätte ein Suffix keine
 * Bedeutung und war schlicht falsch.
 */
const MEASURED_NUMBER = /^[≈≤<>~+-]?\s*\d+(?:[.,]\d+)?\s*$/;

/** Deutsches Zahlformat (Komma, max. 2 Nachkommastellen) für Detailwerte. */
function fmtA(value: number): string {
  const fixed = Math.abs(value) < 100 ? value.toFixed(1) : String(Math.round(value));
  return fixed.replace('.', ',');
}

/**
 * Detailwerte einer AMP-001-/AMP-002-Karte (Auftrag §16, H7): zeigt die echte
 * Ursache („Leitung überlastet" vs. „Sicherung überlastet" vs. „Sicherung zu
 * groß für Leitung" vs. „Prüfstrom offen"), niemals „Leitung im grünen Bereich"
 * auf einer Fehler- oder Warnkarte.
 */
function ampacityValues(warning: ValidationWarning): {
  headline: string;
  critical: boolean;
  summary: string;
} | null {
  const details = warning.details;
  if (!details) return null;
  const ib = details.ibA;
  const iz = details.izA;
  const inA = typeof details.inA === 'number' && Number.isFinite(details.inA) ? details.inA : null;
  if (typeof ib !== 'number' || typeof iz !== 'number' || !Number.isFinite(iz) || iz <= 0) return null;

  if (ib > iz) {
    return {
      headline: 'Leitung überlastet',
      critical: true,
      summary: `Betriebsstrom ${fmtA(ib)} A · Zulässig ${fmtA(iz)} A · Differenz +${fmtA(ib - iz)} A`,
    };
  }
  if (inA !== null && ib > inA) {
    return {
      headline: 'Sicherung überlastet',
      critical: true,
      summary: `Betriebsstrom ${fmtA(ib)} A · Sicherung ${fmtA(inA)} A · Leitung zulässig ${fmtA(iz)} A · Differenz +${fmtA(ib - inA)} A`,
    };
  }
  if (inA !== null && inA > iz) {
    return {
      headline: 'Sicherung zu groß für Leitung',
      critical: true,
      summary: `Sicherung ${fmtA(inA)} A · Leitung zulässig ${fmtA(iz)} A · Betriebsstrom ${fmtA(ib)} A · Differenz +${fmtA(inA - iz)} A`,
    };
  }
  const isViolation = warning.type === 'critical' || warning.type === 'warning';
  return {
    headline: isViolation ? 'Auslöseschutz verletzt' : 'Prüfstrom offen',
    critical: isViolation,
    summary: `Betriebsstrom ${fmtA(ib)} A${inA !== null ? ` · Sicherung ${fmtA(inA)} A` : ''} · Leitung zulässig ${fmtA(iz)} A`,
  };
}

/**
 * Ein Befund: Titel, Problem, (kompakte) Werte, Folge, Abhilfe und die
 * aufklappbare „Warum?\"-Sektion (contributors + Iz-Faktoren + Annahmen).
 * Separate Komponente, damit jeder Befund seinen eigenen Expansionszustand
 * hält (keine gemeinsame State-Leckage über die Liste).
 */
function FindingCard({
  warning,
  rootCause,
  onFix,
  onClose,
}: {
  warning: ValidationWarning;
  /**
   * Ursachengruppe dieses Befunds (Auftrag Phase 10/11): mehrere gleichartige
   * Leitungsbefunde bleiben sichtbar, sind aber EINER Entscheidung zuordenbar.
   */
  rootCause?: { rootCauseId: string; findingCount: number; affectedEdges: readonly string[] };
  onFix?: (warning: ValidationWarning) => void;
  onClose: () => void;
}) {
  const [whyOpen, setWhyOpen] = useState(false);
  const style = TYPE_STYLES[warning.type];
  const values = ampacityValues(warning);
  const details = warning.details;
  const hasWhy =
    Boolean(warning.source) ||
    (details?.contributors?.length ?? 0) > 0 ||
    details?.izBreakdown !== undefined ||
    (details?.assumptions?.length ?? 0) > 0 ||
    details?.protectionChain?.length !== undefined ||
    (rootCause?.affectedEdges.length ?? 0) > 1 ||
    (details?.acScopeItems?.length ?? 0) > 0 ||
    details?.rcdsElsewhere !== undefined;

  return (
    <li className={`rounded border border-l-4 p-3 ${style.card}`}>
      <div className="flex items-start gap-2">
        {style.icon}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold break-words text-foreground">{warning.title || style.label}</p>

          {/* Kompakte Wertzeile (AMP-001, H7): Betriebsstrom / Sicherung / Zulässig. */}
          {values && (
            <p
              className={`mt-1 font-mono text-xs font-semibold ${
                values.critical ? 'text-warn-critical' : 'text-ink-soft'
              }`}
            >
              {values.headline} · {values.summary}
            </p>
          )}

          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            <strong>Problem:</strong> {toPlainExplanation(warning.message)}
          </p>
          {(warning.measuredValue !== undefined || warning.expectedValue !== undefined) && !values && (
            <p className="mt-1 font-mono text-xs leading-relaxed text-ink-soft">
              Ist: {valueWithUnit(warning.measuredValue, warning.unit)}
              {' · Soll: '}
              {valueWithUnit(warning.expectedValue, warning.unit)}
            </p>
          )}
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{consequence(warning)}</p>
          {/* NET-003: Im Primärpanel steht nur Klartext. Die technische
              Einzelbegründung (Regel-IDs, Formelzeichen, Datenfeldnamen)
              gehört hinter „Warum?" — `toPlainGerman.ts` verlangt genau diese
              Trennung, und der E2E-Vertrag `fresh-session-retest` verbietet
              Rohkennungen im sichtbaren Prüfpanel. */}
          {details?.acScopeItems && details.acScopeItems.length > 0 && (
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">
              {details.acScopeItems.length} Punkte dieser 230-V-Modellgrenze sind unter „Warum?" einzeln mit
              Bewertungsstufe, Grund und nötiger Prüfung aufgeführt.
            </p>
          )}
          {/* Gleiche Ursache, mehrere Leitungen (Phase 10/11) — kompakt, ohne
              zweiten Textblock: eine Entscheidung, mehrere Betroffene. */}
          {rootCause && rootCause.findingCount > 1 && (
            <p className="mt-1 font-mono text-xs leading-relaxed text-ink-soft">
              Gleiche Ursache · {rootCause.findingCount} Leitungen betroffen
              {warning.status === 'incomplete' ? ' · Datenlage unvollständig, kein Verstoß' : ''}
            </p>
          )}

          <p className="mt-1 text-sm leading-relaxed font-semibold text-foreground">{nextStep(warning)}</p>

          {/* „Warum?" — maschinenlesbare Begründung aus dem Strom-/Iz-Modell. */}
          {hasWhy && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setWhyOpen((value) => !value)}
                aria-expanded={whyOpen}
                className="flex min-h-11 items-center gap-1 rounded text-xs font-semibold text-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${whyOpen ? 'rotate-180' : ''}`} />
                Warum? Technische Details
              </button>
              {whyOpen && (
                <div className="mt-2 rounded border border-border bg-card/60 p-2 font-mono text-xs leading-relaxed text-ink-soft">
                  {warning.source && <p>Grundlage: {warning.source}</p>}
                  {details?.calculationMethod && (
                    <p>
                      Methode: <strong>{details.calculationMethod}</strong>
                    </p>
                  )}
                  {details?.contributors && details.contributors.length > 0 && (
                    <div className="mt-1">
                      <p className="font-sans font-semibold">Beiträge zum Betriebsstrom:</p>
                      <ul className="mt-0.5 flex flex-col">
                        {details.contributors.map((entry) => (
                          <li key={`${entry.componentId}-${entry.role}`}>
                            {entry.label} — {fmtA(entry.contribution)} A{' '}
                            {entry.role === 'load' ? '(Last)' : '(Quelle)'}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {details?.protectionChain && details.protectionChain.length > 0 && (
                    <p className="mt-1">Schutzkette: {details.protectionChain.join(' → ')}</p>
                  )}
                  {details?.rcdPresent !== undefined && (
                    <p className="mt-1">
                      FI auf dem Versorgungspfad: {details.rcdPresent ? 'ja' : 'nein'}
                      {typeof details.rcdResidualCurrentA === 'number'
                        ? ` (IΔn ${(details.rcdResidualCurrentA * 1000).toFixed(0)} mA)`
                        : ''}
                    </p>
                  )}
                  {details?.rcdsElsewhere && details.rcdsElsewhere.length > 0 && (
                    <p className="mt-1">
                      FI vorhanden, aber nicht auf diesem Pfad: {details.rcdsElsewhere.join(', ')}
                    </p>
                  )}
                  {rootCause && rootCause.affectedEdges.length > 1 && (
                    <div className="mt-1 font-sans">
                      <p className="font-semibold">Betroffene Leitungen:</p>
                      <ul className="mt-0.5 flex flex-col font-mono">
                        {rootCause.affectedEdges.map((edgeId) => (
                          <li key={edgeId}>{edgeId}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {details?.izBreakdown && (
                    <p className="mt-1">
                      I_z = {fmtA(details.izBreakdown.baseIz)} A Basis × f₁{' '}
                      {details.izBreakdown.ambientFactor.toFixed(2).replace('.', ',')} × f₂{' '}
                      {details.izBreakdown.groupingFactor.toFixed(2).replace('.', ',')} × f₃{' '}
                      {details.izBreakdown.installationFactor.toFixed(2).replace('.', ',')} × Planerpauschale{' '}
                      {details.izBreakdown.plannerSafetyFactor.toFixed(2).replace('.', ',')} ={' '}
                      {fmtA(details.izBreakdown.correctedIz)} A
                    </p>
                  )}
                  {details?.assumptions && details.assumptions.length > 0 && (
                    <div className="mt-1 font-sans">
                      <p className="font-semibold">Annahmen:</p>
                      <ul className="mt-0.5 list-disc pl-4">
                        {details.assumptions.map((assumption) => (
                          <li key={assumption}>{assumption}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {details?.acScopeItems && details.acScopeItems.length > 0 && (
                    <div className="mt-1 font-sans" data-testid="ac-scope-items">
                      <p className="font-semibold">
                        230-V-Modellgrenzen · {AC_ASSESSMENT_LABEL[details.acAssessment ?? 'unverifiable']}
                      </p>
                      <ul className="mt-0.5 flex flex-col gap-1">
                        {details.acScopeItems.map((item) => (
                          <li key={item.id}>
                            <strong>{item.title}</strong> — {AC_ASSESSMENT_LABEL[item.assessment]}
                            <br />
                            Grund: {item.basis}
                            <br />
                            Prüfung: {item.remedy}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {warning.focusId && onFix && (
            <Button
              variant="outline"
              onClick={() => {
                onFix(warning);
                onClose();
              }}
              className="mt-3 min-h-11 gap-1.5 bg-card text-sm"
            >
              <Crosshair className="h-4 w-4" />
              Im Plan zeigen
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

export function valueWithUnit(value: string | undefined, unit: string | undefined): string {
  if (value === undefined) return '—';
  if (!unit) return value;
  return MEASURED_NUMBER.test(value) ? `${value} ${unit}` : value;
}

export function nextStep(warning: ValidationWarning) {
  // Befunde der Verifikations-Engine bringen ihre Abhilfe mit: Sie kennen die
  // Zahlen (Querschnittsstufe, Nennstrom, Einbauort) und dürfen nicht von
  // einer zweiten, ID-basierten Textzuordnung überschrieben werden.
  if (warning.remedy) return `So löst du es: ${toPlainGerman(warning.remedy)}`;
  if (warning.id.startsWith('missing-fuse'))
    return 'So löst du es: Füge am Anfang der Plusleitung eine passende Sicherung oder einen Sicherungskasten ein.';
  if (warning.id.startsWith('reversed-polarity'))
    return 'So löst du es: Trenne die Kante und verbinde Plus mit Plus sowie Minus mit Minus (Plus↔Minus ist nur zwischen verschiedenen Polaritäten zulässig).';
  if (warning.id.startsWith('inverter-missing-rcd'))
    return 'So löst du es: Setze am Wechselrichter-Ausgang einen FI/LS (RCD, ≤ 30 mA) — im Inspektor des Wechselrichters als vorhanden markieren, sobald verbaut.';
  if (warning.id.startsWith('battery-parallel-chemistry'))
    return 'So löst du es: Trenne die Parallelschaltung und verwende Batterien derselben Chemie (z. B. nur AGM oder nur Gel).';
  // Reihenfolge ist Semantik: Der UNBEKANNT-Fall (`…-window-unknown-…`) darf
  // nicht in den Ratschlag des Überschreitungsfalls fallen. Vorher tat er es
  // (`startsWith('solar-voc-window')` trifft beide) — die Warnung „maximale
  // PV-Eingangsspannung fehlt“ bekam damit die Anleitung „weniger Panels in
  // Serie“, obwohl dem Nutzer ein einziges Eingabefeld fehlte.
  // Der einzige Hinweis ohne eigene Vorgabe fiel in den Auffangtext
  // „Zeige die betroffene Stelle im Plan und ergänze die dort beschriebene
  // Komponente." — die Karte nannte das Feld (`battery.nominalVoltage`) und den
  // Inspektor bereits im Problemtext, die Abhilfe-Zeile wiederholte davon
  // nichts und blieb damit ohne Anweisung.
  if (warning.id.startsWith('mixed-voltage-unknown'))
    return 'So löst du es: Trage die Nennspannung (z. B. 12 V oder 24 V) im Inspektor jeder Batterie ein — ohne sie kann der Plan 12-V- und 24-V-Batterien nicht gegeneinander prüfen.';
  // Reihenfolge ist Semantik: `mixed-voltage-batteries` ist der DEFEKT
  // (kritisch), `mixed-voltage-unknown` die LÜCKE davor (info).
  if (warning.id.startsWith('mixed-voltage-batteries'))
    return 'So löst du es: Führe den Plan auf EINE Nennspannung — ist die Starterbatterie bewusst 12 V und die Aufbaubank 24 V, müssen beide galvanisch getrennt sein (z. B. über einen DC-DC-Ladebooster); diese Trennung gehört als Verbindung in den Plan.';
  if (warning.id.startsWith('solar-voc-window-unknown'))
    return 'So löst du es: Trage im Inspektor des Ladereglers die maximale PV-Eingangsspannung aus dem Datenblatt ein — erst dann wird das Kalt-Voc-Fenster bewertet.';
  if (warning.id.startsWith('solar-voc-window'))
    return 'So löst du es: Reduziere die Anzahl der Panels in Serie oder wähle einen Laderegler mit höherer maximaler PV-Eingangsspannung.';
  if (warning.id.startsWith('solar-voc-uncomputable'))
    return 'So löst du es: Korrigiere den Temperaturkoeffizienten Voc im Panel-Inspektor (für c-Si üblich: −0,20 bis −0,50 %/K).';
  if (warning.id.startsWith('solar-isc-limit-unknown'))
    return 'So löst du es: Trage im Inspektor des Ladereglers unter „Max. PV-Kurzschlussstrom (A)“ den Wert aus dem Datenblatt ein.';
  if (warning.id.startsWith('solar-isc-limit'))
    return 'So löst du es: Reduziere die Anzahl paralleler Solar-Strings (z. B. Module in Serie zu 2s2p verschalten) oder wähle einen Laderegler mit höherem Max. PV-Kurzschlussstrom (A).';
  if (warning.id.startsWith('solar-startup-voltage'))
    return 'So löst du es: Schalte mehrere Solarmodule in Serie (plus → minus), sodass die String-Vmp über der Batteriespannung plus Startspannungs-Offset liegt, oder prüfe im Inspektor des Ladereglers den „Startspannungs-Offset (V)“ anhand des Datenblatts.';
  if (warning.id.startsWith('solar-parallel-mismatch'))
    return 'So löst du es: Bringe alle parallelen Strings am selben MPPT auf dieselbe Modulzahl (Ns) und Spannung oder nutze getrennte MPPT-Regler.';
  if (warning.id.startsWith('solar-topology-ambiguous'))
    return 'So löst du es: Ziehe die Verbindung zwischen den Solarmodulen neu über die expliziten Plus-/Minus-Anschlüsse (plus→minus für Serie, plus→plus / minus→minus für Parallel).';
  // Die Dimensionierungsgrenze des Modells ist 70 mm² (VDE_SIZES) mit 100 A.
  // Der frühere Text („den nächsten Normquerschnitt über 70 mm² wählen“)
  // verwies auf eine Stufe, die es hier nicht gibt — der Nutzer suchte sie.
  if (warning.id.startsWith('thermal-overload'))
    return 'So löst du es: Last reduzieren, die Leitung parallel verlegen (gleiche Länge, gleicher Querschnitt) oder die Systemspannung erhöhen — oberhalb von 70 mm² kennt der Planer keinen Normquerschnitt.';
  if (warning.id.startsWith('fuse-not-possible'))
    return 'So löst du es: Last aufteilen (eigene Leitung je Großverbraucher), Parallelverlegung oder Sammelschiene planen oder die Systemspannung erhöhen (12 V → 24/48 V).';
  if (warning.id.startsWith('cross-section-undersized'))
    return 'So löst du es: Querschnitt im Leitungs-Inspektor auf den geforderten Wert anheben oder die Leitung kürzen (der Spannungsfall hängt an der Länge).';
  if (warning.id.startsWith('drop-not-solvable'))
    return 'So löst du es: Weg kürzen oder Last aufteilen — bei 12 V ist der Spannungsfall-Bedarf hier größer als die Normreihe bis 70 mm² hergibt (24/48 V planen).';
  if (warning.id.startsWith('ac-descriptor-assumed') || warning.id.startsWith('ac-protection-not-modeled'))
    return 'So löst du es: Bauform (LS oder FI/LS), Charakteristik (B/C) und Abschaltvermögen des Schutzorgans im Leitungs-Inspektor eintragen — dann prüft der Plan gegen das echte Gerät statt gegen eine Annahme.';
  if (warning.id.startsWith('solar-voc-missing'))
    return 'So löst du es: Trage im Panel-Inspektor die Leerlaufspannung (Voc) aus dem Datenblatt ein — erst dann kann das Regler-Fenster geprüft werden.';
  if (warning.id.startsWith('solar-overload'))
    return 'So löst du es: Wähle einen Solar-Laderegler mit höherem zulässigem Ladestrom oder reduziere die Solarleistung.';
  if (warning.id === 'battery-capacity')
    return 'So löst du es: Reduziere tägliche Nutzungszeiten, ergänze Solarleistung oder plane mehr nutzbare Batteriekapazität.';
  if (warning.id.includes('inverter-no-minus'))
    return 'So löst du es: Verbinde den Minusanschluss des Wechselrichters mit der Minus-Sammelschiene.';
  if (warning.id.includes('inverter-unprotected'))
    return 'So löst du es: Setze eine eigene passende Sicherung in die Plusleitung zum Wechselrichter.';
  if (warning.id.includes('dcdc-unconnected'))
    return 'So löst du es: Verbinde Eingang mit der Starterseite und Ausgang mit dem abgesicherten Pfad zur Aufbaubatterie.';
  if (warning.id.includes('shunt-bypass'))
    return 'So löst du es: Führe alle Minusleitungen der Aufbaubatterie über den Shunt.';
  // Wechselrichter-Ausgang: kein Planfehler, sondern eine Modellgrenze. Der
  // generische RCD-Text („FI/LS einplanen“) wäre hier falsch — der Plan hat
  // bereits ein RCBO; die Abschaltbedingung steht im Datenblatt des Geräts.
  if (warning.ruleId === 'RCD-005-loop-impedance' && warning.message.includes('inverter-limited'))
    return 'Kein Fehler im Plan: Wechselrichter-Ausgänge sind elektronisch strombegrenzt und werden nicht als TN-Netz bewertet. Die Abschaltbedingung des konkreten Geräts steht im Wechselrichter-Datenblatt.';
  if (warning.id.includes('rcd-'))
    return 'So löst du es: Lass einen zweipoligen FI/LS-Schutz durch eine Elektrofachkraft einplanen.';
  return 'So löst du es: Zeige die betroffene Stelle im Plan und ergänze die dort beschriebene Komponente.';
}

/**
 * Gruppierung der Befunde für die Kopfzeile (Auftrag §17):
 *   - Sicherheitsfehler: kritische Sicherheitsbefunde
 *   - Planungsfehler:    kritische Nicht-Sicherheitsbefunde + alle Warnungen
 *   - Angaben fehlen:    Hinweise (Datenlücken — nie „kritisch“)
 */
function groupCounts(warnings: ValidationWarning[]) {
  let safety = 0;
  let planning = 0;
  let gaps = 0;
  for (const warning of warnings) {
    if (warning.type === 'info') gaps += 1;
    else if (warning.type === 'critical' && warning.category === 'safety') safety += 1;
    else planning += 1;
  }
  return { safety, planning, gaps };
}

export function WarningCenter({ warnings, onFix, includeRouting = true }: WarningCenterProps) {
  // Kabeltrassen-Befunde kommen aus derselben Prüfung wie alles andere: Der
  // Router veröffentlicht seinen Final-Validation-Report, dieses Modul liest
  // ihn. Keine zweite Rechnung, keine zweite Zahl-Plakette.
  const routingStatus = useRoutingStatusView();
  // Im Wasserplan gilt die elektrische Trassenprüfung nicht — dort bleibt der
  // Bericht bei den Planungsbefunden (vorher war auch die Plakette
  // elektrik-only).
  const routingView = includeRouting ? routingStatus : null;
  const findingCounts = usePlannerFindingCounts({ warnings, includeRouting });
  const {
    routingFindings,
    criticalTotal,
    warningishTotal,
    combinedTotal: totalFindings,
    hasRoutingFinding,
  } = findingCounts;
  const [open, setOpen] = useState(false);
  const [autoFixOpen, setAutoFixOpen] = useState(false);
  const [expandedRuleGroups, setExpandedRuleGroups] = useState<Record<string, boolean>>({});
  const dialogId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closePanel = useCallback(() => setOpen(false), []);
  const isInspectorOpen = usePlannerStore((state) => state.isInspectorOpen);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const electricalRevision = usePlannerStore((state) => state.electricalRevision);
  const hasCandidateFixableViolation = useMemo(
    () =>
      warnings.some(
        (warning) =>
          warning.status !== 'incomplete' &&
          !isUnverifiedFinding(warning) &&
          typeof warning.ruleId === 'string' &&
          (AUTO_FIXABLE_RULE_IDS as readonly string[]).includes(warning.ruleId)
      ),
    [warnings]
  );

  // Lazy + pro `electricalRevision` memoisiert: Solange WarningCenter und
  // Korrektur-Vorschau geschlossen sind, laufen keine zusätzlichen
  // `verifyPlan`-Durchläufe (hält die Single-Run-Invariante auf dem Canvas).
  const autoFixContext = useMemo(() => {
    if (
      (!open && !autoFixOpen) ||
      !capabilities.canMutatePlan ||
      viewMode === 'water' ||
      !hasCandidateFixableViolation
    ) {
      return null;
    }
    const state = usePlannerStore.getState();
    const nodes = state.nodes ?? [];
    const edges = state.edges ?? [];
    if (nodes.length === 0 || edges.length === 0) return null;
    const plan = computeAutoFixPlan(nodes, edges, PLANNER_VERIFICATION_OPTIONS);
    return { plan, nodes, edges };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `electricalRevision` erfasst alle elektrischen Graph-Änderungen; verhindert Neuberechnung beim Ziehen.
  }, [
    open,
    autoFixOpen,
    capabilities.canMutatePlan,
    viewMode,
    hasCandidateFixableViolation,
    electricalRevision,
  ]);

  const canOpenAutoFixReview =
    capabilities.canMutatePlan && autoFixContext !== null && autoFixContext.plan.edgeDiffs.length > 0;

  const handleApplyAutoFix = useCallback((patches: readonly AutoFixEdgePatch[]) => {
    const state = usePlannerStore.getState();
    const applied = state.applyAutoFixPlan?.(patches) ?? 0;
    if (applied > 0) {
      state.setPlannerMessage?.({
        type: 'success',
        message:
          applied === 1
            ? '1 Leitungsänderung aus der Korrektur-Vorschau übernommen.'
            : `${applied} Leitungsänderungen aus der Korrektur-Vorschau übernommen.`,
      });
    }
  }, []);
  const sorted = useMemo(
    () => [...warnings].sort((a, b) => SEVERITY_ORDER[a.type] - SEVERITY_ORDER[b.type]),
    [warnings]
  );
  /**
   * B-04: Gleichartige `unprovable`-Datenblatthinweise derselben Prüfregel
   * (z. B. mehrere Class-T- oder Sonder-Sicherungen mit fehlender
   * Hersteller-Auslösekennlinie) werden ab 2 Treffern als aufklappbare
   * Sammelgruppe dargestellt, statt denselben Absatz 10× untereinander zu
   * duplizieren. Kritische Befunde und Warnungen bleiben immer einzeln offen.
   */
  const displayEntries = useMemo(() => {
    type DisplayEntry =
      | { kind: 'single'; warning: ValidationWarning }
      | { kind: 'group'; key: string; warnings: ValidationWarning[] };
    const unprovableBuckets = new Map<string, ValidationWarning[]>();
    for (const warning of sorted) {
      if (warning.type === 'info' && warning.status === 'incomplete' && warning.ruleId) {
        const list = unprovableBuckets.get(warning.ruleId) ?? [];
        list.push(warning);
        unprovableBuckets.set(warning.ruleId, list);
      }
    }
    const emittedGroups = new Set<string>();
    const entries: DisplayEntry[] = [];
    for (const warning of sorted) {
      if (warning.type === 'info' && warning.status === 'incomplete' && warning.ruleId) {
        const bucket = unprovableBuckets.get(warning.ruleId);
        if (bucket && bucket.length >= 2) {
          if (!emittedGroups.has(warning.ruleId)) {
            emittedGroups.add(warning.ruleId);
            entries.push({ kind: 'group', key: warning.ruleId, warnings: bucket });
          }
          continue;
        }
      }
      entries.push({ kind: 'single', warning });
    }
    return entries;
  }, [sorted]);
  const counts = findingCounts;
  const groups = useMemo(() => groupCounts(warnings), [warnings]);
  /**
   * Ursachengruppen der Meldungen (Auftrag Phase 10/11): Die Anzeige ordnet
   * gleichartige Befunde zusammen, ohne sie zu verstecken — jeder Befund
   * bleibt eine eigene Karte mit eigenen Zahlen.
   */
  const rootCauses = useMemo(() => {
    const map = new Map<string, { rootCauseId: string; findingCount: number; affectedEdges: string[] }>();
    for (const warning of warnings) {
      const id = warning.rootCauseId;
      if (typeof id !== 'string' || id === '') continue;
      const entry = map.get(id) ?? { rootCauseId: id, findingCount: 0, affectedEdges: [] };
      entry.findingCount += 1;
      if (warning.focusType === 'edge' && warning.focusId) entry.affectedEdges.push(warning.focusId);
      map.set(id, entry);
    }
    return map;
  }, [warnings]);

  useEffect(() => {
    const openPanel = () => setOpen(true);
    window.addEventListener('open-warning-center', openPanel);
    return () => window.removeEventListener('open-warning-center', openPanel);
  }, []);

  // AUDIT T1 (react-hooks/set-state-in-effect): „Keine Befunde -> Popover zu“
  // zur Render-Zeit statt in einem zweiten Commit.
  const [syncedFindingCount, setSyncedFindingCount] = useState(totalFindings);
  if (syncedFindingCount !== totalFindings) {
    setSyncedFindingCount(totalFindings);
    if (warnings.length === 0 && !hasRoutingFinding) setOpen(false);
  }

  // A6 (Screenreader): Die Live-Region steht VOR den Verzweigungen. Vorher
  // mountete sie erst hinter dem Early-Return für „keine Hinweise“ — ein neu
  // hinzugekommener kritischer Warnhinweis wurde dadurch nie angesagt, weil
  // der Knoten mit seinem Inhalt zusammen erschien statt seinen Inhalt zu
  // wechseln.
  const liveRegion = (
    <span className="sr-only" role="status" aria-live="polite">
      {warnings.length === 0 && !hasRoutingFinding
        ? 'Keine Prüfhinweise im Plan.'
        : `${warnings.length} Prüfhinweise im Plan${
            counts.critical > 0 ? `, davon ${counts.critical} kritisch` : ''
          }${hasRoutingFinding ? `, ${routingFindings} im Kabelrouting` : ''}.`}
    </span>
  );

  // „Keine Hinweise“ gilt nur, wenn wirklich NICHTS offen ist — auch keine
  // Kabeltrassen-Regelverletzung. Vorher hätte ein Plan mit 0 Warnungen und 2
  // Trassenverletzungen hier „Keine Hinweise“ gezeigt.
  if (warnings.length === 0 && !hasRoutingFinding) {
    return (
      <>
        {liveRegion}
        <span className="hidden min-h-11 items-center gap-1 rounded border border-chrome-ok bg-chrome-ok/10 px-3 text-xs font-semibold text-chrome-ok md:inline-flex">
          <Check className="h-4 w-4" />
          Keine Hinweise
        </span>
      </>
    );
  }

  const topType: ValidationWarning['type'] =
    criticalTotal > 0 ? 'critical' : warningishTotal > 0 ? 'warning' : 'info';

  /**
   * A5 (Schwere ohne Farbe) bleibt: Die Schwere steht als Wort da.
   *
   * Neu ist, dass die Zahl davor nicht mehr lügt. Vorher stand im Abzeichen
   * `warnings.length` mit dem Wort der schwersten Stufe — bei 18 Hinweisen und
   * 14 kritischen las man **„18 Kritisch“**, während die Leiste darunter
   * „14 kritische Probleme offen“ sagte. Zwei Zahlen für dieselbe Eigenschaft,
   * beide als „kritisch“ beschriftet. Jetzt nennt das Abzeichen die kritische
   * Zahl und dahinter die Gesamtzahl, und nur wenn nichts kritisch ist, steht
   * dort die Gesamtzahl mit der Schwere-Wortwahl der schwersten Stufe.
   */
  const badgeLabel = (() => {
    if (criticalTotal > 0) {
      return criticalTotal < totalFindings
        ? `${criticalTotal} von ${totalFindings} kritisch`
        : `${criticalTotal} kritisch`;
    }
    // Sobald Kabeltrassen-Befunde mitzählen, nennt das Abzeichen die
    // Gesamtzahl als „Befunde“ — „20 Warnungen“ wäre falsch, sobald darunter
    // Layout-Verletzungen sind, und „Warnungen + Regelverletzungen“ passt nicht
    // in die Leiste. Die Aufteilung steht im `aria-label` und im Bericht.
    if (hasRoutingFinding) {
      return totalFindings === 1 ? '1 Befund' : `${totalFindings} Befunde`;
    }
    if (topType === 'warning') {
      return warnings.length === 1 ? '1 Warnung' : `${warnings.length} Warnungen`;
    }
    return warnings.length === 1 ? '1 Hinweis' : `${warnings.length} Hinweise`;
  })();

  const portalTarget =
    open && typeof document !== 'undefined'
      ? (document.querySelector('.planner-shell') ?? document.body)
      : null;

  return (
    <div className="de-warning-center relative" ref={containerRef}>
      {liveRegion}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={dialogId}
        // Der Name war ein Satz mit drei Zahlen („24 Prüfhinweise anzeigen,
        // davon 0 kritisch") — Vorlesewerkzeuge lasen ihn vor jedem Wechsel
        // mit. Jetzt: sichtbare Beschriftung (Zahl + Schwere) plus Aktion. Die
        // sichtbare Beschriftung bleibt im Namen enthalten — sonst ließe sich
        // der Knopf per Sprachsteuerung nicht mehr über seinen Text aufrufen
        // (WCAG 2.5.3 „Label in Name").
        aria-label={`${badgeLabel} — Planungsprüfung öffnen${
          hasRoutingFinding
            ? `, davon ${routingFindings} im Kabelrouting`
            : routingView
              ? `; ${routingView.label}`
              : ''
        }`}
        // Ghost-Knopf (Designkonzept 2026-10, Planer-Regel 3): Zahl in
        // --text-high, Symbol in der Statusfarbe, keine gefüllte Pille.
        className="flex min-h-11 items-center gap-1.5 rounded border border-control-border bg-surface-raised px-2 text-xs font-semibold text-ink shadow-none transition-colors duration-150 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-oxide focus-visible:ring-offset-2 focus-visible:outline-none md:px-3"
      >
        {topType === 'critical' ? (
          <OctagonAlert className={`h-4 w-4 ${TYPE_STYLES[topType].badge}`} aria-hidden="true" />
        ) : topType === 'warning' ? (
          <AlertTriangle className={`h-4 w-4 ${TYPE_STYLES[topType].badge}`} aria-hidden="true" />
        ) : (
          <Info className={`h-4 w-4 ${TYPE_STYLES[topType].badge}`} aria-hidden="true" />
        )}
        <span className="cad-warn-chip__text whitespace-nowrap">{badgeLabel}</span>
        {/* Kompakt: Der vollständige Satz („14 von 24 kritisch“) braucht
            ~190 px und verdrängt in der 44-px-Werkzeugleiste die Aktionsgruppe.
            Unter 1400 px zeigt die Leiste nur die Zahl der schwersten Stufe; die
            vollständige Aussage tragen `aria-label` und der Dialog.
            Die Ziffer steht als CSS-Inhalt (`::after`, `data-compact`) an einem
            Element **ohne Textknoten**: `textContent` der Leiste bleibt damit
            der vollständige Satz — genau der Vertrag, den
            `WarningCenter.test.tsx` festhält („2 von 3 kritisch“). */}
        <span
          className="cad-warn-chip__count whitespace-nowrap tabular-nums"
          data-compact={criticalTotal > 0 ? criticalTotal : totalFindings}
          aria-hidden="true"
        />
        <ChevronDown
          className={`hidden h-4 w-4 transition-transform md:block ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <AccessibleDialog
        open={open}
        onClose={closePanel}
        ariaLabel="Planungsprüfung"
        dialogId={dialogId}
        portalContainer={portalTarget ?? undefined}
        unstyledPanel
        hideHeader
        preventScroll
        lockBodyScroll={false}
        backdropButtonClassName="planner-sheet-backdrop"
        backdropLabel="Prüfliste zuklappen"
        returnFocusRef={triggerRef}
        panelRef={panelRef}
        // Am Abzeichen verankert läge die Prüfliste außerhalb des Fensters:
        // schmal sitzt das Abzeichen nicht am rechten Rand (gemessen: 375 px
        // ⇒ linke Kante −68 px), breit steht in der Statuszeile direkt unter
        // dem Abzeichen nur wenig Höhe zur Verfügung (gemessen: 1440 px ⇒
        // Unterkante 1292 px bei 900 px Fenster). Über das Portal verlässt
        // der Dialog den Stapelkontext von `.cad-toolbar` (z-chrome) und
        // rückt ab 1280 px neben den angedockten Inspector.
        className={`planner-warning-dialog fixed inset-x-2 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-sheet flex max-h-[60dvh] min-w-0 flex-col overflow-hidden overscroll-contain rounded border border-rule-strong bg-card shadow-[var(--cad-shadow-overlay)] focus:outline-none md:inset-x-auto md:top-[6.25rem] md:right-3 md:bottom-auto md:max-h-[min(32rem,calc(100dvh-7.5rem))] md:w-96 ${
          isInspectorOpen ? 'planner-warning-dialog--inspector-open' : ''
        }`}
      >
        <div className="planner-layer-header sticky top-0 z-10">
          <div>
            <h3 className="text-sm font-bold text-foreground">Planungsprüfung</h3>
            {/* Urteilszeile (Auftrag §17): kritisch = nur severity critical. */}
            <p
              className={`text-xs font-semibold ${counts.critical > 0 ? 'text-warn-critical' : 'text-moss'}`}
            >
              {counts.critical > 0 ? 'Anlage nicht sicher' : 'Keine kritischen Fehler'}
            </p>
            {/* Gruppierung: Sicherheit / Planung / fehlende Angaben. */}
            {/* Nachtest Bug 4: Zwei Zählerzeilen mit Fachworten
                  („verletzt“, „ohne ausreichende Angaben“) verwirrten mehr,
                  als sie erklärten. Eine Zeile, Klartext, dieselben Zahlen
                  wie die Karten darunter. */}
            {warnings.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {groups.safety + groups.planning} Probleme · {groups.gaps}× Angaben fehlen
              </p>
            ) : (
              // Kein Planungsbefund, aber eine Trassen-Regelverletzung: Die
              // Zeile „0 Probleme · 0× Angaben fehlen“ wäre eine Aussage über
              // die falsche Hälfte des Berichts.
              <p className="text-xs text-muted-foreground">{routingView?.label ?? 'Keine Planungsbefunde'}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus({ preventScroll: true });
            }}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Prüfhinweise schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {canOpenAutoFixReview && (
          <div className="border-b border-rule bg-surface-raised px-3 py-2">
            <Button
              type="button"
              variant="outline"
              data-testid="open-auto-fix-review"
              onClick={() => {
                setOpen(false);
                setAutoFixOpen(true);
              }}
              className="min-h-11 w-full justify-center gap-2 text-xs font-semibold"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Korrektur-Vorschau öffnen
            </Button>
          </div>
        )}

        {routingView && (
          <div className="border-b border-rule px-3 py-2">
            <RoutingStatusSummary view={routingView} />
          </div>
        )}

        <ul
          data-testid="warning-sheet-body"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
        >
          {displayEntries.map((entry) => {
            if (entry.kind === 'single') {
              const { warning } = entry;
              return (
                <FindingCard
                  key={warning.id}
                  warning={warning}
                  {...(warning.rootCauseId !== undefined && rootCauses.has(warning.rootCauseId)
                    ? { rootCause: rootCauses.get(warning.rootCauseId)! }
                    : {})}
                  onFix={onFix}
                  onClose={() => setOpen(false)}
                />
              );
            }
            const representative = entry.warnings[0]!;
            const isExpanded = Boolean(expandedRuleGroups[entry.key]);
            return (
              <li
                key={`group-${entry.key}`}
                data-testid={`warning-group-${entry.key}`}
                className="rounded border border-l-4 border-border border-l-muted-foreground bg-accent p-3 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground">
                      {entry.warnings.length}× gleichartiger Hinweis
                    </span>
                    <p className="mt-1 font-bold text-foreground">
                      {representative.title ? toPlainGerman(representative.title) : representative.message}
                    </p>
                    {!isExpanded && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {toPlainGerman(representative.message)}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs font-medium text-foreground">{nextStep(representative)}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedRuleGroups((prev) => ({ ...prev, [entry.key]: !prev[entry.key] }))
                  }
                  aria-expanded={isExpanded}
                  className="mt-2 inline-flex min-h-11 items-center gap-1 rounded border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {isExpanded
                    ? 'Einzelne Leitungen einklappen'
                    : `Alle ${entry.warnings.length} betroffenen Stellen einzeln anzeigen`}
                </button>
                {isExpanded && (
                  <ul className="mt-2 flex flex-col gap-2 border-t border-border pt-2">
                    {entry.warnings.map((warning) => (
                      <FindingCard
                        key={warning.id}
                        warning={warning}
                        {...(warning.rootCauseId !== undefined && rootCauses.has(warning.rootCauseId)
                          ? { rootCause: rootCauses.get(warning.rootCauseId)! }
                          : {})}
                        onFix={onFix}
                        onClose={() => setOpen(false)}
                      />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </AccessibleDialog>

      <AutoFixReviewDialog
        open={autoFixOpen && capabilities.canMutatePlan}
        onClose={() => setAutoFixOpen(false)}
        plan={autoFixContext?.plan ?? null}
        nodes={autoFixContext?.nodes ?? []}
        edges={autoFixContext?.edges ?? []}
        canMutatePlan={capabilities.canMutatePlan}
        onApply={handleApplyAutoFix}
      />
    </div>
  );
}
