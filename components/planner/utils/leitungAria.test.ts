import type { Edge, Node } from '@xyflow/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as currentFlow from '../../../lib/electricalGraph/currentFlow';
import * as solar from '../../../lib/solar';
import * as vdeStandards from '../../../lib/vde-standards';
import {
  LEITUNG_ROLLENBESCHREIBUNG,
  applyLeitungAria,
  leitungName,
  routeStatusDetailsFor,
  withLeitungAria,
} from './leitungAria';

const kante = (teil: Partial<Edge> = {}): Edge =>
  ({
    id: 'e1',
    source: 'n1',
    target: 'n2',
    data: {},
    ...teil,
  }) as Edge;

const attribute = (edge: Edge): Record<string, string | undefined> =>
  (edge.domAttributes ?? {}) as Record<string, string | undefined>;

describe('leitungName', () => {
  it('formatiert Gleichstrom-, 230-V-Wechselstrom- und Solarleitungen auf Deutsch', () => {
    expect(leitungName(kante({ data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2.5 } }))).toBe(
      'Gleichstromleitung, 6 Quadratmillimeter, 2,5 Meter'
    );
    expect(leitungName(kante({ data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 4 } }))).toBe(
      '230 Volt Wechselstromleitung, 2,5 Quadratmillimeter, 4,0 Meter'
    );
    expect(leitungName(kante({ data: { edgeDomain: 'Solar', crossSection: 4, length: 3.2 } }))).toBe(
      'Solarleitung, 4 Quadratmillimeter, 3,2 Meter'
    );
  });

  it('leitet Solar-Domäne aus angeschlossenen Solar-Bauteilen ab', () => {
    const nodes: Node[] = [
      { id: 'n1', type: 'solar', position: { x: 0, y: 0 }, data: {} },
      { id: 'n2', type: 'mpptController', position: { x: 200, y: 0 }, data: {} },
    ];
    expect(leitungName(kante({ data: { crossSection: 6, length: 3 } }), { nodes })).toBe(
      'Solarleitung, 6 Quadratmillimeter, 3,0 Meter'
    );
  });

  it('kennzeichnet Planungsannahmen und geschätzte Längen aus dem Verlegeweg', () => {
    expect(
      leitungName(
        kante({ data: { edgeDomain: 'DC_12V', crossSection: 10, length: 2, lengthIsAssumption: true } })
      )
    ).toBe('Gleichstromleitung, 10 Quadratmillimeter, 2,0 Meter (Planungsannahme aus der Vorlage)');

    expect(
      leitungName(kante({ data: { edgeDomain: 'DC_12V', crossSection: 4 } }), {
        route: { length: 200, fallbackHitsObstacles: false, tightMarginUsed: false },
      })
    ).toContain('geschätzt aus Verlegeweg');
  });

  it('hängt Routing-Hinweise für Engstellen und Abstandshinweise an', () => {
    const tight = leitungName(kante({ data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2 } }), {
      route: { length: 100, tightMarginUsed: true, fallbackHitsObstacles: false },
    });
    expect(tight).toContain(
      'Engstelle: reduzierte Bauteil-Reserve; verbindlicher Mindestabstand wird separat geprüft'
    );

    const fallback = leitungName(kante({ data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2 } }), {
      route: { length: 100, tightMarginUsed: false, fallbackHitsObstacles: true },
    });
    expect(fallback).toContain(
      'Abstandshinweis: Leitung liegt zu nah an einem Bauteil (Bauteile mit mehr Abstand platzieren)'
    );
    expect(fallback).not.toContain('Routing-Ausnahme: Fallback');
  });

  it('formatiert Frischwasser- und Abwasser-Rohre inklusive Länge und Auswahlzustand', () => {
    expect(leitungName(kante({ type: 'waterPipe', data: { pipeType: 'fresh', length: 3.5 } }))).toBe(
      'Frischwasser-Rohr, 3,5 Meter'
    );
    expect(
      leitungName(kante({ type: 'waterPipe', data: { pipeType: 'gray', length: 1.2 }, selected: true }))
    ).toBe('Abwasser-Rohr, 1,2 Meter — ausgewählt');

    const nodes: Node[] = [{ id: 'n1', type: 'sink', position: { x: 0, y: 0 }, data: {} }];
    expect(leitungName(kante({ type: 'waterPipe', data: {} }), { nodes })).toBe('Abwasser-Rohr');
  });

  it('fällt bei fehlenden Daten oder Knoten sauber auf Gleichstromleitung bzw. Frischwasser-Rohr zurück', () => {
    const bareCable = kante({ data: undefined });
    expect(leitungName(bareCable)).toMatch(/^Gleichstromleitung, 1,5 Quadratmillimeter, 1,0 Meter/);

    const bareWater = kante({ type: 'waterPipe', data: undefined });
    expect(leitungName(bareWater)).toBe('Frischwasser-Rohr');
  });

  it('hängt den Auswahlzustand hinter einen Gedankenstrich an', () => {
    expect(
      leitungName(kante({ data: { edgeDomain: 'DC_12V', crossSection: 6, length: 1.5 }, selected: true }))
    ).toBe('Gleichstromleitung, 6 Quadratmillimeter, 1,5 Meter — ausgewählt');
  });
});

describe('routeStatusDetailsFor', () => {
  it('liefert leere Liste ohne Hinweise und beide Hinweise in fester Reihenfolge', () => {
    expect(routeStatusDetailsFor(undefined)).toEqual([]);
    expect(routeStatusDetailsFor({ fallbackHitsObstacles: true, tightMarginUsed: true })).toEqual([
      'Abstandshinweis: Leitung liegt zu nah an einem Bauteil (Bauteile mit mehr Abstand platzieren)',
      'Engstelle: reduzierte Bauteil-Reserve; verbindlicher Mindestabstand wird separat geprüft',
    ]);
  });
});

describe('withLeitungAria', () => {
  it('setzt ariaLabel und aria-roledescription="Leitung" über domAttributes', () => {
    const behandelt = withLeitungAria(kante({ data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2 } }));
    expect(behandelt.ariaLabel).toBe('Gleichstromleitung, 6 Quadratmillimeter, 2,0 Meter');
    expect(attribute(behandelt)['aria-roledescription']).toBe(LEITUNG_ROLLENBESCHREIBUNG);
  });

  it('bewahrt bestehende domAttributes beim Setzen von aria-roledescription', () => {
    const behandelt = withLeitungAria(
      kante({
        type: 'waterPipe',
        data: { pipeType: 'fresh' },
        domAttributes: { 'aria-keyshortcuts': 'Delete' },
      })
    );
    expect(attribute(behandelt)['aria-keyshortcuts']).toBe('Delete');
    expect(attribute(behandelt)['aria-roledescription']).toBe('Leitung');
  });

  it('gibt eine unveränderte Kante als dasselbe Objekt zurück', () => {
    const vorher = kante({ data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 3 } });
    const behandelt = withLeitungAria(vorher);
    expect(behandelt).not.toBe(vorher);
    expect(withLeitungAria(behandelt)).toBe(behandelt);
  });

  it('aktualisiert ariaLabel, wenn cableRoutes neue Routing-Hinweise meldet', () => {
    const basis = withLeitungAria(kante({ data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2 } }));
    const engstelle = withLeitungAria(basis, {
      route: { length: 120, tightMarginUsed: true, fallbackHitsObstacles: false },
    });
    expect(engstelle).not.toBe(basis);
    expect(engstelle.ariaLabel).toContain('Engstelle: reduzierte Bauteil-Reserve');
  });
});

describe('applyLeitungAria', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ruft getCableCurrents und getSystemVoltage höchstens einmal pro Durchlauf auf und überspringt solarArrayTopologyOf ohne Solar-Kanten', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Licht', watts: 60 },
      },
      {
        id: 'c2',
        type: 'consumer',
        position: { x: 200, y: 120 },
        data: { label: 'Kühlbox', watts: 120 },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { label: 'Wechselrichter', power: 1000 },
      },
    ];
    const edges: Edge[] = [
      kante({
        id: 'e-dc-1',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2 },
      }),
      kante({
        id: 'e-dc-2',
        source: 'bat',
        target: 'c2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 3 },
      }),
      kante({
        id: 'e-ac',
        source: 'inv',
        target: 'c2',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 4 },
        selected: true,
      }),
    ];
    const routes = new Map([
      ['e-dc-2', { length: 250, tightMarginUsed: true, fallbackHitsObstacles: false }],
    ]);

    // Strommodell vorwärmen, damit nur die Aufrufe von applyLeitungAria gezählt werden
    // (ein kalter computeCableCurrents-Lauf ruft intern zusätzlich getSystemVoltage auf).
    currentFlow.getCableCurrents(nodes, edges);

    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');
    const voltageSpy = vi.spyOn(vdeStandards, 'getSystemVoltage');
    const solarSpy = vi.spyOn(solar, 'solarArrayTopologyOf');

    const batched = applyLeitungAria(edges, { nodes, edges, routes, viewMode: 'electric' });

    expect(currentsSpy).toHaveBeenCalledTimes(1);
    expect(voltageSpy).toHaveBeenCalledTimes(1);
    expect(solarSpy).not.toHaveBeenCalled();

    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const perEdge = edges.map((edge) =>
      withLeitungAria(edge, {
        nodes,
        nodeById,
        edges,
        route: routes.get(edge.id),
        viewMode: 'electric',
      })
    );
    expect(batched.map((edge) => edge.ariaLabel)).toEqual(perEdge.map((edge) => edge.ariaLabel));
    expect(batched.map((edge) => edge.domAttributes)).toEqual(perEdge.map((edge) => edge.domAttributes));
  });

  it('berechnet solarArrayTopologyOf bei mehreren Solar-Kanten höchstens einmal und liefert identische Labels', () => {
    const nodes: Node[] = [
      {
        id: 'pv-1',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: { label: 'Solar 1', watts: 200, vmp: 18, voc: 22 },
      },
      {
        id: 'pv-2',
        type: 'solar',
        position: { x: 0, y: 120 },
        data: { label: 'Solar 2', watts: 200, vmp: 18, voc: 22 },
      },
      {
        id: 'mppt',
        type: 'mpptController',
        position: { x: 250, y: 60 },
        data: { label: 'MPPT' },
      },
    ];
    const edges: Edge[] = [
      kante({
        id: 'e-pv-1',
        source: 'pv-1',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_in',
        data: { crossSection: 6, length: 4 },
      }),
      kante({
        id: 'e-pv-2',
        source: 'pv-2',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_in',
        data: { length: 5 },
      }),
    ];

    currentFlow.getCableCurrents(nodes, edges);

    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');
    const voltageSpy = vi.spyOn(vdeStandards, 'getSystemVoltage');
    const solarSpy = vi.spyOn(solar, 'solarArrayTopologyOf');

    const batched = applyLeitungAria(edges, { nodes, edges, viewMode: 'electric' });

    expect(currentsSpy).toHaveBeenCalledTimes(1);
    expect(voltageSpy).toHaveBeenCalledTimes(1);
    // Wenn getCableCurrents bereits eine aufgelöste Vmp liefert, ist kein zusätzlicher
    // solarArrayTopologyOf-Aufruf nötig (höchstens 1 Aufruf pro Durchlauf).
    expect(solarSpy.mock.calls.length).toBeLessThanOrEqual(1);

    const perEdge = edges.map((edge) => withLeitungAria(edge, { nodes, edges, viewMode: 'electric' }));
    expect(batched.map((edge) => edge.ariaLabel)).toEqual(perEdge.map((edge) => edge.ariaLabel));
    expect(batched.map((edge) => edge.domAttributes)).toEqual(perEdge.map((edge) => edge.domAttributes));
  });

  it('überspringt elektrische Berechnungen im Wasser-Modus und bei leerer Kantenliste', () => {
    const nodes: Node[] = [{ id: 'sink-1', type: 'sink', position: { x: 0, y: 0 }, data: {} }];
    const waterEdges: Edge[] = [
      kante({ id: 'w1', type: 'waterPipe', source: 'sink-1', target: 'tank', data: { length: 1.5 } }),
    ];

    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');
    const voltageSpy = vi.spyOn(vdeStandards, 'getSystemVoltage');
    const solarSpy = vi.spyOn(solar, 'solarArrayTopologyOf');

    const empty: Edge[] = [];
    expect(applyLeitungAria(empty, { nodes, edges: empty, viewMode: 'electric' })).toBe(empty);

    const waterResult = applyLeitungAria(waterEdges, { nodes, edges: waterEdges, viewMode: 'water' });
    expect(waterResult[0]?.ariaLabel).toBe('Abwasser-Rohr, 1,5 Meter');
    expect(attribute(waterResult[0]!)['aria-roledescription']).toBe(LEITUNG_ROLLENBESCHREIBUNG);
    expect(currentsSpy).not.toHaveBeenCalled();
    expect(voltageSpy).not.toHaveBeenCalled();
    expect(solarSpy).not.toHaveBeenCalled();
  });
});
