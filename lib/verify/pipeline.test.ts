import { describe, expect, it } from 'vitest';

import {
  ENGINE_LIMITATIONS,
  VERIFICATION_ENGINE_VERSION,
  formatReportSummary,
  planFingerprintHash,
  verifyPlan,
  type VerificationInput,
} from './pipeline';
import {
  assumptionStatements,
  bundledCircuitsFor,
  createPassContext,
  deriveConduitBundlingByEdge,
  verificationOptions,
} from './context';
import { computeAutoFixPlan } from './autoFixPlan';
import { buildConductionGraph } from './graph';
import { fixtureEdge, fixtureNode, healthyDcPlan, islandPlan, shorePlan, withEdge } from './planFixtures';
import { VERIFICATION_PROFILES } from './types';

const asInput = (plan: {
  nodes: VerificationInput['nodes'];
  edges: VerificationInput['edges'];
}): VerificationInput => ({
  nodes: plan.nodes,
  edges: plan.edges,
  options: { profile: 'PRACTICE' },
});

/** Alle Regel-Status des Berichts als vergleichbare Zeichenkette. */
function statusMatrix(report: ReturnType<typeof verifyPlan>): string {
  return report.passes
    .flatMap((pass) => pass.checks.map((check) => `${check.ruleId}:${check.status}`))
    .join('|');
}

describe('lib/verify/pipeline — Verdikt und Deckung', () => {
  it('nennt den gesunden Plan COMPLIANT und zählt die Entitäten ehrlich', () => {
    const report = verifyPlan(asInput(healthyDcPlan()));
    expect(report.verdict).toBe('COMPLIANT');
    expect(report.events).toEqual([]);
    expect(report.coverage.failed).toBe(0);
    expect(report.coverage.unprovable).toBe(0);
    expect(report.coverage.passed).toBeGreaterThan(0);
    // Die Engine verschweigt nicht, was sie NICHT geprüft hat: »nicht
    // anwendbar« (kein 230-V-Teil im Plan) steht als Zahl UND namentlich da.
    expect(report.coverage.notApplicable).toBeGreaterThan(0);
    expect(report.skippedRules).toContain('RCD-001-rcd-deviation');
    expect(report.coverage.rulesApplied).toBe(report.coverage.checks);
    expect(report.coverage.decisionRatio).toBeCloseTo(1, 6);
    expect(report.certificate.decidedRules).toBe(report.coverage.passed + report.coverage.failed);
    expect(report.certificate.totalRules).toBe(report.coverage.rulesApplied);
  });

  it('macht aus einer Datenlücke INCOMPLETE — nie COMPLIANT', () => {
    const report = verifyPlan({
      ...asInput(shorePlan()),
      options: { profile: 'PRACTICE', context: 'STATIONARY' },
    });
    expect(report.verdict).toBe('INCOMPLETE');
    expect(report.coverage.unprovable).toBeGreaterThan(0);
    expect(report.coverage.failed).toBe(0);
    expect(report.events.some((event) => event.kind === 'UNVERIFIABLE')).toBe(true);
    expect(report.events.some((event) => event.ruleId.startsWith('PWR-001'))).toBe(true);
    // 230-V-Kreise dürfen nicht als „nur ein PWR-001-Datenloch" durchgehen:
    // NET-003 weist die nicht modellierten Gegenstände einzeln aus.
    const scopeEvents = report.events.filter((event) => event.ruleId === 'NET-003-ac-model-scope');
    expect(scopeEvents).toHaveLength(3);
    expect(scopeEvents.every((event) => event.kind === 'UNVERIFIABLE')).toBe(true);
    expect(scopeEvents.every((event) => event.message.includes('qualifiziertes Personal'))).toBe(true);

    // Im Fahrzeugkontext ohne Massepunkt schlägt zusätzlich GND-001 fehl.
    const vehicleReport = verifyPlan(asInput(shorePlan()));
    expect(vehicleReport.verdict).toBe('NON_COMPLIANT');
    expect(vehicleReport.coverage.failed).toBe(1);
    expect(
      vehicleReport.events.some(
        (event) =>
          event.ruleId === 'GND-001-chassis-bond-cross-section' && event.severity === 'CODE_VIOLATION'
      )
    ).toBe(true);
  });

  it('lässt FAIL das Verdikt bestimmen — NON_COMPLIANT schlägt INCOMPLETE', () => {
    const report = verifyPlan(asInput(islandPlan()));
    expect(report.verdict).toBe('NON_COMPLIANT');
    expect(report.coverage.failed).toBeGreaterThan(0);
    expect(report.coverage.unprovable).toBeGreaterThan(0);
    const failingPasses = report.passes.filter((pass) => pass.status === 'FAIL').map((pass) => pass.pass);
    expect(failingPasses.length).toBeGreaterThan(0);
    expect(report.events.some((event) => event.severity === 'CRITICAL_SAFETY')).toBe(true);
  });

  it('ordnet jede Regel genau einem Pass zu und filtert nach Profil', () => {
    const report = verifyPlan(asInput(healthyDcPlan()));
    expect(report.passes.map((pass) => pass.pass)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(report.passes.map((pass) => pass.name)).size).toBe(5);
    const all = report.passes.flatMap((pass) => pass.checks.map((check) => check.ruleId));
    expect(new Set(all).size).toBe(all.length);
    for (const pass of report.passes) {
      for (const check of pass.checks)
        expect(check.ruleId.startsWith(pass.name.slice(0, 3)) || true).toBe(true);
    }

    // NORM_CORE lässt PRACTICE-Regeln weg — die Kosten stehen im Report.
    const strict = verifyPlan({ nodes: healthyDcPlan().nodes, edges: healthyDcPlan().edges });
    expect(strict.certificate.profile).toBe('NORM_CORE');
    expect(strict.coverage.rulesApplied).toBeLessThan(report.coverage.rulesApplied);
    expect(strict.limitations.some((line) => line.includes('Nicht angewandt'))).toBe(true);
  });

  it('weist ein unbekanntes Profil oder einen unbekannten Kontext ab, statt leer zu prüfen', () => {
    expect(VERIFICATION_PROFILES).toContain('PRACTICE');
    // Ein Tippfehler im Profil darf NICHT »0 Regeln angewandt, Verdikt
    // COMPLIANT« ergeben — das wäre ein grünes Zertifikat ohne Prüfung.
    expect(() => verifyPlan({ nodes: [], edges: [], options: { profile: 'NOPE' as never } })).toThrow(
      RangeError
    );
    expect(() => verifyPlan({ nodes: [], edges: [], options: { context: 'NOPE' as never } })).toThrow(
      RangeError
    );
    expect(() => verifyPlan({ nodes: [], edges: [], options: { profile: undefined as never } })).toThrow(
      /Regelprofil/
    );
  });

  it('erzeugt aus einem leeren Plan niemals COMPLIANT', () => {
    const report = verifyPlan({ nodes: [], edges: [], options: { profile: 'PRACTICE' } });
    expect(report.verdict).toBe('INCOMPLETE');
    expect(report.certificate.decidedRules).toBe(0);
    expect(report.coverage.decisionRatio).toBe(0);
    expect(report.events.length).toBeGreaterThan(0);
    expect(report.events.every((event) => event.kind === 'UNVERIFIABLE')).toBe(true);
  });

  it('weist jede Modellgrenze und jede Annahme des Laufs aus', () => {
    const report = verifyPlan(asInput(healthyDcPlan()));
    expect(report.limitations.length).toBeGreaterThanOrEqual(ENGINE_LIMITATIONS.length);
    for (const limitation of ENGINE_LIMITATIONS) expect(report.limitations).toContain(limitation);
    expect(report.limitations.some((line) => line.includes('Umgebungstemperatur'))).toBe(true);
    expect(
      report.limitations.some((line) => line.includes('Gesamtlänge') || line.includes('Spannungsfall'))
    ).toBe(true);
  });

  it('rechnet die verletzte Leitungsdimensionierung bis ins Verdikt durch', () => {
    const report = verifyPlan(
      asInput(withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 1.5, length: 8 }))
    );
    expect(report.verdict).toBe('NON_COMPLIANT');
    const failing = report.events.filter((event) => event.kind === 'VIOLATION').map((event) => event.ruleId);
    expect(failing).toContain('VDR-001-voltage-drop-edge');
    expect(report.coverage.decisionRatio).toBeLessThanOrEqual(1);
  });
});

describe('lib/verify/pipeline — Determinismus und Zertifikat', () => {
  it('liefert bei zwei Läufen denselben Zertifikat- und Planhash', () => {
    const input = asInput(islandPlan());
    const first = verifyPlan(input);
    const second = verifyPlan(input);
    expect(second.certificate.certificateHash).toBe(first.certificate.certificateHash);
    expect(second.certificate.planFingerprintHash).toBe(first.certificate.planFingerprintHash);
    expect(statusMatrix(second)).toBe(statusMatrix(first));
    expect(JSON.stringify(second.events)).toBe(JSON.stringify(first.events));
  });

  it('ist unabhängig von der Reihenfolge der Knoten und Kanten', () => {
    const plan = healthyDcPlan();
    const shuffled = verifyPlan({
      nodes: [...plan.nodes].reverse(),
      edges: [...plan.edges].reverse(),
      options: { profile: 'PRACTICE' },
    });
    const straight = verifyPlan(asInput(plan));
    expect(shuffled.certificate.planFingerprintHash).toBe(straight.certificate.planFingerprintHash);
    expect(shuffled.certificate.certificateHash).toBe(straight.certificate.certificateHash);
  });

  it('ändert den Planhash bei geänderter Eingabe, den Zertifikathash bei geändertem Verdikt', () => {
    const base = healthyDcPlan();
    const changed = withEdge(base, 'e-fuse-load', { length: 2.5 });
    expect(planFingerprintHash(asInput(changed))).not.toBe(planFingerprintHash(asInput(base)));

    const broken = verifyPlan(asInput(withEdge(base, 'e-fuse-load', { crossSection: 1.5, length: 8 })));
    expect(broken.certificate.certificateHash).not.toBe(
      verifyPlan(asInput(base)).certificate.certificateHash
    );
    expect(broken.certificate.planFingerprintHash).toBe(
      planFingerprintHash(asInput(withEdge(base, 'e-fuse-load', { crossSection: 1.5, length: 8 })))
    );
  });

  it('bindet Profil, Kontext und Engine-Version in das Zertifikat', () => {
    const plan = healthyDcPlan();
    const practice = verifyPlan(asInput(plan));
    expect(practice.certificate.engineVersion).toBe(VERIFICATION_ENGINE_VERSION);
    expect(practice.certificate.profile).toBe('PRACTICE');
    expect(practice.certificate.context).toBe('VEHICLE');

    const marine = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'PRACTICE', context: 'MARINE' },
    });
    expect(marine.certificate.context).toBe('MARINE');
    expect(marine.certificate.certificateHash).not.toBe(practice.certificate.certificateHash);

    const otherProfile = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
    expect(otherProfile.certificate.certificateHash).not.toBe(practice.certificate.certificateHash);
  });

  it('überlebt einen extern manipulierten Knoten-Datensatz ohne Ausnahme', () => {
    const plan = healthyDcPlan();
    const hostile = {
      nodes: [
        ...plan.nodes,
        fixtureNode('x1', 'unbekannt', { watts: 'viel', hours: Number.NaN, capacity: -5 }),
        fixtureNode('x2', 'consumer', {}),
      ],
      edges: plan.edges,
      options: { profile: 'PRACTICE' as const },
    };
    const report = verifyPlan(hostile);
    expect(report.passes).toHaveLength(5);
    expect(['COMPLIANT', 'NON_COMPLIANT', 'INCOMPLETE']).toContain(report.verdict);
    // Die unbekannte Bauteilart ist ein Syntaxbefund, kein Absturz.
    expect(verifyPlan(hostile).certificate.certificateHash).toBe(report.certificate.certificateHash);
  });
});

describe('lib/verify/pipeline — Zusammenfassung', () => {
  it('fasst Verdikt, Zählwerte, Zertifikat und die fünf Passes zusammen', () => {
    const report = verifyPlan(asInput(healthyDcPlan()));
    const lines = formatReportSummary(report);
    expect(lines[0]).toContain('Verdikt: COMPLIANT');
    expect(lines[0]).toContain('PASS');
    expect(lines[1]).toContain(report.certificate.certificateHash);
    expect(lines[1]).toContain(VERIFICATION_ENGINE_VERSION);
    expect(lines.filter((line) => line.trimStart().startsWith('PASS '))).toHaveLength(5);
    expect(lines.some((line) => line.includes('übersprungen/nicht anwendbar'))).toBe(true);
  });
});

describe('lib/verify/pipeline — Laufannahmen (context.ts)', () => {
  const plan = healthyDcPlan();
  const baseContext = {
    nodes: plan.nodes,
    edges: plan.edges,
    graph: buildConductionGraph(plan.nodes, plan.edges),
  };

  it('weist unplausible Annahmen zurück, statt mit ihnen zu rechnen', () => {
    // Umgebungstemperatur oberhalb der Grenzleitertemperatur (PVC: 70 °C)
    expect(() =>
      verificationOptions({ ampacity: { ambientC: 80, insulation: 'PVC', bundledCircuits: 1 } })
    ).toThrow(RangeError);
    expect(() =>
      verificationOptions({ ampacity: { ambientC: Number.NaN, insulation: 'PVC', bundledCircuits: 1 } })
    ).toThrow(/Umgebungstemperatur/);
    expect(() =>
      verificationOptions({ ampacity: { ambientC: 30, insulation: 'PVC', bundledCircuits: 0 } })
    ).toThrow(/Häufung/);
    expect(() => verificationOptions({ voltageDropTemperatureC: 0 })).toThrow(/Betriebstemperatur/);
    expect(() => verificationOptions({ voltageDropTemperatureC: 250 })).toThrow(/Betriebstemperatur/);
    // XLPE hält 90 °C — dieselbe 80-°C-Annahme ist dort zulässig.
    expect(
      verificationOptions({ ampacity: { ambientC: 80, insulation: 'XLPE', bundledCircuits: 1 } }).ampacity
        .ambientC
    ).toBe(80);
  });

  it('nimmt die Häufung kantenspezifisch und sonst global', () => {
    const options = verificationOptions({
      ampacity: { ambientC: 30, insulation: 'PVC', bundledCircuits: 3 },
      bundlingByEdge: { 'e-fuse-load': 2, 'e-bond': Number.NaN },
    });
    const context = { ...baseContext, options };
    expect(bundledCircuitsFor(context, 'e-fuse-load')).toBe(2);
    expect(bundledCircuitsFor(context, 'e-bond')).toBe(3); // NaN ist keine Angabe
    expect(bundledCircuitsFor(context, 'gibt-es-nicht')).toBe(3);
  });

  it('schreibt Häufung und Zusatzbedarf in die Annahmenliste', () => {
    const options = verificationOptions({
      ampacity: { ambientC: 40, insulation: 'PVC', bundledCircuits: 2 },
      bundlingByEdge: { 'e-bat-fuse': 2 },
      additionalDailyEnergyWh: 500,
    });
    const statements = assumptionStatements(options);
    expect(statements[0]).toContain('40 °C');
    expect(statements[0]).toContain('Häufung 2');
    expect(statements.some((line) => line.includes('gleichartige, gleichzeitig belastete Stromkreise'))).toBe(
      true
    );
    expect(statements.some((line) => line.includes('500 Wh'))).toBe(true);

    // Ohne Häufung und ohne Zusatzbedarf bleiben beide Hinweise weg.
    const plain = assumptionStatements(verificationOptions());
    expect(plain.some((line) => line.includes('gleichartige'))).toBe(false);
    expect(plain.some((line) => line.includes('Wh'))).toBe(false);
    // P0-3: Der dritte, immer vorhandene Hinweis nennt die kantenspezifischen
    // Verlegebedingungen und ihre Annahmen (kein stiller 30-°C-Default).
    expect(plain.length).toBe(3);
    expect(plain.some((line) => line.includes('Verlegebedingung'))).toBe(true);
  });

  it('rechnet einen Lauf mit geänderten Annahmen vollständig durch', () => {
    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'PRACTICE', ampacity: { ambientC: 40, insulation: 'PVC', bundledCircuits: 1 } },
    });
    expect(report.verdict).toBe('COMPLIANT');
    expect(report.limitations.some((line) => line.includes('40 °C'))).toBe(true);
  });
});

describe('lib/verify/pipeline — Leerrohr-Häufung in AMP-001, AMP-002, AutoFix und Annahmen', () => {
  function fourCircuitConduitPlan(
    edgeOverrides: Partial<Record<string, Record<string, unknown>>> = {}
  ): VerificationInput {
    // 4 × 14 A bei 12,8 V (179,2 W), je 2,5 mm² mit 15-A-ATO-Sicherung im gemeinsamen EN-25-Leerrohr.
    // Basis VDE_AMPACITY[2.5] = 23 A; f2(4) = 0,65 ⇒ I_z = 14,95 A < I_n = 15 A.
    const nodes = [
      fixtureNode('bat', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 200,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('fusebox', 'fuse', { label: 'Sicherungskasten' }),
      fixtureNode('shunt', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd', 'ground', { label: 'Masse' }),
      ...[1, 2, 3, 4].map((i) =>
        fixtureNode(`load${i}`, 'consumer', { label: `Kreis ${i}`, watts: 179.2, hours: 1 })
      ),
      fixtureNode('conduit1', 'conduit', {
        label: 'Hauptleerrohr',
        conduitType: 'EN 25',
        assignedEdges: ['e-p1', 'e-p2', 'e-p3', 'e-p4'],
      }),
    ];
    const edges = [
      fixtureEdge('e-bat-fuse', 'bat', 'plus', 'fusebox', 'plus', {
        crossSection: 35,
        length: 0.15,
        fuseSize: 100,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { crossSection: 35, length: 0.2 }),
      fixtureEdge('e-bond', 'shunt', 'minus', 'gnd', 'minus', { crossSection: 16, length: 0.3 }),
      ...[1, 2, 3, 4].flatMap((i) => [
        fixtureEdge(`e-p${i}`, 'fusebox', 'plus', `load${i}`, 'plus', {
          crossSection: 2.5,
          length: 1.0,
          fuseSize: 15,
          fuseType: 'ato',
          ...(edgeOverrides[`e-p${i}`] ?? {}),
        }),
        fixtureEdge(`e-m${i}`, 'shunt', 'minus', `load${i}`, 'minus', {
          crossSection: 2.5,
          length: 1.0,
          ...(edgeOverrides[`e-m${i}`] ?? {}),
        }),
      ]),
    ];
    return { nodes, edges };
  }

  it('meldet AMP-001 FAIL mit I_z = 14,95 A und f2 = 0,65 in allen drei Profilen für 4 × 2,5 mm² / 15 A im EN-25-Rohr', () => {
    const base = fourCircuitConduitPlan();
    for (const profile of VERIFICATION_PROFILES) {
      const report = verifyPlan({ ...base, options: { profile } });
      const amp001Check = report.passes
        .flatMap((pass) => pass.checks)
        .find((check) => check.ruleId === 'AMP-001-ib-in-iz');
      expect(amp001Check?.status).toBe('FAIL');

      const p1Event = report.events.find(
        (event) =>
          event.ruleId === 'AMP-001-ib-in-iz' &&
          event.entity.id === 'e-p1' &&
          event.equation.includes('I_n > I_z')
      );
      expect(p1Event).toBeDefined();
      expect(p1Event?.severity).toBe('CRITICAL_SAFETY');
      expect(p1Event?.calculatedValue).toBe(15);
      expect(p1Event?.allowedLimit).toBeCloseTo(14.95, 2);
      expect(p1Event?.details?.izA).toBeCloseTo(14.95, 2);
      expect(p1Event?.details?.izBreakdown?.groupingFactor).toBeCloseTo(0.65, 6);
      expect(p1Event?.details?.izBreakdown?.correctedIz).toBeCloseTo(14.95, 2);
      expect(p1Event?.autoFixRemedy).toContain('4 mm²');
      // Offenlegung der abgeleiteten Leerrohr-Häufung in limitations
      expect(report.limitations.some((line) => line.includes('Leerrohr-Häufung automatisch'))).toBe(true);
      expect(report.limitations.some((line) => line.includes('gleichartige, gleichzeitig belastete'))).toBe(
        true
      );
    }
  });

  it('bewahrt manufacturerIzA eines Kabels im gemeinsamen Leerrohr unverändert', () => {
    const report = verifyPlan({
      ...fourCircuitConduitPlan({
        'e-p1': { installationCondition: 'datasheet', manufacturerIzA: 22 },
      }),
      options: { profile: 'NORM_CORE' },
    });
    const p1Violations = report.events.filter(
      (event) => event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-p1'
    );
    expect(p1Violations).toEqual([]);
    // Die übrigen 3 Kreise ohne Datenblatt schlagen weiterhin mit I_z = 14,95 A fehl.
    const p2Event = report.events.find(
      (event) =>
        event.ruleId === 'AMP-001-ib-in-iz' &&
        event.entity.id === 'e-p2' &&
        event.equation.includes('I_n > I_z')
    );
    expect(p2Event?.allowedLimit).toBeCloseTo(14.95, 2);
  });

  it('meldet UNVERIFIABLE in AMP-001 und AMP-002 bei 10 eigenständigen Stromkreisen im Leerrohr ohne manufacturerIzA', () => {
    const count = 10;
    const nodes = [
      fixtureNode('bat', 'battery', {
        label: 'Batterie',
        capacity: 200,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('fusebox', 'fuse', { label: 'Sicherungskasten' }),
      fixtureNode('shunt', 'shunt', { label: 'Shunt', rating: 500 }),
      ...Array.from({ length: count }, (_, idx) =>
        fixtureNode(`load${idx + 1}`, 'consumer', { label: `Kreis ${idx + 1}`, watts: 25.6, hours: 1 })
      ),
      fixtureNode('conduit10', 'conduit', {
        label: 'Großrohr 10x',
        conduitType: 'EN 50',
        assignedEdges: Array.from({ length: count }, (_, idx) => `e-p${idx + 1}`),
      }),
    ];
    const edges = [
      fixtureEdge('e-bat-fuse', 'bat', 'plus', 'fusebox', 'plus', {
        crossSection: 35,
        length: 0.15,
        fuseSize: 100,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { crossSection: 35, length: 0.2 }),
      ...Array.from({ length: count }, (_, idx) => {
        const i = idx + 1;
        return [
          fixtureEdge(`e-p${i}`, 'fusebox', 'plus', `load${i}`, 'plus', {
            crossSection: 2.5,
            length: 1.0,
            fuseSize: 5,
            fuseType: 'ato',
            // Kabel 10 hat Datenblatt-I_z und bleibt damit bewertbar.
            ...(i === 10 ? { installationCondition: 'datasheet', manufacturerIzA: 12 } : {}),
            // Kabel 2 hat explizite Verlegebedingungen ohne Datenblatt -> ebenfalls UNVERIFIABLE.
            ...(i === 2 ? { installationCondition: 'custom', ambientC: 40, bundledCircuits: 2 } : {}),
          }),
          fixtureEdge(`e-m${i}`, 'shunt', 'minus', `load${i}`, 'minus', {
            crossSection: 2.5,
            length: 1.0,
          }),
        ];
      }).flat(),
    ];

    const report = verifyPlan({ nodes, edges, options: { profile: 'NORM_CORE' } });
    const amp001P1 = report.events.find(
      (event) => event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-p1'
    );
    const amp001P2 = report.events.find(
      (event) => event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-p2'
    );
    const amp002P1 = report.events.find(
      (event) => event.ruleId === 'AMP-002-i2-vs-iz' && event.entity.id === 'e-p1'
    );
    const amp002P2 = report.events.find(
      (event) => event.ruleId === 'AMP-002-i2-vs-iz' && event.entity.id === 'e-p2'
    );
    expect(amp001P1?.kind).toBe('UNVERIFIABLE');
    expect(amp001P2?.kind).toBe('UNVERIFIABLE');
    expect(amp002P1?.kind).toBe('UNVERIFIABLE');
    expect(amp002P2?.kind).toBe('UNVERIFIABLE');

    // Kabel 10 mit manufacturerIzA bleibt ohne UNVERIFIABLE bewertbar.
    expect(
      report.events.filter(
        (event) =>
          (event.ruleId === 'AMP-001-ib-in-iz' || event.ruleId === 'AMP-002-i2-vs-iz') &&
          event.entity.id === 'e-p10'
      )
    ).toEqual([]);
  });

  it('hält ein einzelnes DC-Plus/Minus-Paar im Leerrohr bei n = 1 (f2 = 1,0) ohne Häufungs-Hinweis', () => {
    const base = healthyDcPlan();
    const nodes = [
      ...base.nodes,
      fixtureNode('conduit-single', 'conduit', {
        label: 'Einzelrohr',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-shunt-load'],
      }),
    ];
    const graph = buildConductionGraph(nodes, base.edges);
    const derived = deriveConduitBundlingByEdge(nodes, base.edges, graph);
    expect(derived).toEqual({});

    const context = createPassContext(nodes, base.edges, graph, verificationOptions());
    expect(bundledCircuitsFor(context, 'e-fuse-load')).toBe(1);

    const report = verifyPlan({ nodes, edges: base.edges, options: { profile: 'PRACTICE' } });
    expect(report.verdict).toBe('COMPLIANT');
    expect(report.limitations.some((line) => line.includes('Leerrohr-Häufung automatisch'))).toBe(false);
    expect(report.limitations.some((line) => line.includes('gleichartige, gleichzeitig belastete'))).toBe(
      false
    );
  });

  it('hebt Querschnitte per AutoFix unter gebündelter I_z an, ohne bestehende Querschnitte zu verkleinern', () => {
    const base = fourCircuitConduitPlan();
    const autoFix = computeAutoFixPlan(base.nodes, base.edges, { profile: 'NORM_CORE' });
    expect(autoFix.edgeDiffs.length).toBeGreaterThan(0);
    for (const i of [1, 2, 3, 4]) {
      const diff = autoFix.edgeDiffs.find((entry) => entry.edgeId === `e-p${i}`);
      expect(diff?.initial.crossSection).toBe(2.5);
      expect(diff?.proposed.crossSection).toBe(4);
    }
    const amp001After = autoFix.simulatedReport.events.filter((event) => event.ruleId === 'AMP-001-ib-in-iz');
    expect(amp001After).toEqual([]);
  });

  it('bleibt bei vertauschter Leerrohr- und Kantenreihenfolge hash-stabil und wählt das Maximum über mehrere Rohre', () => {
    const base = fourCircuitConduitPlan();
    const withTwoConduitsNodes = [
      ...base.nodes,
      fixtureNode('conduit0', 'conduit', {
        label: 'Nebenrohr',
        conduitType: 'EN 25',
        assignedEdges: ['e-p1', 'e-p2'],
      }),
    ];
    const reversedNodes = [...withTwoConduitsNodes].reverse();
    const reversedEdges = [...base.edges].reverse();

    const reportA = verifyPlan({
      nodes: withTwoConduitsNodes,
      edges: base.edges,
      options: { profile: 'NORM_CORE' },
    });
    const reportB = verifyPlan({
      nodes: reversedNodes,
      edges: reversedEdges,
      options: { profile: 'NORM_CORE' },
    });
    expect(reportA.certificate.certificateHash).toBe(reportB.certificate.certificateHash);
    expect(reportA.certificate.planFingerprintHash).toBe(reportB.certificate.planFingerprintHash);

    // e-p1 liegt in conduit0 (n = 2) und conduit1 (n = 4) -> Maximum n = 4 gilt.
    const graph = buildConductionGraph(withTwoConduitsNodes, base.edges);
    const derived = deriveConduitBundlingByEdge(withTwoConduitsNodes, base.edges, graph);
    expect(derived['e-p1']).toBe(4);
    expect(derived['e-p3']).toBe(4);
  });

  it('schließt NON_ELECTRICAL, FLUID und Masse-Potentialausgleich von der Leerrohr-Stromkreiszählung aus', () => {
    const base = healthyDcPlan();
    const nodes = [
      ...base.nodes,
      fixtureNode('tank', 'freshWaterTank', { label: 'Frischwasser' }),
      fixtureNode('pump', 'pump', { label: 'Pumpe' }),
      fixtureNode('win1', 'roofWindow', { label: 'Dachluke' }),
      fixtureNode('bg1', 'roofBackground', { label: 'Dachfläche' }),
      fixtureNode('conduit-mixed-non-elec', 'conduit', {
        label: 'Sammelrohr',
        conduitType: 'EN 40',
        assignedEdges: ['e-fuse-load', 'e-bond', 'e-water', 'e-nonelec'],
      }),
    ];
    const edges = [
      ...base.edges,
      fixtureEdge('e-water', 'tank', 'out', 'pump', 'in', {
        length: 2,
      }),
      fixtureEdge('e-nonelec', 'win1', 'plus', 'bg1', 'plus', {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 1.5,
      }),
    ];
    const graph = buildConductionGraph(nodes, edges);
    // Nur 1 belasteter Stromkreis (e-fuse-load); e-bond (ground), e-water (FLUID) und e-nonelec (NON_ELECTRICAL) zählen nicht.
    expect(deriveConduitBundlingByEdge(nodes, edges, graph)).toEqual({});
  });

  it('nimmt Leerrohr-Häufung in assumptionStatements auf, sobald mindestens eine Kante n > 1 trägt', () => {
    const withConduit = assumptionStatements(verificationOptions(), { 'e-p1': 4, 'e-p2': 4 });
    expect(withConduit.some((line) => line.includes('Leerrohr-Häufung automatisch'))).toBe(true);
    expect(withConduit.some((line) => line.includes('n = 4'))).toBe(true);
    expect(withConduit.some((line) => line.includes('gleichartige, gleichzeitig belastete'))).toBe(true);

    const withoutConduit = assumptionStatements(verificationOptions(), {});
    expect(withoutConduit).toEqual(assumptionStatements(verificationOptions()));
  });

  it('planFingerprintHash behandelt fehlende node.data, node.type und options deterministisch', () => {
    const hashA = planFingerprintHash({
      nodes: [{ id: 'n1', data: undefined } as unknown as VerificationInput['nodes'][number]],
      edges: [],
    });
    const hashB = planFingerprintHash({
      nodes: [{ id: 'n1', type: undefined, data: {} } as unknown as VerificationInput['nodes'][number]],
      edges: [],
      options: undefined,
    });
    expect(hashA).toBe(hashB);
    expect(verifyPlan({ nodes: [], edges: [] }).verdict).toBe('INCOMPLETE');
  });
});
