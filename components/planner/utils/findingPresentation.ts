import type { ValidationWarning } from '../hooks/useLiveValidation';
import { toPlainGerman } from './plainGerman';

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\uFE0F]/gu;

const FINDING_SEVERITY_ORDER: Record<ValidationWarning['type'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export type FindingDisplayEntry =
  | { kind: 'single'; warning: ValidationWarning }
  | { kind: 'group'; key: string; warnings: ValidationWarning[] };

export function toPlainFindingText(message: string): string {
  return toPlainGerman(
    message
      .replace(EMOJI_PATTERN, '')
      .replace(/^\s*(Kritisch|Hinweis|Warnung|Tipp)\s*:\s*/i, '')
      .trim()
  );
}

export function sortFindingsBySeverity(warnings: readonly ValidationWarning[]): ValidationWarning[] {
  return [...warnings].sort((a, b) => FINDING_SEVERITY_ORDER[a.type] - FINDING_SEVERITY_ORDER[b.type]);
}

/**
 * B-04: Gleichartige `unprovable`-Datenblatthinweise derselben Prüfregel
 * (z. B. mehrere Class-T- oder Sonder-Sicherungen mit fehlender
 * Hersteller-Auslösekennlinie) werden ab 2 Treffern als aufklappbare
 * Sammelgruppe dargestellt, statt denselben Absatz 10× untereinander zu
 * duplizieren. Kritische Befunde und Warnungen bleiben immer einzeln offen.
 */
export function buildFindingDisplayEntries(warnings: readonly ValidationWarning[]): FindingDisplayEntry[] {
  const sorted = sortFindingsBySeverity(warnings);
  const unprovableBuckets = new Map<string, ValidationWarning[]>();
  for (const warning of sorted) {
    if (warning.type === 'info' && warning.status === 'incomplete' && warning.ruleId) {
      const list = unprovableBuckets.get(warning.ruleId) ?? [];
      list.push(warning);
      unprovableBuckets.set(warning.ruleId, list);
    }
  }
  const emittedGroups = new Set<string>();
  const entries: FindingDisplayEntry[] = [];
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
}

export function nextStep(warning: ValidationWarning): string {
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
