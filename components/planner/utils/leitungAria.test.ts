import type { Edge, Node } from '@xyflow/react';
import { describe, expect, it } from 'vitest';

import {
  LEITUNG_ROLLENBESCHREIBUNG,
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
