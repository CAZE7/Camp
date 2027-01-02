/**
 * lib/verify/rules.ts — DIE REGELMATRIX.
 *
 * Jede Regel der Engine steht hier genau einmal, mit:
 *   - Anforderung (Klartext) und ihrer **Quelle** (`standard`, `clause`,
 *     `provenance`) — die Herkunft der ANFORDERUNG,
 *   - der Herkunft des TESTS (`testProvenance`) — denn eine belegte
 *     Anforderung kann mit einem Modellwert geprüft werden (und umgekehrt),
 *   - dem **formalen Test** (Prädikat über dem Konduktionsgraphen),
 *   - dem **Abbruchkriterium** (was als Gegenbeispiel zählt),
 *   - Schwere, Befundart, Mindestprofil und Geltungsbereich.
 *
 * Warum eine Matrix und nicht Kommentare in den Prüffunktionen?
 *   1. Der Report muss zu jedem Befund Norm + Klausel + Herkunft nennen
 *      können — ohne sie im Prüfcode zu duplizieren.
 *   2. Ein Test (`rules.test.ts`) erzwingt, dass zu jeder Regel-ID genau ein
 *      Eintrag existiert UND dass jede deklarierte Regel von einer
 *      Implementierung ausgeführt wird. Eine Regel ohne Prüfung wäre eine
 *      Behauptung; eine Prüfung ohne Regel wäre eine undokumentierte Politik.
 *   3. Das Profil (`VerificationProfile`) filtert über `provenance`: Ein
 *      `NORM_CORE`-Lauf prüft NUR belegte Anforderungen und nennt die
 *      übersprungenen Regeln im Report.
 *
 * Norm-Disziplin (AGENTS.md §5: „Nie eine VDE-/Normaussage erfinden“):
 * Klauselnummern stehen nur dort, wo sie im Repo bereits belegt sind oder im
 * Wortlaut über eine Sekundärquelle vorliegen. Sonst steht `clause: null` und
 * die Einschränkung in `limitation`.
 */

import { EBL_TRENNRELAIS_MODES } from '../domain/electroblock';
import { RCD_SELECTIVITY_RATIO_HEURISTIC } from './physics';
import {
  VERIFICATION_PROFILES,
  type InstallationContext,
  type PassNumber,
  type Provenance,
  type RuleId,
  type VerificationProfile,
  type VerificationSeverity,
  type FindingKind,
} from './types';

/** Deklaration einer Regel (maschinenlesbar + lesbar). */
export interface RuleSpec {
  id: RuleId;
  pass: PassNumber;
  title: string;
  /** Anforderung in Worten (ein Satz, keine Paragrafenprosa). */
  requirement: string;
  standard: string;
  /** Klausel/Abschnitt — `null`, wenn nicht belegt (nie geraten). */
  clause: string | null;
  /** Herkunft der Anforderung. */
  provenance: Provenance;
  /** Herkunft der Zahl/Formel, mit der geprüft wird (§8.3-Praxis: oft Modellwert). */
  testProvenance: Provenance;
  /** Formales Prädikat über dem Konduktionsgraphen. */
  formalTest: string;
  /** Abbruchkriterium / Gegenbeispiel. */
  abortCriterion: string;
  severity: VerificationSeverity;
  defaultKind: FindingKind;
  /** Mindestprofil, ab dem die Regel angewandt wird. */
  profile: VerificationProfile;
  /** Installationskontexte, in denen die Regel gilt. */
  contexts: readonly InstallationContext[];
  /** Einschränkung der Aussagekraft (Pflicht bei `UNVERIFIED`/Modellwerten). */
  limitation?: string;
}

const ALL_CONTEXTS: readonly InstallationContext[] = ['VEHICLE', 'MARINE', 'STATIONARY'];
const CRAFT_CONTEXTS: readonly InstallationContext[] = ['VEHICLE', 'MARINE'];
const PASSING_EBL_TRENNRELAIS_MODES = EBL_TRENNRELAIS_MODES.filter((mode) => mode !== 'active')
  .map((mode) => `'${mode}'`)
  .join(', ');

/**
 * Die vollständige Regelmatrix. Reihenfolge = Pass-Reihenfolge; innerhalb
 * eines Passes in Prüfreihenfolge (die Pipeline nutzt diese Ordnung).
 */
export const RULE_MATRIX: readonly RuleSpec[] = [
  // ────────────────────────────────────────────────────────────────────────
  // PASS 1 — Syntax & Connectivity Gate
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'SYN-001-dangling-endpoint',
    pass: 1,
    title: 'Leitung ohne Endknoten',
    requirement: 'Jede Leitung muss an beiden Enden an einem existierenden Bauteil angeschlossen sein.',
    standard: 'CAMP-Datenmodell (Kanten-Integrität)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E: source(e) ∈ V ∧ target(e) ∈ V',
    abortCriterion:
      '∃ Kante mit fehlendem Endknoten → FAIL (CRITICAL_SAFETY: die Leitung ist nicht bewertbar)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Import-/Altpläne können verwaiste Kanten enthalten; sie werden namentlich gemeldet, nicht ausgelassen.',
  },
  {
    id: 'SYN-002-unmodeled-component',
    pass: 1,
    title: 'Bauteil ohne Modellverhalten',
    requirement:
      'Jedes elektrisch berührte Bauteil muss eine Verhaltensklasse (Quelle/Last/Schutz/Messung/Referenz) haben.',
    standard: 'CAMP-Modell (componentBehavior)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ v ∈ V(elektr. Kanten): behavior(v) ≠ UNKNOWN',
    abortCriterion: '∃ Bauteil mit UNKNOWN-Verhalten an einer elektrischen Kante → UNPROVABLE',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'UNVERIFIABLE',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Die Liste der Bauteiltypen ist ein Vertrag mit der Registry. Ein NEUER Typ ist bis zur Aufnahme ein Datenloch — bewusst kein „unbekannt ⇒ DC“-Fallback.',
  },
  {
    id: 'SYN-003-unknown-port',
    pass: 1,
    title: 'Unbekannter Anschluss (Handle)',
    requirement:
      'Jeder Kantenendpunkt muss ein vom Bauteil deklariertes Handle sein — sonst ist Domäne/Polarität geraten.',
    standard: 'CAMP-Modell (Handle-Verzeichnis der Registry)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E: handle(e) ∈ handles(type(source(e))) ∪ handles(type(target(e)))',
    abortCriterion: '∃ Handle außerhalb der Deklaration → UNPROVABLE für diese Kante',
    severity: 'CODE_VIOLATION',
    defaultKind: 'UNVERIFIABLE',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
  },
  {
    id: 'SYN-004-domain-crossing',
    pass: 1,
    title: 'Leitung über Domänengrenzen',
    requirement:
      'Eine Leitung darf keine zwei unterschiedlichen Domänenklassen verbinden (DC-Kleinspannung ↔ 230 V AC).',
    standard: 'CAMP-Modell (getEdgeDomain/getHandleDomain — eine Domänen-Autorität)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E: domainClass(port_from(e)) = domainClass(port_to(e))',
    abortCriterion:
      '∃ Leitung zwischen DC_ELV und AC_LV → FAIL (CRITICAL_SAFETY: Einspeisung von Netzspannung in den Kleinspannungskreis)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
  },

  // ────────────────────────────────────────────────────────────────────────
  // PASS 2 — Domain-, Polaritäts- und Topologie-Invarianten
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'DOM-001-polarity-cross',
    pass: 2,
    title: 'Polaritätskreuz (Plus auf Minus)',
    requirement: 'Im DC-Kreis darf keine Leitung Plus direkt mit Minus verbinden.',
    standard: 'CAMP-Modell (Polaritätsregeln) + physikalische Kurzschlussfreiheit',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E_DC: ¬(polarity(from) = positive ∧ polarity(to) = negative)',
    abortCriterion: '∃ Kante positive↔negative → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Serienverschaltung zweier Solarmodule sowie deklarierter Reihen- oder Reihe-Parallel-Batteriebänke (gleiche Bank, Chemie und Nennspannung) sind die einzigen zulässigen Ausnahmen — sie werden explizit geprüft.',
  },
  {
    id: 'DOM-002-positive-to-reference',
    pass: 2,
    title: 'Plus direkt auf Masse/Schutzleiter',
    requirement: 'Der positive Leiter darf nie direkt auf Chassis-Masse oder Schutzleiter geführt werden.',
    standard: 'CAMP-Modell (Referenzsystem) + physikalische Kurzschlussfreiheit',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E: ¬(polarity(from) = positive ∧ polarity(to) ∈ {negative, protective-earth})',
    abortCriterion: '∃ Kante positive↔Masse/PE → FAIL (CRITICAL_SAFETY: satter Kurzschluss über Karosserie)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
  },
  {
    id: 'TOPO-001-short-path',
    pass: 2,
    title: 'Kurzschlusspfad ohne Last',
    requirement:
      'Ein Pfad vom positiven Pol (oder einer DC-Plus-Schiene) darf den negativen Pol bzw. die Masse nur über eine definierte Last oder ein Schutzorgan erreichen.',
    standard: 'CAMP-Modell (Graph-Invariante) + physikalische Kurzschlussfreiheit',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest:
      '¬∃ Pfad v⁺ ⇝ v⁻/Masse mit (∀ u ∈ Pfad∖{Endpunkte}: behavior(u) = PASSIVE) ∧ (∀ e ∈ Pfad: protection(e) = ∅)',
    abortCriterion: '∃ Pfad ohne Last und ohne Schutzorgan → FAIL (CRITICAL_SAFETY), Gegenbeispiel = Pfad',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Das Prädikat ist eine FALSIFIKATION im modellierten Graphen: PASS heißt „kein Gegenbeispiel gefunden“, nicht „formal bewiesen“ — der Plan ist ein Einleiter-Modell (s. limitations im Report).',
  },
  {
    id: 'TOPO-002-shunt-direct-bypass',
    pass: 2,
    title: 'Shunt direkt umgangen',
    requirement:
      'Kein Verbraucher darf direkt (in einer Kante) am Batterie-Minuspol hängen, wenn ein Messshunt die Minusseite führt.',
    standard: 'CAMP-Modell (Shunt-Messseite BAT−/LOAD−)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E_minus: ¬(endpoint(e) = battery.minus ∧ other.endpoint ∈ LOAD)',
    abortCriterion: '∃ Direktkante Batterie-Minus ↔ Verbraucher → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Startbatterien (Ladebooster-Starterseite) sind ausgenommen, weil ihr Minus fachgerecht nicht über den Aufbau-Shunt läuft — die Rolle muss dafür im Plan gesetzt sein.',
  },
  {
    id: 'TOPO-003-shunt-cut',
    pass: 2,
    title: 'Sammelminusläufe umgehen die Messseite',
    requirement:
      'Alle negativen Lastrückströme müssen durch die Messseite (LOAD−) des Shunts fließen — die Messseite ist eine Trennebene zwischen Batterieminus und allen Verbrauchern.',
    standard: 'CAMP-Modell (Shunt-Invariante)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest:
      'G_minus∖{BAT−,LOAD−}: keine Kante zwischen Batterieknoten B (Aufbau) und Lastknoten L im Restgraphen',
    abortCriterion:
      '∃ Pfad B ⇝ L ohne Durchlaufen der Shunt-Terminals → FAIL (CRITICAL_SAFETY), Gegenbeispiel = Pfad',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Die Prüfung setzt voraus, dass der Shunt seine Messseiten über die Handles `minus` (target = BAT−) und `minus` (source = LOAD−) deklariert (Registry-Vertrag).',
  },
  {
    id: 'TOPO-004-ground-loop',
    pass: 2,
    title: 'Geschlossene Masse-/Schutzleiterschleife',
    requirement:
      'Der Referenzleiter (Chassis/PE/DC-Minus) ist als Sternpunkt zu führen — geschlossene Schleifen sind unzulässig.',
    standard: 'CAMP-Modell (Referenzsystem), Fachpraxis Einpunkt-Masse',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'G_ref ist ein Wald (∄ Zyklus über Referenzknoten)',
    abortCriterion: '∃ Zyklus unter ≥ 2 verschiedenen Referenzknoten → FAIL, Gegenbeispiel = Zyklus',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'KEIN Normzitat: Die Einpunkt-Masse ist eine dokumentierte Konstruktionsregel (vermeidet Ausgleichsströme, Korrosion und FI-Fehlauslösungen). Ein zweiter Massepunkt ist nicht per se verboten — er wird hier gemeldet und begründet.',
  },
  {
    id: 'TOPO-005-fluid-electrical-bridge',
    pass: 2,
    title: 'Leitung zwischen Fluidik und Elektrik',
    requirement: 'Ein Fluidikkreis (Wasser/Gas) darf nicht über einen elektrischen Leiter geführt werden.',
    standard: 'CAMP-Datenmodell (getrennte Domänen)',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest: '∀ e ∈ E: ¬(class(from) = FLUID ∧ class(to) ∈ {DC_ELV, AC_LV})',
    abortCriterion: '∃ Kante FLUID ↔ elektrisch → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
  },
  {
    id: 'TOPO-006-dc-return-path',
    pass: 2,
    title: 'DC-Rückleiter unterbrochen (offener Stromkreis)',
    requirement:
      'Jeder positiv versorgte DC-Verbraucher oder DC-Wandler mit modelliertem Minusanschluss muss über einen geschlossenen Rückpfad (Minusleitung oder Fahrzeugmasse) den Minuspol einer DC-Quelle erreichen.',
    standard: 'CAMP-Modell (Graph-Invariante) + physikalische Stromkreisschließung',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest:
      '∀ v ∈ (LOAD ∪ CONVERTER)_DC mit modelliertem Minusport: (∃ Pfad Quelle⁺ ⇝ v⁺) ⇒ (∃ Pfad v⁻ ⇝ Quelle⁻ im PortGraph)',
    abortCriterion:
      '∃ positiv versorgter DC-Verbraucher/Wandler mit Minusanschluss ohne Rückpfad zum DC-Quellen-Minuspol → FAIL (CODE_VIOLATION)',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Zweige ohne modellierte Minusleitung folgen dem Einleiter-Modell (ENGINE_LIMITATIONS) und werden von dieser Prüfung nicht erfasst.',
  },
  {
    id: 'TOPO-007-ebl-trennrelais-loop',
    pass: 2,
    title: 'EBL-Trennrelais parallel zum Ladebooster aktiv',
    requirement:
      'Bei Einbau eines DC-DC-Ladeboosters an einem Werks-Elektroblock (EBL) muss das interne Trennrelais stillgelegt oder der Booster in die Starter-Zuleitung eingeschleift werden.',
    standard: 'Herstellervorgabe (EBL-/Booster-Handbuch)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'DERIVED',
    formalTest: `∀ ebl ∈ EBL: (hasInternalTrennrelais(ebl) ∧ ¬trennrelaisDisabled(ebl) ∧ trennrelaisMode = 'active') ⇒ ¬∃ booster ∈ DC_DC (trennrelaisMode ∈ {${PASSING_EBL_TRENNRELAIS_MODES}} bestehen)`,
    abortCriterion:
      "Aktives internes EBL-Trennrelais (trennrelaisMode = 'active', nicht stillgelegt/eingeschleift) bei vorhandenem DC-DC-Ladebooster → FAIL (CRITICAL_SAFETY: Rückstrom-/Parallelschleife)",
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'KEIN Normzitat: Die Regel basiert auf Hersteller-Einbauanleitungen für EBL-Umrüstungen (z. B. Schaudt, CBE, Nordelettronica). Konkrete Stecker-Pinbelegungen und Sicherungsplätze sind ausschließlich dem jeweiligen Herstellerhandbuch zu entnehmen.',
  },
  {
    id: 'TOPO-008-ebl-internal-shunt-conflict',
    pass: 2,
    title: 'Konflikt mit internem EBL-Messshunt',
    requirement:
      'Bei einem EBL mit internem Messshunt dürfen externe Batteriemonitore, Wechselrichter oder direkte Ladekreise nicht zu widersprüchlicher oder umgangener Strommessung führen.',
    standard: 'Herstellervorgabe (EBL-Shunt-Handbuch)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'DERIVED',
    formalTest: '∀ ebl ∈ EBL (hasInternalShunt): shuntRouting = internal ⇒ (shunts = ∅ ∧ inverters = ∅)',
    abortCriterion:
      'Interner EBL-Shunt aktiv bei gleichzeitigem externem Shunt oder direktem Wechselrichter/Hochstromkreis → FAIL (CODE_VIOLATION)',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'KEIN Normzitat: Betrifft die korrekte Ladezustands- und Strommessung bei Werks-EBL-Systemen. Für physische Klemmen und Masseführung gilt das Herstellerhandbuch.',
  },

  // ────────────────────────────────────────────────────────────────────────
  // PASS 3 — Strombelastbarkeit & Schutzkoordination
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'AMP-001-ib-in-iz',
    pass: 3,
    title: 'Betriebsstrom ≤ Nennstrom ≤ Belastbarkeit',
    requirement: 'Für jeden Stromkreis gilt I_B ≤ I_n ≤ I_z.',
    standard: 'IEC 60364-4-43 (DIN VDE 0100-430)',
    clause: '§433.1 Bedingung (1)',
    provenance: 'VERIFIED_NORM',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: '∀ Kabel: I_b ≤ I_n (Schutzorgan) ∧ I_n ≤ I_z (Tabellenwert × k_ϑ × k_B)',
    abortCriterion: '∃ Kabel mit I_b > I_n oder I_n > I_z → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'I_z ist der Modellwert aus `VDE_AMPACITY × Korrekturfaktoren` (Verlegeart B2, 30 °C Referenz, PVC). Die Tabelle stammt aus der HAUSinstallation (DIN VDE 0298-4), nicht aus einer geprüften Fahrzeugleitungs-Norm (ISO 6722 / FLRY); Verlegeart und Kabeltyp des konkreten Aufbaus (FLRY/FLR2X, Bündel, Kanal) sind nur als Faktoren abgebildet. Eine Herstellerangabe I_z aus dem Datenblatt übersteuert den Modellwert.',
  },
  {
    id: 'AMP-002-i2-vs-iz',
    pass: 3,
    title: 'Großer Prüfstrom ≤ 1,45 × Belastbarkeit',
    requirement: 'Für jeden Stromkreis gilt I_2 ≤ 1,45 × I_z.',
    standard: 'IEC 60364-4-43 (DIN VDE 0100-430)',
    clause: '§433.1 Bedingung (2)',
    provenance: 'VERIFIED_NORM',
    testProvenance: 'VERIFIED_DATASHEET',
    formalTest: '∀ Kabel mit Schutzorgan: I_2 ≤ 1,45 · I_z',
    abortCriterion: '∃ Kabel mit I_2 > 1,45 · I_z → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'I_2 liefert laut §433.1 der Hersteller bzw. die Produktnorm. Für Class T (UL 248-15, 1,35 × In) und gPV (IEC 60269-6, 1,45 × In) wertet die Engine den Produktnormwert als VERIFIED_NORM aus. Fehlt der Datenblattwert (`i2A`) und fehlt die Bauform (`fuseType`) oder handelt es sich um eine Bolzensicherung ohne belegten Produktnorm-Prüfstrom (MIDI, MEGA, ANL, MRBF), meldet die Engine UNPROVABLE statt zu schätzen.',
  },
  {
    id: 'AMP-003-source-protection-position',
    pass: 3,
    title: 'Leitungsabgangsschutz an der Energiequelle',
    requirement:
      'Jede von einer Energiequelle (Batterie, Sammelschiene, Lichtmaschine) abgehende Leitung muss innerhalb der zulässigen ungeschützten Länge abgesichert sein.',
    standard:
      'Planerinterne Planungsvorgabe 0,2 m; historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); ISO 13297:2020 Clause 12.1 (175 mm, Small Craft); ABYC E-11 (178 mm). Camper-Anwendbarkeit nicht nachgewiesen.',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'DERIVED',
    formalTest: '∀ Kante ab Quelle ohne Schutzorgan: length ≤ 0,2 m ∨ Position(Schutzorgan) ≤ 0,2 m',
    abortCriterion: '∃ ungeschützter Abschnitt > 0,2 m → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      '0,2 m ist keine nachgewiesene Normforderung für Camper: ISO 10133:2000 §8.1 wurde 2012 zurückgezogen, ISO 13297:2020 Clause 12.1 nennt 175 mm für Small Craft und DIN VDE 0100-721 nennt keine Länge. Fehlt die Länge (`edge.data.length`) oder ist sie als Annahme markiert, ist die Aussage nur so gut wie die Annahme — der Report weist das je Befund aus.',
  },
  {
    id: 'AMP-004-breaking-capacity',
    pass: 3,
    title: 'Abschaltvermögen ≥ I_k & DC-Spannungsfestigkeit',
    requirement:
      'Das Schutzorgan muss für die anliegende DC-Spannung zugelassen sein (Batteriekreis: U_max,DC ≥ U_sys; PV-Kreis: U_max,DC ≥ Kalt-Voc, Lichtbogenlöschung) und den prospektiven Kurzschlussstrom am eigenen Einbauort sicher abschalten (Batteriekreis: I_cn ≥ I_k oder qualifizierter vorgelagerter Back-up-Schutz nach IEC 60364-4-43 / DIN VDE 0100-430 Abschnitt 434.5.1; PV-Kreis: I_cn ≥ I_sc).',
    standard:
      'Hersteller-Datenblatt / ABYC E-11 AIC-Tabelle / IEC 60364-4-43 §434.5.1 (CAMP-Modell lib/shortCircuit.ts, lib/electricalGraph/shortCircuitPath.ts & lib/solar.ts)',
    clause: null,
    provenance: 'VERIFIED_DATASHEET',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest:
      '∀ Schutzorgan am eigenen Einbauort (DC: U = U_sys, I_fault = I_k(Schleifenimpedanz); PV: U = Kalt-Voc, I_fault = I_sc): U_max,DC ≥ U ∧ (fuseType gesetzt ⇒ isFuseTypeRatedForCurrent(fuseType, I_n)) ∧ (I_cn(U) ≥ I_fault ∨ qualifizierter Back-up-Schutz nach §434.5.1)',
    abortCriterion:
      '∃ Schutzorgan mit U_max,DC < U ∨ (fuseType gesetzt ∧ ¬isFuseTypeRatedForCurrent(fuseType, I_n)) ∨ (I_cn < I_fault ohne qualifizierten Back-up-Schutz) → FAIL (CRITICAL_SAFETY); Back-up-Schutz ohne Hersteller-I²t-Nachweis, fehlende PV-Voc, fehlendes I_k, DC-Insel-Spannungskonflikt (inkl. DC-DC-Ausgangsspannungskonflikt) oder unentschiedene Banktopologie → UNVERIFIABLE',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Batterie-I_k ist eine standortbezogene Schleifenimpedanz-Schätzung (Bank-Innenwiderstand nach Topologie bei 20 °C, vorgelagerte Plus- und gepaarte Minus-Zuleitungen, lokaler fuseOffset sowie konservative Übergangs-/Vorsicherungs-Pauschalen als MODEL_ASSUMPTION; fehlende Kabelmaße gehen mit 0 Ω ein). Vorgelagerter Back-up-Schutz nach IEC 60364-4-43 Abschnitt 434.5.1 wird als Hinweis (UNVERIFIABLE) angerechnet, ersetzt aber keinen Hersteller-I²t-Nachweis. PV-Kalt-Voc nutzt die dokumentierte Modellannahme −20 °C und −0,35 %/K Standard-Temperaturkoeffizient (lib/solar.ts). Katalog-Bauformen im Modell: Standard-Kfz-Bauformen (ATO/MIDI/MEGA/ANL) gelten konservativ bis 32 V DC, MRBF bis 58 V DC (30–300 A), Class T bis 160 V DC (100–400 A) und gPV (10×38 mm, 1–30 A) bis 1 000 V DC / 10 kA. Explizite Datenblattwerte (`fuseBreakingCapacity`, `fuseMaxVoltageV`) umgehen die Katalog-Nennstromprüfung nur, wenn `fuseType` zuvor geleert wurde.',
  },
  {
    id: 'AMP-005-selectivity',
    pass: 3,
    title: 'Selektivität der Schutzkaskade',
    requirement:
      'Wo Selektivität gefordert ist, muss die vorgelagerte Schutzeinrichtung die nachgelagerte bei einem Fehler nicht mitauslösen.',
    standard: 'IEC 60364-5-53 (DIN VDE 0100-530)',
    clause: '§536',
    provenance: 'VERIFIED_NORM',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest:
      'Datenblatt: I²t_pre-arcing,upstream > I²t_total,downstream @ I_k; ohne Datenblatt: I_n,upstream / I_n,downstream ≥ 1,6',
    abortCriterion:
      '∃ Paar mit widerlegter Selektivität → FAIL (CODE_VIOLATION); ohne Daten beider Geräte → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Das Verhältnis 1,6:1 ist Hersteller-/Fachliteratur für gleichartige Sicherungen (≥ 16 A), KEIN Normzitat. Für LS/LS- und LS/Sicherungs-Paare fordert die Norm Herstellertabellen — ohne sie meldet die Engine UNPROVABLE.',
  },
  {
    id: 'AMP-006-conduit-fill',
    pass: 3,
    title: 'Leerrohr-Füllgrad, Häufung & Trennung',
    requirement:
      'Der Füllgrad eines Leerrohrs/Kanals darf 40 % des Innenquerschnitts nicht überschreiten; gebündelte Stromkreise müssen mit mindestens min(n_Stromkreise, 9) Häufungs-Stromkreisen bewertet werden, und Band II (230 V AC) sowie Band I (DC-Kleinspannung) dürfen nicht ungetrennt im selben Leerrohr liegen.',
    standard: 'DIN VDE 0100-520 (Leerrohr)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'A_Kabel / A_Innenrohr ≤ 0,40 ∧ n_Häufung ≥ min(n_Stromkreise, 9) ∧ ¬(AC_LV ∧ DC_ELV)',
    abortCriterion:
      '∃ Leerrohr mit Füllgrad > 40 % oder gemischtem AC_LV/DC_ELV-Band → FAIL (CODE_VIOLATION); unterbewertete Häufung → FAIL (EFFICIENCY_WARNING)',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Der Füllgrad 40 % ist im Repo als konservative Korrektur eines unbelegten 60-%-Werts dokumentiert (AUDIT NORM-001); die Leerrohr-Innendurchmesser stammen aus DIN EN 61386. Die Häufungsprüfung nutzt VDE_GROUP_FACTORS bis n = 9; eine gemeinsame Führung von 230 V AC und DC wird konservativ beanstandet, da Trennwände oder durchgängige 230-V-Isolationsklassen im Modell nicht hinterlegt sind.',
  },
  {
    id: 'AMP-007-main-switch-ampacity',
    pass: 3,
    title: 'Dauerstrom-Belastbarkeit des Batterie-Hauptschalters',
    requirement:
      'Der maximale Dauerbetriebsstrom über den Batterie-Hauptschalter darf dessen Nennstrom (I_n,Schalter) nicht überschreiten.',
    standard: 'Herstellerangabe Dauerstrom-Belastbarkeit (IEC 60947-3 / DIN VDE 0100-530)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_b,Schalter ≤ I_n,Schalter',
    abortCriterion:
      '∃ Hauptschalter mit I_b > I_n → FAIL (CODE_VIOLATION); fehlender Nennstrom oder fehlender Strom → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Geprüft wird der Dauerbetriebsstrom aus dem Topologie-Strommodell; kurzzeitige Einschaltspitzen (z. B. Wechselrichter-Anlaufstrom) werden nicht gesondert gegen das Kurzzeit-Schaltvermögen geprüft.',
  },
  {
    id: 'AMP-008-transfer-switch-ampacity',
    pass: 3,
    title: 'Dauerstrom-Belastbarkeit der Netzvorrangschaltung (ATS / Kombi-Wechselrichter / Powerstation)',
    requirement:
      'Der AC-Durchleitungs- bzw. Eingangsstrom einer Netzvorrangschaltung (separat oder in Kombi-Wechselrichter bzw. Powerstation integriert) darf deren Nennstrom (transferSwitchAmps) nicht überschreiten.',
    standard:
      'Herstellerangabe Dauerstrom-Belastbarkeit (Netzvorrangschaltung / Kombi-Wechselrichter / Powerstation)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_AC,ATS ≤ I_n,ATS',
    abortCriterion:
      '∃ Netzvorrangschaltung / Kombi-Wechselrichter / Powerstation mit I_AC > transferSwitchAmps → FAIL (CODE_VIOLATION); fehlender Nennstrom oder fehlender AC-Strom → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Geprüft wird der Dauerbetriebsstrom aus dem Topologie-Strommodell (Durchleitung plus integriertes Ladegerät am Landstrom-Eingang); PowerAssist-Boost und kurzzeitige Einschaltspitzen sind nicht Gegenstand dieser Prüfung.',
  },
  {
    id: 'AMP-009-ac-input-limit',
    pass: 3,
    title: 'AC-Eingangslimit des Kombi-Wechselrichters / der Powerstation',
    requirement:
      'Der AC-Landstrom-Eingangsstrom eines Kombi-Wechselrichters oder einer Powerstation (Durchleitung plus Ladegerät) darf das eingestellte AC-Eingangslimit (acInputLimitAmps) nicht überschreiten.',
    standard:
      'Herstellerangabe AC-Eingangsstromgrenze (Kombi-Wechselrichter / Powerstation / Landstrom-Absicherung)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_AC,in ≤ I_limit,AC',
    abortCriterion:
      '∃ Kombi-Wechselrichter / Powerstation mit I_AC,in > acInputLimitAmps → FAIL (CODE_VIOLATION); fehlendes Limit oder unbestimmbarer Eingangsstrom bei angeschlossenem ac_in → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Modelliert den stationären Landstrom-Eingangsstrom als Summe aus 230-V-Durchleitungslast und Lade-Eingangsstrom; dynamische PowerAssist-Unterstützung aus der Batterie wird nicht simuliert.',
  },
  {
    id: 'AMP-010-busbar-ampacity',
    pass: 3,
    title: 'Dauerstrom-Belastbarkeit der DC-Sammelschiene',
    requirement:
      'Der maximale Dauerbetriebsstrom über eine DC-Sammelschiene (ein- oder zweipolig, inkl. integrierter Sicherungsabgänge) oder einen Sicherungsverteiler darf deren Nennstrom (I_n,Schiene) und Sicherungsplätze nicht überschreiten.',
    standard: 'Herstellerangabe Dauerstrom-Belastbarkeit (DC-Sammelschiene / Sicherungsverteiler)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_b,Schiene ≤ I_n,Schiene ∧ (abgesichert ⇒ Abgänge ≤ Sicherungsplätze)',
    abortCriterion:
      '∃ Sammelschiene / Sicherungsverteiler mit I_b > I_n oder belegte Abgänge > Sicherungsplätze → FAIL (CODE_VIOLATION); fehlender Nennstrom, fehlende Abgangssicherung oder unbestimmbarer DC-Strom → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Geprüft wird der Dauerbetriebsstrom aus dem Topologie-Strommodell je Pol (Maximum aus eingehender und ausgehender DC-Stromsumme zur Vermeidung von Doppelzählung; bei zweipoligen Schienen und Sicherungsverteilern das Maximum aus Plus- und Minus-Sammelschiene); kurzzeitige Anlaufspitzen und Gehäuse-Derating werden nicht gesondert modelliert. Einzelne Abgangssicherungen eines Sicherungsverteilers werden zusätzlich über AMP-001 bis AMP-005 geprüft.',
  },
  {
    id: 'AMP-011-shunt-ampacity',
    pass: 3,
    title: 'Dauerstrom-Belastbarkeit des Batterie-Shunts',
    requirement:
      'Der maximale Dauerbetriebsstrom über den Batterie-Shunt darf dessen Nennstrom (I_n,Shunt) nicht überschreiten.',
    standard: 'Herstellerangabe Dauerstrom-Belastbarkeit (Batteriemonitor / Messshunt)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_b,Shunt ≤ I_n,Shunt',
    abortCriterion:
      '∃ Shunt mit I_b > I_n → FAIL (CODE_VIOLATION); fehlender Nennstrom oder unbestimmbarer DC-Strom → UNPROVABLE',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Geprüft wird der Dauerbetriebsstrom aus dem Topologie-Strommodell an Batterie- und Lastseite des Shunts; kurzzeitige Überlastspitzen und thermisches Derating werden nicht gesondert modelliert.',
  },
  {
    id: 'AMP-012-powerstation-dc-out',
    pass: 3,
    title: '12-V-DC-Ausgangsbelastbarkeit der Powerstation',
    requirement:
      'Die Summe der angeschlossenen 12-V-DC-Verbraucherströme am DC-Ausgang einer Powerstation darf deren zulässigen maximalen 12-V-Ausgangsstrom (maxDcOutAmps) nicht überschreiten.',
    standard: 'Herstellerangabe 12-V-DC-Ausgangsstrom (Powerstation)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'I_b,DC-Out ≤ I_max,DC-Out',
    abortCriterion:
      '∃ Powerstation mit I_b,DC-Out > maxDcOutAmps → FAIL (CRITICAL_SAFETY); fehlende oder nicht positive maxDcOutAmps bzw. unbestimmbarer 12-V-Laststrom → UNPROVABLE',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Geprüft wird die Summe der Dauerbetriebsströme aller vom 12-V-DC-Ausgang (dc_out_plus/plus) abgehenden Leitungen aus dem Topologie-Strommodell gegen maxDcOutAmps; kurzzeitige Anlaufströme einzelner Verbraucher werden nicht gesondert modelliert.',
  },

  // ────────────────────────────────────────────────────────────────────────
  // PASS 4 — Spannungsfall & Energiebilanz
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'VDR-001-voltage-drop-edge',
    pass: 4,
    title: 'Spannungsfall einer Leitung',
    requirement:
      'Der Spannungsfall einer Leitung darf das Budget ihrer Lastklasse bzw. Domäne nicht überschreiten (DC: Ladekreise/Sensorik 1 %, Standard 3 %; 230 V AC: 2 %).',
    standard: 'CAMP-Planungsvorgabe ΔU-Budget (DIN VDE 0298-4 enthält keine Spannungsfall-Grenzwerte)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'ΔU = 2·L·I_b·ρ(T)/A; ΔU_% = ΔU/U_n·100 ≤ Budget(Lastklasse)',
    abortCriterion: '∃ Leitung über Budget → FAIL (CODE_VIOLATION); > 4 % → zusätzlich als kritisch gemeldet',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Die Grenzwerte 1 %/3 % (DC) bzw. 2 % (230 V AC) sind Planungsvorgaben (fachüblich), keine Normzitate; ρ(T) wird mit der Leiter-Betriebstemperatur gerechnet.',
  },
  {
    id: 'VDR-002-voltage-drop-path',
    pass: 4,
    title: 'Spannungsfall über den Gesamtpfad',
    requirement:
      'Der kumulierte Spannungsfall von der Quelle bis zum Verbraucher oder Wandlereingang darf das Budget nicht reißen (DC: Ladekreise/Sensorik 1 %, Standard 3 %; 230 V AC: 2 %).',
    standard: 'CAMP-Planungsvorgabe ΔU-Budget',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'Σ ΔU(Pfad Quelle → Last) / U_n · 100 ≤ Budget(Lastklasse)',
    abortCriterion: '∃ Pfad über Budget → FAIL (CODE_VIOLATION), Gegenbeispiel = Pfad',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Kanten ohne Längenangabe machen den Pfadwert UNPROVABLE — der Report nennt die Kante, nicht einen geschätzten Ersatzwert.',
  },
  {
    id: 'PWR-001-energy-balance',
    pass: 4,
    title: 'Energiebilanz (Peukert)',
    requirement:
      'Die nutzbare Batteriekapazität (Peukert-gewichtet) muss den Tagesverbrauch des Plans decken.',
    standard: 'CAMP-Modell (Peukert, lib/peukert.ts)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'C_nutzbar = C_20 · DoD · (I_ref/I)^(k−1) ≥ Σ (P_i · h_i) / U_n',
    abortCriterion: 'C_nutzbar < Tagesverbrauch → EFFICIENCY_WARNING (Verfügbarkeit, nicht Personenschutz)',
    severity: 'EFFICIENCY_WARNING',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Peukert-Exponenten und DoD sind Chemie-Faustwerte (UNVERIFIED), keine Datenblattwerte; die Bilanz ist eine Auslegungshilfe.',
  },

  // ────────────────────────────────────────────────────────────────────────
  // PASS 5 — Erdung & Personenschutz (RCD)
  // ────────────────────────────────────────────────────────────────────────
  {
    id: 'GND-001-chassis-bond-cross-section',
    pass: 5,
    title: 'Querschnitt der Masseanbindung',
    requirement:
      'Die Anbindung an Chassis/Karosserie muss mindestens 16 mm² aufweisen; jeder 230-V-Fahrzeug- oder Bootsplan erfordert einen platzierten und angeschlossenen Massepunkt.',
    standard: 'CAMP-Modell (AutoWire-Mindestanbindung) + Fachpraxis Potentialausgleich',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'DERIVED',
    formalTest:
      '(AC-Quelle im Fahrzeug/Boot ⇒ ∃ Massepunkt ∧ ∃ Massekante) ∧ (∀ Kante mit Massepunkt-Endpunkt: A ≥ 16 mm²)',
    abortCriterion:
      'Fehlender oder unangeschlossener Massepunkt bei 230-V-Anlage im Fahrzeug/Boot oder ∃ Massekante < 16 mm² → FAIL (CODE_VIOLATION)',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      'Der Wert stammt aus der AutoWire-Vorgabe im Repo; DIN VDE 0100-721 setzt für die Potentialausgleichsleitung im Fahrzeug einen Mindestquerschnitt (in der Sekundärliteratur 4 mm² PE-flexibel) — die 16 mm² sind die konservativere Planungsvorgabe. Bei 230-V-Anlagen im Fahrzeug oder Boot schlägt ein fehlender Massepunkt bereits in GND-001 fehl; NET-003 weist zusätzlich den realen PE-Übergangswiderstand und die Abnahme vor Ort als nicht überprüfbar aus.',
  },
  {
    id: 'RCD-001-rcd-deviation',
    pass: 5,
    title: 'Fehlerstromschutz je Stromkreis (≤ 30 mA)',
    requirement:
      'Jeder 230-V-Stromkreis in Caravan/Motorcaravan ist mit einer Fehlerstrom-Schutzeinrichtung ≤ 30 mA zu schützen.',
    standard: 'DIN VDE 0100-721:2019-10 (Caravans und Motorcaravans)',
    clause: null,
    provenance: 'VERIFIED_NORM',
    testProvenance: 'DERIVED',
    formalTest: '∀ AC-Endstromkreis: ∃ RCD (IΔn ≤ 0,03 A) im Pfad von der Einspeisung zur Last',
    abortCriterion: '∃ AC-Stromkreis ohne RCD ≤ 30 mA → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: CRAFT_CONTEXTS,
    limitation:
      'Anforderungstext über zwei unabhängige Sekundärquellen belegt (elektro.net 3/2020 zur 0100-721:2019-10; ABB-RCD-Anwendungshandbuch 2CDC420027B0101 zur 0100-721). Die Klauselnummer ist lizenzbedingt nicht belegt und wird deshalb nicht behauptet.',
  },
  {
    id: 'RCD-002-rcd-type',
    pass: 5,
    title: 'Fehlerstromtyp (A/B)',
    requirement:
      'RCDs sind im Allgemeinen Typ A; bei möglichen glatten Gleichfehlerströmen (Wechselrichter/DC-Fehlerströme) ist Typ B/B+ einzusetzen.',
    standard: 'DIN VDE 0100-721:2019-10 + RCD-Anwendungshandbuch (Typwahl)',
    clause: null,
    provenance: 'VERIFIED_NORM',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'AC-Insel mit Halbleiterquelle ⇒ residualType ∈ {B} ∨ gerätespezifischer Nachweis',
    abortCriterion:
      'Wechselrichter-Insel mit RCD Typ AC → FAIL (CRITICAL_SAFETY); nicht belegter Typ A/F oder fehlende Typangabe → UNVERIFIABLE',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: CRAFT_CONTEXTS,
    limitation:
      'Die Zuordnung „Insel ⇒ glatte Gleichfehlerströme möglich“ ist eine konservative Modellannahme. Das Feld `rcdProofNoSmoothDc` ist am Wechselrichter-Knoten modelliert und erlaubt einen integrierten RCD Typ A oder F mit Herstellernachweis („erzeugt keine glatten Gleichfehlerströme“); ohne Nachweis oder bei Typ A/F auf AC-Leitungen bleibt der Befund UNVERIFIABLE.',
  },
  {
    id: 'RCD-003-rcd-position',
    pass: 5,
    title: 'Kein Abzweig vor der Fehlerstrom-Schutzeinrichtung',
    requirement:
      'Zwischen Einspeisestelle und Eingangsklemmen der RCD darf keine Abzweigung liegen; jeder Endstromkreis muss über die RCD geführt werden.',
    standard: 'DIN VDE 0100-721:2019-10 (Einspeisung/Fehlerstromschutz)',
    clause: null,
    provenance: 'VERIFIED_NORM',
    testProvenance: 'DERIVED',
    formalTest:
      '∀ Last L in AC-Insel: jeder Pfad Einspeisung ⇝ L enthält eine RCD (Beobachtung: Abzweigknoten vor der RCD)',
    abortCriterion: '∃ Last/Knoten, der ohne RCD von der Einspeisung erreichbar ist → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: CRAFT_CONTEXTS,
    limitation:
      'Belegt über den Anforderungstext der Sekundärquelle („Eine Abzweigung zwischen Einspeisestelle und den Eingangsklemmen der RCD ist generell unzulässig“). Gemessen am EINLEITER-Modell: N/PE sind nicht als eigene Kanten abgebildet.',
  },
  {
    id: 'RCD-004-two-pole-switching',
    pass: 5,
    title: 'Zweipolige Abschaltung der Einspeisung',
    requirement:
      'Die Schutzeinrichtung der Landstromeinspeisung muss L und N abschalten (zweipolig) — einpolige Schalter sind für die Einspeisung nicht zulässig.',
    standard: 'Fachpraxis Caravan-Einspeisung (im Repo NICHT klausenbelegt)',
    clause: null,
    provenance: 'UNVERIFIED',
    testProvenance: 'DERIVED',
    formalTest: 'Einspeise-Schutzorgan.poles = 2',
    abortCriterion: '∃ Einspeise-Schutzorgan mit poles = 1 → FAIL (CODE_VIOLATION, nur im Profil PRACTICE)',
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'PRACTICE',
    contexts: CRAFT_CONTEXTS,
    limitation:
      'UNVERIFIED: Die Zweipoligkeit ist über Fachpraxis-/Herstellerliteratur dokumentiert, im Repo aber nicht klausenbelegt. Die Regel läuft deshalb nur im Profil PRACTICE und wird im NORM_CORE-Lauf als übersprungen ausgewiesen.',
  },
  {
    id: 'RCD-005-loop-impedance',
    pass: 5,
    title: 'Abschaltbedingung (Schleifenimpedanz)',
    requirement:
      'Im TN-System muss Z_s · I_a ≤ U_0 gelten, damit die Schutzeinrichtung im Fehlerfall sicher abschaltet.',
    standard: 'IEC 60364-4-41 (DIN VDE 0100-410)',
    clause: '§411.3.2',
    provenance: 'VERIFIED_NORM',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: 'Z_s(Leitung) + Z_vorgelagert ≤ (2/3)·U_0/I_a',
    abortCriterion:
      'Verdikt `fail` oder `breaking-capacity-fail` sowie DC-Sicherung auf 230-V-AC-Leitung → FAIL (CRITICAL_SAFETY); fehlendes Schutzorgan, fehlende Daten, `inverter-limited`, `borderline` oder Annahme-Warnung (`breaking-capacity-reach` / `descriptorAssumed`) → UNVERIFIABLE',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Ohne Angabe ist die vorgelagerte Netzimpedanz eine deklarierte Annahme (0,8 Ω bzw. Niederimpedanz-Grenze 0,15 Ω); ein deklarierter `prospectiveIkA`-Messwert an der Einspeisung überschreibt beide Annahmen (`U_0 / prospectiveIkA`). Wechselrichter-Ausgänge sind elektronisch strombegrenzt und werden als `inverter-limited` (UNVERIFIABLE) geführt, nicht als bestanden.',
  },
  {
    id: 'RCD-006-rcd-selectivity',
    pass: 5,
    title: 'Selektivität der RCD-Kaskade',
    requirement:
      'Bei zwei RCDs in Reihe soll der vorgelagerte selektiv (zeitverzögert) und mindestens dreimal so unempfindlich sein.',
    standard: `Fachpraxis RCD-Selektivität (Verhältnis ${RCD_SELECTIVITY_RATIO_HEURISTIC}:1)`,
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'MODEL_ASSUMPTION',
    formalTest: `upstream.selective = true ∧ IΔn,upstream ≥ ${RCD_SELECTIVITY_RATIO_HEURISTIC} · IΔn,downstream`,
    abortCriterion: `∃ RCD-Paar ohne Selektivität (nicht selektiv oder Verhältnis < ${RCD_SELECTIVITY_RATIO_HEURISTIC}) → FAIL (CODE_VIOLATION)`,
    severity: 'CODE_VIOLATION',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation: `Das ${RCD_SELECTIVITY_RATIO_HEURISTIC}:1-Verhältnis ist Fachpraxis (nicht normbelegt); die Norm fordert die Herstellerprüfung.`,
  },
  {
    id: 'NET-001-pen-forbidden',
    pass: 5,
    title: 'Kein PEN-Leiter in der Fahrzeuginstallation',
    requirement:
      'Die Fahrzeuginstallation ist als TN-S-System auszuführen und darf keinen PEN-Leiter besitzen.',
    standard: 'DIN VDE 0100-708/-721-Kontext (Einspeisung Caravan/Tiny-House)',
    clause: null,
    provenance: 'VERIFIED_NORM',
    testProvenance: 'DERIVED',
    formalTest: 'declaredSystemForm ≠ TN-C ∧ N- und PE-Führung getrennt',
    abortCriterion:
      '∃ Einspeisung mit deklariertem TN-C/PEN ∨ ∃ landstromgespeister Kombi-Wandler mit fester N-PE-Brücke → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Wortlaut-Beleg: „Sie sind als TN-S-System auszuführen und dürfen keinen PEN-Leiter besitzen“ (elektropraktiker.de, Fachartikel zu Installationen in alternativen Wohnkonzepten, abgerufen 2026-09-29).',
  },
  {
    id: 'NET-002-island-fault-loop',
    pass: 5,
    title: 'Fehlerschleife der Wechselrichter-Insel',
    requirement:
      'Ein Wechselrichter mit mehr als einem angeschlossenen Verbraucher bildet ein eigenes Netz; der Fehlerschutz muss dort durch N-PE-Bezug + RCD (I_Δn ≤ 30 mA) oder durch Schutztrennung je Verbraucher sichergestellt sein.',
    standard: 'CAMP-Modell (Insel-Netzform) + RCD-Anwendungshandbuch (Inselbetrieb)',
    clause: null,
    provenance: 'MODEL_ASSUMPTION',
    testProvenance: 'DERIVED',
    formalTest:
      'Insel mit ≥ 2 Lasten ⇒ (neutralEarthBond ∈ {always, dynamic} ∧ RCD mit I_Δn ≤ 30 mA vorhanden) ∨ (je Last eigene Schutztrennung)',
    abortCriterion: 'Insel mit ≥ 2 Lasten ohne N-PE-Bezug oder ohne RCD ≤ 30 mA → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'CAMP_MODEL',
    contexts: ALL_CONTEXTS,
    limitation:
      '`neutralEarthBond` ist ein Datenfeld des Wechselrichters (Datenblatt). Fehlt es, meldet die Engine UNPROVABLE — ein Wechselrichter ohne Angabe wird nicht als „potenzialfrei ⇒ sicher“ angenommen.',
  },
  {
    id: 'NET-003-ac-model-scope',
    pass: 5,
    title: '230-V-Modellgrenzen sind ausgewiesen',
    requirement:
      'Ein Prüfbericht zu einem Plan mit 230-V-Kreisen muss jeden nicht modellierten Gegenstand einzeln als nicht überprüfbar ausweisen und darf keine normgeprüfte Abnahme behaupten.',
    standard: 'CAMP-Modellgrenze (ausdrücklich KEINE Normaussage)',
    clause: null,
    provenance: 'UNVERIFIED',
    testProvenance: 'DERIVED',
    formalTest:
      '∃ Kante mit domain = AC_LV ⇒ ∀ Gruppe ∈ {Leiter/Netzform, Schaltgeräte, Messwerte/Abnahme} ein UNVERIFIABLE-Befund',
    abortCriterion:
      '∃ 230-V-Kreis ohne ausgewiesene Modellgrenzen ⇒ der Bericht wäre eine leere Zusage; ohne 230-V-Kreis ist die Regel nicht anwendbar',
    severity: 'EFFICIENCY_WARNING',
    defaultKind: 'UNVERIFIABLE',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Bewusst auch im NORM_CORE-Profil aktiv: Gerade der strengste Lauf darf nicht wie eine Abnahme aussehen. Diese Regel prüft keine Normforderung, sondern die Reichweite des eigenen Modells — deshalb provenance UNVERIFIED, clause null und kein Klauselzitat. Datengrundlage: docs/AC-230V-MODELLGRENZEN.md. 230-V-Prüfung und Abnahme nur durch qualifiziertes Personal.',
  },
  {
    id: 'NET-004-ac-backfeed',
    pass: 5,
    title: 'Keine parallele 230-V-Einspeisung (Rückspeisungsgefahr)',
    requirement:
      'Kein 230-V-Verbraucher oder Verteilerknoten darf gleichzeitig von zwei oder mehr nicht verriegelten AC-Quellen gespeist werden.',
    standard: 'CAMP-Modell (AC-Quellentrennung) + physikalische Rückspeisungsfreiheit',
    clause: null,
    provenance: 'DERIVED',
    testProvenance: 'DERIVED',
    formalTest:
      '∀ v ∈ V_AC∖V_ATS(interlocked=true): |{s ∈ S_AC : s ⇝ v}| ≤ 1 ∧ ¬∃ e=(u,v) mit role(u)=emit ∧ role(v)=emit',
    abortCriterion:
      '∃ 230-V-Verbraucher, Verteiler oder Quelle mit ≥ 2 nicht verriegelten speisenden AC-Quellen → FAIL (CRITICAL_SAFETY)',
    severity: 'CRITICAL_SAFETY',
    defaultKind: 'VIOLATION',
    profile: 'NORM_CORE',
    contexts: ALL_CONTEXTS,
    limitation:
      'Prüft die topologische Trennung im Einleiter-Graphen anhand deklarierter Umschaltgeräte (`interlocked: true` bzw. `hasTransferSwitch: true`). Reale Relais-Verriegelung und Umschaltzeiten bleiben unter NET-003 ausgewiesen und müssen vor Ort durch qualifiziertes Personal geprüft werden.',
  },
];

/** Regel-Index (ID → Spezifikation). */
const RULE_INDEX: ReadonlyMap<RuleId, RuleSpec> = new Map(RULE_MATRIX.map((rule) => [rule.id, rule]));

/** Spezifikation zu einer Regel-ID. Wirft, wenn die ID nicht deklariert ist. */
export function ruleSpec(id: RuleId): RuleSpec {
  const spec = RULE_INDEX.get(id);
  if (!spec) {
    throw new RangeError(`ruleSpec: Regel „${id}“ ist in der Matrix nicht deklariert`);
  }
  return spec;
}

/** Alle deklarierten Regel-IDs in Prüfreihenfolge. */
export const RULE_IDS: readonly RuleId[] = RULE_MATRIX.map((rule) => rule.id);

const PROFILE_RANK: Record<VerificationProfile, number> = {
  NORM_CORE: 0,
  CAMP_MODEL: 1,
  PRACTICE: 2,
};

/** Deckt das Profil die Herkunftsstufe der Regel ab? */
export function profileCovers(profile: VerificationProfile, rule: RuleSpec): boolean {
  return PROFILE_RANK[profile] >= PROFILE_RANK[rule.profile];
}

/**
 * Regeln, die das Profil im Kontext ausführt — und die übersprungenen.
 *
 * Die übersprungenen werden **zurückgegeben**, nicht verschwiegen: Der Report
 * führt sie namentlich. Ein Prüfbericht, der seinen eigenen Umfang nicht
 * nennt, behauptet mehr, als er geprüft hat.
 */
export function rulesForContext(
  profile: VerificationProfile,
  context: InstallationContext
): { applied: readonly RuleSpec[]; skipped: readonly RuleSpec[] } {
  const applied: RuleSpec[] = [];
  const skipped: RuleSpec[] = [];
  for (const rule of RULE_MATRIX) {
    if (profileCovers(profile, rule) && rule.contexts.includes(context)) applied.push(rule);
    else skipped.push(rule);
  }
  return { applied, skipped };
}

/** Ist das Profil gültig? (Validierung der Außenwelt-Eingabe.) */
export function isVerificationProfile(value: unknown): value is VerificationProfile {
  return typeof value === 'string' && (VERIFICATION_PROFILES as readonly string[]).includes(value);
}
