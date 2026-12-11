/**
 * content/gate/fixtures/invalid/index.ts — Negativ-Fixtures für die 18 Invarianten.
 *
 * Regel aus `docs/CONTENT-SPEZIFIKATION.md` Teil 18: **Zu jeder Invariante
 * gehört ein Fixture, das genau diese Invariante verletzt.** Ein Gate, das nur
 * grün war, ist unbewiesen — deshalb steht hier zu jedem `I-xx` ein Profil,
 * das rot werden MUSS.
 *
 * Die drei textbasierten Invarianten (I-01, I-06, I-14) arbeiten auf
 * generiertem Text bzw. HTML und stehen deshalb unten als eigene Exporte.
 *
 * Alle Profile sind bewusst `unknown`: Sie sollen den Guard aus seiner
 * Komfortzone holen, nicht selbst typkorrekt sein.
 */

import type {
  ComponentProfile,
  ScenarioProfile,
  SourceId,
  SymptomProfile,
  VehicleProfile,
} from '../../../schema/types';

const sid = (value: string): SourceId => value as SourceId;

const provenance = {
  refs: {
    'battery.capacityAh': [sid('vwn-aufbaurichtlinie-t6')],
    'alternator.amps': [sid('vwn-aufbaurichtlinie-t6')],
    'charging.maxChargeA': [sid('victron-orion-datenblatt')],
    years: [sid('vwn-aufbaurichtlinie-t6')],
    'priceRange.minEur': [sid('victron-orion-datenblatt')],
    'priceRange.maxEur': [sid('victron-orion-datenblatt')],
    'costRange.minEur': [sid('victron-orion-datenblatt')],
    'costRange.maxEur': [sid('victron-orion-datenblatt')],
    'loads[].watt': [sid('messung-ladestrom-2026-11')],
  },
  lastVerified: '2026-11-01',
  verifiedBy: 'Musterprüfer',
  method: 'quellenabgleich' as const,
};

export const validVehicle: VehicleProfile = {
  kind: 'vehicle',
  slug: 'vw-t6',
  make: 'Volkswagen',
  model: 'VW T6',
  years: [2015, 2019],
  battery: { location: 'Fahrersitzkonsole', type: 'agm', capacityAh: 75 },
  alternator: { amps: 140, smartAlternator: true },
  charging: { dcDcRequired: true, relayPossible: true, maxChargeA: 30 },
  knownIssues: [
    {
      issue: 'Aufbaubatterie lädt im Stand nicht voll',
      causeClass: 'teilladung',
      likelihood: 'haeufig',
      fix: 'Prüfe den Ladestrom bei laufendem Motor.',
    },
    {
      issue: 'Ladestrom bricht bei Wärme ein',
      causeClass: 'waerme',
      likelihood: 'gelegentlich',
      fix: 'Verlege das Kabel mit mehr Abstand zum Motorraum.',
    },
  ],
  costRefs: { booster: 'ladebooster', solar: 'solarpanel' },
  preset: { dailyWh: 1240, days: 3, solarW: 420, inverterW: 1000 },
  provenance,
};

export const validSymptom: SymptomProfile = {
  kind: 'symptom',
  slug: 'sicherung-fliegt-raus',
  symptom: 'Sicherung fliegt raus',
  severity: 'funktion',
  checks: [
    { step: 1, tool: 'keins', expected: 'Sicherung bleibt eingesetzt' },
    { step: 2, tool: 'sicht', expected: 'keine Scheuerstelle sichtbar' },
    { step: 3, tool: 'multimeter', expected: 'unendlich gegen Masse' },
    { step: 4, tool: 'multimeter', expected: 'unter 0,5 Ω' },
    { step: 5, tool: 'demontage', expected: 'keine blanke Ader' },
  ],
  causes: [
    {
      cause: 'Kabel durchgescheuert',
      likelihood: 'haeufig',
      measurement: 'unter 1 Ω',
      fix: 'Tausche das Kabel.',
    },
    {
      cause: 'Feuchtigkeit im Verteiler',
      likelihood: 'haeufig',
      measurement: 'über 60 % Luftfeuchte',
      fix: 'Dichte den Kasten.',
    },
    {
      cause: 'Falscher Sicherungswert',
      likelihood: 'gelegentlich',
      measurement: '15 A statt 10 A',
      fix: 'Ersetze die Sicherung.',
    },
    {
      cause: 'Defektes Gerät',
      likelihood: 'gelegentlich',
      measurement: 'über 2 A Ruhestrom',
      fix: 'Klemme das Gerät ab.',
    },
    {
      cause: 'Quetschung an der Tür',
      likelihood: 'selten',
      measurement: 'unter 0,2 Ω',
      fix: 'Verlege das Kabel neu.',
    },
    {
      cause: 'Korrodierte Klemme',
      likelihood: 'selten',
      measurement: 'über 0,3 Ω Übergang',
      fix: 'Reinige die Klemme.',
    },
    {
      cause: 'Wassereintritt an der Durchführung',
      likelihood: 'selten',
      measurement: 'über 80 % Feuchte',
      fix: 'Erneuere die Dichtung.',
    },
    {
      cause: 'Kurzschluss im Stecker',
      likelihood: 'selten',
      measurement: 'unter 0,1 Ω',
      fix: 'Entferne den Stecker.',
    },
  ],
  stopCondition: [
    'Wenn es nach verschmortem Kunststoff riecht.',
    'Wenn die Sicherung ohne Verbraucher fliegt.',
    'Wenn du an 230 V arbeiten müsstest.',
  ],
  provenance,
};

export const validComponent: ComponentProfile = {
  kind: 'component',
  slug: 'ladebooster',
  category: 'Ladetechnik',
  function: 'Hebt die Ladespannung der Lichtmaschine auf ein Niveau, das LiFePO4 verträgt.',
  sizing: {
    formula: 'Der Ladestrom folgt aus selectFuseSize bei gegebenem Querschnitt.',
    calculatorId: 'kabelquerschnitt',
    computedBy: { module: 'lib/electrical', fn: 'selectFuseSize' },
    exampleResult: [{ label: 'Ladestrom bei 16 mm²', value: '30 A' }],
  },
  specs: [{ label: 'Eingang', value: '12 V' }],
  failureModes: [{ mode: 'Kein Ladestrom', sign: 'LED aus' }],
  notNeeded: [
    'Wenn du nur Blei-Säure lädst und lange Strecken fährst.',
    'Wenn deine Lichtmaschine keine Spannungsregelung hat.',
  ],
  priceRange: { minEur: 140, maxEur: 260, asOf: '2026-11-01' },
  affiliate: [{ partner: 'amazon', url: 'https://example.org/booster' }],
  provenance,
};

export const validScenario: ScenarioProfile = {
  kind: 'scenario',
  slug: 'kaffeevollautomat-12v',
  goal: 'Kaffeevollautomat im Camper betreiben',
  loads: [
    { device: 'Kaffeevollautomat', watt: 500, hoursPerDay: 1 },
    { device: 'Kompressorkühlschrank', watt: 60, hoursPerDay: 8 },
    { device: 'Beleuchtung', watt: 40, hoursPerDay: 6.5 },
  ],
  assumedCapacityAh: 400,
  verdict: 'geht',
  preset: { dailyWh: 1240, days: 3, solarW: 420, inverterW: 1000 },
  costRange: { minEur: 800, maxEur: 2500, asOf: '2026-11-01' },
  ways: [
    { label: 'Großer Wechselrichter', costEur: 1200 },
    { label: '12-V-Maschine', costEur: 900 },
    { label: 'Verzicht auf dem Platz', costEur: 1500 },
  ],
  provenance,
};

/**
 * Jedes Fixture verletzt GENAU EINE Invariante. Der Test erwartet den
 * zugehörigen Code in der Befundliste.
 */
export const INVALID_FIXTURES: readonly { invariant: string; profile: unknown }[] = [
  {
    invariant: 'I-02',
    profile: {
      ...validVehicle,
      alternator: { amps: 140, smartAlternator: false },
      knownIssues: [
        {
          issue: 'Ladespannung bricht ein',
          causeClass: 'lichtmaschine',
          likelihood: 'haeufig',
          fix: 'Prüfe die Ladespannung.',
        },
        {
          issue: 'Ladestrom bricht bei Wärme ein',
          causeClass: 'waerme',
          likelihood: 'gelegentlich',
          fix: 'Verlege das Kabel anders.',
        },
      ],
    },
  },
  {
    invariant: 'I-03',
    profile: { ...validVehicle, costRefs: { booster: 'gibtsnicht' } },
  },
  {
    invariant: 'I-04',
    profile: {
      ...validVehicle,
      charging: { dcDcRequired: true, relayPossible: false, maxChargeA: 30 },
    },
  },
  {
    invariant: 'I-05',
    profile: {
      ...validSymptom,
      severity: 'sicherheit',
      stopCondition: ['Wenn es riecht.', 'Wenn die Sicherung fliegt.'],
    },
  },
  {
    invariant: 'I-07',
    profile: {
      ...validSymptom,
      checks: [
        { step: 1, tool: 'demontage', expected: 'Verteiler offen' },
        { step: 2, tool: 'sicht', expected: 'keine Scheuerstelle' },
        { step: 3, tool: 'multimeter', expected: 'unendlich' },
        { step: 4, tool: 'multimeter', expected: 'unter 0,5 Ω' },
        { step: 5, tool: 'zange', expected: 'Kabel lose' },
      ],
    },
  },
  {
    invariant: 'I-08',
    profile: {
      ...validSymptom,
      causes: validSymptom.causes.map((cause, index) =>
        index === 0 ? { ...cause, measurement: 'ziemlich hoch' } : cause
      ),
    },
  },
  {
    invariant: 'I-09',
    profile: {
      ...validSymptom,
      causes: validSymptom.causes.map((cause, index) =>
        index === 0 ? { ...cause, fix: 'Das Kabel sollte getauscht werden.' } : cause
      ),
    },
  },
  {
    invariant: 'I-10',
    profile: {
      ...validComponent,
      sizing: { ...validComponent.sizing, computedBy: { module: 'lib/schaetzung', fn: 'selectFuseSize' } },
    },
  },
  {
    invariant: 'I-11',
    profile: {
      ...validComponent,
      sizing: { ...validComponent.sizing, computedBy: { module: 'lib/electrical', fn: 'schaetzen' } },
    },
  },
  {
    invariant: 'I-12',
    profile: { ...validComponent, notNeeded: ['Wenn du nur Blei-Säure lädst.'] },
  },
  {
    invariant: 'I-13',
    profile: { ...validComponent, priceRange: { minEur: 140, maxEur: 260, asOf: '2026-01-01' } },
  },
  {
    invariant: 'I-15',
    profile: {
      ...validComponent,
      affiliate: [{ partner: 'unbekannter-shop', url: 'http://example.org/booster' }],
    },
  },
  {
    invariant: 'I-16',
    profile: { ...validScenario, assumedCapacityAh: 100, verdict: 'geht' },
  },
  {
    invariant: 'I-17',
    profile: {
      ...validScenario,
      loads: [
        { device: 'Kaffeevollautomat', watt: 900, hoursPerDay: 1 },
        { device: 'Kompressorkühlschrank', watt: 60, hoursPerDay: 8 },
        { device: 'Beleuchtung', watt: 40, hoursPerDay: 6.5 },
      ],
    },
  },
  {
    invariant: 'I-18',
    profile: {
      ...validScenario,
      ways: [
        { label: 'Großer Wechselrichter', costEur: 9000 },
        { label: '12-V-Maschine', costEur: 900 },
        { label: 'Verzicht', costEur: 1500 },
      ],
    },
  },
];

/** I-01: Kurzantwort widerspricht der Datenlage. */
export const INVALID_RECOMMENDATION_TEXT =
  'Der VW T6 hat eine 140-A-Lichtmaschine. Für eine AGM-Aufbaubatterie reicht ein Trennrelais.';

/** I-06: Kurzantwort nennt nicht die häufigste Ursache. */
export const INVALID_CAUSE_TEXT = 'Eine Sicherung, die fliegt, ist zu schwach dimensioniert.';

/** I-14: Offenlegung steht NACH dem ersten Partnerlink. */
export const INVALID_DISCLOSURE_HTML =
  '<a href="https://example.org" rel="sponsored">Kaufen</a><p>Die folgenden Links sind Partnerlinks.</p>';
