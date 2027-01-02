import { describe, it, expect } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../edges/CableEdge';
import {
  BOM_CSV_HEADER,
  bomToCsv,
  bomToForumMarkdown,
  bomToJson,
  buildBom,
  buildCableSchedule,
  computeForumMetrics,
  csvCell,
  edgeLengthOf,
  getMemoizedCableSchedule,
  lengthsDiverge,
  resolveDefaultDcFuseType,
  FALLBACK_CABLE_METERS,
  type BomData,
} from './bom';
import { relevantCumulativeDrop } from '../../../lib/autoWire/sizing';
import { createCustomPreset } from '../../../lib/domain/customPresets';
import { buildEblRetrofitPlan, DEFAULT_EBL_RETROFIT_CONFIG } from '../../../lib/eblRetrofit';
import { PX_PER_METER } from '../../../lib/units';
import { isFuseType, isFuseTypeRatedForCurrent, isFuseTypeRatedForVoltage } from '../../../lib/shortCircuit';
import { verifyPlan } from '../../../lib/verify';
import { getSystemVoltage } from '../../../lib/vde-standards';
import { evaluateCableEdge, hasVoltageDropError } from '../../edges/utils/voltageDrop';
import { TEMPLATE_AUTARK_48V, TEMPLATE_POWERSTATION_HYBRID } from '../templates';
import { ERROR_EDGE_Z_INDEX, markErrorEdgesZIndex } from './errorEdges';

const battery: Node = { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } };
const consumer: Node = {
  id: 'c1',
  type: 'consumer',
  position: { x: 400, y: 0 },
  data: { label: 'Kühlbox', watts: 45 },
};

function cable(id: string, data: Partial<CableEdgeData>): Edge<CableEdgeData> {
  return {
    id,
    source: 'b1',
    target: 'c1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { edgeDomain: 'DC_12V', ...data } as CableEdgeData,
  } as Edge<CableEdgeData>;
}

const noRoute = () => undefined;

describe('edgeLengthOf — Quelle jeder Länge ist benennbar', () => {
  it('Nutzereintrag schlägt den gerouteten Zeichenweg (Nachtest Bug 7: 6,4 m zwischen Nachbarn)', () => {
    const length = edgeLengthOf(38.1 * PX_PER_METER, 22.1, 1);
    expect(length.meters).toBe(22.1);
    expect(length.source).toBe('stored');
    // Beide Quellen bleiben benennbar, die Abweichung wird gemeldet.
    expect(length.storedM).toBe(22.1);
    expect(length.routedM).toBeCloseTo(38.1, 6);
    expect(lengthsDiverge(length)).toBe(true);
  });

  it('bei einer Planungsannahme bleibt die konservative größere Länge', () => {
    const length = edgeLengthOf(38.1 * PX_PER_METER, 22.1, 1, true);
    expect(length.meters).toBeCloseTo(38.1, 6);
    expect(length.source).toBe('routed');
  });

  it('markiert eine fehlende Länge ausdrücklich als Platzhalter', () => {
    const length = edgeLengthOf(undefined, undefined, FALLBACK_CABLE_METERS);
    expect(length).toEqual({ meters: FALLBACK_CABLE_METERS, source: 'fallback' });
  });

  it('ignoriert ungültige eingetragene Längen (negativ, NaN, Text)', () => {
    expect(edgeLengthOf(undefined, -3, 1).source).toBe('fallback');
    expect(edgeLengthOf(undefined, Number.NaN, 1).source).toBe('fallback');
    expect(edgeLengthOf(undefined, '2 m', 1).source).toBe('fallback');
  });

  it('Planungsannahme bleibt als Annahme sichtbar', () => {
    expect(edgeLengthOf(undefined, 3, 1, true).source).toBe('assumed');
  });

  it('Abweichung unter 10 % ist kein Widerspruch', () => {
    expect(lengthsDiverge(edgeLengthOf(22.5 * PX_PER_METER, 22.1, 1))).toBe(false);
    expect(lengthsDiverge(edgeLengthOf(38.1 * PX_PER_METER, 22.1, 1))).toBe(true);
  });
});

describe('buildBom — deterministisch über einen Planstand', () => {
  const input = {
    nodes: [battery, consumer],
    edges: [cable('e1', { length: 2, crossSection: 4 })],
    waterNodes: [] as Node[],
    waterEdges: [] as Edge[],
  };

  it('zählt Bauteile und summiert Leitungen je Querschnitt', () => {
    const bom = buildBom(input, noRoute);
    expect(bom.counts).toEqual({ battery: 1, consumer: 1 });
    expect(bom.cableLengths).toEqual({ '4': 2 });
    expect(bom.lengthAssumptions).toEqual([]);
  });

  it('liefert identische Ergebnisse bei wiederholter Berechnung (Idempotenz)', () => {
    const first = buildBom(input, noRoute);
    const second = buildBom(input, noRoute);
    const third = buildBom(input, noRoute);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(bomToJson(second)).toBe(bomToJson(first));
  });

  it('führt eine fehlende Länge als Annahme auf', () => {
    const bom = buildBom({ ...input, edges: [cable('e1', { crossSection: 4 })] }, noRoute);
    expect(bom.lengthAssumptions).toHaveLength(1);
    expect(bom.lengthAssumptions[0]).toMatchObject({ label: 'Batterie → Kühlbox', source: 'fallback' });
  });

  it('verändert den Planstand nicht (keine Mutation der Eingabe)', () => {
    const snapshot = JSON.stringify(input);
    buildBom(input, noRoute);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('übernimmt die Routenlänge aus der injizierten Quelle, wenn keine Länge eingetragen ist', () => {
    const bom = buildBom({ ...input, edges: [cable('e1', { crossSection: 4 })] }, (id) =>
      id === 'e1' ? { length: 30 * PX_PER_METER } : undefined
    );
    expect(bom.cableLengths['4']).toBeCloseTo(30, 6);
  });

  it('eine eingetragene Länge schlägt den gerouteten Zeichenweg (Nachtest Bug 7)', () => {
    const bom = buildBom({ ...input, edges: [cable('e1', { length: 2, crossSection: 4 })] }, (id) =>
      id === 'e1' ? { length: 30 * PX_PER_METER } : undefined
    );
    expect(bom.cableLengths['4']).toBe(2);
    // Der Widerspruch bleibt als Längenhinweis sichtbar.
    expect(bom.lengthAssumptions).toHaveLength(1);
    expect(bom.lengthAssumptions[0]).toMatchObject({ source: 'stored', storedM: 2 });
  });

  it('leerer Plan ergibt eine leere Stückliste', () => {
    const bom = buildBom({ nodes: [], edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom).toEqual({ counts: {}, cableLengths: {}, pipeLengths: {}, lengthAssumptions: [] });
  });

  it('zählt AC-Schutzorgane je Stromkreis, nicht je Quelle (Regression)', () => {
    const inverter: Node = {
      id: 'inv',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Wechselrichter', continuousPower: 1000 },
    };
    const socket1: Node = {
      id: 'ac1',
      type: 'consumer230v',
      position: { x: 400, y: 0 },
      data: { label: 'Küche', watts: 300 },
    };
    const socket2: Node = {
      id: 'ac2',
      type: 'consumer230v',
      position: { x: 400, y: 100 },
      data: { label: 'Heck', watts: 200 },
    };
    const acEdge = (id: string, target: string): Edge<CableEdgeData> => ({
      id,
      source: 'inv',
      target,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        edgeDomain: 'AC_230V',
        fuseSize: 10,
        length: 2,
        crossSection: 2.5,
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
      } as CableEdgeData,
    });
    const bom = buildBom(
      {
        nodes: [inverter, socket1, socket2],
        edges: [acEdge('e-ac1', 'ac1'), acEdge('e-ac2', 'ac2')],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    // Vorher wurde über edge.source dedupliziert → nur EIN RCBO für zwei
    // getrennte 230-V-Stromkreise.
    expect(bom.fuses?.find((fuse) => fuse.key === 'rcbo:10')?.count).toBe(2);
  });

  it('M5 & M10: sortiert Querschnitte aufsteigend, führt Sicherungen/Kabelschuhe/Hauptschalter und unterscheidet Sammelschienen-Rückweg vs. Karosseriemasse', () => {
    const busbarPlan = buildBom(
      {
        nodes: [
          battery,
          { id: 'shunt-1', type: 'shunt', position: { x: 100, y: 100 }, data: { label: 'Shunt' } },
          {
            id: 'fb',
            type: 'fuse',
            position: { x: 200, y: 0 },
            data: { label: 'Sicherungskasten', rating: 60 },
          },
          {
            id: 'f-main',
            type: 'fuse',
            position: { x: 100, y: 0 },
            data: { label: 'Hauptsicherung 150A', rating: 150, fuseType: 'ul248-classT' },
          },
          consumer,
        ],
        edges: [
          cable('e-main', { length: 0.2, crossSection: 35 }),
          {
            ...cable('e-branch', { length: 3, crossSection: 1.5, fuseSize: 10, fuseType: 'ato' }),
            source: 'fb',
            target: 'c1',
          },
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    const parsed = JSON.parse(bomToJson(busbarPlan)) as {
      cables: Array<{ crossSection: number; length: number; modeledLength?: number; returnLength?: number }>;
    };
    expect(parsed.cables.map((c) => c.crossSection)).toEqual([1.5, 35]);
    // 1.5 mm²: 3 m Plus + 3 m Minus-Rückleitung wegen Shunt/Sammelschienen-Rückführung:
    expect(parsed.cables[0]).toMatchObject({
      crossSection: 1.5,
      length: 6,
      modeledLength: 3,
      returnLength: 3,
    });
    expect(busbarPlan.fuses?.some((f) => f.ratingA === 150)).toBe(true);
    expect(busbarPlan.fuses?.some((f) => f.ratingA === 10)).toBe(true);
    expect(busbarPlan.cableLugs?.length).toBeGreaterThan(0);
    expect(busbarPlan.recommendedItems?.some((r) => r.id === 'main-disconnect-switch')).toBe(true);

    // Karosseriemasse ohne Minus-Sammelschiene / Shunt: KEIN blindes ×2!
    const chassisPlan = buildBom(
      {
        nodes: [
          battery,
          { id: 'gnd', type: 'ground', position: { x: 0, y: 200 }, data: { label: 'Massepunkt' } },
          consumer,
        ],
        edges: [cable('e1', { length: 4, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' })],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    expect(chassisPlan.cableLengths['2.5']).toBe(4);
    expect(chassisPlan.dcReturnLengths).toBeUndefined();
    expect(chassisPlan.chassisGroundReturnCount).toBe(1);
  });
});

describe('CSV-Export', () => {
  it('schützt Zellen vor Formelinjektion', () => {
    expect(csvCell('=HYPERLINK("x")')).toMatch(/^"?'=/);
    expect(csvCell('+49')).toBe("'+49");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SUM')).toBe("'@SUM");
  });

  it('quotet Semikolons, Anführungszeichen und Zeilenumbrüche', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('sagt "hallo"')).toBe('"sagt ""hallo"""');
    expect(csvCell('Zeile\nZwei')).toBe('"Zeile\nZwei"');
  });

  it('jede Datenzeile hat genau so viele Spalten wie der Kopf', () => {
    const bom = buildBom(
      {
        nodes: [battery, consumer],
        edges: [cable('e1', { crossSection: 4 })], // ohne Länge ⇒ Längenhinweis
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    const csv = bomToCsv(bom, { planFingerprint: 'abc123', documentStatus: 'Entwurf' });
    const lines = csv
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    expect(lines[0]).toBe(BOM_CSV_HEADER.join(';'));
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) {
      // Einfache Zählung reicht hier: Testdaten enthalten keine Semikolons in Feldern.
      expect(line.split(';')).toHaveLength(BOM_CSV_HEADER.length);
    }
  });

  it('trägt Planstand und Dokumentstatus in jeder Zeile', () => {
    const bom = buildBom({ nodes: [battery], edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const csv = bomToCsv(bom, { planFingerprint: 'fp-42', documentStatus: 'Entwurf' });
    const rows = csv.split('\r\n').slice(1).filter(Boolean);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.endsWith(';fp-42;Entwurf')).toBe(true);
  });

  it('beginnt mit UTF-8-BOM, damit Excel die Umlaute richtig liest', () => {
    const bom = buildBom({ nodes: [], edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const csv = bomToCsv(bom, { planFingerprint: 'x', documentStatus: 'Entwurf' });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
});

describe('buildBom — Batterie-Hauptschalter und Dauerplus-Zweige', () => {
  const mainSwitchNode: Node = {
    id: 'sw1',
    type: 'mainSwitch',
    position: { x: 200, y: 0 },
    data: { label: 'Batterie-Hauptschalter', rating: 250 },
  };
  const unswitchedConsumer: Node = {
    id: 'c-always',
    type: 'consumer',
    position: { x: 400, y: 200 },
    data: { label: 'Standheizung', watts: 48, unswitched: true },
  };

  it('listet modellierten Batterie-Hauptschalter mit Nennstrom und unterdrückt die statische Empfehlung', () => {
    const bom = buildBom(
      {
        nodes: [battery, mainSwitchNode, consumer],
        edges: [
          {
            id: 'e-bat-sw',
            source: 'b1',
            target: 'sw1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.2, fuseSize: 100 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.counts['mainSwitch:250 A']).toBe(1);
    expect((bom.recommendedItems ?? []).some((item) => item.id === 'main-disconnect-switch')).toBe(false);
  });

  it('behält die statische Trennschalter-Empfehlung bei, wenn kein mainSwitch-Knoten im Plan existiert', () => {
    const bom = buildBom(
      {
        nodes: [battery, consumer],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    expect((bom.recommendedItems ?? []).some((item) => item.id === 'main-disconnect-switch')).toBe(true);
  });

  it('zählt eigene Sicherung und fliegenden Sicherungshalter für Dauerplus-Abgänge vor dem Hauptschalter', () => {
    const bom = buildBom(
      {
        nodes: [battery, mainSwitchNode, unswitchedConsumer],
        edges: [
          {
            id: 'e-unswitched-plus',
            source: 'b1',
            target: 'c-always',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: {
              edgeDomain: 'DC_12V',
              crossSection: 2.5,
              length: 3,
              fuseSize: 10,
              fuseType: 'ato',
            },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect((bom.fuses ?? []).some((f) => f.ratingA === 10)).toBe(true);
    expect(bom.counts.inlineFuseHolder).toBe(1);
  });

  it('listet blue-sea-st-blade-12 mit einem 15-A-ATO-Abgang als Sicherungskasten statt 100-A-ATO-Einzelsicherung', () => {
    const fuseBlock: Node = {
      id: 'fb1',
      type: 'fuse',
      position: { x: 200, y: 0 },
      data: {
        presetId: 'blue-sea-st-blade-12',
        label: 'Blue Sea ST Blade 12-fach Sicherungskasten',
        manufacturer: 'Blue Sea Systems',
        model: 'ST Blade Fuse Block 12 Circuits (5026)',
        rating: 100,
        fuseType: 'ato',
      },
    };
    const bom = buildBom(
      {
        nodes: [battery, fuseBlock, consumer],
        edges: [
          {
            id: 'e-bat-fb',
            source: 'b1',
            target: 'fb1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: {
              edgeDomain: 'DC_12V',
              crossSection: 16,
              length: 1.5,
            },
          } as Edge<CableEdgeData>,
          {
            id: 'e-fb-consumer',
            source: 'fb1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: {
              edgeDomain: 'DC_12V',
              crossSection: 2.5,
              length: 2,
              fuseSize: 15,
              fuseType: 'ato',
            },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.counts.fuse).toBe(1);
    expect(bom.counts.inlineFuseHolder).toBeUndefined();
    expect((bom.fuses ?? []).some((f) => f.fuseType === 'ato' && f.ratingA === 100)).toBe(false);
    expect(bom.fuses ?? []).toEqual([expect.objectContaining({ fuseType: 'ato', ratingA: 15, count: 1 })]);
  });
});

describe('bomToForumMarkdown', () => {
  it('erzeugt deutsches Forum-Markdown mit Bauteilen, Kabelquerschnitten, Sicherungen, Eckdaten, Warnungen und Nur-Lese-Link', () => {
    const bom = buildBom(
      {
        nodes: [
          { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'LiFePO4', capacity: 200 } },
          { id: 's1', type: 'solar', position: { x: 100, y: 0 }, data: { label: 'Solar', watts: 400 } },
          {
            id: 'c1',
            type: 'consumer',
            position: { x: 200, y: 0 },
            data: { label: 'Kühlschrank', watts: 45, hours: 8 },
          },
        ],
        edges: [
          {
            id: 'e1',
            source: 'b1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V', crossSection: 6, length: 3.5, fuseSize: 20, fuseType: 'ato' },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    const metrics = computeForumMetrics([
      { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } },
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 400 } },
      { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 45, hours: 8 } },
    ]);

    const md = bomToForumMarkdown(bom, {
      shareUrl: 'https://camper-elektrik.de/planer/#plan=z.abc&view=ro',
      metrics,
      warnings: [{ severity: 'warning', message: 'Spannungsfall prüfen' }],
      hasCriticalFindings: false,
      planFingerprint: '1234567890abcdef',
    });

    expect(md).toContain('### Camper-Elektrikplan');
    expect(md).not.toContain('(Entwurf)');
    expect(md).toContain('12 V DC');
    expect(md).toContain('200 Ah');
    expect(md).toContain('400 Wp');
    expect(md).toContain('360 Wh/Tag');
    expect(md).toContain('**Bauteile:**');
    expect(md).toContain('DC 6 mm²');
    expect(md).toContain('ATO-Flachsicherung 20 A');
    expect(md).toContain('[WARNUNG] Spannungsfall prüfen');
    expect(md).toContain('https://camper-elektrik.de/planer/#plan=z.abc&view=ro');
    expect(md).toContain('12345678');

    const regionalMetrics = computeForumMetrics(
      [
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } },
        { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 400 } },
        { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 45, hours: 8 } },
      ],
      'summer',
      { regionId: 'southern_europe', month: 3 }
    );
    const regionalMd = bomToForumMarkdown(bom, { metrics: regionalMetrics });
    expect(regionalMd).toContain('Szenario: **März · Südeuropa**');
  });

  it('erzeugt im Wasserplan-Modus den einheitlichen Prüfumfang-Hinweis und markiert kritische Befunde als Entwurf', () => {
    const waterBom = buildBom(
      {
        nodes: [],
        edges: [],
        waterNodes: [
          {
            id: 'tank-1',
            type: 'freshWaterTank',
            position: { x: 0, y: 0 },
            data: { label: 'Frischwassertank', capacityLiters: 100 },
          },
        ],
        waterEdges: [],
      },
      noRoute
    );

    const cleanMd = bomToForumMarkdown(waterBom, {
      viewMode: 'water',
      warnings: [{ severity: 'warning', message: 'Frostschutzventil fehlt.' }],
      hasCriticalFindings: false,
    });
    expect(cleanMd).toContain('### Camper-Wasserplan');
    expect(cleanMd).not.toContain('### Camper-Wasserplan (Entwurf)');
    expect(cleanMd).not.toContain('> **Entwurf:**');
    expect(cleanMd).toContain('> **Hinweis:** Live-Plausibilitätsprüfung aktiv');
    expect(cleanMd).not.toContain('nicht fachlich geprüft');
    expect(cleanMd).toContain('[WARNUNG] Frostschutzventil fehlt.');

    const criticalMd = bomToForumMarkdown(waterBom, {
      viewMode: 'water',
      warnings: [{ severity: 'critical', message: 'Abschaltdruck überschreitet Boiler-Maximaldruck.' }],
      hasCriticalFindings: true,
    });
    expect(criticalMd).toContain('### Camper-Wasserplan (Entwurf)');
    expect(criticalMd).toContain(
      '> **Entwurf:** Der Wasserplan enthält noch offene kritische Befunde — bitte vor der Umsetzung prüfen.'
    );
    expect(criticalMd).toContain('> **Hinweis:** Live-Plausibilitätsprüfung aktiv');
    expect(criticalMd).toContain('[KRITISCH] Abschaltdruck überschreitet Boiler-Maximaldruck.');
  });

  it('markiert den Entwurfsstatus bei kritischen Befunden ausdrücklich', () => {
    const md = bomToForumMarkdown(
      { counts: { battery: 1 }, cableLengths: {}, pipeLengths: {}, lengthAssumptions: [] },
      {
        hasCriticalFindings: true,
        warnings: [{ severity: 'critical', message: 'Fehlende Hauptsicherung' }],
        shareUrl: 'https://camper-elektrik.de/planer/#plan=z.xyz&view=ro',
      }
    );

    expect(md).toContain('### Camper-Elektrikplan (Entwurf)');
    expect(md).toContain('**Entwurf:**');
    expect(md).toContain('[KRITISCH] Fehlende Hauptsicherung');
  });

  it('erkennt 25,6 V (24 V) und 51,2 V (48 V) LiFePO4-Systeme über getSystemVoltage und rechnet exakte Ah/Tag', () => {
    const nodes24 = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '24V LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlschrank', watts: 64, hours: 10 },
      },
    ];
    const metrics24 = computeForumMetrics(nodes24);
    expect(metrics24.systemVoltage).toBe(24);
    expect(metrics24.nominalVoltage).toBeCloseTo(25.6, 5);
    expect(metrics24.dailyConsumptionWh).toBe(640);

    const bom24 = buildBom({ nodes: nodes24, edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const md24 = bomToForumMarkdown(bom24, { metrics: metrics24 });
    expect(md24).toContain('Systemspannung: **24 V DC**');
    // 640 Wh / 25.6 V = 25 Ah/Tag (not 640 / 12 = 53 Ah/Tag)
    expect(md24).toContain('(~25 Ah/Tag)');
    expect(md24).not.toContain('12 V DC');
    expect(md24).not.toContain('12-V-Gerät');

    const nodes48 = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '48V LiFePO4', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlschrank', watts: 64, hours: 10 },
      },
    ];
    const metrics48 = computeForumMetrics(nodes48);
    expect(metrics48.systemVoltage).toBe(48);
    expect(metrics48.nominalVoltage).toBeCloseTo(51.2, 5);

    const bom48 = buildBom({ nodes: nodes48, edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const md48 = bomToForumMarkdown(bom48, { metrics: metrics48 });
    expect(md48).toContain('Systemspannung: **48 V DC**');
    // 640 Wh / 51.2 V = 12.5 -> ~13 Ah/Tag
    expect(md48).toContain('(~13 Ah/Tag)');
    expect(md48).not.toContain('12 V DC');
    expect(md48).not.toContain('12-V-Gerät');
  });

  it('exportiert Powerstation-Kapazität (Wh) und Wechselrichterleistung (W) für TEMPLATE_POWERSTATION_HYBRID', () => {
    const metrics = computeForumMetrics(TEMPLATE_POWERSTATION_HYBRID.nodes);
    expect(metrics.powerstationCapacityWh).toBe(2048);
    expect(metrics.inverterWatts).toBe(2400);
    expect(metrics.batteryCapacityAh).toBeUndefined();

    const bom = buildBom(
      {
        nodes: TEMPLATE_POWERSTATION_HYBRID.nodes,
        edges: TEMPLATE_POWERSTATION_HYBRID.edges,
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    const md = bomToForumMarkdown(bom, { metrics });

    expect(md).toContain('Powerstation: **2048 Wh**');
    expect(md).toContain('Wechselrichter: **2400 W**');
    expect(md).not.toContain('Aufbaubatterie:');
  });

  it('unterstützt Standalone-Powerstations (inkl. watts-Fallback), Hybrid-Pläne und mehrere Powerstations', () => {
    // Standalone mit watts statt continuousPower und gebrochener Wh-Angabe
    const standaloneNodes: Node[] = [
      {
        id: 'ps-solo',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'Powerstation Solo', capacityWh: 1024.6, watts: 1800 },
      },
    ];
    const standaloneMetrics = computeForumMetrics(standaloneNodes);
    expect(standaloneMetrics.powerstationCapacityWh).toBe(1025);
    expect(standaloneMetrics.inverterWatts).toBe(1800);
    const standaloneMd = bomToForumMarkdown(
      buildBom({ nodes: standaloneNodes, edges: [], waterNodes: [], waterEdges: [] }, noRoute),
      { metrics: standaloneMetrics }
    );
    expect(standaloneMd).toContain('Powerstation: **1025 Wh**');
    expect(standaloneMd).toContain('Wechselrichter: **1800 W**');
    expect(standaloneMd).not.toContain('Aufbaubatterie:');

    // Hybrid: Aufbaubatterie + Powerstation + separater Wechselrichter (nimmt Math.max)
    const hybridNodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 200 Ah', capacity: 200, nominalVoltage: 12.8 },
      },
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { label: 'Powerstation', capacityWh: 2048, continuousPower: 2400 },
      },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { label: 'Wechselrichter 3000W', continuousPower: 3000 },
      },
    ];
    const hybridMetrics = computeForumMetrics(hybridNodes);
    expect(hybridMetrics.batteryCapacityAh).toBe(200);
    expect(hybridMetrics.powerstationCapacityWh).toBe(2048);
    expect(hybridMetrics.inverterWatts).toBe(3000);
    const hybridMd = bomToForumMarkdown(
      buildBom({ nodes: hybridNodes, edges: [], waterNodes: [], waterEdges: [] }, noRoute),
      { metrics: hybridMetrics }
    );
    expect(hybridMd).toContain('Aufbaubatterie: **200 Ah**');
    expect(hybridMd).toContain('Powerstation: **2048 Wh**');
    expect(hybridMd).toContain('Wechselrichter: **3000 W**');

    // Mehrere Powerstations: Kapazität summieren, Wechselrichterleistung als Maximum
    const multiPsNodes: Node[] = [
      {
        id: 'ps-a',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'PS A', capacityWh: 1024, continuousPower: 1800 },
      },
      {
        id: 'ps-b',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { label: 'PS B', capacityWh: 2048, continuousPower: 2400 },
      },
    ];
    const multiMetrics = computeForumMetrics(multiPsNodes);
    expect(multiMetrics.powerstationCapacityWh).toBe(3072);
    expect(multiMetrics.inverterWatts).toBe(2400);
    const multiMd = bomToForumMarkdown(
      buildBom({ nodes: multiPsNodes, edges: [], waterNodes: [], waterEdges: [] }, noRoute),
      { metrics: multiMetrics }
    );
    expect(multiMd).toContain('Powerstation: **3072 Wh**');
    expect(multiMd).toContain('Wechselrichter: **2400 W**');
  });

  it('ignoriert fehlende, leere, negative oder nicht-finite Powerstation-Werte und blendet sie im Wasserplan aus', () => {
    const invalidPsNodes: Node[] = [
      {
        id: 'ps-missing',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'Ohne Angaben' },
      },
      {
        id: 'ps-zero',
        type: 'powerstation',
        position: { x: 100, y: 0 },
        data: { label: 'Nullwerte', capacityWh: 0, continuousPower: 0, watts: 0 },
      },
      {
        id: 'ps-bad',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { label: 'Ungültig', capacityWh: Number.NaN, continuousPower: -500 },
      },
      {
        id: 'ps-inf',
        type: 'powerstation',
        position: { x: 300, y: 0 },
        data: {
          label: 'Unendlich',
          capacityWh: Number.POSITIVE_INFINITY,
          continuousPower: Number.POSITIVE_INFINITY,
        },
      },
    ];
    const invalidMetrics = computeForumMetrics(invalidPsNodes);
    expect(invalidMetrics.powerstationCapacityWh).toBeUndefined();
    expect(invalidMetrics.inverterWatts).toBeUndefined();

    const bom = buildBom({ nodes: invalidPsNodes, edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const md = bomToForumMarkdown(bom, { metrics: invalidMetrics });
    expect(md).not.toContain('Powerstation:');
    expect(md).not.toContain('Wechselrichter:');
    expect(md).not.toContain('0 Wh');
    expect(md).not.toContain('0 W');

    // Auch direkte Übergabe von 0 Wh an bomToForumMarkdown rendert nichts
    const zeroMetricMd = bomToForumMarkdown(bom, {
      metrics: { systemVoltage: 12, powerstationCapacityWh: 0, inverterWatts: 0 },
    });
    expect(zeroMetricMd).not.toContain('Powerstation:');
    expect(zeroMetricMd).not.toContain('Wechselrichter:');

    // Wasserplan-Modus darf keine Powerstation-Eckdaten ausgeben
    const waterMd = bomToForumMarkdown(bom, {
      viewMode: 'water',
      metrics: { systemVoltage: 12, powerstationCapacityWh: 2048, inverterWatts: 2400 },
    });
    expect(waterMd).not.toContain('Powerstation:');
    expect(waterMd).not.toContain('Wechselrichter:');
  });

  it('rechnet 24-V-Leitungsquerschnitt (statt 12-V-25-mm²), AC-Querschnitt, Hochstrom-Kanten-Sicherungen (200 A → Class T) und PV-Rückleitung (6 m)', () => {
    const nodes24: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '24V Batterie', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 24 },
      },
      {
        id: 'c-30a',
        type: 'consumer',
        position: { x: 400, y: 0 },
        // 720 W @ 24 V (30 A Nennstrom): bei 5 m → 10 mm² bei 24 V (statt 25 mm² bei 12 V)
        data: { label: 'DC-Verbraucher 30A', watts: 720 },
      },
      {
        id: 'c-40a',
        type: 'consumer',
        position: { x: 400, y: 80 },
        // 960 W @ 24 V = 40 A → bei 5 m: 16 mm² (VDE-Thermik) statt 25 mm² (12-V-Spannungsfall)
        data: { label: 'DC-Verbraucher 40A', watts: 960 },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 200, y: 120 },
        data: { label: 'Wechselrichter', continuousPower: 2000 },
      },
      {
        id: 'ac1',
        type: 'consumer230v',
        position: { x: 400, y: 160 },
        data: { label: 'Steckdose', watts: 500 },
      },
      {
        id: 's1',
        type: 'solar',
        position: { x: 0, y: 200 },
        data: { label: 'Solar 400W', watts: 400, vmp: 36 },
      },
      {
        id: 'mppt',
        type: 'mpptController',
        position: { x: 200, y: 200 },
        data: { label: 'MPPT 100/30', amps: 30 },
      },
      {
        id: 'shunt',
        type: 'shunt',
        position: { x: 100, y: 300 },
        data: { label: 'SmartShunt' },
      },
    ];
    const edges24: Edge<CableEdgeData>[] = [
      // 24 V, 720 W, 5 m ohne gespeicherten Querschnitt → 10 mm² statt 25 mm²; 60 A ohne fuseType → MIDI
      {
        id: 'e-dc-30a',
        source: 'b1',
        target: 'c-30a',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 5, fuseSize: 60 } as CableEdgeData,
      },
      // 24 V, 40 A, 5 m ohne gespeicherten Querschnitt → 16 mm² statt 25 mm²; 200 A ohne fuseType → Class T
      {
        id: 'e-dc-40a',
        source: 'b1',
        target: 'c-40a',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 5, fuseSize: 200 } as CableEdgeData,
      },
      // AC-Kante ohne gespeicherten Querschnitt → über calculateCrossSection('AC_230V') (1,5 mm² statt hardcoded 2,5 mm²)
      {
        id: 'e-ac',
        source: 'inv',
        target: 'ac1',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'AC_230V', length: 3 } as CableEdgeData,
      },
      // PV-Plus-Kabel 6 m ohne PV-Minus-Kante
      {
        id: 'e-pv-plus',
        source: 's1',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'Solar', length: 6, crossSection: 6 } as CableEdgeData,
      },
      // DC-seitige Minuskante am MPPT darf PV-Rückleitung nicht unterdrücken
      {
        id: 'e-mppt-dc-minus',
        source: 'mppt',
        target: 'shunt',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 6 } as CableEdgeData,
      },
    ];

    const bom = buildBom({ nodes: nodes24, edges: edges24, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom.cableLengths['10']).toBe(5);
    expect(bom.cableLengths['16']).toBe(5);
    expect(bom.cableLengths['25']).toBeUndefined();
    expect(bom.acCableLengths?.['1.5']).toBe(3);
    expect(bom.fuses?.find((f) => f.ratingA === 60)?.fuseType).toBe('midi');
    expect(bom.fuses?.find((f) => f.ratingA === 200)?.fuseType).toBe('ul248-classT');
    expect(bom.dcReturnLengths?.['6']).toBe(6);
  });

  it('computeForumMetrics im Winter entspricht calculateEnergyBalance (2x Heizung, WR-Wirkungsgrad, WR-Leerlauf)', () => {
    const winterNodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'c-heat',
        type: 'consumer',
        position: { x: 200, y: 0 },
        // 60 W * 8 h = 480 Wh → Winter 2x = 960 Wh
        data: { label: 'Autoterm Standheizung', watts: 60, hours: 8 },
      },
      {
        id: 'c-ac',
        type: 'consumer230v',
        position: { x: 200, y: 100 },
        // 420 W * 2 h = 840 Wh → / 0.85 = 988.235 Wh
        data: { label: 'Kaffeemaschine', watts: 420, hours: 2 },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 100, y: 100 },
        // 12 W * 4 h = 48 Wh
        data: { label: 'Wechselrichter', continuousPower: 1200, idleWatts: 12, hours: 4 },
      },
    ];

    // 960 + 988.235 + 48 = 1996.235 → 1996 Wh/Tag
    const metricsWinter = computeForumMetrics(winterNodes, 'winter');
    expect(metricsWinter.dailyConsumptionWh).toBe(1996);
  });
});

describe('buildBom — Durchmesser-gruppierte Wasserleitungen, Schellen & Fittings', () => {
  it('gruppiert fresh/hot/gray nach Innendurchmesser, zählt Schellen/Fittings und exportiert nach JSON & CSV', () => {
    const waterNodes: Node[] = [
      {
        id: 'fw',
        type: 'freshWaterTank',
        position: { x: 0, y: 0 },
        data: { label: 'Frischwasser', capacityLiters: 100 },
      },
      { id: 'p1', type: 'pump', position: { x: 100, y: 0 }, data: { label: 'Pumpe' } },
      { id: 'b1', type: 'boiler', position: { x: 200, y: 0 }, data: { label: 'Boiler' } },
      { id: 's1', type: 'sink', position: { x: 300, y: 0 }, data: { label: 'Spüle' } },
      { id: 'gw', type: 'grayWaterTank', position: { x: 400, y: 0 }, data: { label: 'Grauwasser' } },
    ];
    const waterEdges: Edge[] = [
      {
        id: 'we1',
        source: 'fw',
        target: 'p1',
        data: { pipeType: 'fresh', innerDiameterMm: 12, length: 1.5 },
      },
      {
        id: 'we2',
        source: 'p1',
        target: 'b1',
        data: { pipeType: 'fresh', innerDiameterMm: 12, length: 2.0 },
      },
      { id: 'we3', source: 'b1', target: 's1', data: { pipeType: 'hot', innerDiameterMm: 12, length: 2.5 } },
      { id: 'we4', source: 's1', target: 'gw', data: { pipeType: 'gray', innerDiameterMm: 25, length: 3.0 } },
    ];

    const bom = buildBom({ nodes: [], edges: [], waterNodes, waterEdges }, noRoute);
    expect(bom.pipeLengths).toEqual({ fresh: 3.5, hot: 2.5, gray: 3.0 });
    expect(bom.waterPipes).toEqual([
      expect.objectContaining({ pipeType: 'fresh', innerDiameterMm: 12, meters: 3.5, segmentCount: 2 }),
      expect.objectContaining({ pipeType: 'hot', innerDiameterMm: 12, meters: 2.5, segmentCount: 1 }),
      expect.objectContaining({ pipeType: 'gray', innerDiameterMm: 25, meters: 3.0, segmentCount: 1 }),
    ]);
    // 3 Strecken à Ø 12 mm → 6 Schellen, 6 Fittings; 1 Strecke à Ø 25 mm → 2 Schellen, 2 Fittings
    expect(bom.waterFittings).toEqual([
      expect.objectContaining({ innerDiameterMm: 12, clampCount: 6, fittingCount: 6 }),
      expect.objectContaining({ innerDiameterMm: 25, clampCount: 2, fittingCount: 2 }),
    ]);

    const json = JSON.parse(bomToJson(bom)) as {
      waterPipes: Array<{ pipeType: string; innerDiameterMm: number; length: number }>;
      waterFittings: Array<{ innerDiameterMm: number; clampCount: number; fittingCount: number }>;
    };
    expect(json.waterPipes).toHaveLength(3);
    expect(json.waterFittings).toHaveLength(2);

    const csv = bomToCsv(bom, { planFingerprint: 'water-fp', documentStatus: 'Geprüft' });
    const lines = csv
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    expect(lines.some((l) => l.includes('Warmwasserschlauch') && l.includes('12 mm'))).toBe(true);
    expect(lines.some((l) => l.includes('Wasserzubehoer') && l.includes('Schlauchschellen'))).toBe(true);
    for (const line of lines) {
      expect(line.split(';')).toHaveLength(BOM_CSV_HEADER.length);
    }
  });
});

describe('buildBom & getMemoizedCableSchedule — Modelle, Kabelplan und Memoisierung', () => {
  it('gruppiert Hardware-Presets nach Hersteller/Modell und erzeugt Kabelplan mit Anschlüssen', () => {
    const victronBat1: Node = {
      id: 'b1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: 'Victron LiFePO4 100Ah #1',
        capacity: 100,
        presetId: 'victron-lifepo4-12-100-smart',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 Battery 12,8V/100Ah Smart',
      },
    };
    const victronBat2: Node = {
      ...victronBat1,
      id: 'b2',
      data: { ...victronBat1.data, label: 'Victron LiFePO4 100Ah #2' },
    };
    const mppt: Node = {
      id: 'm1',
      type: 'mpptController',
      position: { x: 250, y: 0 },
      data: {
        label: 'SmartSolar MPPT 100/30',
        presetId: 'victron-smartsolar-100-30',
        manufacturer: 'Victron Energy',
        model: 'SmartSolar MPPT 100/30',
      },
    };
    const bom = buildBom(
      {
        nodes: [victronBat1, victronBat2, mppt, consumer],
        edges: [
          cable('e-bat-mppt', { length: 1.5, crossSection: 10, fuseSize: 40, fuseType: 'midi' }),
          {
            ...cable('e-mppt-c', { length: 3.0, crossSection: 4, fuseSize: 15, fuseType: 'ato' }),
            source: 'm1',
            target: 'c1',
          },
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.componentItems).toBeDefined();
    const batItem = bom.componentItems?.find((item) => item.presetId === 'victron-lifepo4-12-100-smart');
    expect(batItem).toMatchObject({
      count: 2,
      manufacturer: 'Victron Energy',
      model: 'LiFePO4 Battery 12,8V/100Ah Smart',
    });

    expect(bom.cableSchedule).toHaveLength(2);
    expect(bom.cableSchedule?.[0]).toMatchObject({
      wireId: '-W01',
      edgeId: 'e-bat-mppt',
      crossSectionMm2: 10,
      fuseLabel: '40 A MIDI',
    });
    expect(bom.cableSchedule?.[0]?.fromTermination).toContain('Rohrkabelschuh');
    expect(bom.cableSchedule?.[1]?.toTermination).toContain('Aderendhülse');

    const json = JSON.parse(bomToJson(bom)) as {
      componentItems?: Array<{ manufacturer?: string; model?: string; count: number }>;
      cableSchedule?: Array<{ wireId: string; fromTermination: string; toTermination: string }>;
    };
    expect(json.componentItems?.some((item) => item.manufacturer === 'Victron Energy')).toBe(true);
    expect(json.cableSchedule?.[0]?.wireId).toBe('-W01');

    const csv = bomToCsv(bom, { planFingerprint: 'fp-model', documentStatus: 'Entwurf' });
    expect(csv).toContain('Victron Energy LiFePO4 Battery 12,8V/100Ah Smart');
    expect(csv).toContain('Kabelplan;');
    expect(csv).toContain('-W01');
    const lines = csv
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    for (const line of lines) {
      expect(line.split(';')).toHaveLength(BOM_CSV_HEADER.length);
    }
  });

  it('memoisiert den Kabelplan über electricalRevision (kein Neuberechnen bei Drag mit 30+ Kanten)', () => {
    const nodes: Node[] = [battery];
    const edges: Edge<CableEdgeData>[] = [];
    for (let i = 1; i <= 32; i++) {
      nodes.push({
        id: `c-${i}`,
        type: 'consumer',
        position: { x: 200 + i * 10, y: i * 15 },
        data: { label: `Verbraucher ${i}`, watts: 24 },
      });
      edges.push({
        ...cable(`e-${i}`, { length: 2, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' }),
        target: `c-${i}`,
      });
    }

    const first = getMemoizedCableSchedule(nodes, edges, 101, []);
    expect(first).toHaveLength(32);
    // Simuliere Positions-Drag (neue Node-Referenzen, aber unveränderte electricalRevision)
    const draggedNodes = nodes.map((n) => ({ ...n, position: { x: n.position.x + 50, y: n.position.y } }));
    const duringDrag = getMemoizedCableSchedule(draggedNodes, edges, 101, []);
    expect(duringDrag).toBe(first);

    // Nach echter elektrischer Änderung (electricalRevision + 1) wird neu berechnet
    const afterEdit = getMemoizedCableSchedule(draggedNodes, edges, 102, []);
    expect(afterEdit).not.toBe(first);
    expect(afterEdit).toHaveLength(32);
  });

  it('deckt Komponenten-Typen, Längenannahmen, Masse-Rückleitung, Wasserrohre, CSV-Fallbacks und Forum-Markdown-Kürzung ab', () => {
    const nodes: Node[] = [
      { id: 'bat1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Aufbau', capacity: 200 } },
      {
        id: 'start1',
        type: 'battery',
        position: { x: 0, y: 100 },
        data: { label: 'Starter', isStarter: true, capacity: 90 },
      },
      {
        id: 'sw1',
        type: 'mainSwitch',
        position: { x: 100, y: 0 },
        data: { label: 'Hauptschalter', switchType: 'selector' },
      },
      {
        id: 'shunt1',
        type: 'shunt',
        position: { x: 150, y: 0 },
        data: { label: 'SmartShunt 500A', maxCurrent: 500 },
      },
      {
        id: 'bus1',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sammelschiene', maxCurrent: 250 },
      },
      { id: 'sol1', type: 'solar', position: { x: 250, y: 0 }, data: { label: 'Solar 200W', watts: 200 } },
      {
        id: 'mppt1',
        type: 'mpptController',
        position: { x: 300, y: 0 },
        data: { label: 'MPPT 100/30', maxCurrent: 30 },
      },
      {
        id: 'inv1',
        type: 'inverter',
        position: { x: 350, y: 0 },
        data: { label: 'WR 1200W', continuousPower: 1200 },
      },
      {
        id: 'ats1',
        type: 'transferSwitch',
        position: { x: 400, y: 0 },
        data: { label: 'NVS', maxCurrent: 16 },
      },
      {
        id: 'shore1',
        type: 'shorePower',
        position: { x: 450, y: 0 },
        data: { label: 'Landstrom', systemForm: 'TN-S' },
      },
      {
        id: 'c-dc',
        type: 'consumer',
        position: { x: 500, y: 0 },
        data: { label: 'Kühlbox', watts: 60, hours: 8, returnPath: 'chassis' },
      },
      {
        id: 'c-ac',
        type: 'consumer230v',
        position: { x: 550, y: 0 },
        data: { label: 'Steckdose', watts: 1000, hours: 1 },
      },
      { id: 'gnd1', type: 'ground', position: { x: 600, y: 0 }, data: { label: 'Karosseriemasse' } },
      {
        id: 'custom1',
        type: 'unknownCustomWidget',
        position: { x: 650, y: 0 },
        data: { label: 'Sonderbauteil' },
      },
    ];

    const edges: Edge<CableEdgeData>[] = [
      // fallback length (weder length noch route)
      {
        id: 'e-fallback',
        source: 'bat1',
        target: 'sw1',
        data: { crossSection: 50, fuseSize: 200, fuseType: 'mega' },
      },
      // assumed length > routed -> source='assumed'
      {
        id: 'e-assumed',
        source: 'sw1',
        target: 'bus1',
        data: { crossSection: 35, length: 6.0, lengthIsAssumption: true },
      },
      // stored length weicht von Route ab
      {
        id: 'e-stored',
        source: 'bus1',
        target: 'inv1',
        data: { crossSection: 25, length: 1.2, fuseSize: 150, fuseType: 'anl' },
      },
      // routed length (kein length-Feld, aber Route vorhanden)
      {
        id: 'e-routed',
        source: 'sol1',
        target: 'mppt1',
        data: { edgeDomain: 'Solar', crossSection: 6, fuseSize: 20, fuseType: 'midi' },
      },
      // consumer mit chassis return
      {
        id: 'e-dc-c',
        source: 'bus1',
        target: 'c-dc',
        data: { crossSection: 4, length: 3.0, fuseSize: 15, fuseType: 'ato' },
      },
      // AC-Leitung
      {
        id: 'e-ac-1',
        source: 'shore1',
        target: 'ats1',
        data: {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2.5,
          acProtection: { kind: 'rcbo', characteristic: 'B', poles: 2 },
          fuseSize: 16,
        },
      },
      {
        id: 'e-ac-2',
        source: 'ats1',
        target: 'c-ac',
        data: { edgeDomain: 'AC_230V', crossSection: 1.5, length: 4.0 },
      },
    ];

    const routeLengths: Record<string, number> = {
      'e-assumed': 4.5 * PX_PER_METER,
      'e-stored': 5.0 * PX_PER_METER,
      'e-routed': 6.2 * PX_PER_METER,
    };

    const bom = buildBom(
      {
        nodes,
        edges,
        waterNodes: [
          { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { label: 'Frischwasser' } },
        ],
        waterEdges: [
          { id: 'we1', source: 'w1', target: 'w2', data: { length: 3.5, pipeType: 'fresh' } },
          { id: 'we2', source: 'w2', target: 'w3', data: { length: 2.0, pipeType: 'gray' } },
        ],
      },
      (edgeId) => (routeLengths[edgeId] !== undefined ? { length: routeLengths[edgeId] } : undefined)
    );

    expect(bom.pipeLengths.fresh).toBeCloseTo(3.5, 1);
    expect(bom.pipeLengths.gray).toBeCloseTo(2.0, 1);
    expect(bom.acCableLengths?.['2.5']).toBeCloseTo(2.5, 1);
    expect(bom.lengthAssumptions.some((a) => a.source === 'fallback')).toBe(true);
    expect(bom.lengthAssumptions.some((a) => a.source === 'assumed')).toBe(true);
    expect(bom.lengthAssumptions.some((a) => a.source === 'stored')).toBe(true);

    // JSON deckt acCables, componentItems, cableSchedule, fuses, cableLugs, lengthAssumptions ab
    const json = JSON.parse(bomToJson(bom)) as Record<string, unknown>;
    expect(json.acCables).toBeDefined();
    expect(json.lengthAssumptions).toBeDefined();

    // CSV ohne componentItems (Fallback auf counts) + alle Laengenhinweis-Quellen + Wasserleitungen + Formelschutz
    const bomWithoutItems = {
      ...bom,
      componentItems: undefined,
      lengthAssumptions: [
        ...bom.lengthAssumptions,
        {
          edgeId: 'e-r',
          label: '=Route; "Test"',
          meters: 4.2,
          source: 'routed' as const,
          storedM: 1.0,
          routedM: 4.2,
        },
      ],
    };
    const csv = bomToCsv(bomWithoutItems, { planFingerprint: 'fp-12345678', documentStatus: 'Freigegeben' });
    expect(csv).toContain('Abwasserschlauch / -rohr');
    expect(csv).toContain('Frischwasserschlauch (Kalt)');
    expect(csv).toContain('Wasserzubehoer');
    expect(csv).toContain('Leitung_230V');
    expect(csv).toContain('geroutete Länge');
    expect(csv).toContain('Planungsannahme');
    expect(csv).toContain('Platzhalter');
    expect(csv).toContain('"\'=Route; ""Test"""');

    // Legacy-Fallback ohne waterPipes-Array: pipeLengths -> Abwasserrohr / Frischwasserrohr
    const legacyCsv = bomToCsv(
      { ...bomWithoutItems, waterPipes: undefined },
      { planFingerprint: 'fp-12345678', documentStatus: 'Freigegeben' }
    );
    expect(legacyCsv).toContain('Abwasserrohr');
    expect(legacyCsv).toContain('Frischwasserrohr');

    // Forum-Markdown mit > 8 Warnungen, allen Severities, Rohren, AC-Kabeln und Planstand-Hash
    const manyWarnings = [
      { severity: 'critical' as const, message: 'Kritisch 1' },
      { severity: 'error' as const, message: 'Fehler 2' },
      { severity: 'warning' as const, message: 'Warnung 3' },
      { severity: 'info' as const, message: 'Hinweis 4' },
      { severity: 'warning' as const, message: 'Warnung 5' },
      { severity: 'warning' as const, message: 'Warnung 6' },
      { severity: 'warning' as const, message: 'Warnung 7' },
      { severity: 'warning' as const, message: 'Warnung 8' },
      { severity: 'info' as const, message: 'Hinweis 9' },
      { severity: 'info' as const, message: 'Hinweis 10' },
    ];
    const md = bomToForumMarkdown(bom, {
      metrics: computeForumMetrics(nodes, 'winter'),
      warnings: manyWarnings,
      shareUrl: 'https://camper-elektrik.de/planer/#plan=abc',
      planFingerprint: 'abcdef1234567890',
    });
    expect(md).toContain('[KRITISCH] Kritisch 1');
    expect(md).toContain('[KRITISCH] Fehler 2');
    expect(md).toContain('[WARNUNG] Warnung 3');
    expect(md).toContain('[HINWEIS] Hinweis 4');
    expect(md).toContain('und 2 weitere Hinweise im Plan');
    expect(md).toContain('Abwasserschlauch / -rohr');
    expect(md).toContain('Frischwasserschlauch (Kalt)');
    expect(md).toContain('230 V 3G');
    expect(md).toContain('`abcdef12`');

    const legacyMd = bomToForumMarkdown({ ...bom, waterPipes: undefined });
    expect(legacyMd).toContain('Abwasserrohr');
    expect(legacyMd).toContain('Frischwasserrohr');
  });

  it('trennt elektrisch geänderte Preset-Knoten aus dem Stock-SKU-Bucket und markiert sie als angepasst', () => {
    const stockBat: Node = {
      id: 'b-stock',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: 'Aufbaubatterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        presetId: 'victron-lifepo4-12-100-smart',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 Battery 12,8V/100Ah Smart',
      },
    };
    const editedBat: Node = {
      id: 'b-edited',
      type: 'battery',
      position: { x: 200, y: 0 },
      data: {
        ...stockBat.data,
        label: 'Aufbaubatterie 2',
        capacity: 180,
      },
    };

    const bom = buildBom(
      {
        nodes: [stockBat, editedBat],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    const stockItem = bom.componentItems?.find((item) => item.key === 'preset:victron-lifepo4-12-100-smart');
    expect(stockItem).toMatchObject({
      count: 1,
      presetId: 'victron-lifepo4-12-100-smart',
      manufacturer: 'Victron Energy',
      model: 'LiFePO4 Battery 12,8V/100Ah Smart',
    });

    const customItem = bom.componentItems?.find((item) => item.customized === true);
    expect(customItem).toBeDefined();
    expect(customItem?.key).not.toBe('preset:victron-lifepo4-12-100-smart');
    expect(customItem?.presetId).toBeUndefined();
    expect(customItem?.manufacturer).toBeUndefined();
    expect(customItem?.model).toBeUndefined();
    expect(customItem?.label).toBe('Batterie (angepasst)');
    expect(customItem?.count).toBe(1);

    // Ein Plan mit ausschließlich editiertem Preset darf den Original-SKU nicht im CSV/JSON exportieren
    const editedOnlyBom = buildBom(
      { nodes: [editedBat], edges: [], waterNodes: [], waterEdges: [] },
      noRoute
    );
    const json = JSON.parse(bomToJson(editedOnlyBom)) as {
      componentItems?: Array<{ label: string; presetId?: string; customized?: boolean }>;
    };
    expect(json.componentItems).toHaveLength(1);
    expect(json.componentItems?.[0]).toMatchObject({
      label: 'Batterie (angepasst)',
      customized: true,
    });
    expect(json.componentItems?.[0]?.presetId).toBeUndefined();

    const csv = bomToCsv(editedOnlyBom, { planFingerprint: 'fp-drift', documentStatus: 'Entwurf' });
    expect(csv).toContain('Batterie (angepasst)');
    expect(csv).not.toContain('LiFePO4 Battery 12,8V/100Ah Smart');
  });

  it('leitet bom.cableLugs exakt aus den Kabelplan-Leitungsenden ab (DC, Solar, 3-adrig AC und modellierte Rückleitung)', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 25.6 },
      },
      { id: 'shunt', type: 'shunt', position: { x: 120, y: 120 }, data: { label: 'Shunt' } },
      { id: 'bus', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus-Schiene' } },
      { id: 'mppt', type: 'mpptController', position: { x: 200, y: 120 }, data: { label: 'MPPT 100/50' } },
      { id: 'pv', type: 'solar', position: { x: 0, y: 120 }, data: { label: 'Solar 400Wp', watts: 400 } },
      { id: 'dcdc', type: 'dcdcCharger', position: { x: 200, y: 240 }, data: { label: 'Booster 30A' } },
      {
        id: 'acchg',
        type: 'acBatteryCharger',
        position: { x: 200, y: 360 },
        data: { label: 'Ladegerät 30A' },
      },
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 360 }, data: { label: 'Landstrom' } },
      { id: 'ats', type: 'transferSwitch', position: { x: 100, y: 460 }, data: { label: 'Netzvorrang' } },
      {
        id: 'acload',
        type: 'consumer230v',
        position: { x: 300, y: 460 },
        data: { label: 'Steckdose', watts: 500 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      // DC 16 mm²: Busbar (stud M8) → MPPT (ferrule), plus + minus explizit
      {
        id: 'e-bus-mppt-plus',
        source: 'bus',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 16, fuseSize: 50, fuseType: 'midi' },
      } as Edge<CableEdgeData>,
      {
        id: 'e-bus-mppt-minus',
        source: 'mppt',
        target: 'shunt',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 16 },
      } as Edge<CableEdgeData>,
      // DC 16 mm² einpolig: Busbar (stud M8) → dcdcCharger (ferrule) + modellierte Rückleitung (dcdc ferrule + shunt stud M8)
      {
        id: 'e-bus-dcdc',
        source: 'bus',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16, fuseSize: 40, fuseType: 'midi' },
      } as Edge<CableEdgeData>,
      // DC 10 mm²: acBatteryCharger (ferrule) → Busbar (stud M8)
      {
        id: 'e-acchg-bus',
        source: 'acchg',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.2, crossSection: 10, fuseSize: 40, fuseType: 'midi' },
      } as Edge<CableEdgeData>,
      // Solar 6 mm²: Solar (MC4) → MPPT (ferrule)
      {
        id: 'e-pv-mppt',
        source: 'pv',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'Solar', length: 4, crossSection: 6 },
      } as Edge<CableEdgeData>,
      // AC 2,5 mm² (3-adrig): Shore (ferrule ×3) → transferSwitch (unknown ×3)
      {
        id: 'e-shore-ats',
        source: 'shore',
        target: 'ats',
        sourceHandle: 'plus',
        targetHandle: 'ac_shore_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5, fuseSize: 16 },
      } as Edge<CableEdgeData>,
      // AC 2,5 mm² (3-adrig): transferSwitch (unknown ×3) → consumer230v (ferrule ×3)
      {
        id: 'e-ats-acload',
        source: 'ats',
        target: 'acload',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 3, crossSection: 2.5, fuseSize: 16 },
      } as Edge<CableEdgeData>,
    ];

    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    const schedule = bom.cableSchedule ?? [];
    expect(schedule).toHaveLength(edges.length);

    // mpptController, dcdcCharger, acBatteryCharger erhalten bei >= 10 mm² keine M8-Rohrkabelschuhe
    const busMppt = schedule.find((r) => r.edgeId === 'e-bus-mppt-plus');
    expect(busMppt?.fromTermination).toBe('Rohrkabelschuh 16 mm² M8');
    expect(busMppt?.toTermination).toBe('Aderendhülse 16 mm²');
    const busDcdc = schedule.find((r) => r.edgeId === 'e-bus-dcdc');
    expect(busDcdc?.toTermination).toBe('Aderendhülse 16 mm²');
    const acChgBus = schedule.find((r) => r.edgeId === 'e-acchg-bus');
    expect(acChgBus?.fromTermination).toBe('Aderendhülse 10 mm²');
    expect(acChgBus?.toTermination).toBe('Rohrkabelschuh 10 mm² M8');

    // transferSwitch wird nach Regel M als offen gemeldet (kein Rohrkabelschuh)
    const shoreAts = schedule.find((r) => r.edgeId === 'e-shore-ats');
    expect(shoreAts?.toTermination).toContain('offen');
    expect(shoreAts?.toTermination).not.toContain('Rohrkabelschuh');

    // Exakte Summe aller Kabelplan-Enden (DC/Solar = 1 je Ende, AC = 3 je Ende, + 6 für die 3 modellierten Rückleitungen)
    const expectedFromSchedule = schedule.reduce((sum, row) => sum + (row.domain === 'AC_230V' ? 6 : 2), 0);
    const modeledReturnEnds = 6; // e-bus-dcdc + e-acchg-bus (einpolig mit Shunt) + e-pv-mppt (einpolig Solar ohne PV-Minus)
    const actualLugTotal = (bom.cableLugs ?? []).reduce((sum, entry) => sum + entry.count, 0);
    expect(actualLugTotal).toBe(expectedFromSchedule + modeledReturnEnds);

    // Solarmodul erhält MC4-Stecker, MPPT Aderendhülse
    const pvMppt = schedule.find((r) => r.edgeId === 'e-pv-mppt');
    expect(pvMppt?.fromTermination).toBe('MC4-Stecker 6 mm²');
    expect(pvMppt?.toTermination).toBe('Aderendhülse 6 mm²');

    // Prüfe exakte Stückzahlen je Anschlussart bei 16 mm², 6 mm² und 2,5 mm²
    expect(bom.cableLugs?.find((l) => l.key === 'stud:16:M8')?.count).toBe(4);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:16')?.count).toBe(4);
    expect(bom.cableLugs?.find((l) => l.key === 'mc4:6')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:6')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:2.5')?.count).toBe(6);
    expect(bom.cableLugs?.find((l) => l.key === 'unknown:2.5')?.count).toBe(6);
  });

  it('propagiert kumulierten Spannungsfall entlang mehrstufiger Zweige identisch zu CableEdge/errorEdges', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12.8 },
      },
      { id: 'f1', type: 'fuse', position: { x: 200, y: 0 }, data: { label: 'Sicherung', rating: 60 } },
      { id: 'c1', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Heizung', watts: 256 } }, // 20 A bei 12,8 V
    ];
    const edges: Edge<CableEdgeData>[] = [
      // Hop 1: 20 A, 3 m, 4 mm² → ΔU = (20 * 6) / (56 * 4) = 0,5357 V (4,19 %)
      {
        id: 'e-hop1',
        source: 'b1',
        target: 'f1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 4, fuseSize: 30, fuseType: 'midi' },
      } as Edge<CableEdgeData>,
      // Hop 2: 20 A, 1 m, 6 mm² → eigener Drop 0,119 V (0,93 %), aber kumuliert 0,655 V (5,12 % > 3 %!)
      {
        id: 'e-hop2',
        source: 'f1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6, fuseSize: 30, fuseType: 'ato' },
      } as Edge<CableEdgeData>,
    ];

    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    const hop2 = bom.cableSchedule?.find((row) => row.edgeId === 'e-hop2');
    expect(hop2).toBeDefined();
    // Ohne kumulierten Vorschalt-Drop wären es nur 0,93 % (kein Fehler); mit Vorschalt-Drop > 5 % (Fehler!)
    expect(hop2?.voltageDropPercent).toBeGreaterThan(5);
    expect(hop2?.hasDropError).toBe(true);
    expect(hop2?.fromDesignator).toBe('F1');
    expect(hop2?.fromPolarity).toBe('+');
    expect(hop2?.toDesignator).toBe('E1');
    expect(hop2?.toPolarity).toBe('+');
  });

  it('liefert auf einer 24-V-Kette (Batterie → Sammelschiene → Verbraucher) identischen kumulierten Spannungsfall und Fehlerstatus wie markErrorEdgesZIndex', () => {
    const nodes: Node[] = [
      {
        id: 'b24',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '24V LiFePO4', nominalVoltage: 25.6, capacity: 200 },
      },
      { id: 'bus24', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus-Schiene' } },
      { id: 'load24', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Kühlbox', watts: 512 } }, // 20 A bei 25,6 V
    ];
    const edges: Edge<CableEdgeData>[] = [
      // Hop 1: 20 A, 4 m, 4 mm² → ΔU = 0,6897 V (2,69 % < 3 %)
      {
        id: 'e-bat-bus',
        source: 'b24',
        target: 'bus24',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 4, crossSection: 4, fuseSize: 30, fuseType: 'midi' },
      } as Edge<CableEdgeData>,
      // Hop 2: 20 A, 2 m, 6 mm² → eigener Drop 0,2299 V (0,90 %), kumuliert 0,9195 V (3,59 % > 3 %!)
      {
        id: 'e-bus-load',
        source: 'bus24',
        target: 'load24',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 6, fuseSize: 30, fuseType: 'ato' },
      } as Edge<CableEdgeData>,
    ];

    const nodesMap = new Map(nodes.map((n) => [n.id, n]));
    const sysV = getSystemVoltage(nodes);
    const marked = markErrorEdgesZIndex(edges, nodes, (sourceId) =>
      Number(relevantCumulativeDrop(sourceId, nodesMap, edges, nodes, sysV))
    );
    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });

    const markedHop2 = marked.find((e) => e.id === 'e-bus-load');
    const bomHop2 = bom.cableSchedule?.find((r) => r.edgeId === 'e-bus-load');
    const schedHop2 = schedule.find((r) => r.edgeId === 'e-bus-load');

    expect(markedHop2?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    expect(bomHop2?.hasDropError).toBe(true);
    expect(schedHop2?.hasDropError).toBe(true);
    expect(bomHop2?.voltageDropPercent).toBe(schedHop2?.voltageDropPercent);
    expect(bomHop2?.voltageDropPercent).toBeGreaterThan(3);
  });

  it('verwendet bei lengthIsAssumption (1 m Annahme, 8 m Route) dieselbe aufgelöste Länge in buildCableSchedule und evaluateCableEdge', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12.8 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Heizung', watts: 128 },
      },
    ];
    const edge: Edge<CableEdgeData> = {
      id: 'e-assumed-8m',
      source: 'b1',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, lengthIsAssumption: true, crossSection: 1.5 },
    } as Edge<CableEdgeData>;

    const routePx = 8 * PX_PER_METER;
    const schedule = buildCableSchedule(nodes, [edge], {
      routeOf: (id) => (id === edge.id ? { length: routePx } : undefined),
    });
    const evaluation = evaluateCableEdge({
      edge,
      sourceNode: nodes[0],
      targetNode: nodes[1],
      nodes,
      edges: [edge],
      routeLengthPx: routePx,
    });
    const expectedDrop = hasVoltageDropError({ ...evaluation, cumulativeDropVolts: 0 });

    const row = schedule[0]!;
    expect(row.lengthM).toBe(8);
    expect(evaluation.length).toBe(8);
    expect(row.recommendedCrossSectionMm2).toBe(evaluation.recommendedCrossSection);
    expect(row.undersized).toBe(true);
    expect(evaluation.undersized).toBe(true);
    expect(row.voltageDropPercent).toBe(Math.round(expectedDrop.totalDropPercentage * 100) / 100);
    expect(row.hasDropError).toBe(true);
  });

  it('dimensioniert fehlende Querschnitte in buildBom über getSystemVoltage (24V/48V statt hardcoded 12V) und bewahrt persistierte Designatoren', () => {
    const makePlan = (nominalVoltage: number) => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie', nominalVoltage },
        },
        {
          id: 'load1',
          type: 'consumer',
          position: { x: 200, y: 0 },
          data: { label: 'Heizlüfter', watts: 600 },
        },
        {
          id: 'custom1',
          type: 'customLegacyLoad',
          position: { x: 200, y: 120 },
          data: { label: 'Speziallast', designator: 'X9' },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e1',
          source: 'b1',
          target: 'load1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 5 }, // kein crossSection → Sizing über getSystemVoltage
        } as Edge<CableEdgeData>,
        {
          id: 'e2',
          source: 'b1',
          target: 'custom1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
        } as Edge<CableEdgeData>,
      ];
      return buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    };

    const bom12 = makePlan(12.8);
    const bom24 = makePlan(25.6);
    const bom48 = makePlan(51.2);

    expect(bom12.systemVoltageV).toBe(12);
    expect(bom24.systemVoltageV).toBe(24);
    expect(bom48.systemVoltageV).toBe(48);
    expect(bom24.cableSchedule?.[0]?.displayVoltageV).toBe(24);
    expect(bom48.cableSchedule?.[0]?.displayVoltageV).toBe(48);
    // Persistierter Designator für unbekannten Typ bleibt über resolvedDesignator erhalten
    expect(bom24.cableSchedule?.[1]?.toDesignator).toBe('X9');
    // Bei gleicher Leistung & Länge braucht 48 V einen kleineren Querschnitt als 24 V und 12 V
    expect(bom48.cableSchedule![0]!.crossSectionMm2).toBeLessThan(bom24.cableSchedule![0]!.crossSectionMm2);
    expect(bom24.cableSchedule![0]!.crossSectionMm2).toBeLessThan(bom12.cableSchedule![0]!.crossSectionMm2);
  });

  it('gruppiert Leerrohre nach conduitType, schätzt Längen aus zugeordneten Kabeln und dokumentiert Annahmen', () => {
    const conduitA: Node = {
      id: 'k1',
      type: 'conduit',
      position: { x: 100, y: 0 },
      data: { label: 'Hauptkanal', conduitType: 'EN 20', assignedEdges: ['e1', 'e2'] },
    };
    const conduitB: Node = {
      id: 'k2',
      type: 'conduit',
      position: { x: 150, y: 0 },
      data: { label: 'Seitenkanal', conduitType: 'EN 20', assignedEdges: ['e1'] },
    };
    const conduitEmpty: Node = {
      id: 'k3',
      type: 'conduit',
      position: { x: 200, y: 0 },
      data: { label: 'Reserve', conduitType: 'EN 32', assignedEdges: [] },
    };
    const e1 = cable('e1', { length: 2.5, crossSection: 6 });
    const e2 = cable('e2', { length: 4.0, crossSection: 2.5 });

    const bom = buildBom(
      {
        nodes: [battery, consumer, conduitA, conduitB, conduitEmpty],
        edges: [e1, e2],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.counts['conduit:EN 20']).toBeUndefined();
    expect(bom.counts['conduit:EN 32']).toBeUndefined();
    expect(bom.counts.conduit).toBeUndefined();
    expect(Object.keys(bom.counts).filter((key) => key === 'conduit' || key.startsWith('conduit:'))).toEqual(
      []
    );
    expect(
      (bom.componentItems ?? []).filter((item) => item.type === 'conduit' || item.type.startsWith('conduit:'))
    ).toEqual([]);
    expect(bom.conduits).toEqual([
      {
        key: 'conduit:EN 20',
        conduitType: 'EN 20',
        label: 'Leerrohr (EN 20)',
        count: 2,
        estimatedLengthM: 6.5, // 4.0 m + 2.5 m
        lengthSource: 'assigned-cables',
      },
      {
        key: 'conduit:EN 32',
        conduitType: 'EN 32',
        label: 'Leerrohr (EN 32)',
        count: 1,
        estimatedLengthM: null,
        lengthSource: 'missing',
      },
    ]);
    expect(bom.lengthAssumptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'Hauptkanal (EN 20) (aus Kabelstrecken geschätzt)',
          meters: 4.0,
          source: 'assumed',
        }),
        expect.objectContaining({
          label: 'Reserve (EN 32) (keine Kabellängen vorhanden)',
          meters: 0,
          source: 'fallback',
        }),
      ])
    );

    const csv = bomToCsv(bom, { planFingerprint: 'fp-conduit', documentStatus: 'Entwurf' });
    const csvRows = csv
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(csv).toContain('Leerrohr;Leerrohr (EN 20);2;m;;6,5;aus Kabelstrecken geschätzt');
    expect(csv).toContain('Leerrohr;Leerrohr (EN 32);1;Stk;;;keine Kabellängen vorhanden');
    expect(csvRows.filter((row) => row.startsWith('Bauteil;Leerrohr'))).toEqual([]);
    expect(csvRows.filter((row) => row.startsWith('Leerrohr;'))).toHaveLength(2);

    const md = bomToForumMarkdown(bom);
    expect(md).toContain('Leerrohr (EN 20): ca. 6,5 m (aus Kabelstrecken geschätzt)');
    expect(md).toContain('Leerrohr (EN 32): 1× (Länge offen)');
    const bauteileSection = md.split('**Bauteile:**')[1]?.split('**Kabel & Leitungen:**')[0] ?? '';
    expect(bauteileSection).not.toContain('Leerrohr');

    const json = JSON.parse(bomToJson(bom)) as {
      components: Array<{ type: string; count: number }>;
      componentItems?: Array<{ type: string; label: string; count: number }>;
      conduits?: Array<{ conduitType: string | null; estimatedLengthM: number | null }>;
    };
    expect(
      json.components.filter((entry) => entry.type === 'conduit' || entry.type.startsWith('conduit:'))
    ).toEqual([]);
    expect(
      (json.componentItems ?? []).filter(
        (entry) => entry.type === 'conduit' || entry.type.startsWith('conduit:')
      )
    ).toEqual([]);
    expect(json.conduits).toEqual([
      expect.objectContaining({ conduitType: 'EN 20', estimatedLengthM: 6.5 }),
      expect.objectContaining({ conduitType: 'EN 32', estimatedLengthM: null }),
    ]);

    // Leerrohr ohne Typ/Label, Fallback-Kabellänge sowie Zusammenführung von fehlender + geschätzter Länge
    const untypedFirst: Node = {
      id: 'k-untyped-1',
      type: 'conduit',
      position: { x: 250, y: 0 },
      data: { label: '   ', assignedEdges: ['e-fallback'] },
    };
    const untypedSecond: Node = {
      id: 'k-untyped-2',
      type: 'conduit',
      position: { x: 280, y: 0 },
      data: { label: 'Nachgerüstet', assignedEdges: ['e1'] },
    };
    const untypedThird: Node = {
      id: 'k-untyped-3',
      type: 'conduit',
      position: { x: 310, y: 0 },
      data: { label: 'Leer', assignedEdges: [] },
    };
    const eFallback = cable('e-fallback', { crossSection: 2.5 });
    const bomUntyped = buildBom(
      {
        nodes: [battery, consumer, untypedFirst, untypedSecond, untypedThird],
        edges: [e1, eFallback],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    expect(bomUntyped.counts.conduit).toBeUndefined();
    expect(
      (bomUntyped.componentItems ?? []).filter(
        (item) => item.type === 'conduit' || item.type.startsWith('conduit:')
      )
    ).toEqual([]);
    expect(bomUntyped.conduits).toEqual([
      expect.objectContaining({
        key: 'conduit',
        conduitType: null,
        count: 3,
        estimatedLengthM: 2.5,
        lengthSource: 'assigned-cables',
      }),
    ]);
  });

  it('meldet bankgenaue Kapazität in computeForumMetrics und bomToForumMarkdown für 2S, 4S, 2S2P und 4S AGM', () => {
    const mkBat = (id: string, data: Record<string, unknown>): Node => ({
      id,
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        ...data,
      },
    });

    // 4S 48 V 100 Ah LiFePO4 + Starterbatterie (ausgeschlossen) → 48 V DC, 100 Ah (nicht 400 Ah)
    const nodes4s: Node[] = [
      mkBat('b1', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBat('b2', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBat('b3', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBat('b4', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBat('starter', { role: 'starter', capacity: 95, chemistry: 'AGM', nominalVoltage: 12 }),
    ];
    const metrics4s = computeForumMetrics(nodes4s);
    expect(metrics4s.systemVoltage).toBe(48);
    expect(metrics4s.batteryCapacityAh).toBe(100);
    const bom4s = buildBom({ nodes: nodes4s, edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const md4s = bomToForumMarkdown(bom4s, { metrics: metrics4s });
    expect(md4s).toContain('Systemspannung: **48 V DC**');
    expect(md4s).toContain('Aufbaubatterie: **100 Ah**');

    // 2S2P 24 V 100 Ah LiFePO4 → 24 V DC, 200 Ah
    const sp = {
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const metrics2s2p = computeForumMetrics([
      mkBat('b1', sp),
      mkBat('b2', sp),
      mkBat('b3', sp),
      mkBat('b4', sp),
    ]);
    expect(metrics2s2p.systemVoltage).toBe(24);
    expect(metrics2s2p.batteryCapacityAh).toBe(200);

    // 2S 24 V 100 Ah → 24 V DC, 100 Ah
    const metrics2s = computeForumMetrics([
      mkBat('b1', { bankId: 'bank-2s', bankTopology: 'series' }),
      mkBat('b2', { bankId: 'bank-2s', bankTopology: 'series' }),
    ]);
    expect(metrics2s.systemVoltage).toBe(24);
    expect(metrics2s.batteryCapacityAh).toBe(100);

    // 4S 48 V 100 Ah AGM → 48 V DC, 100 Ah
    const agm4s = { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-4s-agm', bankTopology: 'series' };
    const metrics4sAgm = computeForumMetrics([
      mkBat('b1', agm4s),
      mkBat('b2', agm4s),
      mkBat('b3', agm4s),
      mkBat('b4', agm4s),
    ]);
    expect(metrics4sAgm.systemVoltage).toBe(48);
    expect(metrics4sAgm.batteryCapacityAh).toBe(100);
    expect(metrics4sAgm.batteryEnergyWh).toBe(4800);

    // Undeklarierte Mehr-Batterie-Anlage → konservativ 100 Ah + hasAmbiguousTopology
    const undeclaredNodes: Node[] = [mkBat('u1', { capacity: 100 }), mkBat('u2', { capacity: 100 })];
    const metricsUndeclared = computeForumMetrics(undeclaredNodes);
    expect(metricsUndeclared.batteryCapacityAh).toBe(100);
    expect(metricsUndeclared.batteryEnergyWh).toBe(1280);
    expect(metricsUndeclared.hasAmbiguousTopology).toBe(true);
    expect(metricsUndeclared.hasMixedVoltages).toBeUndefined();
    const bomUndeclared = buildBom(
      { nodes: undeclaredNodes, edges: [], waterNodes: [], waterEdges: [] },
      noRoute
    );
    const mdUndeclared = bomToForumMarkdown(bomUndeclared, { metrics: metricsUndeclared });
    expect(mdUndeclared).toContain('Aufbaubatterie: **100 Ah** (Verschaltung offen, konservativ)');

    // Gemischte Bankspannungen (12,8 V + 25,6 V je 100 Ah) → 3840 Wh, keine rohe 200-Ah-Angabe
    const mixedNodes: Node[] = [
      mkBat('m12', { bankId: 'bank-12v', bankTopology: 'single', nominalVoltage: 12.8 }),
      mkBat('m24', { bankId: 'bank-24v', bankTopology: 'single', nominalVoltage: 25.6 }),
    ];
    const metricsMixed = computeForumMetrics(mixedNodes);
    expect(metricsMixed.batteryEnergyWh).toBe(3840);
    expect(metricsMixed.batteryCapacityAh).toBeUndefined();
    expect(metricsMixed.hasMixedVoltages).toBe(true);
    const bomMixed = buildBom({ nodes: mixedNodes, edges: [], waterNodes: [], waterEdges: [] }, noRoute);
    const mdMixed = bomToForumMarkdown(bomMixed, { metrics: metricsMixed });
    expect(mdMixed).toContain('Aufbaubatterie: **3840 Wh** (gemischte Spannungen)');
  });

  it('wählt bei 48-V-Plänen (> 32 V) spannungsfeste Standard-Sicherungen (mrbf / ul248-classT) statt 32-V-ato/midi', () => {
    const nodes48: Node[] = [
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Renogy 48V 100Ah', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      },
      {
        id: 'fuse-inline',
        type: 'fuse',
        position: { x: 150, y: 0 },
        data: { label: 'Zweigsicherung', rating: 30 },
      },
      {
        id: 'load-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Last 1', watts: 500 },
      },
      {
        id: 'load-2',
        type: 'consumer',
        position: { x: 300, y: 120 },
        data: { label: 'Last 2', watts: 2000 },
      },
    ];
    const edges48: Edge<CableEdgeData>[] = [
      {
        id: 'e-30',
        source: 'bat-48',
        target: 'load-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 6, fuseSize: 30 },
      },
      {
        id: 'e-60',
        source: 'bat-48',
        target: 'load-2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 16, fuseSize: 60 },
      },
      {
        id: 'e-150',
        source: 'bat-48',
        target: 'load-2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 35, fuseSize: 150 },
      },
    ];

    const bom48 = buildBom({ nodes: nodes48, edges: edges48, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom48.fuses?.some((f) => f.fuseType === 'ato' || f.fuseType === 'midi')).toBe(false);
    expect(bom48.fuses?.find((f) => f.ratingA === 30)?.fuseType).toBe('mrbf');
    expect(bom48.fuses?.find((f) => f.ratingA === 60)?.fuseType).toBe('mrbf');
    expect(bom48.fuses?.find((f) => f.ratingA === 150)?.fuseType).toBe('ul248-classT');

    // Direkter Helfer-Check: ≤ 32 V unverändert, 33–58 V → mrbf (30–124 A),
    // > 58 V → ul248-classT erst ab 100 A bis 400 A / 160 V, sonst neutral dc-unspecified
    expect(resolveDefaultDcFuseType(undefined, 30, 12.8)).toBe('ato');
    expect(resolveDefaultDcFuseType(undefined, 60, 25.6)).toBe('midi');
    expect(resolveDefaultDcFuseType(undefined, 10, 51.2)).toBe('dc-unspecified');
    expect(resolveDefaultDcFuseType(undefined, 20, 51.2)).toBe('dc-unspecified');
    expect(resolveDefaultDcFuseType(undefined, 30, 51.2)).toBe('mrbf');
    expect(resolveDefaultDcFuseType(undefined, 60, 51.2)).toBe('mrbf');
    expect(resolveDefaultDcFuseType(undefined, 124, 51.2)).toBe('mrbf');
    expect(resolveDefaultDcFuseType(undefined, 125, 51.2)).toBe('ul248-classT');
    expect(resolveDefaultDcFuseType(undefined, 400, 51.2)).toBe('ul248-classT');
    expect(resolveDefaultDcFuseType(undefined, 500, 51.2)).toBe('dc-unspecified');
    expect(resolveDefaultDcFuseType(undefined, 30, 72)).toBe('dc-unspecified');
    expect(resolveDefaultDcFuseType(undefined, 100, 72)).toBe('ul248-classT');
    expect(resolveDefaultDcFuseType(undefined, 125, 200)).toBe('dc-unspecified');
    expect(resolveDefaultDcFuseType('mega', 60, 51.2)).toBe('mega');
    // Solar-Fallback (1–30 A) wählt gPV, explizite Bauform bleibt erhalten
    expect(resolveDefaultDcFuseType(undefined, 20, 12.8, true)).toBe('gpv');
    expect(resolveDefaultDcFuseType('gpv', 25, 12.8, true)).toBe('gpv');
    expect(resolveDefaultDcFuseType(undefined, 40, 12.8, true)).toBe('ato');
  });

  it('emits only FUSE_SPECS-valid catalog DC fuse types and neutral datasheet labels for TEMPLATE_AUTARK_48V', () => {
    const noRoute = () => undefined;
    const bom = buildBom(
      {
        nodes: TEMPLATE_AUTARK_48V.nodes,
        edges: TEMPLATE_AUTARK_48V.edges,
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    const fuses = bom.fuses ?? [];
    expect(fuses.length).toBeGreaterThan(0);

    const systemVoltageV = getSystemVoltage(TEMPLATE_AUTARK_48V.nodes);
    const toCatalogFuseType = (fuseType: string): string => {
      if (fuseType === 'ul248-classT') return 'classT';
      if (fuseType === 'iec60269-gpv') return 'gpv';
      return fuseType;
    };

    for (const entry of fuses) {
      const catalogFuseType = toCatalogFuseType(entry.fuseType);
      if (isFuseType(catalogFuseType)) {
        expect(
          isFuseTypeRatedForCurrent(catalogFuseType, entry.ratingA),
          `${entry.key} violates FUSE_SPECS current bounds`
        ).toBe(true);
        expect(
          isFuseTypeRatedForVoltage(catalogFuseType, systemVoltageV),
          `${entry.key} violates FUSE_SPECS voltage limit at ${systemVoltageV} V`
        ).toBe(true);
      }
    }

    expect(fuses.find((entry) => entry.key === 'dc-unspecified:20')).toEqual({
      key: 'dc-unspecified:20',
      label: 'DC-Sicherung (Bauform nach Datenblatt) 20 A',
      ratingA: 20,
      fuseType: 'dc-unspecified',
      count: 1,
    });
    expect(fuses.find((entry) => entry.key === 'dc-unspecified:10')).toEqual({
      key: 'dc-unspecified:10',
      label: 'DC-Sicherung (Bauform nach Datenblatt) 10 A',
      ratingA: 10,
      fuseType: 'dc-unspecified',
      count: 3,
    });
    expect(fuses.some((entry) => entry.fuseType === 'mrbf' && entry.ratingA < 30)).toBe(false);

    // Sortierreihenfolge: Standard-DC-Sicherungen → neutral `dc-unspecified` → AC-Schutzorgane
    const lastCatalogDcIdx = fuses.reduce(
      (lastIdx, entry, idx) => (isFuseType(toCatalogFuseType(entry.fuseType)) ? idx : lastIdx),
      -1
    );
    const firstUnspecifiedIdx = fuses.findIndex((entry) => entry.fuseType === 'dc-unspecified');
    const lastUnspecifiedIdx = fuses.reduce(
      (lastIdx, entry, idx) => (entry.fuseType === 'dc-unspecified' ? idx : lastIdx),
      -1
    );
    const firstAcIdx = fuses.findIndex((entry) => entry.fuseType === 'rcbo' || entry.fuseType === 'mcb');
    expect(firstUnspecifiedIdx).toBeGreaterThan(lastCatalogDcIdx);
    if (firstAcIdx !== -1) {
      expect(lastUnspecifiedIdx).toBeLessThan(firstAcIdx);
    }
  });

  it('counts only occupied fusedBusbar slot fuses with zero unwired defaults, zero double-counting, and recognizes slot-N-minus as a minus return', () => {
    const lynx: Node = {
      id: 'lynx',
      type: 'fusedBusbar',
      position: { x: 200, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 250,
        slot1FuseType: 'mega',
        slot1Label: 'Wechselrichter',
        slot2Rating: 60,
        slot2FuseType: 'mega',
        slot2Label: 'Ladebooster',
        slot3Rating: 50,
        slot3FuseType: 'mega',
        slot3Label: 'MPPT Solar',
        slot4Rating: 40,
        slot4FuseType: 'mega',
        slot4Label: '12V Verbraucher',
      },
    };
    const inv: Node = {
      id: 'inv',
      type: 'inverter',
      position: { x: 400, y: 0 },
      data: { label: 'Wechselrichter', watts: 1000 },
    };
    const dcdc: Node = {
      id: 'dcdc',
      type: 'dcdcCharger',
      position: { x: 400, y: 120 },
      data: { label: 'Ladebooster', amps: 30 },
    };

    // Only slots 1 and 2 are wired (each with plus + minus and edge.data.fuseSize set)
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-inv-plus',
        source: 'lynx',
        target: 'inv',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 35, fuseSize: 250, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-inv-minus',
        source: 'lynx',
        target: 'inv',
        sourceHandle: 'slot-1-minus',
        targetHandle: 'minus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 35, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-dcdc-plus',
        source: 'lynx',
        target: 'dcdc',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 16, fuseSize: 60, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-dcdc-minus',
        source: 'lynx',
        target: 'dcdc',
        sourceHandle: 'slot-2-minus',
        targetHandle: 'minus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];

    const bom = buildBom(
      { nodes: [battery, lynx, inv, dcdc], edges, waterNodes: [], waterEdges: [] },
      noRoute
    );

    // Exactly the two wired slot fuses (250 A MEGA and 60 A MEGA), no unwired 50 A / 40 A, no duplicates
    expect(bom.fuses).toEqual([
      expect.objectContaining({ fuseType: 'mega', ratingA: 250, count: 1 }),
      expect.objectContaining({ fuseType: 'mega', ratingA: 60, count: 1 }),
    ]);

    // Both branches have explicit slot-N-minus returns -> zero synthetic dcReturnLengths added
    expect(bom.dcReturnLengths).toBeUndefined();
  });

  it('does not synthesize a self-loop return cable or phantom stud lugs for a plus-only trunk into fusedBusbar, while keeping synthetic returns for outgoing single-pole loads', () => {
    const lynx: Node = {
      id: 'lynx',
      type: 'fusedBusbar',
      position: { x: 200, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 15,
        slot1FuseType: 'mega',
        slot1Label: 'Kühlbox',
      },
    };
    const fridge: Node = {
      id: 'fridge',
      type: 'consumer',
      position: { x: 420, y: 0 },
      data: { label: 'Kühlbox', watts: 60 },
    };

    // 1. Plus-only trunk into fusedBusbar alone: zero dcReturnLengths, only 2 stud lugs for the trunk itself
    const trunkOnlyEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-lynx-plus',
        source: 'b1',
        target: 'lynx',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1.5, crossSection: 35, edgeDomain: 'DC_12V' },
      },
    ];
    const trunkOnlyBom = buildBom(
      { nodes: [battery, lynx], edges: trunkOnlyEdges, waterNodes: [], waterEdges: [] },
      noRoute
    );
    expect(trunkOnlyBom.dcReturnLengths).toBeUndefined();
    expect(trunkOnlyBom.cableLugs?.find((l) => l.key === 'stud:35:M10')?.count).toBe(2);
    expect(trunkOnlyBom.cableLugs).toHaveLength(1);

    // 2. Adding an outgoing single-pole load branch from fusedBusbar synthesizes a return only for the load
    const withLoadEdges: Edge<CableEdgeData>[] = [
      ...trunkOnlyEdges,
      {
        id: 'e-lynx-fridge-plus',
        source: 'lynx',
        target: 'fridge',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
      },
    ];
    const withLoadBom = buildBom(
      { nodes: [battery, lynx, fridge], edges: withLoadEdges, waterNodes: [], waterEdges: [] },
      noRoute
    );
    expect(withLoadBom.dcReturnLengths).toEqual({ '2.5': 3 });
    expect(withLoadBom.cableLugs?.find((l) => l.key === 'stud:35:M10')?.count).toBe(2);
    expect(withLoadBom.cableLugs?.find((l) => l.key === 'stud:2.5:M6')?.count).toBe(2);
    expect(withLoadBom.cableLugs?.find((l) => l.key === 'ferrule:2.5')?.count).toBe(2);
  });

  it('skips synthetic return cables on chained single-pole fusedBusbar trunks while keeping synthetic returns on downstream loads', () => {
    const lynx1: Node = {
      id: 'lynx-1',
      type: 'fusedBusbar',
      position: { x: 200, y: 0 },
      data: { label: 'Lynx 1', rating: 1000, slot1Rating: 100, slot1FuseType: 'mega' },
    };
    const lynx2: Node = {
      id: 'lynx-2',
      type: 'fusedBusbar',
      position: { x: 400, y: 0 },
      data: { label: 'Lynx 2', rating: 1000, slot1Rating: 15, slot1FuseType: 'mega' },
    };
    const lamp: Node = {
      id: 'lamp',
      type: 'consumer',
      position: { x: 600, y: 0 },
      data: { label: 'LED-Licht', watts: 24 },
    };

    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-lynx1',
        source: 'b1',
        target: 'lynx-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1, crossSection: 35, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-lynx1-lynx2',
        source: 'lynx-1',
        target: 'lynx-2',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 25, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-lynx2-lamp',
        source: 'lynx-2',
        target: 'lamp',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
      },
    ];

    const bom = buildBom(
      { nodes: [battery, lynx1, lynx2, lamp], edges, waterNodes: [], waterEdges: [] },
      noRoute
    );

    expect(bom.dcReturnLengths).toEqual({ '2.5': 3 });
    expect(bom.cableLugs?.find((l) => l.key === 'stud:35:M10')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'stud:25:M8')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'stud:2.5:M6')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:2.5')?.count).toBe(2);
  });

  it('guards against self-loop return synthesis when returnSourceNode equals targetNode', () => {
    const solar: Node = {
      id: 'pv1',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { label: 'Solarpanel', watts: 200 },
    };
    const selfLoopEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-pv-self',
        source: 'pv1',
        target: 'pv1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 4, crossSection: 6, edgeDomain: 'Solar' },
      },
    ];

    const bom = buildBom({ nodes: [solar], edges: selfLoopEdges, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom.dcReturnLengths).toBeUndefined();
    expect(bom.cableLugs?.find((l) => l.key === 'mc4:6')?.count).toBe(2);
  });

  it('counts 4 occupied fusedBusbar slot fuses plus 1 pass-through overflow inline fuse exactly once', () => {
    const lynx: Node = {
      id: 'lynx',
      type: 'fusedBusbar',
      position: { x: 200, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 250,
        slot1FuseType: 'mega',
        slot2Rating: 60,
        slot2FuseType: 'mega',
        slot3Rating: 50,
        slot3FuseType: 'mega',
        slot4Rating: 40,
        slot4FuseType: 'mega',
      },
    };
    const branches: Node[] = [
      { id: 'b1', type: 'inverter', position: { x: 400, y: 0 }, data: { label: 'WR', watts: 1000 } },
      { id: 'b2', type: 'dcdcCharger', position: { x: 400, y: 60 }, data: { label: 'Booster', amps: 30 } },
      { id: 'b3', type: 'mpptController', position: { x: 400, y: 120 }, data: { label: 'MPPT', amps: 30 } },
      { id: 'b4', type: 'charger', position: { x: 400, y: 180 }, data: { label: 'Lader', amps: 20 } },
      {
        id: 'b5',
        type: 'fuse',
        position: { x: 400, y: 240 },
        data: { label: '12V Sicherungskasten', rating: 30 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 's1p',
        source: 'lynx',
        target: 'b1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 35, fuseSize: 250, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      {
        id: 's2p',
        source: 'lynx',
        target: 'b2',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, fuseSize: 60, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      {
        id: 's3p',
        source: 'lynx',
        target: 'b3',
        sourceHandle: 'slot-3-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, fuseSize: 50, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      {
        id: 's4p',
        source: 'lynx',
        target: 'b4',
        sourceHandle: 'slot-4-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, fuseSize: 40, fuseType: 'mega', edgeDomain: 'DC_12V' },
      },
      // 5th branch on pass-through plus with separate inline 30 A MIDI fuse
      {
        id: 'overflow',
        source: 'lynx',
        target: 'b5',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 6, fuseSize: 30, fuseType: 'midi', edgeDomain: 'DC_12V' },
      },
    ];

    const bom = buildBom(
      { nodes: [battery, lynx, ...branches], edges, waterNodes: [], waterEdges: [] },
      noRoute
    );

    const totalFuses = (bom.fuses ?? []).reduce((sum, entry) => sum + entry.count, 0);
    expect(totalFuses).toBe(5);
    expect(bom.fuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fuseType: 'mega', ratingA: 250, count: 1 }),
        expect.objectContaining({ fuseType: 'mega', ratingA: 60, count: 1 }),
        expect.objectContaining({ fuseType: 'mega', ratingA: 50, count: 1 }),
        expect.objectContaining({ fuseType: 'mega', ratingA: 40, count: 1 }),
        expect.objectContaining({ fuseType: 'midi', ratingA: 30, count: 1 }),
      ])
    );
  });

  it('erkennt elektrische Abweichungen (Drift) gegen gespeicherte custom-* Presets in buildBom', () => {
    const { list: customPresets, created: customMppt } = createCustomPreset([], {
      type: 'mpptController',
      label: 'Mein 24V MPPT 40A',
      manufacturer: 'Eigenes Modell',
      model: 'MPPT 150/40',
      supportedVoltages: [12, 24, 48],
      data: { amps: 40, maxPvVoltage: 150, efficiency: 98 },
    });

    const unchangedNode: Node = {
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: {
        label: customMppt.label,
        ...customMppt.data,
      },
    };
    const driftedNode: Node = {
      id: 'mppt-2',
      type: 'mpptController',
      position: { x: 200, y: 0 },
      data: {
        label: customMppt.label,
        ...customMppt.data,
        amps: 55,
      },
    };

    const bom = buildBom(
      {
        nodes: [unchangedNode, driftedNode],
        edges: [],
        waterNodes: [],
        waterEdges: [],
        customPresets,
      },
      noRoute
    );

    const exactItem = bom.componentItems?.find((item) => item.presetId === customMppt.id);
    const customizedItem = bom.componentItems?.find((item) => item.customized === true);
    expect(exactItem).toBeDefined();
    expect(exactItem?.count).toBe(1);
    expect(customizedItem).toBeDefined();
    expect(customizedItem?.count).toBe(1);
  });

  it('trennt elektrische Warnungen (hasWarning) von Längen-Hinweisen (hasHint) in buildCableSchedule', () => {
    const nodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 },
      },
      {
        id: 'bus-1',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus Busbar', polarity: 'plus' },
      },
      {
        id: 'load-ok',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'LED-Licht', watts: 12 },
      },
      {
        id: 'load-drop',
        type: 'consumer',
        position: { x: 400, y: 200 },
        data: { label: 'Heizlüfter', watts: 240 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      // Nur Längenannahme, elektrisch in Ordnung -> hasHint=true, hasWarning=false
      {
        id: 'e-assumed',
        source: 'bat-1',
        target: 'bus-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.0, lengthIsAssumption: true, crossSection: 50 },
      } as Edge<CableEdgeData>,
      // Länge weicht von Route ab, elektrisch in Ordnung -> hasHint=true, hasWarning=false
      {
        id: 'e-diverging',
        source: 'bus-1',
        target: 'load-ok',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.0, crossSection: 2.5 },
      } as Edge<CableEdgeData>,
      // Fehlende Länge (Fallback), elektrisch in Ordnung -> hasHint=true, hasWarning=false
      {
        id: 'e-fallback',
        source: 'bus-1',
        target: 'load-ok',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 4 },
      } as Edge<CableEdgeData>,
      // Elektrischer Spannungsfall / zu kleiner Querschnitt -> hasWarning=true
      {
        id: 'e-undersized',
        source: 'bus-1',
        target: 'load-drop',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 5.0, crossSection: 1.5 },
      } as Edge<CableEdgeData>,
    ];

    const schedule = buildCableSchedule(nodes, edges, {
      routeOf: (edgeId) => (edgeId === 'e-diverging' ? { length: 500 } : undefined),
    });

    const assumed = schedule.find((r) => r.edgeId === 'e-assumed');
    expect(assumed?.hasWarning).toBe(false);
    expect(assumed?.warningReason).toBeUndefined();
    expect(assumed?.hasHint).toBe(true);
    expect(assumed?.hintReason).toBe('Länge ist Planungsannahme');

    const diverging = schedule.find((r) => r.edgeId === 'e-diverging');
    expect(diverging?.hasWarning).toBe(false);
    expect(diverging?.warningReason).toBeUndefined();
    expect(diverging?.hasHint).toBe(true);
    expect(diverging?.hintReason).toBe('Länge weicht von Route ab');

    const fallback = schedule.find((r) => r.edgeId === 'e-fallback');
    expect(fallback?.hasWarning).toBe(false);
    expect(fallback?.warningReason).toBeUndefined();
    expect(fallback?.hasHint).toBe(true);
    expect(fallback?.hintReason).toBe('Länge fehlt (Platzhalter)');

    const undersized = schedule.find((r) => r.edgeId === 'e-undersized');
    expect(undersized?.hasWarning).toBe(true);
    expect(undersized?.warningReason).toMatch(/Spannungsfall|Querschnitt zu klein/);
    expect(undersized?.hasHint).toBe(false);
  });

  it('löst alle EBL-Leitungsenden in buildCableSchedule und buildBom ohne unknown-Warnungen oder unknown-Kabelschuh-Buckets auf', () => {
    const plan = buildEblRetrofitPlan(DEFAULT_EBL_RETROFIT_CONFIG);
    const nodes = plan.nodes as Node[];
    const edges = plan.edges as Edge<CableEdgeData>[];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const eblRows = schedule.filter((row) => row.fromNodeId === 'ebl-block' || row.toNodeId === 'ebl-block');

    expect(eblRows.length).toBeGreaterThanOrEqual(4);
    for (const row of eblRows) {
      expect(row.fromTerminal?.kind, `fromTerminal von ${row.edgeId}`).not.toBe('unknown');
      expect(row.toTerminal?.kind, `toTerminal von ${row.edgeId}`).not.toBe('unknown');
      expect(row.warningReason ?? '', `Warnungen von ${row.edgeId}`).not.toContain(
        'Anschlussart am Gerät prüfen'
      );
    }

    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom.cableLugs?.some((lug) => lug.kind === 'unknown')).toBe(false);
  });

  it('outputs fusedBusbar slot fuse labels and F1+ through F4- terminal labels in buildCableSchedule', () => {
    const nodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 250, y: 0 },
        data: {
          label: 'Sicherungsverteiler',
          rating: 1000,
          slot1Rating: 200,
          slot1FuseType: 'ul248-classT',
          slot2Rating: 100,
          slot2FuseType: 'mrbf',
          slot4Rating: 40,
          slot4FuseType: 'mega',
        },
      },
      { id: 'inv-1', type: 'inverter', position: { x: 500, y: 0 }, data: { label: 'WR', watts: 3000 } },
      {
        id: 'dcdc-1',
        type: 'dcdcCharger',
        position: { x: 500, y: 120 },
        data: { label: 'Booster', amps: 30 },
      },
      { id: 'cons-4', type: 'consumer', position: { x: 500, y: 240 }, data: { label: 'Last', watts: 100 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-f1-plus',
        source: 'dist-1',
        target: 'inv-1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 35, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-f1-minus',
        source: 'dist-1',
        target: 'inv-1',
        sourceHandle: 'slot-1-minus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 35, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-f2-plus',
        source: 'dist-1',
        target: 'dcdc-1',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        data: { length: 1.5, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-f4-minus',
        source: 'dist-1',
        target: 'cons-4',
        sourceHandle: 'slot-4-minus',
        targetHandle: 'minus',
        data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const f1Plus = schedule.find((r) => r.edgeId === 'e-f1-plus');
    expect(f1Plus?.fromPolarity).toBe('F1+');
    expect(f1Plus?.fuseSizeA).toBe(200);
    expect(f1Plus?.fuseLabel).toBe('200 A Class T');

    const f1Minus = schedule.find((r) => r.edgeId === 'e-f1-minus');
    expect(f1Minus?.fromPolarity).toBe('F1-');
    expect(f1Minus?.fuseLabel).toBe('—');

    const f2Plus = schedule.find((r) => r.edgeId === 'e-f2-plus');
    expect(f2Plus?.fromPolarity).toBe('F2+');
    expect(f2Plus?.fuseSizeA).toBe(100);
    expect(f2Plus?.fuseLabel).toBe('100 A MRBF');

    const f4Minus = schedule.find((r) => r.edgeId === 'e-f4-minus');
    expect(f4Minus?.fromPolarity).toBe('F4-');
    expect(f4Minus?.fuseLabel).toBe('—');
  });

  it('resolves target-side and source-side fusedBusbar slot fuses in buildCableSchedule and overrides stale edge mirrors', () => {
    const nodes: Node[] = [
      {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 250, y: 0 },
        data: {
          label: 'Victron Lynx Distributor',
          rating: 1000,
          slot1Rating: 20,
          slot1FuseType: 'mega',
          slot2Rating: 50,
          slot2FuseType: 'mega',
        },
      },
      { id: 'cons-1', type: 'consumer', position: { x: 500, y: 0 }, data: { label: 'Kühlbox', watts: 60 } },
      { id: 'mppt-1', type: 'mpptController', position: { x: 0, y: 120 }, data: { label: 'MPPT', amps: 30 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-slot1-no-mirror',
        source: 'dist-1',
        target: 'cons-1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-slot2-target-stale',
        source: 'mppt-1',
        target: 'dist-1',
        sourceHandle: 'plus',
        targetHandle: 'slot-2-plus',
        data: { length: 1, crossSection: 25, edgeDomain: 'DC_12V', fuseSize: 15, fuseType: 'ato' },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const row1 = schedule.find((r) => r.edgeId === 'e-slot1-no-mirror');
    expect(row1?.fuseSizeA).toBe(20);
    expect(row1?.fuseLabel).toBe('20 A MEGA');

    const row2 = schedule.find((r) => r.edgeId === 'e-slot2-target-stale');
    expect(row2?.fuseSizeA).toBe(50);
    expect(row2?.fuseLabel).toBe('50 A MEGA');
  });

  it('begrenzt den kumulierten DC-Spannungsfall auf DC-Kanten und überträgt ihn nicht auf AC_230V-Kanten hinter einem Wechselrichter', () => {
    const nodes: Node[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie 12V', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'inv-2000',
        type: 'inverter',
        position: { x: 250, y: 0 },
        data: { label: 'Wechselrichter 2000W', continuousPower: 2000, watts: 2000 },
      },
      {
        id: 'ac-load',
        type: 'consumer230v',
        position: { x: 500, y: 0 },
        data: { label: 'Induktionskochfeld', watts: 2000 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      // Hoher DC-Spannungsfall auf der Zuleitung zum 2000-W-Wechselrichter
      {
        id: 'e-dc-in',
        source: 'bat-12',
        target: 'inv-2000',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 5, crossSection: 6, fuseSize: 250, fuseType: 'mega' },
      } as Edge<CableEdgeData>,
      // Normkonforme 2-m-, 2,5-mm²-AC-Abgangsleitung (≈ 0,24 V / 0,10 % Eigenabfall)
      {
        id: 'e-ac-out',
        source: 'inv-2000',
        target: 'ac-load',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: {
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        },
      } as Edge<CableEdgeData>,
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);

    const dcRow = schedule.find((r) => r.edgeId === 'e-dc-in');
    const acRow = schedule.find((r) => r.edgeId === 'e-ac-out');
    const bomDcRow = bom.cableSchedule?.find((r) => r.edgeId === 'e-dc-in');
    const bomAcRow = bom.cableSchedule?.find((r) => r.edgeId === 'e-ac-out');

    expect(dcRow?.hasDropError).toBe(true);
    expect(bomDcRow?.hasDropError).toBe(true);

    expect(acRow?.hasDropError).toBe(false);
    expect(acRow?.voltageDropPercent).toBeCloseTo(0.13, 2);
    expect(bomAcRow?.hasDropError).toBe(false);
    expect(bomAcRow?.voltageDropPercent).toBeCloseTo(0.13, 2);

    // Auch bei injiziertem pathDropVoltsOf darf kein DC-Drop auf AC_230V landen
    const withCustomDrop = buildCableSchedule(nodes, edges, {
      routeOf: noRoute,
      pathDropVoltsOf: () => 10,
    });
    const acRowCustom = withCustomDrop.find((r) => r.edgeId === 'e-ac-out');
    expect(acRowCustom?.hasDropError).toBe(false);
    expect(acRowCustom?.voltageDropPercent).toBeCloseTo(0.13, 2);
  });

  it('akkumuliert DC-Spannungsfall weiterhin über mehrstufige DC_12V-Ketten und übergibt 0 V an Solar-Kanten', () => {
    const nodes: Node[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'bus-12',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus Busbar', polarity: 'plus' },
      },
      {
        id: 'dc-load',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'Kühlbox', watts: 128 }, // 10 A bei 12,8 V
      },
      {
        id: 'pv-1',
        type: 'solar',
        position: { x: 0, y: 200 },
        data: { label: 'Solarmodul 400W', watts: 400, vmp: 36 },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 200, y: 200 },
        data: { label: 'MPPT 100/30', amps: 30 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      // DC Hop 1: 10 A, 4 m, 2,5 mm² → ΔU = 0,552 V (> 3 %)
      {
        id: 'e-dc-hop1',
        source: 'bat-12',
        target: 'bus-12',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 4, crossSection: 2.5, fuseSize: 20, fuseType: 'ato' },
      } as Edge<CableEdgeData>,
      // DC Hop 2: 10 A, 1 m, 6 mm² → eigener Drop 0,057 V (0,45 %), kumuliert > 4,7 % (> 3 %)
      {
        id: 'e-dc-hop2',
        source: 'bus-12',
        target: 'dc-load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6, fuseSize: 20, fuseType: 'ato' },
      } as Edge<CableEdgeData>,
      // Solar-Leitung: eigene Domäne, darf auch bei pathDropVoltsOf keinen DC-Drop erhalten
      {
        id: 'e-solar',
        source: 'pv-1',
        target: 'mppt-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'Solar', length: 2, crossSection: 6 },
      } as Edge<CableEdgeData>,
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const hop2 = schedule.find((r) => r.edgeId === 'e-dc-hop2');
    const solarRow = schedule.find((r) => r.edgeId === 'e-solar');

    expect(hop2?.hasDropError).toBe(true);
    expect(hop2?.voltageDropPercent).toBeGreaterThan(3);

    expect(solarRow?.hasDropError).toBe(false);

    // Mit pathDropVoltsOf: Solar erhält 0 V (keine Veränderung), DC Hop 2 übernimmt den injizierten Wert
    const calledForNodes: string[] = [];
    const customSchedule = buildCableSchedule(nodes, edges, {
      routeOf: noRoute,
      pathDropVoltsOf: (nodeId) => {
        calledForNodes.push(nodeId);
        return 5;
      },
    });
    const solarCustom = customSchedule.find((r) => r.edgeId === 'e-solar');
    const hop2Custom = customSchedule.find((r) => r.edgeId === 'e-dc-hop2');
    expect(calledForNodes).not.toContain('pv-1');
    expect(solarCustom?.voltageDropPercent).toBe(solarRow?.voltageDropPercent);
    expect(solarCustom?.hasDropError).toBe(false);
    expect(hop2Custom?.voltageDropPercent).toBeGreaterThan(35);
    expect(hop2Custom?.hasDropError).toBe(true);
  });

  it('Zweileiter-PV-Kreis (400 Wp / 21,5 A, 10 m 1,5 mm²): buildBom().cableSchedule meldet 21,5 A und Spannungsfall auf PV+ und PV-', () => {
    const nodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 200, y: 0 },
        data: { label: 'MPPT', amps: 40, maxPvVoltage: 100 },
      },
      {
        id: 'pv-1',
        type: 'solar',
        position: { x: 400, y: 0 },
        data: { label: '400Wp Solar', watts: 400, amps: 21.5, vmp: 18.6, voc: 22.8, isc: 23.1 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-pv-plus',
        source: 'pv-1',
        target: 'mppt-1',
        sourceHandle: 'pv_plus',
        targetHandle: 'pv_plus',
        type: 'cableEdge',
        data: { edgeDomain: 'Solar', length: 10, crossSection: 1.5, fuseSize: 25 },
      } as Edge<CableEdgeData>,
      {
        id: 'e-pv-minus',
        source: 'pv-1',
        target: 'mppt-1',
        sourceHandle: 'pv_minus',
        targetHandle: 'pv_minus',
        type: 'cableEdge',
        data: { edgeDomain: 'Solar', length: 10, crossSection: 1.5 },
      } as Edge<CableEdgeData>,
    ];

    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    const plusRow = bom.cableSchedule?.find((r) => r.edgeId === 'e-pv-plus');
    const minusRow = bom.cableSchedule?.find((r) => r.edgeId === 'e-pv-minus');

    expect(plusRow?.currentA).toBe(21.5);
    expect(minusRow?.currentA).toBe(21.5);
    expect(plusRow?.voltageDropPercent).toBeGreaterThan(0);
    expect(minusRow?.voltageDropPercent).toBeGreaterThan(0);
    expect(plusRow?.voltageDropPercent).toBeCloseTo(minusRow?.voltageDropPercent ?? 0, 4);
  });
});

describe('buildCableSchedule & buildBom — keine erfundenen B16-AC-Schalter', () => {
  const inverter: Node = {
    id: 'inv-ac',
    type: 'inverter',
    position: { x: 0, y: 0 },
    data: { label: 'Wechselrichter', continuousPower: 1500 },
  };
  const socket: Node = {
    id: 'sock-ac',
    type: 'consumer230v',
    position: { x: 300, y: 0 },
    data: { label: 'Steckdose', watts: 600 },
  };
  const acEdge = (id: string, data: Partial<CableEdgeData>): Edge<CableEdgeData> => ({
    id,
    source: 'inv-ac',
    target: 'sock-ac',
    sourceHandle: 'ac_out',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5, ...data } as CableEdgeData,
  });

  it('erfindet bei fehlendem oder ungültigem AC-fuseSize weder 16 A im Kabelplan noch einen 16-A-Eintrag in der Stückliste', () => {
    const edges = [
      acEdge('e-rcbo-missing', { acProtection: { kind: 'rcbo' } }),
      acEdge('e-mcb-zero', { fuseSize: 0, acProtection: { kind: 'mcb' } }),
      acEdge('e-mcb-neg', { fuseSize: -10, acProtection: { kind: 'mcb' } }),
      acEdge('e-rcbo-nan', { fuseSize: Number.NaN, acProtection: { kind: 'rcbo', characteristic: 'B' } }),
      acEdge('e-plain-missing', {}),
    ];

    const schedule = buildCableSchedule([inverter, socket], edges, { routeOf: noRoute });
    const byId = new Map(schedule.map((row) => [row.edgeId, row]));

    expect(byId.get('e-rcbo-missing')).toMatchObject({
      fuseLabel: 'FI/LS (ohne Nennstrom)',
      fuseType: 'rcbo',
    });
    expect(byId.get('e-rcbo-missing')?.fuseSizeA).toBeUndefined();

    expect(byId.get('e-mcb-zero')).toMatchObject({
      fuseLabel: 'LS (ohne Nennstrom)',
      fuseType: 'mcb',
    });
    expect(byId.get('e-mcb-zero')?.fuseSizeA).toBeUndefined();

    expect(byId.get('e-mcb-neg')?.fuseLabel).toBe('LS (ohne Nennstrom)');
    expect(byId.get('e-mcb-neg')?.fuseSizeA).toBeUndefined();

    expect(byId.get('e-rcbo-nan')?.fuseLabel).toBe('FI/LS (ohne Nennstrom)');
    expect(byId.get('e-rcbo-nan')?.fuseSizeA).toBeUndefined();

    expect(byId.get('e-plain-missing')?.fuseLabel).toBe('—');
    expect(byId.get('e-plain-missing')?.fuseSizeA).toBeUndefined();

    const bom = buildBom({ nodes: [inverter, socket], edges, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom.fuses).toBeUndefined();
  });

  it('erfindet bei fehlender Charakteristik kein B-Präfix und erhält explizite Charakteristiken sowie reine Nennströme', () => {
    const edges = [
      acEdge('e-rcbo-no-char', { fuseSize: 10, acProtection: { kind: 'rcbo' } }),
      acEdge('e-mcb-blank-char', { fuseSize: 16, acProtection: { kind: 'mcb', characteristic: '  ' } }),
      acEdge('e-rcbo-c16', {
        fuseSize: 16,
        acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 6 },
      }),
      acEdge('e-rated-no-prot', { fuseSize: 13 }),
    ];

    const schedule = buildCableSchedule([inverter, socket], edges, { routeOf: noRoute });
    const byId = new Map(schedule.map((row) => [row.edgeId, row]));

    expect(byId.get('e-rcbo-no-char')).toMatchObject({
      fuseLabel: '10 A FI/LS',
      fuseSizeA: 10,
      fuseType: 'rcbo',
    });
    expect(byId.get('e-mcb-blank-char')).toMatchObject({
      fuseLabel: '16 A LS',
      fuseSizeA: 16,
      fuseType: 'mcb',
    });
    expect(byId.get('e-rcbo-c16')).toMatchObject({
      fuseLabel: 'C16 FI/LS',
      fuseSizeA: 16,
      fuseType: 'rcbo',
    });
    expect(byId.get('e-rated-no-prot')).toMatchObject({
      fuseLabel: '13 A',
      fuseSizeA: 13,
    });

    const bom = buildBom({ nodes: [inverter, socket], edges, waterNodes: [], waterEdges: [] }, noRoute);
    expect(bom.fuses?.find((f) => f.key === 'rcbo:10')?.count).toBe(1);
    expect(bom.fuses?.find((f) => f.key === 'mcb:16')?.count).toBe(1);
    expect(bom.fuses?.find((f) => f.key === 'rcbo:16')?.count).toBe(1);
    expect(bom.fuses).toHaveLength(3);
  });
});

describe('buildCableSchedule — per-island DC voltage and unverifiable islands', () => {
  const noRoute = () => undefined;

  it('resolves 12 V starter vs 24 V house booster islands and matches verifyPlan VDR-001', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Starterbatterie 12V', nominalVoltage: 12, chemistry: 'AGM', role: 'starter' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 240, y: 0 },
        data: { label: 'Ladebooster 12/24-30', amps: 30, efficiency: 0.9 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 480, y: 0 },
        data: { label: 'Aufbaubank 24V', nominalVoltage: 25.6, chemistry: 'LiFePO4', role: 'house' },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-starter',
        source: 'starter',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 16 },
      },
      {
        id: 'e-starter-ret',
        source: 'dcdc',
        target: 'starter',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 16 },
      },
      {
        id: 'e-house',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const starterRow = schedule.find((r) => r.edgeId === 'e-starter');
    const houseRow = schedule.find((r) => r.edgeId === 'e-house');

    expect(starterRow).toBeDefined();
    expect(houseRow).toBeDefined();

    // Starter island is 12 V, house island is 24 V (25.6 V nominal -> 24 V display)
    expect(starterRow?.displayVoltageV).toBe(12);
    expect(starterRow?.voltageUnverifiable).toBeUndefined();
    expect(starterRow?.voltageDropPercent).toBeGreaterThan(3);
    expect(starterRow?.hasDropError).toBe(true);

    expect(houseRow?.displayVoltageV).toBe(24);
    expect(houseRow?.voltageUnverifiable).toBeUndefined();
    expect(houseRow?.voltageDropPercent).not.toBeNull();
    expect(houseRow?.voltageDropPercent).toBeLessThan(3);
    expect(houseRow?.hasDropError).toBe(false);

    // Parity with verifyPlan VDR-001 on the 12 V starter edge
    const report = verifyPlan({ nodes, edges, options: { profile: 'CAMP_MODEL', context: 'VEHICLE' } });
    const starterFinding = report.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.entity.id === 'e-starter'
    );
    const houseFinding = report.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.entity.id === 'e-house'
    );
    expect(starterFinding).toBeDefined();
    expect(starterFinding?.kind).toBe('VIOLATION');
    expect(starterFinding?.message).toContain('von 12 V');
    expect(houseFinding).toBeUndefined();
  });

  it('resolves 12 V starter vs 48 V house booster islands and matches verifyPlan VDR-001', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Starterbatterie 12V', nominalVoltage: 12, chemistry: 'AGM', role: 'starter' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 240, y: 0 },
        data: { label: 'Ladebooster 12/48-15', amps: 15, efficiency: 0.9 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 480, y: 0 },
        data: { label: 'Aufbaubank 48V', nominalVoltage: 51.2, chemistry: 'LiFePO4', role: 'house' },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-starter-48',
        source: 'starter',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 16 },
      },
      {
        id: 'e-starter-48-ret',
        source: 'dcdc',
        target: 'starter',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 16 },
      },
      {
        id: 'e-house-48',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 10 },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const starterRow = schedule.find((r) => r.edgeId === 'e-starter-48');
    const houseRow = schedule.find((r) => r.edgeId === 'e-house-48');

    expect(starterRow?.displayVoltageV).toBe(12);
    expect(starterRow?.voltageUnverifiable).toBeUndefined();
    expect(starterRow?.voltageDropPercent).toBeGreaterThan(3);
    expect(starterRow?.hasDropError).toBe(true);

    expect(houseRow?.displayVoltageV).toBe(48);
    expect(houseRow?.voltageUnverifiable).toBeUndefined();
    expect(houseRow?.voltageDropPercent).not.toBeNull();
    expect(houseRow?.voltageDropPercent).toBeLessThan(3);
    expect(houseRow?.hasDropError).toBe(false);

    const report = verifyPlan({ nodes, edges, options: { profile: 'CAMP_MODEL', context: 'VEHICLE' } });
    const starterFinding = report.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.entity.id === 'e-starter-48'
    );
    const houseFinding = report.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.entity.id === 'e-house-48'
    );
    expect(starterFinding).toBeDefined();
    expect(starterFinding?.kind).toBe('VIOLATION');
    expect(starterFinding?.message).toContain('von 12 V');
    expect(houseFinding).toBeUndefined();
  });

  it('marks voltage-conflict DC islands as unverifiable without falling back to global voltage', () => {
    const nodes: Node[] = [
      {
        id: 'b12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie 12V', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'b24',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Batterie 24V', nominalVoltage: 25.6, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 240, y: 60 },
        data: { label: 'Plus-Schiene' },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 480, y: 60 },
        data: { label: 'Verbraucher', watts: 120 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-b12',
        source: 'b12',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
      {
        id: 'e-b24',
        source: 'b24',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
      {
        id: 'e-load',
        source: 'bus',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 4 },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    expect(schedule).toHaveLength(3);
    for (const row of schedule) {
      expect(row.voltageUnverifiable).toBe(true);
      expect(row.voltageDropPercent).toBeNull();
      expect(row.hasDropError).toBe(false);
      expect(row.displayVoltageV).toBeUndefined();
      expect(row.hasWarning).toBe(true);
      expect(row.warningReason).toContain('Spannungskonflikt');
    }

    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
    const csv = bomToCsv(bom, { planFingerprint: 'fp-conflict', documentStatus: 'Entwurf' });
    expect(csv).toContain('ΔU —');
    const json = JSON.parse(bomToJson(bom)) as {
      cableSchedule?: Array<{
        edgeId: string;
        voltageDropPercent: number | null;
        voltageUnverifiable?: boolean;
        displayVoltageV?: number;
      }>;
    };
    const jsonRow = json.cableSchedule?.find((r) => r.edgeId === 'e-load');
    expect(jsonRow?.voltageDropPercent).toBeNull();
    expect(jsonRow?.voltageUnverifiable).toBe(true);
    expect(jsonRow?.displayVoltageV).toBeUndefined();
  });

  it('marks unassigned-bank-topology DC islands as unverifiable without global fallback', () => {
    const nodes: Node[] = [
      {
        id: 'ub1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie A', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'ub2',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Batterie B', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'ubus',
        type: 'busbar',
        position: { x: 240, y: 60 },
        data: { label: 'Plus-Schiene' },
      },
      {
        id: 'uload',
        type: 'consumer',
        position: { x: 480, y: 60 },
        data: { label: 'Verbraucher', watts: 120 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'eu-1',
        source: 'ub1',
        target: 'ubus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
      {
        id: 'eu-2',
        source: 'ub2',
        target: 'ubus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
      {
        id: 'eu-load',
        source: 'ubus',
        target: 'uload',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3, crossSection: 4 },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    expect(schedule).toHaveLength(3);
    for (const row of schedule) {
      expect(row.voltageUnverifiable).toBe(true);
      expect(row.voltageDropPercent).toBeNull();
      expect(row.hasDropError).toBe(false);
      expect(row.displayVoltageV).toBeUndefined();
      expect(row.hasWarning).toBe(true);
      expect(row.warningReason).toContain('Verschaltung ungeklärt');
    }
  });

  it('formatiert FusedBusbar-Slots ohne/mit unbekanntem fuseType, priorisiert plannerErrors und nutzt ID-Fallback ohne Label', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { role: 'house', capacity: 100, nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'fbb',
        type: 'fusedBusbar',
        position: { x: 200, y: 0 },
        data: {
          label: 'Verteiler',
          rating: 200,
          slot1Rating: 30,
          slot2Rating: 40,
          slot2FuseType: 'customType',
        },
      },
      {
        id: 'l1',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { watts: 120, hours: 1 },
      },
      {
        id: 'l2',
        type: 'consumer',
        position: { x: 400, y: 120 },
        data: { label: 'L2', watts: 120, hours: 1 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat',
        source: 'bat',
        target: 'fbb',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 16,
          fuseSize: 80,
          fuseType: 'special' as never,
        },
      },
      {
        id: 'e-s1',
        source: 'fbb',
        target: 'l1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
      },
      {
        id: 'e-s2',
        source: 'fbb',
        target: 'l2',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 6 },
      },
    ];

    const schedule = buildCableSchedule(nodes, edges, {
      routeOf: noRoute,
      plannerErrors: [
        {
          code: 'VOLTAGE_MISMATCH',
          severity: 'info',
          category: 'fuse',
          message: 'Nur Info',
          nodeIds: [],
          edgeIds: ['e-s1'],
        },
        {
          code: 'VOLTAGE_MISMATCH',
          severity: 'warning',
          category: 'fuse',
          message: 'Warnung zuerst',
          nodeIds: [],
          edgeIds: ['e-s1'],
        },
        {
          code: 'VOLTAGE_MISMATCH',
          severity: 'critical',
          category: 'fuse',
          message: 'Kritisch überschreibt Warnung',
          nodeIds: [],
          edgeIds: ['e-s1'],
        },
        {
          code: 'VOLTAGE_MISMATCH',
          severity: 'warning',
          category: 'fuse',
          message: 'Darf Kritisch nicht verdrängen',
          nodeIds: [],
          edgeIds: ['e-s1'],
        },
      ],
    });

    expect(schedule.find((r) => r.edgeId === 'e-bat')?.fuseLabel).toBe('80 A SPECIAL');
    expect(schedule.find((r) => r.edgeId === 'e-bat')?.fromLabel).toBe('bat');
    expect(schedule.find((r) => r.edgeId === 'e-s1')?.fuseLabel).toBe('30 A');
    expect(schedule.find((r) => r.edgeId === 'e-s1')?.warningReason).toContain('Kritisch');
    expect(schedule.find((r) => r.edgeId === 'e-s2')?.fuseLabel).toBe('40 A');
  });
});

describe('bomToCsv — deutsche Dezimalkommas für alle Zeilentypen', () => {
  it('formatiert Querschnitte, Längen, Ströme und Durchmesser mit deutschem Dezimalkomma und ganze Zahlen sauber', () => {
    const bom: BomData = {
      counts: { battery: 1 },
      cableLengths: { '1.5': 3.2, '4': 4 },
      dcReturnLengths: { '1.5': 1.3 },
      acCableLengths: { '2.5': 5.5, '6': 2 },
      pipeLengths: { fresh: 3.5, hot: 4 },
      waterPipes: [
        {
          key: 'fresh:12.5',
          pipeType: 'fresh',
          label: 'Frischwasserschlauch (Kalt)',
          innerDiameterMm: 12.5,
          meters: 3.5,
          segmentCount: 2,
        },
        {
          key: 'gray:25',
          pipeType: 'gray',
          label: 'Abwasserschlauch / -rohr',
          innerDiameterMm: 25,
          meters: 4,
          segmentCount: 1,
        },
      ],
      waterFittings: [
        {
          label: 'Ø 12,5 mm',
          innerDiameterMm: 12.5,
          clampCount: 4,
          fittingCount: 4,
        },
      ],
      cableSchedule: [
        {
          wireId: '-W01',
          edgeId: 'e1',
          fromNodeId: 'b1',
          fromLabel: 'Batterie',
          toNodeId: 'c1',
          toLabel: 'Kühlbox',
          domain: 'DC_12V',
          crossSectionMm2: 2.5,
          recommendedCrossSectionMm2: 2.5,
          undersized: false,
          lengthM: 3.4,
          lengthSource: 'stored',
          lengthIsAssumption: false,
          currentA: 12.5,
          voltageDropPercent: 1.75,
          hasDropError: false,
          fuseLabel: '15 A',
          fromTermination: 'Rohrkabelschuh 2,5 mm²',
          toTermination: 'Rohrkabelschuh 2,5 mm²',
          terminationSummary: '2× Rohrkabelschuh 2,5 mm²',
          hasWarning: false,
        },
        {
          wireId: '-W02',
          edgeId: 'e2',
          fromNodeId: 'b1',
          fromLabel: 'Batterie',
          toNodeId: 'inv1',
          toLabel: 'Wechselrichter',
          domain: 'DC_12V',
          crossSectionMm2: 16,
          recommendedCrossSectionMm2: 16,
          undersized: false,
          lengthM: 2,
          lengthSource: 'stored',
          lengthIsAssumption: false,
          currentA: 80,
          voltageDropPercent: null,
          hasDropError: false,
          fuseLabel: '125 A',
          fromTermination: 'Rohrkabelschuh 16 mm²',
          toTermination: 'Rohrkabelschuh 16 mm²',
          terminationSummary: '2× Rohrkabelschuh 16 mm²',
          hasWarning: false,
        },
      ],
      cableLugs: [
        {
          key: 'lug-2.5',
          label: 'Rohrkabelschuh 2,5 mm² M6',
          crossSection: '2.5',
          count: 4,
        },
        {
          key: 'lug-16',
          label: 'Rohrkabelschuh 16 mm² M8',
          crossSection: '16',
          count: 2,
        },
        {
          key: 'lug-nonfinite',
          label: 'Sonderklemme',
          crossSection: '2.5 / Sonder',
          count: 1,
        },
      ],
      conduits: [
        {
          key: 'conduit:EN 20',
          conduitType: 'EN 20',
          label: 'Leerrohr (EN 20)',
          count: 2,
          estimatedLengthM: 6.5,
          lengthSource: 'assigned-cables',
        },
        {
          key: 'conduit:EN 25',
          conduitType: 'EN 25',
          label: 'Leerrohr (EN 25)',
          count: 1,
          estimatedLengthM: 5,
          lengthSource: 'assigned-cables',
        },
      ],
      lengthAssumptions: [
        {
          label: 'Batterie → Kühlbox',
          meters: 3.4,
          source: 'assumed',
          storedM: 3.4,
          routedM: 4.9,
        },
        {
          label: 'Batterie → Wechselrichter',
          meters: 2,
          source: 'routed',
          storedM: 1,
          routedM: 2,
        },
      ],
    };

    const csv = bomToCsv(bom, { planFingerprint: 'fp-de', documentStatus: 'Entwurf' });
    expect(csv).toContain(
      'Leitung;DC-Einzelader 1,5 mm²;;m;1,5;4,5;Summe inkl. Minus-Rückleitung;fp-de;Entwurf'
    );
    expect(csv).toContain('Leitung;DC-Einzelader 4 mm²;;m;4;4;Summe der Strecken;fp-de;Entwurf');
    expect(csv).toContain(
      'Leitung_230V;230-V-Mantelleitung 3G 2,5 mm²;;m;2,5;5,5;Summe der 230-V-Strecken (3-adrig L/N/PE);fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Leitung_230V;230-V-Mantelleitung 3G 6 mm²;;m;6;2;Summe der 230-V-Strecken (3-adrig L/N/PE);fp-de;Entwurf'
    );
    expect(csv).toContain(
      "Kabelplan;'-W01 Batterie → Kühlbox;;m;2,5;3,4;12,5 A · ΔU 1,75 % · Sicherung 15 A · 2× Rohrkabelschuh 2,5 mm²;fp-de;Entwurf"
    );
    expect(csv).toContain(
      "Kabelplan;'-W02 Batterie → Wechselrichter;;m;16;2;80 A · ΔU — · Sicherung 125 A · 2× Rohrkabelschuh 16 mm²;fp-de;Entwurf"
    );
    expect(csv).toContain(
      'Anschlussmaterial;Rohrkabelschuh 2,5 mm² M6;4;Stk;2,5;;Aus Kabelplan abgeleitet;fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Anschlussmaterial;Rohrkabelschuh 16 mm² M8;2;Stk;16;;Aus Kabelplan abgeleitet;fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Anschlussmaterial;Sonderklemme;1;Stk;2,5 / Sonder;;Aus Kabelplan abgeleitet;fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Wasserleitung;Frischwasserschlauch (Kalt);;m;12,5 mm;3,5;Summe aus 2 Strecken;fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Wasserleitung;Abwasserschlauch / -rohr;;m;25 mm;4;Summe aus 1 Strecke;fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Wasserzubehoer;Schlauchschellen (Edelstahl W4) Ø 12,5 mm;4;Stk;12,5 mm;;2 je Leitungsstrecke;fp-de;Entwurf'
    );
    expect(csv).toContain('Leerrohr;Leerrohr (EN 20);2;m;;6,5;aus Kabelstrecken geschätzt;fp-de;Entwurf');
    expect(csv).toContain('Leerrohr;Leerrohr (EN 25);1;m;;5;aus Kabelstrecken geschätzt;fp-de;Entwurf');
    expect(csv).toContain(
      'Laengenhinweis;Batterie → Kühlbox;;m;;3,4;Planungsannahme (weicht von Route ab);fp-de;Entwurf'
    );
    expect(csv).toContain(
      'Laengenhinweis;Batterie → Wechselrichter;;m;;2;geroutete Länge (weicht von Eintrag ab);fp-de;Entwurf'
    );

    // Legacy-Wasserleitungen (pipeLengths ohne waterPipes) ebenfalls mit deutschem Dezimalkomma
    const legacyCsv = bomToCsv(
      { ...bom, waterPipes: undefined },
      { planFingerprint: 'fp-de', documentStatus: 'Entwurf' }
    );
    expect(legacyCsv).toContain('Wasserleitung;Frischwasserrohr;;m;;3,5;Summe der Strecken;fp-de;Entwurf');
    expect(legacyCsv).toContain('Wasserleitung;Warmwasserrohr;;m;;4;Summe der Strecken;fp-de;Entwurf');
  });

  it('schreibt bei nicht-endlichen oder null-Zahlen leere Zellen statt NaN', () => {
    const bom: BomData = {
      counts: {},
      cableLengths: { '1.5': Number.NaN },
      acCableLengths: { '2.5': Number.POSITIVE_INFINITY },
      pipeLengths: { fresh: Number.NaN },
      waterPipes: [
        {
          key: 'fresh:unknown',
          pipeType: 'fresh',
          label: 'Frischwasserschlauch',
          innerDiameterMm: Number.NaN,
          meters: Number.NaN,
          segmentCount: 1,
        },
      ],
      waterFittings: [
        {
          label: '(Ø prüfen)',
          innerDiameterMm: null,
          clampCount: 2,
          fittingCount: 2,
        },
      ],
      cableSchedule: [
        {
          wireId: '-W01',
          edgeId: 'e1',
          fromNodeId: 'b1',
          fromLabel: 'Batterie',
          toNodeId: 'c1',
          toLabel: 'Last',
          domain: 'DC_12V',
          crossSectionMm2: Number.NaN,
          recommendedCrossSectionMm2: 1.5,
          undersized: false,
          lengthM: Number.POSITIVE_INFINITY,
          lengthSource: 'fallback',
          lengthIsAssumption: true,
          currentA: Number.NaN,
          voltageDropPercent: Number.NaN,
          hasDropError: false,
          fuseLabel: '10 A',
          fromTermination: '—',
          toTermination: '—',
          terminationSummary: '—',
          hasWarning: false,
        },
      ],
      conduits: [
        {
          key: 'conduit:EN 20',
          conduitType: 'EN 20',
          label: 'Leerrohr (EN 20)',
          count: 1,
          estimatedLengthM: null,
          lengthSource: 'missing',
        },
      ],
      lengthAssumptions: [
        {
          label: 'Batterie → Last',
          meters: Number.NaN,
          source: 'fallback',
        },
      ],
    };

    const csv = bomToCsv(bom, { planFingerprint: 'fp-nan', documentStatus: 'Entwurf' });
    expect(csv).not.toContain('NaN');
    expect(csv).not.toContain('Infinity');
    expect(csv).toContain('Leitung;DC-Einzelader 1,5 mm²;;m;1,5;;Summe der Strecken;fp-nan;Entwurf');
    expect(csv).toContain(
      "Kabelplan;'-W01 Batterie → Last;;m;;;— · ΔU — · Sicherung 10 A · —;fp-nan;Entwurf"
    );
    expect(csv).toContain('Wasserleitung;Frischwasserschlauch;;m;;;Summe aus 1 Strecke;fp-nan;Entwurf');
    expect(csv).toContain(
      'Wasserzubehoer;Schlauchschellen (Edelstahl W4) (Ø prüfen);2;Stk;;;2 je Leitungsstrecke;fp-nan;Entwurf'
    );
    expect(csv).toContain('Leerrohr;Leerrohr (EN 20);1;Stk;;;keine Kabellängen vorhanden;fp-nan;Entwurf');
    expect(csv).toContain(
      'Laengenhinweis;Batterie → Last;;m;;;Platzhalter (keine Länge eingetragen, keine Route);fp-nan;Entwurf'
    );
  });

  it('akkumuliert 230-V-AC-Spannungsfall im Kabelplan über shorePower → transferSwitch → consumer230v analog zu VDR-002', async () => {
    const { sizeAcEdges } = await import('../../../lib/autoWire/sizing');
    const { verifyPlan } = await import('../../../lib/verify/pipeline');
    const nodes: Node[] = [
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom', rating: 16, hasRcd: true },
      },
      {
        id: 'ts',
        type: 'transferSwitch',
        position: { x: 250, y: 0 },
        data: { label: 'NVS', interlocked: true },
      },
      {
        id: 'load-230',
        type: 'consumer230v',
        position: { x: 500, y: 0 },
        data: { label: 'Induktion', watts: 3200 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-ac-1',
        source: 'shore',
        target: 'ts',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_shore_in',
        type: 'cableEdge',
        data: {
          edgeDomain: 'AC_230V',
          length: 15,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
      {
        id: 'e-ac-2',
        source: 'ts',
        target: 'load-230',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        type: 'cableEdge',
        data: {
          edgeDomain: 'AC_230V',
          length: 15,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
    ];

    // Vor sizeAcEdges: je Hop ~1,29 %, kumuliert ~2,59 % (> 2,0 %) → VDR-002 und Kabelplan melden beide Fehler.
    const scheduleBefore = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const hop2Before = scheduleBefore.find((r) => r.edgeId === 'e-ac-2');
    expect(hop2Before?.voltageDropPercent).toBeGreaterThan(2.0);
    expect(hop2Before?.hasDropError).toBe(true);
    expect(
      verifyPlan({
        nodes,
        edges,
        options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
      }).events.some((ev) => ev.ruleId === 'VDR-002-voltage-drop-path' && ev.kind === 'VIOLATION')
    ).toBe(true);

    // Nach sizeAcEdges: kumuliert ≤ 2,0 % → sowohl VDR-002 als auch buildCableSchedule sind fehlerfrei.
    sizeAcEdges(edges, nodes);
    const scheduleAfter = buildCableSchedule(nodes, edges, { routeOf: noRoute });
    const hop2After = scheduleAfter.find((r) => r.edgeId === 'e-ac-2');
    expect(hop2After?.voltageDropPercent).toBeLessThanOrEqual(2.0);
    expect(hop2After?.hasDropError).toBe(false);
    expect(
      verifyPlan({
        nodes,
        edges,
        options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
      }).events.some((ev) => ev.ruleId === 'VDR-002-voltage-drop-path' && ev.kind === 'VIOLATION')
    ).toBe(false);
  });
});

describe('buildBom — DC return cable synthesis for simple two-wire and charger circuits', () => {
  it('synthesizes DC return cable and full lugs for a simple two-wire DC plan without shunt, busbar, or ground', () => {
    const bom = buildBom(
      {
        nodes: [battery, consumer],
        edges: [cable('e1', { length: 3.5, crossSection: 4, fuseSize: 15, fuseType: 'ato' })],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.cableLengths).toEqual({ '4': 3.5 });
    expect(bom.dcReturnLengths).toEqual({ '4': 3.5 });
    expect(bom.chassisGroundReturnCount).toBeUndefined();
    expect(bom.cableLugs?.find((l) => l.key === 'stud:4:M6')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:4')?.count).toBe(2);
  });

  it('prefers the house battery over a starter battery for return fallback, and falls back to starter battery when only one exists', () => {
    const starterBattery: Node = {
      id: 'b-starter',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Starterbatterie', isStarterBattery: true },
    };
    const houseBattery: Node = {
      id: 'b-house',
      type: 'battery',
      position: { x: 0, y: 120 },
      data: { label: 'Aufbaubatterie' },
    };
    const dcdc: Node = {
      id: 'dcdc1',
      type: 'dcdcCharger',
      position: { x: 200, y: 60 },
      data: { label: 'Ladebooster', current: 30 },
    };

    const dualBatteryBom = buildBom(
      {
        nodes: [starterBattery, houseBattery, dcdc],
        edges: [
          {
            id: 'e-dcdc-house',
            source: 'dcdc1',
            target: 'b-house',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2.5, crossSection: 10 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    expect(dualBatteryBom.dcReturnLengths).toEqual({ '10': 2.5 });
    expect(dualBatteryBom.cableLugs?.find((l) => l.key === 'ferrule:10')?.count).toBe(2);
    expect(dualBatteryBom.cableLugs?.find((l) => l.key === 'stud:10:M8')?.count).toBe(2);

    const starterOnlyBom = buildBom(
      {
        nodes: [starterBattery, consumer],
        edges: [
          {
            id: 'e-starter-c1',
            source: 'b-starter',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2, crossSection: 2.5 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );
    expect(starterOnlyBom.dcReturnLengths).toEqual({ '2.5': 2 });
    expect(starterOnlyBom.cableLugs?.find((l) => l.key === 'stud:2.5:M6')?.count).toBe(2);
    expect(starterOnlyBom.cableLugs?.find((l) => l.key === 'ferrule:2.5')?.count).toBe(2);
  });

  it.each([
    { chargerType: 'mpptController', targetType: 'battery', cs: 6, studKey: 'stud:6:M6' },
    { chargerType: 'dcdcCharger', targetType: 'busbar', cs: 16, studKey: 'stud:16:M8' },
    { chargerType: 'acBatteryCharger', targetType: 'fusedBusbar', cs: 10, studKey: 'stud:10:M8' },
    { chargerType: 'mpptController', targetType: 'mainSwitch', cs: 10, studKey: 'stud:10:M8' },
    { chargerType: 'dcdcCharger', targetType: 'fuse', cs: 16, studKey: 'stud:16:M8' },
  ] as const)(
    'synthesizes DC return cable and terminals for single-pole $chargerType → $targetType with shunt',
    ({ chargerType, targetType, cs, studKey }) => {
      const shunt: Node = {
        id: 'shunt-1',
        type: 'shunt',
        position: { x: 100, y: 200 },
        data: { label: 'SmartShunt' },
      };
      const charger: Node = {
        id: 'chg-1',
        type: chargerType,
        position: { x: 0, y: 0 },
        data: { label: 'Ladegerät' },
      };
      const target: Node =
        targetType === 'battery'
          ? battery
          : {
              id: 'tgt-1',
              type: targetType,
              position: { x: 250, y: 0 },
              data: { label: 'Ziel', rating: 100 },
            };

      const nodes = targetType === 'battery' ? [charger, battery, shunt] : [charger, target, battery, shunt];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-bat-shunt-minus',
          source: 'b1',
          target: 'shunt-1',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 35 },
        } as Edge<CableEdgeData>,
        {
          id: 'e-chg-plus',
          source: 'chg-1',
          target: target.id,
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 2.5, crossSection: cs },
        } as Edge<CableEdgeData>,
      ];

      const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, noRoute);
      expect(bom.dcReturnLengths).toEqual({ [String(cs)]: 2.5 });
      expect(bom.chassisGroundReturnCount).toBeUndefined();
      // Charger receives 2 ferrules (+ and synthetic -) and return/target receives 2 stud lugs (+ and synthetic -)
      expect(bom.cableLugs?.find((l) => l.key === `ferrule:${cs}`)?.count).toBe(2);
      expect(bom.cableLugs?.find((l) => l.key === studKey)?.count).toBe(2);
    }
  );

  it('increments chassisGroundReturnCount without synthesizing dcReturnLengths for single-pole chargers with chassis ground only', () => {
    const ground: Node = {
      id: 'gnd',
      type: 'ground',
      position: { x: 0, y: 200 },
      data: { label: 'Massepunkt' },
    };
    const mppt: Node = {
      id: 'mppt',
      type: 'mpptController',
      position: { x: 100, y: 0 },
      data: { label: 'MPPT' },
    };
    const dcdc: Node = {
      id: 'dcdc',
      type: 'dcdcCharger',
      position: { x: 100, y: 100 },
      data: { label: 'Booster' },
    };
    const acChg: Node = {
      id: 'acchg',
      type: 'acBatteryCharger',
      position: { x: 100, y: 200 },
      data: { label: 'Ladegerät' },
    };
    const bus: Node = {
      id: 'bus',
      type: 'busbar',
      position: { x: 300, y: 0 },
      data: { label: 'Plus-Schiene' },
    };

    const bom = buildBom(
      {
        nodes: [battery, ground, mppt, dcdc, acChg, bus],
        edges: [
          {
            id: 'e-mppt-bat',
            source: 'mppt',
            target: 'b1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2, crossSection: 6 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-dcdc-bus',
            source: 'dcdc',
            target: 'bus',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 3, crossSection: 16 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-acchg-bus',
            source: 'acchg',
            target: 'bus',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 10 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.dcReturnLengths).toBeUndefined();
    expect(bom.chassisGroundReturnCount).toBe(3);
  });

  it('synthesizes only one return path when a charger has multiple outgoing DC plus edges', () => {
    const mppt: Node = {
      id: 'mppt',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: { label: 'MPPT' },
    };
    const fuse: Node = {
      id: 'f1',
      type: 'fuse',
      position: { x: 150, y: 0 },
      data: { label: 'Sicherung', rating: 40 },
    };
    const bus: Node = {
      id: 'bus',
      type: 'busbar',
      position: { x: 150, y: 100 },
      data: { label: 'Plus-Schiene' },
    };
    const shunt: Node = {
      id: 'shunt',
      type: 'shunt',
      position: { x: 150, y: 200 },
      data: { label: 'Shunt' },
    };

    const bom = buildBom(
      {
        nodes: [mppt, fuse, bus, battery, shunt],
        edges: [
          {
            id: 'e-mppt-fuse',
            source: 'mppt',
            target: 'f1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 10 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-mppt-bus',
            source: 'mppt',
            target: 'bus',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2.5, crossSection: 10 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.dcReturnLengths).toEqual({ '10': 1.5 });
  });

  it('does not let PV minus wiring on an mpptController suppress its DC output return cable', () => {
    const solar: Node = {
      id: 'pv1',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { label: 'Solar', watts: 200 },
    };
    const mppt: Node = {
      id: 'mppt',
      type: 'mpptController',
      position: { x: 200, y: 0 },
      data: { label: 'MPPT' },
    };
    const shunt: Node = {
      id: 'shunt',
      type: 'shunt',
      position: { x: 400, y: 150 },
      data: { label: 'Shunt' },
    };

    const bom = buildBom(
      {
        nodes: [solar, mppt, battery, shunt],
        edges: [
          {
            id: 'e-pv-plus',
            source: 'pv1',
            target: 'mppt',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'Solar', length: 4, crossSection: 6 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-pv-minus',
            source: 'mppt',
            target: 'pv1',
            sourceHandle: 'minus',
            targetHandle: 'minus',
            type: 'cableEdge',
            data: { edgeDomain: 'Solar', length: 4, crossSection: 6 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-mppt-dc-plus',
            source: 'mppt',
            target: 'b1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2, crossSection: 10 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    // Explicit PV minus -> no PV synthetic return, but DC output return is synthesized
    expect(bom.dcReturnLengths).toEqual({ '10': 2 });
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:10')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'stud:10:M8')?.count).toBe(2);
  });

  it('does not double-count return cables or lugs when explicit DC minus edges exist on consumer and charger branches', () => {
    const mppt: Node = {
      id: 'mppt',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: { label: 'MPPT' },
    };

    const bom = buildBom(
      {
        nodes: [mppt, battery, consumer],
        edges: [
          {
            id: 'e-mppt-bat-plus',
            source: 'mppt',
            target: 'b1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2, crossSection: 10 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-mppt-bat-minus',
            source: 'mppt',
            target: 'b1',
            sourceHandle: 'minus',
            targetHandle: 'minus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 2, crossSection: 10 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-bat-c1-plus',
            source: 'b1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 3, crossSection: 4 },
          } as Edge<CableEdgeData>,
          {
            id: 'e-bat-c1-minus',
            source: 'c1',
            target: 'b1',
            sourceHandle: 'minus',
            targetHandle: 'minus',
            type: 'cableEdge',
            data: { edgeDomain: 'DC_12V', length: 3, crossSection: 4 },
          } as Edge<CableEdgeData>,
        ],
        waterNodes: [],
        waterEdges: [],
      },
      noRoute
    );

    expect(bom.dcReturnLengths).toBeUndefined();
    expect(bom.cableLengths).toEqual({ '10': 4, '4': 6 });
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:10')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'stud:10:M8')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'ferrule:4')?.count).toBe(2);
    expect(bom.cableLugs?.find((l) => l.key === 'stud:4:M6')?.count).toBe(2);
  });
});
