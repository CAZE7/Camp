/**
 * test/invariants/verdict-snapshot.test.ts — G5: VERDIKT-SNAPSHOT der sechs
 * Referenzpläne.
 *
 * Warum es dieses Gate gibt
 * =========================
 * Die bestehenden Golden-Master-Tests frieren **AutoWire-Ausgaben** ein
 * (`knownPlans/*.json`). Sie sagen nichts darüber, wie die Verifikations-Engine
 * dieselben Pläne heute bewertet. Genau dort liegt die sicherheitsrelevante
 * Aussage — und genau dort ist bisher unbemerkt möglich, dass ein Befund
 * verschwindet.
 *
 * Dieses Gate friert ein:
 *   - das Verdikt (COMPLIANT / INCOMPLETE / NON_COMPLIANT),
 *   - den Zertifikat-Hash (deckt Regelfolge, Status, Abdeckung ab),
 *   - die Zählung der Ereignisse je (Regel, Art).
 *
 * Was es NICHT tut
 * ================
 * Es friert **keine Textmeldungen** ein. Eine bessere Formulierung darf das
 * Gate nicht brechen; eine verschwundene Verletzung muss es brechen.
 *
 * Der Snapshot ist kein Qualitätsurteil. Er hält fest, dass **kein**
 * Referenzplan COMPLIANT ist — das ist der dokumentierte Ist-Zustand
 * (Strategie-Dokument §2.2) und muss bei jeder Änderung neu begründet werden.
 *
 * Bei einer beabsichtigten Änderung: Werte unten anpassen **und** im PR
 * begründen, welche Regel sich warum anders verhält. Ein Recapture ohne
 * Begründung ist laut `AGENTS.md` §6 unzulässig.
 */
import { describe, expect, it } from 'vitest';

import { GOLDEN_PLANS } from '../../scripts/goldenmaster/plans';
import { captureGoldenMaster } from '../../scripts/goldenmaster/pipeline';
import { verifyPlan } from '../../lib/verify/pipeline';
import type { VerificationVerdict } from '../../lib/verify/types';

/** Die Laufannahmen des Planers — dieselben, die die Warnzentrale nutzt. */
const SNAPSHOT_OPTIONS = { profile: 'PRACTICE', context: 'VEHICLE' } as const;

interface PlanSnapshot {
  verdict: VerificationVerdict;
  certificateHash: string;
  decisionRatio: number;
  coverage: { passed: number; failed: number; unprovable: number; notApplicable: number };
  /** `"<Regel-ID>|<Art>" → Anzahl`. Multimenge, keine Reihenfolge. */
  eventCounts: Readonly<Record<string, number>>;
}

const SNAPSHOT: Readonly<Record<string, PlanSnapshot>> = {
  // Mit Aufnahme von AMP-012-powerstation-dc-out (Regel #40) steigt `notApplicable`
  // auf allen sechs powerstation-freien Referenzplänen um +1.
  // Einheitlicher DC-Rückleiter-Resolver: AMP-001 und AMP-002 prüfen jetzt auch
  // unabgesicherte DC-Minus-Rückleiter gegen das Schutzorgan der gepaarten
  // Plus-Zuleitung (vorher still übersprungen). Wo das Datenblatt-I₂ der
  // Plus-Sicherung fehlt, meldet AMP-002 nun ehrlich UNVERIFIABLE auch für den
  // Rückleiter (simple: 5 → 9, solar: 6 → 10, inverter: 5 → 9, acdc: 6 → 11,
  // complex: 2 → 4; camper: unveränderte Befundzahl, höheres evaluatedEntities).
  // Gemeinsamer Schleifenimpedanz-Solver (`lib/electricalGraph/shortCircuitPath.ts`)
  // + Back-up-Schutz nach IEC 60364-4-43 §434.5.1: AutoWire stempelt auf
  // nachgelagerten 12-V-Zweigen nun katalogkonforme `ato`-Bauformen (statt
  // leerem `fuseType`), und `checkBreakingCapacity` prüft Sicherungsknoten
  // einmalig an ihrem eigenen Einbauort. Dadurch sinken `AMP-004|UNVERIFIABLE`
  // und `AMP-002|UNVERIFIABLE` (ATO führt ISO 8820-3 I₂ = 1,35·I_n) bei
  // unveränderten Verdikten und ohne Abschwächung von Sicherheitsverstößen.
  simple: {
    // 70-°C-Abgleich zwischen AutoWire und verifyPlan: AutoWire dimensioniert nun
    // direkt mit 70 °C Betriebsleitfähigkeit, sodass VDR-002 nicht mehr verletzt
    // wird (failed 1 → 0, passed 17 → 18, verdict NON_COMPLIANT → INCOMPLETE).
    verdict: 'INCOMPLETE',
    certificateHash: 'c65b07c9436c5658',
    decisionRatio: 0.8181818181818182,
    coverage: { passed: 18, failed: 0, unprovable: 4, notApplicable: 18 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 4,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 2,
      'AMP-005-selectivity|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
    },
  },
  camper: {
    // Nach Korrektur der 25-A-Hauptsicherung in TEMPLATE_MINIMALIST auf explizite
    // Datenblattwerte (statt unzulässiger 25-A-Class-T-Bauform) ist AMP-004 wieder
    // erfüllt; ohne hinterlegtes I₂ bleibt AMP-002 ehrlich UNVERIFIABLE (INCOMPLETE).
    // 70-°C-Abgleich + Vollkreis-DC-Rückleiterprüfung aktualisieren den Zertifikat-Hash.
    // Bug-2-Fix (Nutzer-Hauptsicherung und -Querschnitt bleiben erhalten):
    // AMP-005-selectivity|UNVERIFIABLE entfällt (passed 22 → 23, unprovable 2 → 1).
    verdict: 'INCOMPLETE',
    certificateHash: 'fe8cfa00e604992f',
    decisionRatio: 0.9583333333333334,
    coverage: { passed: 23, failed: 0, unprovable: 1, notApplicable: 16 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 1,
    },
  },
  solar: {
    // VDR-001/VDR-002 prüfen jetzt auch Wandler-Eingangsleitungen (MPPT-Eingang);
    // AMP-001/AMP-002 prüfen gepaarte DC-Minus-Rückleiter (AMP-002|UNVERIFIABLE: 6 → 10).
    // Richtungsunabhängiges `upstreamChain` erreicht nun auch über die Plus-Schiene
    // der MPPT-Ladeleitung (`e-auto-10`) die Aufbaubatterie, sodass AMP-005 diese
    // 15-A/15-A-Kaskade zusätzlich als UNVERIFIABLE bewertet (2 → 3).
    // AMP-004 prüft nun auch geschützte PV-Leitungen gegen Kalt-Voc & I_sc: auf `e-auto-8`
    // (200W Solar → MPPT) fehlt Modul-Voc → ehrlich UNVERIFIABLE.
    // Schleifenimpedanz-Solver: `e-auto-6` erhält `ato` (AMP-002: 10 → 8, AMP-004: 7 → 5).
    // 70-°C-Abgleich zwischen AutoWire und verifyPlan behebt VDR-002 (failed 1 → 0,
    // passed 17 → 18, verdict NON_COMPLIANT → INCOMPLETE).
    verdict: 'INCOMPLETE',
    certificateHash: '3184348b9a6217d8',
    decisionRatio: 0.8181818181818182,
    coverage: { passed: 18, failed: 0, unprovable: 4, notApplicable: 18 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 8,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 5,
      'AMP-005-selectivity|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 1,
    },
  },
  inverter: {
    // Nach Erweiterung von VDE_AMPACITY/MAX_CROSS_SECTION (95–185 mm²) kann AutoWire
    // die Hauptsicherung selektiv über 100 A anheben (AMP-005|VIOLATION 1 → 0).
    // VDR-001/VDR-002 prüfen jetzt auch den DC-Eingang des Wechselrichters.
    // GND-001 prüft 230-V-Fahrzeugpläne nun auch ohne platzierten Massepunkt
    // (failed 1 → 2, notApplicable 14 → 13).
    // VDR-001/VDR-002 prüfen jetzt auch AC-Zuleitungen und kumulierte AC-Pfade.
    // DC-Rückleiter-Resolver: Shunt-Rückleiter auf 120 mm² synchronisiert;
    // Schleifenimpedanz-Solver + Back-up-Schutz: `e-auto-5`/`e-auto-6` erhalten `ato`,
    // `e-auto-8` erhält `anl` (AMP-002: 9 → 6, AMP-004: 3 → 2).
    // 70-°C-Abgleich + Vollkreis-DC-Rückleiterprüfung aktualisieren den Zertifikat-Hash.
    verdict: 'NON_COMPLIANT',
    certificateHash: '21b1548db7d089d0',
    decisionRatio: 0.7777777777777778,
    coverage: { passed: 19, failed: 2, unprovable: 6, notApplicable: 13 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 6,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 2,
      'AMP-005-selectivity|UNVERIFIABLE': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
      'RCD-001-rcd-deviation|VIOLATION': 1,
      'RCD-005-loop-impedance|UNVERIFIABLE': 1,
    },
  },
  acdc: {
    // Nach Erweiterung von VDE_AMPACITY/MAX_CROSS_SECTION (95–185 mm²) trägt der
    // 152-A-Hauptstrang 120 mm² mit passender Sicherung (AMP-001|VIOLATION 9 → 0).
    // VDR-001/VDR-002 prüfen jetzt auch Wandler-Eingangsleitungen.
    // GND-001 prüft 230-V-Fahrzeugpläne nun auch ohne platzierten Massepunkt
    // (failed 3 → 4, notApplicable 12 → 11).
    // VDR-001/VDR-002 prüfen jetzt auch AC-Zuleitungen und kumulierte AC-Pfade.
    // DC-Rückleiter-Resolver: AMP-002 prüft gepaarte DC-Minus-Rückleiter.
    // Richtungsunabhängiges `upstreamChain` prüft in AMP-005 nun auch Ladeleitungen
    // zur Plus-Schiene gegen die Batteriezuleitung (evaluatedEntities steigt;
    // Verdikt, Abdeckung und Befunde unverändert).
    // Schleifenimpedanz-Solver + Back-up-Schutz: `e-auto-5`/`e-auto-6`/`e-auto-10`
    // erhalten `ato`, `e-auto-8` erhält `anl` (AMP-002: 11 → 6, AMP-004: 4 → 3).
    // 70-°C-Abgleich zwischen AutoWire und verifyPlan behebt VDR-002 (failed 4 → 3,
    // passed 18 → 19).
    verdict: 'NON_COMPLIANT',
    certificateHash: '71e175cb74a0a102',
    decisionRatio: 0.7586206896551724,
    coverage: { passed: 19, failed: 3, unprovable: 7, notApplicable: 11 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 6,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 3,
      'AMP-005-selectivity|UNVERIFIABLE': 1,
      'AMP-005-selectivity|VIOLATION': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-001-pen-forbidden|UNVERIFIABLE': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
      'RCD-001-rcd-deviation|VIOLATION': 2,
      'RCD-004-two-pole-switching|UNVERIFIABLE': 1,
      // Fehlende AC-Schutzorgan-Datenblätter (descriptorAssumed: true) werden in
      // RCD-005 nicht mehr still übersprungen, sondern ehrlich UNVERIFIABLE gemeldet (1 → 2).
      'RCD-005-loop-impedance|UNVERIFIABLE': 2,
    },
  },
  complex: {
    // VDR-001/VDR-002 prüfen jetzt auch Wandler-Eingangsleitungen;
    // GND-001 prüft 230-V-Fahrzeugpläne nun auch ohne platzierten Massepunkt
    // (verdict INCOMPLETE → NON_COMPLIANT, failed 0 → 1, notApplicable 10 → 9).
    // AMP-004 prüft jetzt den Katalog-Nennstrombereich (`isFuseTypeRatedForCurrent`):
    // Nach Korrektur von 60 A `classT` → `mrbf` verbleiben in den von AutoWire
    // herunterskalierten Strängen 15 A `midi` und 25 A `mrbf` als 2 VIOLATION-Events (failed 1 → 2).
    // VDR-001/VDR-002 prüfen jetzt auch AC-Zuleitungen und kumulierte AC-Pfade.
    // DC-Rückleiter-Resolver: Shunt-, MPPT- und Starter-DC-DC-Rückleiter synchronisiert;
    // AMP-002 prüft gepaarte DC-Minus-Rückleiter (UNVERIFIABLE: 2 → 4).
    // Richtungsunabhängiges `upstreamChain` prüft in AMP-005 nun auch Ladeleitungen
    // zur Plus-Schiene gegen die Batteriezuleitung (evaluatedEntities steigt;
    // Verdikt, Abdeckung und Befunde unverändert).
    // AMP-004 prüft nun auch geschützte PV-Leitungen gegen Kalt-Voc & I_sc: auf
    // `e-solar-charger` (400W Solar → MPPT, Kalt-Voc 42,83 V) überschreitet die
    // 25-A-ATO-Sicherung ihre 32-V-DC-Grenze → VIOLATION (2 → 3).
    // analyseAcProtectionChains prüft nun auch angeschlossene `ac_in`-Zuleitungen
    // an AC-Ausgangswandlern (`e-shore-inv` → `inverter-1:ac_in`, durch RCBO geschützt;
    // evaluatedEntities in RCD-001/RCD-003 steigt, Verdikt, Abdeckung und Befunde unverändert).
    // RCD-006-rcd-selectivity bezieht nun integrierte Quellen-FIs (`hasRcd: true`) ein:
    // Im eingefrorenen `complex`-Plan speisen sowohl `shore-1` (`hasRcd: true`) auf
    // `e-shore-inv` (30-mA-RCBO) als auch `inverter-1` (`hasRcd: true`) auf den
    // nachgelagerten 30-mA-RCBO-Abgang → 2 VIOLATION-Events (`failed` 2 → 3,
    // `notApplicable` 9 → 8).
    // 70-°C-Abgleich + Vollkreis-DC-Rückleiterprüfung aktualisieren den Zertifikat-Hash.
    // Bug-2-Fix (Nutzer-Sicherungen und Class-T-Bauform werden nicht mehr geschrumpft):
    // AMP-002|UNVERIFIABLE 4 → 0, AMP-004|VIOLATION 3 → 1 (passed 26 → 27, unprovable 3 → 2).
    verdict: 'NON_COMPLIANT',
    certificateHash: '6336ca88ca58b19b',
    decisionRatio: 0.9375,
    coverage: { passed: 27, failed: 3, unprovable: 2, notApplicable: 8 },
    eventCounts: {
      'AMP-004-breaking-capacity|VIOLATION': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'RCD-005-loop-impedance|UNVERIFIABLE': 1,
      'RCD-006-rcd-selectivity|VIOLATION': 2,
    },
  },
};

/** Bewertet einen Referenzplan mit den Planer-Laufannahmen. */
function evaluate(name: string): PlanSnapshot {
  const plan = GOLDEN_PLANS[name as keyof typeof GOLDEN_PLANS];
  if (!plan) throw new Error(`Unbekannter Referenzplan: ${name}`);
  const goldenMaster = captureGoldenMaster(plan);
  const report = verifyPlan({
    nodes: goldenMaster.autoWire.nodes,
    edges: goldenMaster.autoWire.edges,
    options: { ...SNAPSHOT_OPTIONS },
  });
  const eventCounts: Record<string, number> = {};
  for (const event of report.events) {
    const key = `${event.ruleId}|${event.kind}`;
    eventCounts[key] = (eventCounts[key] ?? 0) + 1;
  }
  return {
    verdict: report.verdict,
    certificateHash: report.certificate.certificateHash,
    decisionRatio: report.coverage.decisionRatio,
    coverage: {
      passed: report.coverage.passed,
      failed: report.coverage.failed,
      unprovable: report.coverage.unprovable,
      notApplicable: report.coverage.notApplicable,
    },
    eventCounts,
  };
}

describe('G5 — Verdikt-Snapshot der sechs Referenzpläne', () => {
  for (const name of Object.keys(SNAPSHOT)) {
    it(`${name}: Verdikt, Zertifikat und Befund-Multimenge unverändert`, () => {
      expect(evaluate(name)).toEqual(SNAPSHOT[name]);
    });
  }

  it('kein Referenzplan ist heute COMPLIANT — der Ist-Zustand ist Teil des Snapshots', () => {
    const verdicts = Object.entries(SNAPSHOT).map(([name, snapshot]) => `${name}:${snapshot.verdict}`);
    expect(verdicts.filter((entry) => entry.endsWith(':COMPLIANT'))).toEqual([]);
    expect(verdicts).toHaveLength(6);
  });

  it('die Bewertung ist deterministisch (zweiter Lauf, identisches Zertifikat)', () => {
    for (const name of Object.keys(SNAPSHOT)) {
      expect(evaluate(name).certificateHash, name).toBe(SNAPSHOT[name]!.certificateHash);
    }
  });

  it('die Bewertung ist repräsentationsinvariant (Ableitung aus den Rohplänen)', () => {
    // Der Golden Master ist bereits eine Ableitung mit stabiler Sortierung.
    // Dieser Test prüft die zweite Ableitungsebene: derselbe Plan, zweimal
    // aufbereitet, muss dasselbe Verdikt ergeben.
    const name = 'acdc';
    const plan = GOLDEN_PLANS[name];
    if (!plan) throw new Error(`Unbekannter Referenzplan: ${name}`);
    const first = captureGoldenMaster(plan);
    const second = captureGoldenMaster(plan);
    expect(second.autoWire.edges.map((edge) => edge.id)).toEqual(first.autoWire.edges.map((edge) => edge.id));
    expect(evaluate(name).certificateHash).toBe(evaluate(name).certificateHash);
  });

  it('jedes Verdikt ist INCOMPLETE oder NON_COMPLIANT — beide sind Befunde, kein Freibrief', () => {
    for (const [name, snapshot] of Object.entries(SNAPSHOT)) {
      expect(['INCOMPLETE', 'NON_COMPLIANT'], name).toContain(snapshot.verdict);
      expect(snapshot.decisionRatio, name).toBeLessThan(1);
    }
  });
});
