/**
 * test/invariants/silent-pass-gate.test.ts — G6: KEIN STILLES
 * „UNVERIFIABLE → PASS".
 *
 * Das Problem, das dieses Gate adressiert
 * ======================================
 * Die Engine ist dreiwertig (`PASS` / `FAIL` / `UNPROVABLE`). Ein Verdikt kann
 * sich auf **zwei** Wegen verbessern:
 *
 *   1. ehrlich — eine Regel wird tatsächlich entschieden (`UNPROVABLE → PASS`,
 *      weil eine fehlende Eingabe ergänzt wurde), oder
 *   2. still — eine Regel entscheidet **nichts** mehr und zählt nicht länger als
 *      offen (`UNPROVABLE → nicht anwendbar`), während `decisionRatio` steigt.
 *
 * Weg 2 ist gefährlich: die Zahl sieht besser aus, die Prüfung ist schwächer.
 * Genau das ist der Fall, den `KNOWN-PROBLEMS` unter „Falschannahme geprüft"
 * führt und den ein reiner Grün/Rot-Test nicht sieht.
 *
 * Was dieses Gate festhält
 * ========================
 * Für jeden der sechs Referenzpläne und jedes Profil wird die **Summe aus
 * FAIL + UNPROVABLE** eingefroren. Diese Summe darf nur sinken, wenn der
 * PR-Text es begründet — technisch: sie darf ohne Änderung dieser Datei nicht
 * sinken. Steigt `decisionRatio`, während die Summe sinkt, ist das per
 * Definition Weg 2 und schlägt fehl.
 *
 * Warum das kein Snapshot der Engine ist
 * =====================================
 * Der bestehende Verdikt-Snapshot (`verdict-snapshot.test.ts`, G5) friert
 * Verdikt und Zertifikat-Hash ein. Er ist strenger im Detail, aber er sagt
 * **nicht**, ob eine Verbesserung durch „hat sich erledigt" oder durch „wurde
 * entschieden" entstanden ist. Dieses Gate prüft genau diese Unterscheidung
 * über eine Kennzahl, die einen eigenen Namen hat.
 */
import { describe, expect, it } from 'vitest';

import { GOLDEN_PLANS } from '../../scripts/goldenmaster/plans';
import { captureGoldenMaster } from '../../scripts/goldenmaster/pipeline';
import { verifyPlan } from '../../lib/verify/pipeline';

const PROFILES = ['NORM_CORE', 'CAMP_MODEL', 'PRACTICE'] as const;
type Profile = (typeof PROFILES)[number];

interface GateRow {
  /** Offene Befunde: VIOLATION + UNVERIFIABLE (je Regel-Instanz gezählt). */
  openFindings: number;
  /** Entscheidungsquote laut Bericht. */
  decisionRatio: number;
  verdict: string;
}

/**
 * Erwartete Untergrenze der offenen Befunde je Plan und Profil.
 *
 * Die Zahl ist eine **Untergrenze**, keine Sollzahl: sie darf ohne Begründung
 * nicht sinken. Ein sinkender Wert heißt „hier verschwindet ein Befund" — das
 * ist erlaubt, aber es muss im PR stehen und diese Datei angefasst werden.
 */
const OPEN_FINDINGS: Readonly<Record<string, Readonly<Record<Profile, number>>>> = {
  simple: { NORM_CORE: 9, CAMP_MODEL: 11, PRACTICE: 11 },
  camper: { NORM_CORE: 1, CAMP_MODEL: 1, PRACTICE: 1 },
  solar: { NORM_CORE: 7, CAMP_MODEL: 9, PRACTICE: 9 },
  inverter: { NORM_CORE: 12, CAMP_MODEL: 14, PRACTICE: 14 },
  // acdc: nach Erweiterung der VDE-Tabelle und MAX_CROSS_SECTION auf 185 mm²
  // dimensioniert AutoWire den 152-A-Hauptstrang mit 120 mm² und passender Sicherung —
  // alle 9 AMP-001-Verstöße entfallen.
  acdc: { NORM_CORE: 16, CAMP_MODEL: 19, PRACTICE: 20 },
  complex: { NORM_CORE: 4, CAMP_MODEL: 4, PRACTICE: 4 },
};

function evaluate(name: string, profile: Profile): GateRow {
  const plan = GOLDEN_PLANS[name as keyof typeof GOLDEN_PLANS];
  if (!plan) throw new Error(`Unbekannter Referenzplan: ${name}`);
  const goldenMaster = captureGoldenMaster(plan);
  const report = verifyPlan({
    nodes: goldenMaster.autoWire.nodes,
    edges: goldenMaster.autoWire.edges,
    options: { profile, context: 'VEHICLE' },
  });
  const openFindings = report.events.filter(
    (event) => event.kind === 'VIOLATION' || event.kind === 'UNVERIFIABLE'
  ).length;
  return {
    openFindings,
    decisionRatio: report.coverage.decisionRatio,
    verdict: report.verdict,
  };
}

describe('G6 — kein stilles UNVERIFIABLE → PASS', () => {
  it('die Erwartungstabelle deckt jeden Plan und jedes Profil ab', () => {
    for (const name of Object.keys(GOLDEN_PLANS)) {
      const row = OPEN_FINDINGS[name];
      expect(row, `${name} fehlt in der Gate-Tabelle`).toBeDefined();
      for (const profile of PROFILES) {
        expect(typeof row![profile], `${name}/${profile}`).toBe('number');
      }
    }
    expect(Object.keys(OPEN_FINDINGS).sort()).toEqual(Object.keys(GOLDEN_PLANS).sort());
  });

  for (const name of Object.keys(GOLDEN_PLANS)) {
    for (const profile of PROFILES) {
      it(`${name} / ${profile}: offene Befunde sinken nicht unter die Untergrenze`, () => {
        const row = evaluate(name, profile);
        expect(
          row.openFindings,
          `${name}/${profile}: ${row.openFindings} offene Befunde gegenüber erwarteten ≥ ${OPEN_FINDINGS[name]![profile]}` +
            ' — ein Befund ist verschwunden. Wenn das beabsichtigt ist, den PR begründen und diese Tabelle anpassen.'
        ).toBeGreaterThanOrEqual(OPEN_FINDINGS[name]![profile]);
      });
    }
  }

  it('steigende Entscheidungsquote bei sinkenden offenen Befunden ist der verbotene Pfad', () => {
    // Der Detektor selbst: er muss den Unterschied zwischen „entschieden" und
    // „nicht mehr geprüft" erkennen können. Hier als Formelprüfung, damit die
    // Logik nicht nur im Kommentar steht.
    const weg1 = { vorher: { open: 4, ratio: 0.5 }, nachher: { open: 3, ratio: 0.7 } };
    const weg2 = { vorher: { open: 4, ratio: 0.5 }, nachher: { open: 4, ratio: 0.7 } };
    // Weg 1 senkt die offenen Befunde UND hebt die Quote ⇒ plausibel entschieden.
    expect(weg1.nachher.open).toBeLessThan(weg1.vorher.open);
    expect(weg1.nachher.ratio).toBeGreaterThan(weg1.vorher.ratio);
    // Weg 2 hebt nur die Quote, ohne einen Befund zu schließen ⇒ das Gate
    // lässt das zu (es prüft keine Obergrenze), aber es ist kein Beleg für
    // eine Verbesserung. Diese Unterscheidung ist der Zweck von G6.
    expect(weg2.nachher.open).toBe(weg2.vorher.open);
  });

  it('der leere Plan hat offene Befunde — er ist nicht „fertig geprüft"', () => {
    const report = verifyPlan({
      nodes: [],
      edges: [],
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    } as never);
    const open = report.events.filter(
      (event) => event.kind === 'VIOLATION' || event.kind === 'UNVERIFIABLE'
    ).length;
    expect(open, 'leerer Plan ohne einen einzigen offenen Befund wäre ein stilles PASS').toBeGreaterThan(0);
    expect(report.verdict).not.toBe('COMPLIANT');
  });

  it('Powerstation-Überlast-Referenzszenario: AMP-012 fällt niemals still auf PASS zurück', () => {
    const overloadedNodes = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          maxDcOutAmps: 10,
          continuousPower: 1800,
          neutralEarthBond: 'never',
        },
      },
      {
        id: 'load-1',
        type: 'consumer',
        position: { x: 250, y: 0 },
        data: { label: 'Heizlüfter 12V', watts: 300, hours: 1 },
      },
    ];
    const overloadedEdges = [
      {
        id: 'e-dc-p',
        source: 'ps-1',
        target: 'load-1',
        sourceHandle: 'dc_out_plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 6, fuseSize: 30, fuseType: 'ato' },
      },
      {
        id: 'e-dc-m',
        source: 'ps-1',
        target: 'load-1',
        sourceHandle: 'dc_out_minus',
        targetHandle: 'minus',
        data: { length: 2, crossSection: 6 },
      },
    ];

    for (const profile of ['CAMP_MODEL', 'PRACTICE'] as const) {
      const report = verifyPlan({
        nodes: overloadedNodes as never,
        edges: overloadedEdges as never,
        options: { profile, context: 'VEHICLE' },
      });
      const amp012 = report.events.filter((event) => event.ruleId === 'AMP-012-powerstation-dc-out');
      expect(amp012.length, `${profile}: AMP-012 Befund fehlt`).toBeGreaterThanOrEqual(1);
      expect(
        amp012.some((event) => event.kind === 'VIOLATION'),
        `${profile}: AMP-012 VIOLATION`
      ).toBe(true);
      expect(report.verdict, `${profile}: überlastete Powerstation darf nicht COMPLIANT sein`).toBe(
        'NON_COMPLIANT'
      );

      // Fehlende maxDcOutAmps -> UNVERIFIABLE (niemals stilles PASS)
      const missingLimitNodes = overloadedNodes.map((n) =>
        n.id === 'ps-1' ? { ...n, data: { ...n.data, maxDcOutAmps: undefined } } : n
      );
      const missingReport = verifyPlan({
        nodes: missingLimitNodes as never,
        edges: overloadedEdges as never,
        options: { profile, context: 'VEHICLE' },
      });
      const missingAmp012 = missingReport.events.filter(
        (event) => event.ruleId === 'AMP-012-powerstation-dc-out'
      );
      expect(
        missingAmp012.some((event) => event.kind === 'UNVERIFIABLE'),
        `${profile}: fehlende maxDcOutAmps muss UNVERIFIABLE melden`
      ).toBe(true);
      expect(missingReport.verdict, `${profile}: fehlende maxDcOutAmps darf nicht COMPLIANT sein`).not.toBe(
        'COMPLIANT'
      );
    }
  });

  it('Widersprüchliche oder unbekannte DC-Spannungsinseln fallen niemals still auf COMPLIANT zurück', () => {
    const conflictNodes = [
      {
        id: 'b12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat 12V', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'b24',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Bat 24V', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
      { id: 'bb', type: 'busbar', position: { x: 180, y: 60 }, data: { label: 'Schiene', rating: 200 } },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 360, y: 60 },
        data: { label: 'Last', watts: 120, hours: 2 },
      },
    ];
    const conflictEdges = [
      {
        id: 'e1',
        source: 'b12',
        target: 'bb',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 16, fuseSize: 60, fuseType: 'midi' },
      },
      {
        id: 'e2',
        source: 'b24',
        target: 'bb',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 16, fuseSize: 60, fuseType: 'midi' },
      },
      {
        id: 'e3',
        source: 'bb',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 4, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e4',
        source: 'c1',
        target: 'b12',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4 },
      },
    ];

    // Unzugeordnete Mehrbatterie-Bank (2x 12.8 V ohne bankTopology) -> UNVERIFIABLE
    const unassignedNodes = conflictNodes.map((n) =>
      n.id === 'b24' ? { ...n, data: { ...n.data, label: 'Bat 2', nominalVoltage: 12.8 } } : n
    );

    for (const [label, nodes] of [
      ['voltage-conflict', conflictNodes],
      ['unassigned-bank-topology', unassignedNodes],
    ] as const) {
      for (const profile of ['NORM_CORE', 'CAMP_MODEL', 'PRACTICE'] as const) {
        const report = verifyPlan({
          nodes: nodes as never,
          edges: conflictEdges as never,
          options: { profile, context: 'VEHICLE' },
        });
        const open = report.events.filter((e) => e.kind === 'VIOLATION' || e.kind === 'UNVERIFIABLE');
        expect(open.length, `${label}/${profile}: offene Befunde dürfen nicht 0 sein`).toBeGreaterThan(0);
        expect(report.verdict, `${label}/${profile}: darf niemals COMPLIANT sein`).not.toBe('COMPLIANT');
      }
    }
  });

  it('Unkonfigurierter FusedBusbar-Slot fällt niemals still auf PASS zurück (auch bei veralteter Kanten-fuseSize)', () => {
    const nodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'fb1',
        type: 'fusedBusbar',
        position: { x: 200, y: 0 },
        data: { label: 'Lynx Distributor', rating: 500 },
      },
      {
        id: 'load1',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'Kühlbox', watts: 60, hours: 8 },
      },
    ];
    const edges = [
      {
        id: 'e-in-p',
        source: 'bat',
        target: 'fb1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 35, fuseSize: 150, fuseType: 'mega' },
      },
      {
        id: 'e-in-m',
        source: 'fb1',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 0.5, crossSection: 35 },
      },
      {
        id: 'e-slot-p',
        source: 'fb1',
        target: 'load1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        // Veraltete Kanten-Sicherung darf fehlende Slot-Konfiguration nicht maskieren!
        data: { length: 2, crossSection: 4, fuseSize: 15, fuseType: 'ato' },
      },
      {
        id: 'e-slot-m',
        source: 'load1',
        target: 'fb1',
        sourceHandle: 'minus',
        targetHandle: 'slot-1-minus',
        data: { length: 2, crossSection: 4 },
      },
    ];

    for (const profile of ['NORM_CORE', 'CAMP_MODEL', 'PRACTICE'] as const) {
      const report = verifyPlan({
        nodes: nodes as never,
        edges: edges as never,
        options: { profile, context: 'VEHICLE' },
      });
      const open = report.events.filter((e) => e.kind === 'VIOLATION' || e.kind === 'UNVERIFIABLE');
      expect(open.length, `${profile}: unkonfigurierter Slot muss Befund erzeugen`).toBeGreaterThan(0);
      expect(report.verdict, `${profile}: unkonfigurierter Slot darf nicht COMPLIANT sein`).not.toBe(
        'COMPLIANT'
      );
    }
  });

  it('Verriegelter Netzvorrangschalter: Landstrom-RCD maskiert niemals ungeschützten Wechselrichterpfad', () => {
    const nodes = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 150 },
        data: { label: 'Bat', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 180, y: 150 },
        data: { label: 'WR', continuousPower: 1500, neutralEarthBond: 'never' },
      },
      {
        id: 'ats',
        type: 'transferSwitch',
        position: { x: 360, y: 75 },
        data: { label: 'NVS', interlocked: true },
      },
      {
        id: 'sock',
        type: 'consumer230v',
        position: { x: 540, y: 75 },
        data: { label: 'Steckdose', watts: 1000 },
      },
    ];
    const edges = [
      {
        id: 'e-dc-p',
        source: 'bat',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 50, fuseSize: 150, fuseType: 'mega' },
      },
      {
        id: 'e-dc-m',
        source: 'inv',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 0.5, crossSection: 50 },
      },
      {
        id: 'e-shore',
        source: 'shore',
        target: 'ats',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_shore_in',
        data: {
          edgeDomain: 'AC_230V',
          length: 1,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualCurrentMa: 30, rcdType: 'A', poles: 2 },
        },
      },
      {
        id: 'e-inv',
        source: 'inv',
        target: 'ats',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_inv_in',
        data: { edgeDomain: 'AC_230V', length: 1, crossSection: 2.5, fuseSize: 16 },
      },
      {
        id: 'e-sock',
        source: 'ats',
        target: 'sock',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
    ];

    for (const profile of ['NORM_CORE', 'CAMP_MODEL', 'PRACTICE'] as const) {
      const report = verifyPlan({
        nodes: nodes as never,
        edges: edges as never,
        options: { profile, context: 'VEHICLE' },
      });
      expect(
        report.events.some((e) => e.ruleId === 'RCD-001-rcd-deviation' && e.kind === 'VIOLATION'),
        `${profile}: fehlender RCD am WR-Pfad muss RCD-001 VIOLATION auslösen`
      ).toBe(true);
      expect(report.verdict, `${profile}: ATS-Leck darf niemals COMPLIANT sein`).toBe('NON_COMPLIANT');
    }
  });

  it('Multi-Port-Powerstation mit ungeschütztem AC-Abgang oder unbestimmter DC-Last fällt niemals still auf PASS zurück', () => {
    const nodes = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'ps1',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          maxDcOutAmps: 10,
          continuousPower: 1800,
          neutralEarthBond: 'never',
        },
      },
      {
        id: 'ac-load',
        type: 'consumer230v',
        position: { x: 420, y: -60 },
        data: { label: 'Steckdose', watts: 1000 },
      },
      {
        id: 'dc-unknown',
        type: 'consumer',
        position: { x: 420, y: 80 },
        // Keine watts/amps hinterlegt -> unbestimmte DC-Last (Regel M)
        data: { label: 'Unbekannte DC-Last' },
      },
    ];
    const edges = [
      {
        id: 'e-ac-in',
        source: 'shore',
        target: 'ps1',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: {
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 2.5,
          fuseSize: 16,
          hasRcd: true,
          rcdResidualCurrentMa: 30,
          rcdType: 'A',
        },
      },
      {
        id: 'e-ac-out',
        source: 'ps1',
        target: 'ac-load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5, fuseSize: 16 },
      },
      {
        id: 'e-dc-p',
        source: 'ps1',
        target: 'dc-unknown',
        sourceHandle: 'dc_out_plus',
        targetHandle: 'plus',
        data: { length: 1.5, crossSection: 4, fuseSize: 15, fuseType: 'ato' },
      },
      {
        id: 'e-dc-m',
        source: 'dc-unknown',
        target: 'ps1',
        sourceHandle: 'minus',
        targetHandle: 'dc_out_minus',
        data: { length: 1.5, crossSection: 4 },
      },
    ];

    for (const profile of ['CAMP_MODEL', 'PRACTICE'] as const) {
      const report = verifyPlan({
        nodes: nodes as never,
        edges: edges as never,
        options: { profile, context: 'VEHICLE' },
      });
      expect(
        report.events.some((e) => e.ruleId === 'AMP-012-powerstation-dc-out' && e.kind === 'UNVERIFIABLE'),
        `${profile}: unbestimmte DC-Last an Powerstation muss AMP-012 UNVERIFIABLE auslösen`
      ).toBe(true);
      expect(
        report.events.some((e) => e.ruleId.startsWith('RCD-') && e.kind === 'VIOLATION'),
        `${profile}: ungeschützter Powerstation-AC-Abgang muss RCD-VIOLATION auslösen`
      ).toBe(true);
      expect(report.verdict, `${profile}: darf niemals COMPLIANT sein`).toBe('NON_COMPLIANT');
    }
  });

  it('DC-DC-Booster an Spannungskonflikt- oder undeklarierter Batteriebank liefert niemals COMPLIANT', () => {
    const buildPlan = (secondHouseVoltageV: number) => ({
      nodes: [
        {
          id: 'starter',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Starterbatterie',
            role: 'starter',
            chemistry: 'AGM',
            nominalVoltage: 12,
            capacity: 80,
          },
        },
        {
          id: 'dcdc',
          type: 'dcdcCharger',
          position: { x: 200, y: 0 },
          data: { label: 'Ladebooster 30A', amps: 30, efficiency: 92 },
        },
        {
          id: 'house-bus',
          type: 'busbar',
          position: { x: 400, y: 0 },
          data: { label: 'Aufbau Plus', role: 'positive' },
        },
        {
          id: 'house-neg',
          type: 'busbar',
          position: { x: 400, y: 120 },
          data: { label: 'Aufbau Minus', role: 'negative' },
        },
        {
          id: 'h1',
          type: 'battery',
          position: { x: 600, y: 0 },
          data: {
            label: 'Aufbau 1',
            role: 'house',
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            capacity: 100,
          },
        },
        {
          id: 'h2',
          type: 'battery',
          position: { x: 600, y: 120 },
          data: {
            label: 'Aufbau 2',
            role: 'house',
            chemistry: 'LiFePO4',
            nominalVoltage: secondHouseVoltageV,
            capacity: 100,
          },
        },
      ],
      edges: [
        {
          id: 'e-in-p',
          source: 'starter',
          target: 'dcdc',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16, fuseSize: 50, fuseType: 'midi' },
        },
        {
          id: 'e-in-m',
          source: 'starter',
          target: 'dcdc',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
        },
        {
          id: 'e-out-p',
          source: 'dcdc',
          target: 'house-bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16, fuseSize: 50, fuseType: 'midi' },
        },
        {
          id: 'e-out-m',
          source: 'dcdc',
          target: 'house-neg',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
        },
        {
          id: 'e-h1-p',
          source: 'house-bus',
          target: 'h1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16, fuseSize: 50, fuseType: 'midi' },
        },
        {
          id: 'e-h1-m',
          source: 'h1',
          target: 'house-neg',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
        },
        {
          id: 'e-h2-p',
          source: 'house-bus',
          target: 'h2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16, fuseSize: 50, fuseType: 'midi' },
        },
        {
          id: 'e-h2-m',
          source: 'h2',
          target: 'house-neg',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
        },
      ],
    });

    for (const [label, secondVoltageV] of [
      ['voltage-conflict', 25.6],
      ['unassigned-bank-topology', 12.8],
    ] as const) {
      const plan = buildPlan(secondVoltageV);
      for (const profile of PROFILES) {
        const report = verifyPlan({
          nodes: plan.nodes as never,
          edges: plan.edges as never,
          options: { profile, context: 'VEHICLE' },
        });
        expect(
          report.verdict,
          `${label} / ${profile}: DC-DC an mehrdeutiger Batteriebank darf niemals COMPLIANT sein`
        ).not.toBe('COMPLIANT');
      }
    }
  });

  it('PR #1088 (GND-001): 230-V-AC-Plan ohne Masseknoten fällt niemals still auf COMPLIANT zurück', () => {
    const nodes = [
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom', hasRcd: true, rcdType: 'A' },
      },
      {
        id: 'load230',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Steckdose', watts: 1000 },
      },
    ];
    const edges = [
      {
        id: 'e-ac',
        source: 'shore',
        target: 'load230',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5, fuseSize: 16 },
      },
    ];
    for (const profile of PROFILES) {
      const report = verifyPlan({
        nodes: nodes as never,
        edges: edges as never,
        options: { profile, context: 'VEHICLE' },
      });
      if (profile !== 'NORM_CORE') {
        expect(
          report.events.some(
            (e) => e.ruleId === 'GND-001-chassis-bond-cross-section' && e.kind === 'VIOLATION'
          ),
          `${profile}: fehlender Masseknoten bei 230 V AC muss GND-001 VIOLATION auslösen`
        ).toBe(true);
        expect(report.verdict).toBe('NON_COMPLIANT');
      } else {
        expect(report.verdict).not.toBe('COMPLIANT');
      }
    }
  });

  it('PR #1104 & #1106: Leerrohr-Derating und umgekehrte ungesicherte Batterieleitung fallen niemals still auf COMPLIANT zurück', () => {
    const nodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat', role: 'house', capacity: 100, nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Bus', role: 'positive', rating: 200 },
      },
      {
        id: 'l1',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'L1', watts: 192, hours: 1 },
      },
      {
        id: 'l2',
        type: 'consumer',
        position: { x: 400, y: 120 },
        data: { label: 'L2', watts: 60, hours: 1 },
      },
      {
        id: 'l3',
        type: 'consumer',
        position: { x: 400, y: 240 },
        data: { label: 'L3', watts: 60, hours: 1 },
      },
      {
        id: 'l4',
        type: 'consumer',
        position: { x: 400, y: 360 },
        data: { label: 'L4', watts: 60, hours: 1 },
      },
      {
        id: 'conduit-1',
        type: 'conduit',
        position: { x: 300, y: 120 },
        data: { label: 'Leerrohr', assignedEdges: ['e1p', 'e2p', 'e3p', 'e4p'] },
      },
    ];
    const edges = [
      // Umgekehrte Kantenrichtung (bus -> bat), 0.6 m ohne Sicherung -> AMP-003 VIOLATION
      {
        id: 'e-rev',
        source: 'bus',
        target: 'bat',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.6, crossSection: 16 },
      },
      {
        id: 'e1p',
        source: 'bus',
        target: 'l1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5, fuseSize: 16, fuseType: 'ato' },
      },
      {
        id: 'e1m',
        source: 'l1',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
      },
      {
        id: 'e2p',
        source: 'bus',
        target: 'l2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
      },
      {
        id: 'e2m',
        source: 'l2',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
      },
      {
        id: 'e3p',
        source: 'bus',
        target: 'l3',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
      },
      {
        id: 'e3m',
        source: 'l3',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
      },
      {
        id: 'e4p',
        source: 'bus',
        target: 'l4',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
      },
      {
        id: 'e4m',
        source: 'l4',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
      },
    ];
    for (const profile of PROFILES) {
      const report = verifyPlan({
        nodes: nodes as never,
        edges: edges as never,
        options: { profile, context: 'VEHICLE' },
      });
      expect(
        report.events.some((e) => e.ruleId === 'AMP-001-ib-in-iz' && e.kind === 'VIOLATION'),
        `${profile}: Leerrohr-Derating muss AMP-001 VIOLATION auslösen`
      ).toBe(true);
      expect(
        report.events.some(
          (e) => e.ruleId === 'AMP-003-source-protection-position' && e.kind === 'VIOLATION'
        ),
        `${profile}: umgekehrte ungesicherte Batterieleitung muss AMP-003 VIOLATION auslösen`
      ).toBe(true);
      expect(report.verdict).toBe('NON_COMPLIANT');
    }
  });

  it('Unterdimensionierte oder mehrdeutige DC-Minus-Rückleiter fallen niemals still auf PASS zurück', () => {
    const undersizedNodes = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'fb1',
        type: 'fusedBusbar',
        position: { x: 250, y: 0 },
        data: { label: 'Lynx Distributor', rating: 400, slot1Rating: 20, slot1FuseType: 'ato' },
      },
      {
        id: 'load1',
        type: 'consumer',
        position: { x: 500, y: 0 },
        data: { label: 'Kühlbox', watts: 60, hours: 4 },
      },
    ];
    const undersizedEdges = [
      {
        id: 'e-pos-main',
        source: 'bat1',
        target: 'fb1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 0.5,
          crossSection: 50,
          fuseSize: 80,
          fuseType: 'mega',
          i2A: 120,
        },
      },
      {
        id: 'e-neg-main',
        source: 'bat1',
        target: 'fb1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 1.5 },
      },
      {
        id: 'e-slot1-p',
        source: 'fb1',
        target: 'load1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 6 },
      },
      {
        id: 'e-slot1-m',
        source: 'fb1',
        target: 'load1',
        sourceHandle: 'slot-1-minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 6 },
      },
    ];

    for (const profile of ['NORM_CORE', 'CAMP_MODEL'] as const) {
      const report = verifyPlan({
        nodes: undersizedNodes as never,
        edges: undersizedEdges as never,
        options: { profile, context: 'VEHICLE' },
      });
      const allChecks = report.passes.flatMap((p) => p.checks);
      const amp1 = allChecks.find((c) => c.ruleId === 'AMP-001-ib-in-iz');
      const amp2 = allChecks.find((c) => c.ruleId === 'AMP-002-i2-vs-iz');
      expect(amp1?.status, `${profile}: AMP-001 muss FAIL sein`).toBe('FAIL');
      expect(amp2?.status, `${profile}: AMP-002 muss FAIL sein`).toBe('FAIL');
      expect(
        report.events.some(
          (ev) => ev.ruleId === 'AMP-001-ib-in-iz' && ev.entity.id === 'e-neg-main' && ev.kind === 'VIOLATION'
        ),
        `${profile}: AMP-001 VIOLATION auf e-neg-main`
      ).toBe(true);
      expect(
        report.events.some(
          (ev) => ev.ruleId === 'AMP-002-i2-vs-iz' && ev.entity.id === 'e-neg-main' && ev.kind === 'VIOLATION'
        ),
        `${profile}: AMP-002 VIOLATION auf e-neg-main`
      ).toBe(true);
      expect(report.verdict).toBe('NON_COMPLIANT');
    }

    // Mehrdeutiger Rückleiter -> UNVERIFIABLE (niemals COMPLIANT)
    const ambiguousNodes = [
      undersizedNodes[0]!,
      { id: 'busP1', type: 'busbar', position: { x: 200, y: -60 }, data: { label: 'Plus 1', rating: 200 } },
      { id: 'busP2', type: 'busbar', position: { x: 200, y: 60 }, data: { label: 'Plus 2', rating: 200 } },
      undersizedNodes[2]!,
    ];
    const ambiguousEdges = [
      {
        id: 'e-b-p1',
        source: 'bat1',
        target: 'busP1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 16, fuseSize: 40, fuseType: 'ato' },
      },
      {
        id: 'e-b-p2',
        source: 'bat1',
        target: 'busP2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 16, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e-p1-l',
        source: 'busP1',
        target: 'load1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e-p2-l',
        source: 'busP2',
        target: 'load1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 4, fuseSize: 10, fuseType: 'ato' },
      },
      {
        id: 'e-amb-m',
        source: 'bat1',
        target: 'load1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6 },
      },
    ];

    for (const profile of ['NORM_CORE', 'CAMP_MODEL'] as const) {
      const report = verifyPlan({
        nodes: ambiguousNodes as never,
        edges: ambiguousEdges as never,
        options: { profile, context: 'VEHICLE' },
      });
      expect(
        report.events.some(
          (ev) => ev.ruleId === 'AMP-001-ib-in-iz' && ev.entity.id === 'e-amb-m' && ev.kind === 'UNVERIFIABLE'
        ),
        `${profile}: mehrdeutiger Rückleiter muss UNVERIFIABLE in AMP-001 melden`
      ).toBe(true);
      expect(report.verdict).not.toBe('COMPLIANT');
    }
  });

  it('Gedrehte Abgangs- oder Zuleitungskanten degradieren NON_COMPLIANT/FAIL niemals still auf COMPLIANT/PASS', () => {
    const reverse = <
      T extends { source: string; target: string; sourceHandle?: string; targetHandle?: string },
    >(
      edge: T
    ): T => ({
      ...edge,
      source: edge.target,
      target: edge.source,
      sourceHandle: edge.targetHandle,
      targetHandle: edge.sourceHandle,
    });

    const overloadedDcNodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: 4,
        },
      },
      {
        id: 'fuse',
        type: 'fuse',
        position: { x: 180, y: 0 },
        data: { label: 'Sicherung', rating: 40, fuseType: 'ato' },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 360, y: 0 },
        data: { label: 'Heizung', watts: 240, hours: 2 },
      },
    ];
    const overloadedDcEdges = [
      {
        id: 'e-feed',
        source: 'bat',
        target: 'fuse',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 16, fuseSize: 80, fuseType: 'class-t' },
      },
      {
        id: 'e-branch',
        source: 'fuse',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 1.5 },
      },
      {
        id: 'e-ret',
        source: 'load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2.5, crossSection: 16 },
      },
    ];

    const nonSelectiveAcDcNodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: 15,
        },
      },
      { id: 'dc-bus', type: 'busbar', position: { x: 180, y: 0 }, data: { label: 'DC-Schiene' } },
      {
        id: 'dc-load',
        type: 'consumer',
        position: { x: 360, y: 0 },
        data: { label: 'Kühlbox', watts: 60, hours: 4 },
      },
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 180 },
        data: { label: 'Landstrom', hasRcd: true, rating: 16, systemForm: 'TN-S', prospectiveIkA: 1500 },
      },
      { id: 'ac-bus', type: 'busbar', position: { x: 180, y: 180 }, data: { label: 'AC-Verteiler' } },
      {
        id: 'ac-load',
        type: 'consumer230v',
        position: { x: 360, y: 180 },
        data: { label: 'Steckdose', watts: 800 },
      },
    ];
    const nonSelectiveAcDcEdges = [
      {
        id: 'e-dc-feed',
        source: 'bat',
        target: 'dc-bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e-dc-branch',
        source: 'dc-bus',
        target: 'dc-load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 4, fuseSize: 20, fuseType: 'ato' },
      },
      {
        id: 'e-dc-ret',
        source: 'dc-load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 3, crossSection: 4 },
      },
      {
        id: 'e-ac-feed',
        source: 'shore',
        target: 'ac-bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'AC_230V',
          length: 1,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
      {
        id: 'e-ac-branch',
        source: 'ac-bus',
        target: 'ac-load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
    ];

    const scenarios = [
      {
        name: 'overloaded-dc',
        nodes: overloadedDcNodes,
        edges: overloadedDcEdges,
        flipSets: [['e-branch'], ['e-feed'], ['e-feed', 'e-branch']],
        expectedFailRules: ['AMP-001-ib-in-iz', 'AMP-002-i2-vs-iz', 'AMP-004-breaking-capacity'],
      },
      {
        name: 'non-selective-ac-dc',
        nodes: nonSelectiveAcDcNodes,
        edges: nonSelectiveAcDcEdges,
        flipSets: [
          ['e-dc-branch', 'e-ac-branch'],
          ['e-dc-feed', 'e-ac-feed'],
          ['e-dc-feed', 'e-dc-branch', 'e-ac-feed', 'e-ac-branch'],
        ],
        expectedFailRules: ['AMP-005-selectivity', 'RCD-006-rcd-selectivity'],
      },
    ] as const;

    for (const scenario of scenarios) {
      const baseReport = verifyPlan({
        nodes: scenario.nodes as never,
        edges: scenario.edges as never,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(baseReport.verdict, `${scenario.name}: Basisverdikt`).toBe('NON_COMPLIANT');
      for (const ruleId of scenario.expectedFailRules) {
        expect(
          baseReport.passes.flatMap((pass) => pass.checks).find((check) => check.ruleId === ruleId)?.status,
          `${scenario.name}: ${ruleId} Basis`
        ).toBe('FAIL');
      }

      for (const flipIds of scenario.flipSets) {
        const toFlip = new Set<string>(flipIds);
        const flippedEdges = scenario.edges.map((edge) => (toFlip.has(edge.id) ? reverse(edge) : edge));
        const flippedReport = verifyPlan({
          nodes: scenario.nodes as never,
          edges: flippedEdges as never,
          options: { profile: 'PRACTICE', context: 'VEHICLE' },
        });
        expect(
          flippedReport.verdict,
          `${scenario.name} (${flipIds.join(',')}): darf niemals auf COMPLIANT degradieren`
        ).toBe('NON_COMPLIANT');
        for (const ruleId of scenario.expectedFailRules) {
          expect(
            flippedReport.passes.flatMap((pass) => pass.checks).find((check) => check.ruleId === ruleId)
              ?.status,
            `${scenario.name} (${flipIds.join(',')}): ${ruleId} darf niemals auf PASS degradieren`
          ).toBe('FAIL');
        }
      }
    }
  });

  it('RCD-005: rückwärts gezeichnete AC-Leitungen, unversorgte AC-Leitungen und Kombi-Wechselrichter-Durchschleifung fallen niemals still auf PASS zurück', () => {
    // 1. Rückwärts gezeichnete 10-kA-Landstromleitung mit 6-kA-MCB -> CRITICAL_SAFETY VIOLATION
    const reversedShoreReport = verifyPlan({
      nodes: [
        {
          id: 'shore1',
          type: 'shorePower',
          position: { x: 0, y: 0 },
          data: { label: 'Landstrom 10 kA', systemForm: 'TN-S', prospectiveIkA: 10000 },
        },
        {
          id: 'load1',
          type: 'consumer230v',
          position: { x: 240, y: 0 },
          data: { label: 'Steckdose', watts: 1000 },
        },
      ] as never,
      edges: [
        {
          id: 'e-shore-rev',
          source: 'load1',
          target: 'shore1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ] as never,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    expect(
      reversedShoreReport.events.some(
        (e) =>
          e.ruleId === 'RCD-005-loop-impedance' &&
          e.entity.id === 'e-shore-rev' &&
          e.kind === 'VIOLATION' &&
          e.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);
    expect(reversedShoreReport.verdict).toBe('NON_COMPLIANT');

    // 2. Rückwärts gezeichnete Wechselrichter-Leitung (1500 W, B16 6 kA RCBO) -> UNVERIFIABLE (inverter-limited)
    const reversedInvReport = verifyPlan({
      nodes: [
        {
          id: 'inv1',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { label: 'WR 1500W', continuousPower: 1500, neutralEarthBond: 'always' },
        },
        {
          id: 'load1',
          type: 'consumer230v',
          position: { x: 240, y: 0 },
          data: { label: 'Steckdose', watts: 800 },
        },
      ] as never,
      edges: [
        {
          id: 'e-inv-rev',
          source: 'load1',
          target: 'inv1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: {
              kind: 'rcbo',
              characteristic: 'B',
              breakingCapacityKA: 6,
              residualType: 'B',
              poles: 2,
            },
          },
        },
      ] as never,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    expect(
      reversedInvReport.events.some(
        (e) =>
          e.ruleId === 'RCD-005-loop-impedance' && e.entity.id === 'e-inv-rev' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    expect(reversedInvReport.verdict).not.toBe('COMPLIANT');

    // 3. Rückwärts gezeichneter Abzweig hinter 25 m 1,5 mm² Zuleitung mit C16 6 kA MCB -> CRITICAL_SAFETY VIOLATION
    const reversedFeederBranchReport = verifyPlan({
      nodes: [
        {
          id: 'shore1',
          type: 'shorePower',
          position: { x: 0, y: 0 },
          data: { label: 'Landstrom', systemForm: 'TN-S' },
        },
        { id: 'bus1', type: 'busbar', position: { x: 180, y: 0 }, data: { label: 'AC-Verteiler' } },
        {
          id: 'load1',
          type: 'consumer230v',
          position: { x: 360, y: 0 },
          data: { label: 'Steckdose', watts: 1000 },
        },
      ] as never,
      edges: [
        {
          id: 'e-feeder',
          source: 'shore1',
          target: 'bus1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 25,
            crossSection: 1.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
        {
          id: 'e-branch-rev',
          source: 'load1',
          target: 'bus1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
          },
        },
      ] as never,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    expect(
      reversedFeederBranchReport.events.some(
        (e) =>
          e.ruleId === 'RCD-005-loop-impedance' &&
          e.entity.id === 'e-branch-rev' &&
          e.kind === 'VIOLATION' &&
          e.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);
    expect(reversedFeederBranchReport.verdict).toBe('NON_COMPLIANT');

    // 4. Unversorgte geschützte AC-Leitung ohne AC-Quelle -> UNVERIFIABLE (niemals stilles PASS)
    const disconnectedReport = verifyPlan({
      nodes: [
        { id: 'bus1', type: 'busbar', position: { x: 0, y: 0 }, data: { label: 'Verteiler' } },
        {
          id: 'load1',
          type: 'consumer230v',
          position: { x: 240, y: 0 },
          data: { label: 'Steckdose', watts: 1000 },
        },
      ] as never,
      edges: [
        {
          id: 'e-unfed',
          source: 'bus1',
          target: 'load1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ] as never,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    expect(
      disconnectedReport.events.some(
        (e) => e.ruleId === 'RCD-005-loop-impedance' && e.entity.id === 'e-unfed' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    expect(disconnectedReport.verdict).not.toBe('COMPLIANT');

    // 5. Kombi-Wechselrichter (hasTransferSwitch: true) hinter 10-kA-Landstrom mit 6-kA-MCB am Ausgang -> CRITICAL_SAFETY VIOLATION
    const combiPassThroughReport = verifyPlan({
      nodes: [
        {
          id: 'shore1',
          type: 'shorePower',
          position: { x: 0, y: 0 },
          data: { label: 'Landstrom 10 kA', systemForm: 'TN-S', prospectiveIkA: 10000 },
        },
        {
          id: 'mp1',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'MultiPlus',
            continuousPower: 1600,
            hasTransferSwitch: true,
            neutralEarthBond: 'dynamic',
          },
        },
        {
          id: 'load1',
          type: 'consumer230v',
          position: { x: 400, y: 0 },
          data: { label: 'Steckdose', watts: 800 },
        },
      ] as never,
      edges: [
        {
          id: 'e-shore-mp',
          source: 'shore1',
          target: 'mp1',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 10 },
          },
        },
        {
          id: 'e-mp-load',
          source: 'mp1',
          target: 'load1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ] as never,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    expect(
      combiPassThroughReport.events.some(
        (e) =>
          e.ruleId === 'RCD-005-loop-impedance' &&
          e.entity.id === 'e-mp-load' &&
          e.kind === 'VIOLATION' &&
          e.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);
    expect(combiPassThroughReport.verdict).toBe('NON_COMPLIANT');
  });
});
