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
  simple: {
    // Bug 3: AutoWire berücksichtigt die 70-°C-Verifikationstemperatur, sodass
    // VDR-002-voltage-drop-path|VIOLATION (1 → 0) entfällt (verdict INCOMPLETE).
    verdict: 'INCOMPLETE',
    certificateHash: 'a1328d8dc372e2d4',
    decisionRatio: 0.8181818181818182,
    coverage: { passed: 18, failed: 0, unprovable: 4, notApplicable: 18 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 9,
      // Katalog-Nennstromgrenzen in applyFuseTypes: 5-A-/7,5-A-Zweige erhalten
      // keine nicht existierende ANL-Bauform mehr (ehrlich UNVERIFIABLE: 2 → 7).
      'AMP-004-breaking-capacity|UNVERIFIABLE': 7,
      'AMP-005-selectivity|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
    },
  },
  camper: {
    // Nach Korrektur der 25-A-Hauptsicherung in TEMPLATE_MINIMALIST auf explizite
    // Datenblattwerte (statt unzulässiger 25-A-Class-T-Bauform) ist AMP-004 wieder
    // erfüllt; ohne hinterlegtes I₂ bleibt AMP-002 ehrlich UNVERIFIABLE (INCOMPLETE).
    verdict: 'INCOMPLETE',
    certificateHash: 'de750141d034eb22',
    decisionRatio: 0.9166666666666666,
    coverage: { passed: 22, failed: 0, unprovable: 2, notApplicable: 16 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 1,
      'AMP-005-selectivity|UNVERIFIABLE': 1,
    },
  },
  solar: {
    // VDR-001/VDR-002 prüfen jetzt auch Wandler-Eingangsleitungen (MPPT-Eingang);
    // AMP-001/AMP-002 prüfen gepaarte DC-Minus-Rückleiter (AMP-002|UNVERIFIABLE: 6 → 10).
    // Bug 3: AutoWire berücksichtigt 70-°C-Verifikationstemperatur, VDR-002|VIOLATION 1 → 0.
    // AMP-004 prüft nun auch geschützte PV-Leitungen gegen Kalt-Voc & I_sc: auf `e-auto-8`
    // (200W Solar → MPPT) fehlt Modul-Voc → ehrlich UNVERIFIABLE (6 → 7).
    verdict: 'INCOMPLETE',
    certificateHash: 'f09d09ddd6219be2',
    decisionRatio: 0.8181818181818182,
    coverage: { passed: 18, failed: 0, unprovable: 4, notApplicable: 18 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 10,
      // Katalog-Nennstromgrenzen & PV-Kalt-Voc: 5/15/25-A-Kanten ohne Bauform +
      // PV-Kante `e-auto-8` ohne Modul-Voc (UNVERIFIABLE: 6 → 7).
      'AMP-004-breaking-capacity|UNVERIFIABLE': 7,
      'AMP-005-selectivity|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 1,
    },
  },
  inverter: {
    // Bug 1 (Back-up-Schutz nach IEC 60364-4-43 §434.5.1): nachgelagerte 5-A-Zweige
    // erhalten über vorgelagerte Hauptsicherung die katalogkonforme ATO-Bauform
    // (AMP-004|INFO: 1, AMP-004|UNVERIFIABLE: 3 → 1, AMP-002|UNVERIFIABLE: 9 → 6).
    verdict: 'NON_COMPLIANT',
    certificateHash: 'b9a8df1ca6e505d1',
    decisionRatio: 0.7777777777777778,
    coverage: { passed: 19, failed: 2, unprovable: 6, notApplicable: 13 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 6,
      'AMP-004-breaking-capacity|INFO': 1,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 1,
      'AMP-005-selectivity|UNVERIFIABLE': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
      'RCD-001-rcd-deviation|VIOLATION': 1,
      'RCD-005-loop-impedance|UNVERIFIABLE': 1,
    },
  },
  acdc: {
    // Bug 1 (Back-up-Schutz §434.5.1): nachgelagerte ATO-Zweige erhalten INFO statt
    // fehlender Bauform (AMP-004|INFO: 2, UNVERIFIABLE: 4 → 1, AMP-002|UNVERIFIABLE: 11 → 6).
    // Bug 3: AutoWire hält 70-°C-Spannungsfall ein (VDR-002|VIOLATION: 1 → 0, failed: 4 → 3).
    verdict: 'NON_COMPLIANT',
    certificateHash: '1f5161008ad01489',
    decisionRatio: 0.7586206896551724,
    coverage: { passed: 19, failed: 3, unprovable: 7, notApplicable: 11 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 6,
      'AMP-004-breaking-capacity|INFO': 2,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 1,
      'AMP-005-selectivity|UNVERIFIABLE': 1,
      'AMP-005-selectivity|VIOLATION': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-001-pen-forbidden|UNVERIFIABLE': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'PWR-001-energy-balance|UNVERIFIABLE': 2,
      'RCD-001-rcd-deviation|VIOLATION': 2,
      'RCD-004-two-pole-switching|UNVERIFIABLE': 1,
      'RCD-005-loop-impedance|UNVERIFIABLE': 2,
    },
  },
  complex: {
    // Bug 2: Out-of-Catalog-Sicherungen (15 A MIDI, 25 A MRBF) werden von AutoWire
    // nicht mehr beibehalten; AMP-004 prüft nun auch geschützte PV-Leitungen gegen
    // Kalt-Voc & I_sc (`e-solar-charger`, 42,83 V > 32 V ATO → 1 VIOLATION).
    verdict: 'NON_COMPLIANT',
    certificateHash: 'c2c2eed526a4083c',
    decisionRatio: 0.9032258064516129,
    coverage: { passed: 26, failed: 2, unprovable: 3, notApplicable: 9 },
    eventCounts: {
      'AMP-002-i2-vs-iz|UNVERIFIABLE': 6,
      'AMP-004-breaking-capacity|UNVERIFIABLE': 1,
      'AMP-004-breaking-capacity|VIOLATION': 1,
      'GND-001-chassis-bond-cross-section|VIOLATION': 1,
      'NET-003-ac-model-scope|UNVERIFIABLE': 3,
      'RCD-005-loop-impedance|UNVERIFIABLE': 1,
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
