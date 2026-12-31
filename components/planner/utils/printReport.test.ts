import { describe, it, expect, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { buildPrintReportHtml, escapeHtml, openPrintReport } from './printReport';
import { assessRelease } from './releaseStatus';
import { buildBom, type BomData } from './bom';
import type { VerificationSummary } from './verificationWarnings';
import type { ValidationWarning } from '../hooks/useLiveValidation';

const bom: BomData = {
  counts: { battery: 1, consumer: 1 },
  cableLengths: { '4': 2.5 },
  pipeLengths: {},
  lengthAssumptions: [],
};

function summary(overrides: Partial<VerificationSummary> = {}): VerificationSummary {
  return {
    verdict: 'COMPLIANT',
    label: 'Bestanden',
    tone: 'ok',
    headline: 'Gegen die angewandten Regeln bestehen die geprüften Punkte.',
    exercised: 4,
    notApplicable: 1,
    passed: 4,
    failed: 0,
    unprovable: 0,
    decisionRatio: 1,
    certificateHash: 'cert-abc',
    planFingerprintHash: 'plan-xyz',
    engineVersion: 'engine-test',
    profile: 'p',
    context: 'c',
    passes: [],
    notAppliedRules: [],
    limitations: ['Modellgrenze: Kabeltemperatur nicht gemessen.'],
    findings: [],
    ...overrides,
  };
}

function criticalFinding(message: string): ValidationWarning {
  return { id: 'x', category: 'safety', type: 'critical', status: 'violated', message };
}

function input(overrides: { summary?: VerificationSummary; bom?: BomData } = {}) {
  const sum = overrides.summary ?? summary();
  return {
    bom: overrides.bom ?? bom,
    summary: sum,
    assessment: assessRelease(sum, 2),
    generatedAt: '2026-10-12T10:00:00.000Z',
    projectName: 'Mein Camper',
  };
}

describe('escapeHtml', () => {
  it('escapt alle relevanten Zeichen', () => {
    expect(escapeHtml(`<script>alert("x")&'</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&amp;&#39;&lt;/script&gt;'
    );
  });
});

describe('buildPrintReportHtml', () => {
  it('nennt Status, Planstand, Engine und Modellgrenzen', () => {
    const html = buildPrintReportHtml(input());
    expect(html).toContain('Softwareprüfung bestanden (keine Freigabe)');
    expect(html).toContain('plan-xyz');
    expect(html).toContain('engine-test');
    expect(html).toContain('Modellgrenze: Kabeltemperatur nicht gemessen.');
    expect(html).toContain('2,5'); // Längen mit deutschem Komma
  });

  it('enthält immer den Hinweis, dass dies keine Abnahme ist', () => {
    const html = buildPrintReportHtml(input());
    expect(html).toMatch(/ersetzt keine Prüfung durch eine qualifizierte Elektrofachkraft/);
    expect(html).not.toMatch(/normgerecht|zertifiziert|freigegeben/i);
  });

  it('gesperrter Plan: keine Stückliste, nur die kritischen Befunde', () => {
    const blocked = summary({
      verdict: 'NON_COMPLIANT',
      tone: 'bad',
      failed: 1,
      findings: [criticalFinding('Kritisch: Kabel ohne Schutzorgan')],
    });
    const html = buildPrintReportHtml(input({ summary: blocked }));
    expect(html).toContain('Gesperrt – kritische Befunde');
    expect(html).toContain('Kritisch: Kabel ohne Schutzorgan');
    expect(html).toContain('werden nicht ausgegeben');
    expect(html).not.toContain('<h2>Stückliste</h2>');
    expect(html).not.toContain('Leitung 4 mm²');
  });

  it('escapt Nutzerbezeichnungen (kein Skript im Bericht)', () => {
    const evil: BomData = { ...bom, counts: { '<img src=x onerror=alert(1)>': 1 } };
    const html = buildPrintReportHtml(input({ bom: evil }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
  });

  it('erzeugt ohne Prüfung einen ehrlichen Hinweis statt eines Prüfergebnisses', () => {
    const html = buildPrintReportHtml({
      bom: { counts: {}, cableLengths: {}, pipeLengths: {}, lengthAssumptions: [] },
      summary: null,
      assessment: assessRelease(null, 0),
      generatedAt: '2026-10-12T10:00:00.000Z',
      projectName: 'Leer',
    });
    expect(html).toContain('Keine Prüfung vorhanden.');
    expect(html).toContain('Entwurf');
  });
});

/**
 * QA B-08: Der Reiter trägt den Berichtstitel schon vor dem Schreiben, und der
 * Druck startet nach dem Laden — genau einmal.
 */
describe('openPrintReport · Reiter und Druckstart (B-08)', () => {
  it('setzt den Titel vor dem Schreiben und druckt nach load genau einmal', () => {
    const order: string[] = [];
    let onLoad: (() => void) | undefined;
    let timer: (() => void) | undefined;
    const print = vi.fn(() => order.push('print'));
    const fakeWin = {
      opener: 'x' as unknown,
      document: {
        title: '',
        open: () => order.push('open'),
        write: () => order.push('write'),
        close: () => order.push('close'),
      },
      print,
      setTimeout: (fn: () => void) => {
        timer = fn;
        return 1;
      },
      addEventListener: (event: string, fn: () => void) => {
        if (event === 'load') onLoad = fn;
      },
    };
    const titleSet = vi.fn(() => order.push('title'));
    Object.defineProperty(fakeWin.document, 'title', {
      set: titleSet,
      get: () => '',
    });
    vi.stubGlobal('window', { ...globalThis.window, open: vi.fn(() => fakeWin) });

    const ok = openPrintReport(
      '<html><head><title>Projekt &amp; Co – Planungsbericht</title></head><body></body></html>'
    );

    expect(ok).toBe(true);
    expect(titleSet).toHaveBeenCalledWith('Projekt & Co – Planungsbericht');
    expect(order.indexOf('title')).toBeLessThan(order.indexOf('write'));
    expect(print).not.toHaveBeenCalled();

    onLoad?.();
    timer?.();
    expect(print).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

/**
 * AUD-004 — der Bericht war eine Einkaufsliste ohne Schaltplan.
 *
 * Stückliste/Prüfbericht und Planbild waren zwei getrennte Exporte und konnten
 * auseinanderlaufen. Jetzt bettet der Bericht den Plan aus DEMSELBEN Snapshot
 * ein. Ein gesperrter Plan gibt weiterhin kein Dokument heraus, und ein
 * fehlgeschlagene Aufnahme wird benannt statt still verschwiegen.
 */
describe('buildPrintReportHtml — AUD-004 Schaltplan im Bericht', () => {
  const planImage = { dataUrl: 'data:image/png;base64,AAAA', width: 1200, height: 800 };

  it('bettet den Schaltplan ein', () => {
    const html = buildPrintReportHtml({ ...input(), planImage });
    expect(html).toContain('<h2>Schaltplan</h2>');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('alt="Schaltplan der geplanten Elektroinstallation"');
  });

  it('setzt den Plan auf eine eigene Seite und beschneidet ihn nicht', () => {
    const html = buildPrintReportHtml({ ...input(), planImage });
    expect(html).toContain('.plan-sheet { break-before: page; }');
    expect(html).toContain('object-fit: contain');
  });

  it('nennt einen Aufnahmefehler ausdrücklich statt das Bild zu verschweigen', () => {
    const html = buildPrintReportHtml({
      ...input(),
      planImageError: 'Aufnahme fehlgeschlagen (SecurityError).',
    });
    expect(html).toContain('Kein Schaltplanbild in diesem Bericht.');
    expect(html).toContain('SecurityError');
    expect(html).not.toContain('<img');
  });

  it('gibt auch ohne Bild einen Hinweis auf den getrennten Bild-Export', () => {
    const html = buildPrintReportHtml(input());
    expect(html).toContain('Kein Schaltplanbild in diesem Bericht.');
    expect(html).toContain('Plan als Bild exportieren');
  });

  it('zeigt bei gesperrtem Plan weder Stückliste noch Schaltplan', () => {
    const blocked = summary({
      verdict: 'NON_COMPLIANT',
      failed: 1,
      passed: 0,
      findings: [criticalFinding('Sicherung zu groß für die Leitung.')],
    });
    const html = buildPrintReportHtml({ ...input({ summary: blocked }), planImage });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('src="data:image/png');
    expect(html).toContain('werden nicht ausgegeben');
  });

  it('escaped die Data-URL (kein Attribut-Ausbruch)', () => {
    const html = buildPrintReportHtml({
      ...input(),
      planImage: { ...planImage, dataUrl: 'data:image/png;base64,AA" onload="alert(1)' },
    });
    expect(html).not.toContain('onload="alert(1)');
    expect(html).toContain('&quot;');
  });

  it('enthält hersteller-/modellgruppierte Komponenten, Kabelplan und beidseitige Kabelmarker bei freiem Plan', () => {
    const html = buildPrintReportHtml({
      ...input(),
      bom: {
        counts: { battery: 1, inverter: 1 },
        componentItems: [
          {
            key: 'model:battery:Victron Energy:LiFePO4 12,8V 200Ah',
            type: 'battery',
            label: 'Victron Energy LiFePO4 12,8V 200Ah',
            purpose: 'Speichert Energie für das 12-V-Bordnetz.',
            manufacturer: 'Victron Energy',
            model: 'LiFePO4 12,8V 200Ah',
            count: 1,
          },
        ],
        cableLengths: { '16': 2.5 },
        pipeLengths: {},
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e1',
            fromNodeId: 'b1',
            fromLabel: 'Aufbaubatterie',
            toNodeId: 'inv1',
            toLabel: 'MultiPlus 12/1600',
            domain: 'DC_12V',
            currentA: 80,
            lengthM: 2.5,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 16,
            recommendedCrossSectionMm2: 16,
            undersized: false,
            voltageDropPercent: 1.8,
            hasDropError: false,
            fuseLabel: '100 A',
            fuseSizeA: 100,
            fromTermination: 'Rohrkabelschuh 16 mm² M8',
            toTermination: 'Rohrkabelschuh 16 mm² M8',
            terminationSummary: 'Rohrkabelschuh 16 mm² M8',
            hasWarning: false,
          },
          {
            wireId: '-W02',
            edgeId: 'e2',
            fromNodeId: 'mppt1',
            fromLabel: 'SmartSolar 100/30',
            toNodeId: 'fuse1',
            toLabel: 'Sicherungsblock',
            domain: 'Solar',
            currentA: 25,
            lengthM: 1.8,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 6,
            recommendedCrossSectionMm2: 6,
            undersized: false,
            voltageDropPercent: 1.1,
            hasDropError: false,
            fuseLabel: '30 A',
            fuseSizeA: 30,
            fromTermination: 'Aderendhülse 6 mm²',
            toTermination: 'Aderendhülse 6 mm²',
            terminationSummary: 'Aderendhülse 6 mm²',
            hasWarning: false,
          },
        ],
      },
    });
    expect(html).toContain('Victron Energy');
    expect(html).toContain('LiFePO4 12,8V 200Ah');
    expect(html).toContain('<h2>Kabelplan (Punkt-zu-Punkt)</h2>');
    expect(html).toContain('<h2>Kabelmarker (beidseitig zum Ausschneiden)</h2>');
    expect(html).toContain('-W01 · Ende A');
    expect(html).toContain('-W01 · Ende B');
    expect(html).toContain('Rohrkabelschuh 16 mm² M8');
    expect(html).toContain('Aderendhülse 6 mm²');
  });

  it('unterdrückt Kabelplan und Kabelmarker bei gesperrtem Plan', () => {
    const blocked = summary({
      verdict: 'NON_COMPLIANT',
      failed: 1,
      passed: 0,
      findings: [criticalFinding('Sicherung zu groß für die Leitung.')],
    });
    const html = buildPrintReportHtml({
      ...input({ summary: blocked }),
      bom: {
        counts: { battery: 1 },
        cableLengths: { '16': 2.5 },
        pipeLengths: {},
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e1',
            fromNodeId: 'b1',
            fromLabel: 'Batterie',
            toNodeId: 'inv1',
            toLabel: 'Wechselrichter',
            domain: 'DC_12V',
            currentA: 80,
            lengthM: 2.5,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 16,
            recommendedCrossSectionMm2: 16,
            undersized: false,
            voltageDropPercent: 1.8,
            hasDropError: false,
            fuseLabel: '100 A',
            fromTermination: 'Rohrkabelschuh 16 mm² M8',
            toTermination: 'Rohrkabelschuh 16 mm² M8',
            terminationSummary: 'Rohrkabelschuh 16 mm² M8',
            hasWarning: true,
          },
        ],
      },
    });
    expect(html).not.toContain('<h2>Kabelplan (Punkt-zu-Punkt)</h2>');
    expect(html).not.toContain('<h2>Kabelmarker (beidseitig zum Ausschneiden)</h2>');
    expect(html).not.toContain('-W01 · Ende A');
  });

  it('zeigt 24 V DC / 48 V DC, Betriebsmittelkennzeichen und Polarität auf parallelen Leitungen und Kabelmarkern', () => {
    const html = buildPrintReportHtml({
      ...input(),
      bom: {
        systemVoltageV: 24,
        counts: { battery: 1, inverter: 1 },
        cableLengths: { '25': 4 },
        pipeLengths: {},
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e-plus',
            fromNodeId: 'b1',
            fromLabel: 'Aufbaubatterie',
            fromDesignator: 'G1',
            fromPolarity: '+',
            toNodeId: 'inv1',
            toLabel: 'Wechselrichter',
            toDesignator: 'U1',
            toPolarity: '+',
            domain: 'DC_12V',
            displayVoltageV: 24,
            currentA: 60,
            lengthM: 2,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 25,
            recommendedCrossSectionMm2: 25,
            undersized: false,
            voltageDropPercent: 1.4,
            hasDropError: false,
            fuseLabel: '80 A MEGA',
            fromTermination: 'Rohrkabelschuh 25 mm² M8',
            toTermination: 'Rohrkabelschuh 25 mm² M8',
            terminationSummary: 'Rohrkabelschuh 25 mm² M8',
            hasWarning: false,
          },
          {
            wireId: '-W02',
            edgeId: 'e-minus',
            fromNodeId: 'b1',
            fromLabel: 'Aufbaubatterie',
            fromDesignator: 'G1',
            fromPolarity: '-',
            toNodeId: 'inv1',
            toLabel: 'Wechselrichter',
            toDesignator: 'U1',
            toPolarity: '-',
            domain: 'DC_12V',
            displayVoltageV: 24,
            currentA: 60,
            lengthM: 2,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 25,
            recommendedCrossSectionMm2: 25,
            undersized: false,
            voltageDropPercent: 1.4,
            hasDropError: false,
            fuseLabel: '—',
            fromTermination: 'Rohrkabelschuh 25 mm² M8',
            toTermination: 'Rohrkabelschuh 25 mm² M8',
            terminationSummary: 'Rohrkabelschuh 25 mm² M8',
            hasWarning: false,
          },
        ],
      },
    });

    expect(html).toContain('24 V DC');
    expect(html).not.toContain('12 V DC');
    expect(html).toContain('G1 Aufbaubatterie (+)');
    expect(html).toContain('U1 Wechselrichter (+)');
    expect(html).toContain('G1 Aufbaubatterie (-)');
    expect(html).toContain('U1 Wechselrichter (-)');
    expect(html).toContain('-W01 · Ende A (+)');
    expect(html).toContain('-W01 · Ende B (+)');
    expect(html).toContain('-W02 · Ende A (-)');
    expect(html).toContain('-W02 · Ende B (-)');

    const html48 = buildPrintReportHtml({
      ...input(),
      bom: {
        systemVoltageV: 48,
        counts: { battery: 1, consumer: 1 },
        cableLengths: { '4': 3 },
        pipeLengths: {},
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e-48v',
            fromNodeId: 'b48',
            fromLabel: '48V LiFePO4',
            toNodeId: 'c48',
            toLabel: 'Last',
            domain: 'DC_12V',
            displayVoltageV: 48,
            currentA: 10,
            lengthM: 3,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 4,
            recommendedCrossSectionMm2: 4,
            undersized: false,
            voltageDropPercent: 0.51,
            hasDropError: false,
            fuseLabel: '20 A ATO',
            fromTermination: 'Rohrkabelschuh 4 mm² M6',
            toTermination: 'Aderendhülse 4 mm²',
            terminationSummary: 'Rohrkabelschuh 4 mm² M6 / Aderendhülse 4 mm²',
            hasWarning: false,
          },
        ],
      },
    });
    expect(html48).toContain('48 V DC');
    expect(html48).not.toContain('12 V DC');
  });

  it('erzeugt im Wassermodus einen reinen Wasserbericht ohne Kabelplan, Kabelmarker und Elektro-Prüfbericht', () => {
    const html = buildPrintReportHtml({
      bom: {
        counts: { freshTank: 1, pump: 1 },
        cableLengths: {},
        pipeLengths: { cold: 3.5 },
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e1',
            fromNodeId: 'b1',
            fromLabel: 'Batterie',
            toNodeId: 'inv1',
            toLabel: 'Wechselrichter',
            domain: 'DC_12V',
            currentA: 80,
            lengthM: 2.5,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 16,
            recommendedCrossSectionMm2: 16,
            undersized: false,
            voltageDropPercent: 1.8,
            hasDropError: false,
            fuseLabel: '100 A',
            fromTermination: 'Rohrkabelschuh 16 mm² M8',
            toTermination: 'Rohrkabelschuh 16 mm² M8',
            terminationSummary: 'Rohrkabelschuh 16 mm² M8',
            hasWarning: false,
          },
        ],
      },
      summary: summary(),
      assessment: {
        status: 'entwurf',
        label: 'Entwurf',
        explanation:
          'Live-Plausibilitätsprüfung aktiv (Reihenfolge, Tankverhältnis, Querschnitte, Boiler-Druck, Warmwassertrennung und Frostschutz). Trinkwasserhygiene und Herstellervorgaben bleiben deine Verantwortung.',
        blockers: [],
        openPoints: 0,
        counts: { critical: 0, warning: 0, info: 0, total: 0 },
        canExportDocument: true,
        planFingerprintHash: null,
      },
      generatedAt: '2026-10-12T10:00:00.000Z',
      projectName: 'Mein Camper',
      planImage,
      planViewMode: 'water',
    });

    expect(html).toContain('Wasserplan (Übersicht)');
    expect(html).toContain('<h2>Stückliste</h2>');
    expect(html).toContain('Frischwasserrohr');
    expect(html).toContain('3,5');
    expect(html).toContain('Planungsübersicht für das Wasser-Gewerk');
    expect(html).toContain('automatischer Plausibilitätsprüfung');
    expect(html).not.toContain('ohne fachliche Hydraulikprüfung');
    expect(html).not.toContain('keine fachliche Hydraulik');
    expect(html).not.toContain('<h2>Prüfhinweise (Wasserplan)</h2>');
    expect(html).not.toContain('<h2>Kabelplan (Punkt-zu-Punkt)</h2>');
    expect(html).not.toContain('<h2>Kabelmarker (beidseitig zum Ausschneiden)</h2>');
    expect(html).not.toContain('<h2>Prüfbericht</h2>');
    expect(html).not.toContain('Elektrofachkraft');
  });

  it('gibt im Wassermodus offene kritische Befunde, Warnungen und Hinweise HTML-escaped aus ohne Elektrik-Sektionen', () => {
    const html = buildPrintReportHtml({
      bom: {
        counts: { boiler: 1, pump: 1 },
        cableLengths: {},
        pipeLengths: { fresh: 2 },
        lengthAssumptions: [],
      },
      summary: null,
      assessment: {
        status: 'entwurf',
        label: 'Entwurf',
        explanation:
          '1 kritischer Befund im Wasserplan — bitte vor der Umsetzung prüfen. Live-Plausibilitätsprüfung aktiv (Reihenfolge, Tankverhältnis, Querschnitte, Boiler-Druck, Warmwassertrennung und Frostschutz). Trinkwasserhygiene und Herstellervorgaben bleiben deine Verantwortung.',
        blockers: ['Boiler-Überdruck <script>alert(1)</script>'],
        openPoints: 3,
        counts: { critical: 1, warning: 1, info: 1, total: 3 },
        canExportDocument: true,
        planFingerprintHash: null,
      },
      generatedAt: '2026-10-12T10:00:00.000Z',
      projectName: 'Mein Camper',
      planViewMode: 'water',
      waterWarnings: [
        { severity: 'critical', message: 'Boiler-Überdruck <script>alert(1)</script>' },
        { severity: 'warning', message: 'Frostschutzventil fehlt & prüfen' },
        { severity: 'info', message: 'Tankvolumen "Frischwasser" ergänzen' },
      ],
    });

    expect(html).toContain('<h2>Prüfhinweise (Wasserplan)</h2>');
    expect(html).toContain('<h3>Kritische Befunde</h3>');
    expect(html).toContain(
      '<strong>[KRITISCH]</strong> Boiler-Überdruck &lt;script&gt;alert(1)&lt;/script&gt;'
    );
    expect(html).toContain('<h3>Warnungen</h3>');
    expect(html).toContain('<strong>[WARNUNG]</strong> Frostschutzventil fehlt &amp; prüfen');
    expect(html).toContain('<h3>Hinweise</h3>');
    expect(html).toContain('<strong>[HINWEIS]</strong> Tankvolumen &quot;Frischwasser&quot; ergänzen');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<h2>Kabelplan (Punkt-zu-Punkt)</h2>');
    expect(html).not.toContain('<h2>Kabelmarker (beidseitig zum Ausschneiden)</h2>');
    expect(html).not.toContain('<h2>Prüfbericht</h2>');
  });

  it('listet jedes Leerrohr in der Stückliste genau einmal ohne doppelte Bauteil-Stk-Zeile', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Kühlbox' } },
      {
        id: 'k1',
        type: 'conduit',
        position: { x: 100, y: 0 },
        data: { label: 'Hauptkanal', conduitType: 'EN 20', assignedEdges: ['e1'] },
      },
      {
        id: 'k2',
        type: 'conduit',
        position: { x: 150, y: 0 },
        data: { label: 'Reserve', conduitType: 'EN 32', assignedEdges: [] },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e1',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 3.5, crossSection: 4, edgeDomain: 'DC_12V' },
      },
    ];
    const conduitBom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, () => undefined);
    const html = buildPrintReportHtml(input({ bom: conduitBom }));

    expect(html.match(/<tr><td>Leerrohr \(EN 20\)/g)).toHaveLength(1);
    expect(html.match(/<tr><td>Leerrohr \(EN 32\)/g)).toHaveLength(1);
    expect(html).toContain(
      '<tr><td>Leerrohr (EN 20) (aus Kabelstrecken geschätzt)</td><td class="num">3,5</td><td>m</td></tr>'
    );
    expect(html).not.toContain('<tr><td>Leerrohr (EN 20)</td><td class="num">1</td><td>Stk</td></tr>');
    expect(html).toContain('<tr><td>Leerrohr (EN 32)</td><td class="num">1</td><td>Stk</td></tr>');
  });

  it('zeigt bei einem reinen Leerrohr-Plan die Stückliste statt des Leer-Hinweises', () => {
    const conduitOnlyBom = buildBom(
      {
        nodes: [
          {
            id: 'k1',
            type: 'conduit',
            position: { x: 0, y: 0 },
            data: { label: 'Reserve', conduitType: 'EN 20', assignedEdges: [] },
          },
        ],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      () => undefined
    );
    const html = buildPrintReportHtml({
      bom: conduitOnlyBom,
      summary: null,
      assessment: assessRelease(null, 1),
      generatedAt: '2026-10-12T10:00:00.000Z',
      projectName: 'Nur Leerrohre',
    });

    expect(html).toContain('<tr><td>Leerrohr (EN 20)</td><td class="num">1</td><td>Stk</td></tr>');
    expect(html).not.toContain('Keine Bauteile oder Leitungen im Plan.');
  });

  it('rendert bei unverifizierbarer DC-Inselspannung einen Gedankenstrich statt globalem Spannungs-Fallback', () => {
    const html = buildPrintReportHtml({
      ...input(),
      bom: {
        systemVoltageV: 24,
        counts: { battery: 2, busbar: 1 },
        cableLengths: { '16': 2 },
        pipeLengths: {},
        lengthAssumptions: [],
        cableSchedule: [
          {
            wireId: '-W01',
            edgeId: 'e-conflict',
            fromNodeId: 'b1',
            fromLabel: 'Batterie 12V',
            toNodeId: 'bus',
            toLabel: 'Plus-Schiene',
            domain: 'DC_12V',
            voltageUnverifiable: true,
            currentA: 0,
            lengthM: 2,
            lengthSource: 'stored',
            lengthIsAssumption: false,
            crossSectionMm2: 16,
            recommendedCrossSectionMm2: 1.5,
            undersized: false,
            voltageDropPercent: null,
            hasDropError: false,
            fuseLabel: '—',
            fromTermination: 'Rohrkabelschuh 16 mm² M8',
            toTermination: 'Rohrkabelschuh 16 mm² M8',
            terminationSummary: 'Rohrkabelschuh 16 mm² M8',
            hasWarning: true,
            warningReason: 'Spannungskonflikt in der DC-Insel (Spannungsfall nicht prüfbar)',
          },
        ],
      },
    });

    expect(html).toContain('<td>DC</td>');
    expect(html).not.toContain('<td>24 V DC</td>');
    expect(html).toContain('<td class="num mono">—</td>');
  });

  it('bereinigt finding.source im Prüfbericht über toPlainGerman ohne interne Regelcodes oder Schema-Keys', () => {
    const withSource = summary({
      verdict: 'INCOMPLETE',
      tone: 'warn',
      unprovable: 1,
      findings: [
        {
          id: 'f-source-1',
          category: 'estimation',
          type: 'warning',
          status: 'incomplete',
          message: 'PV-Kurzschlussstrom fehlt.',
          source: 'Modell prüft Σ Isc gegen maxPvIsc nach VDE 0100-410 (ELE-011) (Hinweis A8)',
        },
        {
          id: 'f-source-2',
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          message: 'Nur Hinweis.',
          source: '(ELE-011)',
        },
      ],
    });
    const html = buildPrintReportHtml(input({ summary: withSource }));

    expect(html).toContain('max. PV-Kurzschlussstrom');
    expect(html).toContain('VDE 0100-410');
    expect(html).not.toContain('maxPvIsc');
    expect(html).not.toContain('ELE-011');
    expect(html).not.toContain('Hinweis A8');
    expect(html).not.toContain('<em>()</em>');
  });
});
