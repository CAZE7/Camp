/**
 * probes/dedupe-collisions.mts — Nachweis, welche Prüfbefunde der Planner
 * heute im Dedupe verlieren und welche behaupteten Kollisionen NICHT eintreten
 * können.
 *
 * Ausführen (aus dem Repository-Wurzelverzeichnis):
 *
 *     npx tsx docs/research/planner-quality-audit/probes/dedupe-collisions.mts
 *
 * Voraussetzung: `npm ci`. Das Skript importiert ausschließlich
 * Produktivcode — es ändert nichts und legt keine Dateien an.
 *
 * Methodik
 * --------
 * 1. Die Regelmatrix (`lib/verify/rules.ts`) wird tatsächlich geladen. Die
 *    Anzeige-Stufe entsteht mit derselben Regel wie in
 *    `verificationWarnings.ts` (UNVERIFIABLE ⇒ info, CRITICAL_SAFETY ⇒
 *    critical, sonst warning); der Fehlercode kommt aus
 *    `plannerErrorCodeFromRuleId`.
 * 2. Für die belegten Kollisionen werden ECHTE Pläne durch die echte
 *    Engine geführt (`verificationReportFor` → `verificationWarnings`) und
 *    die Warnungen mit der echten Schlüsselfunktion des Dashboards
 *    (`warningDedupeKey`) verglichen.
 * 3. Für den BMS-Fall (Regel liegt im React-Hook, nicht in der Engine) wird
 *    die vom Produzenten erzeugte Objektform aus dem Quelltext GEPRÜFT und
 *    dann nachgebaut. So kann die Form nicht unbemerkt vom Code abweichen.
 * 4. Für die widerlegten Paare wird die Kollision nicht behauptet, sondern
 *    ausgeschlossen: unterschiedliche Stufe laut Matrix bzw. disjunkte
 *    Prädikate im Quelltext.
 *
 * Was das Skript NICHT misst: Renderzeit, React-Verhalten, Browser. Es
 * vergleicht ausschließlich Daten.
 */

import { warningDedupeKey } from '../../../../components/planner/PlannerDashboard.tsx';
import {
  verificationReportFor,
  verificationWarnings,
} from '../../../../components/planner/utils/verificationWarnings.ts';
import { plannerErrorCodeFromRuleId } from '../../../../lib/planner/plannerError.ts';
import { RULE_MATRIX } from '../../../../lib/verify/rules.ts';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  houseBattery,
  withEdge,
} from '../../../../lib/verify/planFixtures.ts';
import { readFileSync } from 'node:fs';

type Severity = 'CRITICAL_SAFETY' | 'CODE_VIOLATION' | 'EFFICIENCY_WARNING';
type FindingKind = 'VIOLATION' | 'UNVERIFIABLE';
type RuleSpec = { id: string; severity: Severity; defaultKind: FindingKind };

/** Dieselbe Abbildung wie `verificationWarning` (verificationWarnings.ts 100–112). */
function displayType(rule: RuleSpec): 'info' | 'warning' | 'critical' {
  if (rule.defaultKind === 'UNVERIFIABLE') return 'info';
  return rule.severity === 'CRITICAL_SAFETY' ? 'critical' : 'warning';
}

type Warning = {
  id: string;
  category: string;
  type: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  focusId?: string;
  focusType?: 'node' | 'edge';
  ruleId?: string;
  measuredValue?: string;
  expectedValue?: string;
  unit?: string;
  source?: string;
};

function heading(text: string): void {
  console.log(`\n${'='.repeat(78)}\n${text}\n${'='.repeat(78)}`);
}

function check(label: string, condition: boolean): boolean {
  console.log(`${condition ? 'BELEGT ' : 'WIDERLEGT'}  ${label}`);
  return condition;
}

// ───────────────────────────────────────────────────────────────────────────
// A. Regelmatrix: Code + Anzeige-Stufe (das ist die Gruppe(nbildung) des Dedupe)
// ───────────────────────────────────────────────────────────────────────────

heading('A. Regelmatrix: 30 Regeln → Code + Anzeige-Stufe');

const rules = RULE_MATRIX as unknown as RuleSpec[];
const groups = new Map<string, string[]>();
for (const rule of rules) {
  const code = plannerErrorCodeFromRuleId(rule.id);
  const key = `${code} | ${displayType(rule)}`;
  groups.set(key, [...(groups.get(key) ?? []), rule.id]);
}

console.log(`Regeln: ${rules.length} · Gruppen (Code|Stufe): ${groups.size}`);
for (const [key, ids] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${String(ids.length).padStart(2)}  ${key}`);
  if (ids.length > 1) console.log(`      ${ids.join(', ')}`);
}

// ───────────────────────────────────────────────────────────────────────────
// B. M-A · Befunde ohne Bezug: mehrere Kurzschluss-Pfade
//    TOPO-001 hat `entity: { kind: 'path' }` (topology.ts 452–453). Die
//    Anzeige übernimmt nur node|edge als Fokus, also bleibt der Schlüssel
//    ohne jede ID.
// ───────────────────────────────────────────────────────────────────────────

heading('B. M-A · Nachweis mit der echten Engine: zwei Kurzschluss-Pfade');

// Zwei getrennte Batterien, jede mit einem eigenen unbelasteten Plus-Pfad auf
// Masse. Die Engine vergibt dafür zwei VERSCHIEDENE Pfad-IDs
// (bat1→gnd1…, bat2→gnd2…) — die Befunde sind also schon vor der Anzeige
// unterscheidbar.
const twoShortsPlan = {
  nodes: [
    houseBattery('bat1'),
    fixtureNode('bus1', 'busbar', { role: 'positive' }),
    fixtureNode('gnd1', 'ground', {}),
    houseBattery('bat2'),
    fixtureNode('bus2', 'busbar', { role: 'positive' }),
    fixtureNode('gnd2', 'ground', {}),
  ],
  edges: [
    fixtureEdge('e1', 'bat1', 'plus', 'bus1', 'plus', { crossSection: 16, length: 0.5 }),
    fixtureEdge('e2', 'bus1', 'plus', 'gnd1', 'minus', { crossSection: 4, length: 0.4 }),
    fixtureEdge('e3', 'bat2', 'plus', 'bus2', 'plus', { crossSection: 16, length: 0.5 }),
    fixtureEdge('e4', 'bus2', 'plus', 'gnd2', 'minus', { crossSection: 4, length: 0.4 }),
  ],
};

const shortReport = verificationReportFor(twoShortsPlan.nodes, twoShortsPlan.edges);
const shortWarnings = verificationWarnings(shortReport).filter(
  (warning) => warning.ruleId === 'TOPO-001-short-path'
);
const shortKeys = [...new Set(shortWarnings.map((warning) => warningDedupeKey(warning)))];

console.log(`TOPO-001-Warnungen: ${shortWarnings.length}`);
for (const warning of shortWarnings) {
  console.log(`  id=${warning.id} focus=${warning.focusType ?? '—'}:${warning.focusId ?? '—'}`);
}
console.log(`verschiedene Schlüssel: ${shortKeys.length} → ${JSON.stringify(shortKeys)}`);
check(
  'zwei fachlich verschiedene Kurzschluss-Pfade erzeugen denselben Dedupe-Schlüssel',
  shortWarnings.length === 2 && shortKeys.length === 1
);

// ───────────────────────────────────────────────────────────────────────────
// C. M-C · Gleicher Bezug, verschiedene Regeln: zu große Sicherung
//    Ein Kabel mit In > Iz (AMP-001) und I2 > 1,45·Iz (AMP-002) — beides
//    `critical`, beides Code PLAN_INCOMPLETE, beides dieselbe Kante.
// ───────────────────────────────────────────────────────────────────────────

heading('C. M-C · Nachweis mit der echten Engine: zu große Sicherung auf zu dünnem Kabel');

const oversizedFusePlan = withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 1.5, fuseSize: 16 });
const ampReport = verificationReportFor(oversizedFusePlan.nodes, oversizedFusePlan.edges);
const ampWarnings = verificationWarnings(ampReport).filter((warning) =>
  ['AMP-001-ib-in-iz', 'AMP-002-i2-vs-iz', 'AMP-003-source-protection-position'].includes(
    warning.ruleId ?? ''
  )
);
const ampKeys = [...new Set(ampWarnings.map((warning) => warningDedupeKey(warning)))];

console.log(`AMP-Warnungen: ${ampWarnings.length}`);
for (const warning of ampWarnings) {
  console.log(
    `  ${warning.ruleId} · ${warning.type} · focus=${warning.focusType}:${warning.focusId} · ${warning.measuredValue ?? '—'}`
  );
}
console.log(`verschiedene Schlüssel: ${ampKeys.length} → ${JSON.stringify(ampKeys)}`);
check(
  'die unabhängigen Regeln AMP-001 und AMP-002 auf derselben Kante teilen den Schlüssel',
  ampWarnings.some((warning) => warning.ruleId === 'AMP-001-ib-in-iz') &&
    ampWarnings.some((warning) => warning.ruleId === 'AMP-002-i2-vs-iz') &&
    ampKeys.length === 1
);

// ───────────────────────────────────────────────────────────────────────────
// D. M-B · BMS: Bezug ist die Batterie, nicht die Leitung
//    Die Regel liegt im Hook; die Objektform wird deshalb aus dem Quelltext
//    geprüft und dann exakt nachgebaut.
// ───────────────────────────────────────────────────────────────────────────

heading('D. M-B · BMS-Grenzen: mehrere Leitungen derselben Batterie');

const browserSource = readFileSync(
  new URL('../../../../components/planner/hooks/useLiveValidation.ts', import.meta.url),
  'utf8'
);

function block(ruleId: string): string {
  const index = browserSource.indexOf(`ruleId: '${ruleId}'`);
  if (index < 0) throw new Error(`Regel ${ruleId} nicht im Quelltext gefunden`);
  return browserSource.slice(Math.max(0, index - 400), index + 100);
}

const dischargeSource = block('ELE-005-bms-discharge');
const chargeSource = block('ELE-005-bms-charge');
for (const [label, source] of [
  ['ELE-005-bms-discharge', dischargeSource],
  ['ELE-005-bms-charge', chargeSource],
] as const) {
  console.log(
    `${label}: type critical=${source.includes("type: 'critical'")} · focus=battery.id=${source.includes('focusId: battery.id')} · focusType=node=${source.includes("focusType: 'node'")}`
  );
}

const sourceShapeOk =
  dischargeSource.includes("type: 'critical'") &&
  dischargeSource.includes('focusId: battery.id') &&
  dischargeSource.includes("focusType: 'node'") &&
  chargeSource.includes("type: 'critical'") &&
  chargeSource.includes('focusId: battery.id') &&
  chargeSource.includes("focusType: 'node'");
check('Quelltext belegt: beide BMS-Meldungen sind critical und fokussieren die Batterie', sourceShapeOk);

function bms(kind: 'discharge' | 'charge', edgeId: string, amps: number, limit: number): Warning {
  return {
    id: `bms-${kind}-bat1-${edgeId}`,
    category: 'safety',
    type: 'critical',
    title:
      kind === 'discharge'
        ? 'Batterie-/BMS-Dauerstrom überschritten'
        : 'Batterie-/BMS-Ladestrom überschritten',
    focusId: 'bat1',
    focusType: 'node',
    ruleId: `ELE-005-bms-${kind}`,
    measuredValue: `${Math.round(amps)} A`,
    expectedValue: `max. ${limit} A`,
    unit: 'A',
    source: 'Batteriemodell: BMS-Grenze',
    message: `Kritisch: Leitung ${edgeId} führt ≈${Math.round(amps)} A, das BMS erlaubt ${limit} A.`,
  };
}

const scenarios: Array<{ label: string; warnings: Warning[] }> = [
  {
    label: 'Laden und Entladen überschreiten die Grenze auf DERSELBEN Leitung',
    warnings: [bms('discharge', 'e-bat-bus', 180, 100), bms('charge', 'e-bat-bus', 120, 100)],
  },
  {
    label: 'ZWEI verschiedene Batterie-Plusleitungen sind überlastet',
    warnings: [bms('discharge', 'e-bat-bus', 180, 100), bms('discharge', 'e-bat-inv', 140, 100)],
  },
];

for (const scenario of scenarios) {
  const keys = scenario.warnings.map((warning) => warningDedupeKey(warning));
  console.log(`\n${scenario.label}`);
  console.log(`  ids:    ${scenario.warnings.map((warning) => warning.id).join(' | ')}`);
  console.log(`  keys:   ${keys.join(' | ')}`);
  check('gleicher Schlüssel bei unterschiedlicher ID', keys[0] === keys[1]);
}

// ───────────────────────────────────────────────────────────────────────────
// E. Widerlegte Paare — hier wird die Kollision ausgeschlossen, nicht behauptet
// ───────────────────────────────────────────────────────────────────────────

heading('E. Widerlegte Kollisionen (Korrektur gegenüber der ersten Fassung)');

const typeOfRule = (id: string): 'info' | 'warning' | 'critical' => {
  const rule = rules.find((entry) => entry.id === id);
  if (!rule) throw new Error(`Regel ${id} nicht in der Matrix`);
  return displayType(rule);
};

/**
 * Anzeige-Stufe einer Regel aus dem Hook (nicht Teil der Matrix): wird aus dem
 * Quelltext gelesen, damit das Skript nicht auf einer Kopie der Wahrheit läuft.
 */
const typeFromSource = (ruleId: string): string => {
  const matches = [...block(ruleId).matchAll(/type: '(info|warning|critical)'/g)];
  return matches.at(-1)?.[1] ?? '—';
};

const vocMissing = typeFromSource('ELE-007-voc-missing-data');
const vocUncomputable = typeFromSource('ELE-007-voc-uncomputable');
console.log(`ELE-007-voc-missing-data → ${vocMissing} (useLiveValidation.ts 613)`);
console.log(`ELE-007-voc-uncomputable → ${vocUncomputable} (useLiveValidation.ts 635)`);
check(
  'ELE-007 missing-data (info) vs uncomputable (warning): unterschiedliche Stufe ⇒ kein gemeinsamer Schlüssel',
  vocMissing === 'info' && vocUncomputable === 'warning'
);

const ele010Type = typeFromSource('ELE-010-component-limit');
console.log(`ELE-010-component-limit → ${ele010Type} (useLiveValidation.ts 859)`);
check(
  'SYN-002-unmodeled-component ist info (defaultKind UNVERIFIABLE) ⇒ kollidiert nicht mit ELE-010',
  typeOfRule('SYN-002-unmodeled-component') === 'info' && ele010Type === 'critical'
);

const topologySource = readFileSync(new URL('../../../../lib/verify/topology.ts', import.meta.url), 'utf8');
const dom001Start = topologySource.indexOf('function checkPolarityCross');
const syn004Start = topologySource.indexOf('function checkDomainCrossings');
const dom001Block = topologySource.slice(dom001Start, dom001Start + 1500);
const syn004Block = topologySource.slice(syn004Start, syn004Start + 900);

console.log(
  `\nDOM-001 filtert auf beide Enden DC_ELV: ${dom001Block.includes("cable.from.domain === 'DC_ELV' && cable.to.domain === 'DC_ELV'")}`
);
console.log(
  `SYN-004 filtert auf ungleiche Domänen:  ${syn004Block.includes('cable.from.domain !== cable.to.domain')}`
);
check(
  'DOM-001 und SYN-004 sind prädikatsdisjunkt (DC/DAC-Grenze vs. DC↔AC) ⇒ nie dieselbe Kante',
  dom001Block.includes("cable.from.domain === 'DC_ELV' && cable.to.domain === 'DC_ELV'") &&
    syn004Block.includes('cable.from.domain !== cable.to.domain')
);

const topo001Kind = topologySource.slice(
  topologySource.indexOf("ruleId: 'TOPO-001-short-path'"),
  topologySource.indexOf("ruleId: 'TOPO-001-short-path'") + 120
);
const topo002Kind = topologySource.slice(
  topologySource.indexOf("ruleId: 'TOPO-002-shunt-direct-bypass'"),
  topologySource.indexOf("ruleId: 'TOPO-002-shunt-direct-bypass'") + 120
);
console.log(`\nTOPO-001 entity: ${topo001Kind.match(/entity: \{[^}]*\}/)?.[0] ?? '—'}`);
console.log(`TOPO-002 entity: ${topo002Kind.match(/entity: \{[^}]*\}/)?.[0] ?? '—'}`);
check(
  'TOPO-001 (path, ohne Fokus) und TOPO-002 (edge) haben verschiedene Bezugsformen ⇒ kein gemeinsamer Schlüssel',
  topo001Kind.includes("kind: 'path'") && topo002Kind.includes("kind: 'edge'")
);

// ───────────────────────────────────────────────────────────────────────────
// F. Zusammenfassung
// ───────────────────────────────────────────────────────────────────────────

heading('F. Zusammenfassung');

console.log(
  `M-A  zwei Kurzschluss-Pfade        → ${shortWarnings.length} Befunde, ${shortKeys.length} Schlüssel`
);
console.log(
  `M-C  AMP-001 + AMP-002 auf 1 Kante → ${ampWarnings.length} Befunde, ${ampKeys.length} Schlüssel`
);
console.log('M-B  BMS-Leitungen derselben Batterie → gleicher Schlüssel (Quelltext + Nachbau)');
console.log('Widerlegt: ELE-007-Paar, ELE-010/SYN-002, DOM-001/SYN-004, TOPO-002/TOPO-003');
