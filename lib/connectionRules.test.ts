import { describe, it, expect } from 'vitest';
import { evaluateConnection, isConnectionAllowed, type ConnectionNode } from './connectionRules';

/**
 * AUDIT ARCH-002: Charakter-Tests der Verbindungsregeln — reine Funktion,
 * kein Store nötig. Die Fälle spiegeln die bisherige Store-Implementierung
 * 1:1 (Verhaltens-Charakterisierung vor dem Refactoring).
 */

const node = (id: string, type: string, data: Record<string, unknown> = {}): ConnectionNode => ({
  id,
  type,
  data,
});
const nodes = new Map<string, ConnectionNode>(
  [
    node('bat', 'battery'),
    node('con', 'consumer'),
    node('shore', 'shorePower'),
    node('c230', 'consumer230v'),
    node('sol1', 'solar'),
    node('sol2', 'solar'),
    node('bat2', 'battery'),
    node('gray', 'grayWaterTank'),
    node('gray2', 'grayWaterTank'),
    node('fresh', 'freshWaterTank'),
    node('fresh2', 'freshWaterTank'),
    node('sink', 'sink'),
    node('sink2', 'sink'),
    node('shower', 'shower'),
    node('shower2', 'shower'),
    node('pump', 'pump'),
    node('accumulator', 'accumulator'),
    node('preFilter', 'preFilter'),
    node('boiler', 'boiler'),
    node('mixingValve', 'mixingValve'),
    node('drinkingFilter', 'drinkingFilter'),
    node('frostDrain', 'frostDrain'),
    // AUDIT V1: Typen, die der Planer nicht (oder nicht hier) kennt.
    node('roofwin', 'roofWindow'),
    node('conduit', 'conduit'),
    node('unknown', 'dachluke'),
    node('lifelife', 'battery', { chemistry: 'LiFePO4' }),
    node('agm', 'battery', { chemistry: 'AGM' }),
    node('plusRail', 'busbar', { role: 'positive', label: 'Plus-Schiene' }),
    node('minusRail', 'busbar', { role: 'negative', label: 'Minus-Schiene' }),
    node('unlabeledRail', 'busbar', {}),
    node('mppt', 'mpptController'),
    node('acCharger', 'acBatteryCharger'),
    node('legacyCharger', 'charger'),
  ].map((n) => [n.id, n])
);

const conn = (
  source: string,
  target: string,
  sourceHandle?: string | null,
  targetHandle?: string | null
) => ({
  source,
  target,
  sourceHandle,
  targetHandle,
});

const check = (
  connection: ReturnType<typeof conn>,
  opts: Partial<{
    viewMode: 'electric' | 'water';
    activeEdges: {
      source: string;
      target: string;
      sourceHandle?: string | null;
      targetHandle?: string | null;
    }[];
  }> = {}
) =>
  isConnectionAllowed({
    connection,
    getNode: (id) => nodes.get(id),
    viewMode: opts.viewMode ?? 'electric',
    activeEdges: opts.activeEdges ?? [],
  });

describe('ARCH-002 — Verbindungsregeln als reine Funktion (lib/connectionRules.ts)', () => {
  it('blockiert AC/DC-Domänen-Mischung strikt', () => {
    expect(check(conn('shore', 'con', 'plus', 'plus'))).toBe(false); // AC-Quelle → DC-Verbraucher
    expect(check(conn('bat', 'c230', 'plus', 'plus'))).toBe(false); // DC-Quelle → AC-Verbraucher
  });

  it('erlaubt gleichpolige DC-Verbindungen', () => {
    expect(check(conn('bat', 'con', 'plus', 'plus'))).toBe(true);
    expect(check(conn('bat', 'con', 'minus', 'minus'))).toBe(true);
  });

  it('blockiert Polaritäts-Mismatch im DC-Kreis', () => {
    expect(check(conn('bat', 'con', 'plus', 'minus'))).toBe(false);
    expect(check(conn('bat', 'con', 'minus', 'plus'))).toBe(false);
  });

  it('Serial-Exception nur für Solarmodule; Batterie-Serie ist blockiert (AUDIT ELE-001)', () => {
    expect(check(conn('bat', 'bat2', 'plus', 'minus'))).toBe(false);
    expect(check(conn('sol1', 'sol2', 'minus', 'plus'))).toBe(true);
    // Aber nicht zwischen verschiedenen Typen:
    expect(check(conn('sol1', 'con', 'plus', 'minus'))).toBe(false);
  });

  it('blockiert direkte Solar↔Batterie und Solar↔Verbraucher-Verbindungen (AUDIT ELE-002)', () => {
    expect(check(conn('sol1', 'bat2', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat2', 'sol1', 'plus', 'plus'))).toBe(false);
  });

  it('AC-Kanten (shore↔consumer230v) kennen keine plus/minus-Polarität', () => {
    expect(check(conn('shore', 'c230', 'plus', 'plus'))).toBe(true);
    expect(check(conn('shore', 'c230', 'neutral', 'line'))).toBe(true);
  });

  it('blockiert Duplikate derselben Verbindung', () => {
    const existing = [{ source: 'bat', target: 'con', sourceHandle: 'plus', targetHandle: 'plus' }];
    expect(check(conn('bat', 'con', 'plus', 'plus'), { activeEdges: existing })).toBe(false);
    // Andere Handle-Kombination ist keine Duplikat:
    expect(check(conn('bat', 'con', 'minus', 'minus'), { activeEdges: existing })).toBe(true);
  });

  it('Wasser-Modus: Grauwasser-Ausgänge dürfen nur in einen Grauwassertank führen', () => {
    const graySources = ['gray', 'sink', 'shower'] as const;
    const nonGrayTargets = [
      'fresh',
      'pump',
      'accumulator',
      'preFilter',
      'boiler',
      'mixingValve',
      'drinkingFilter',
      'frostDrain',
      'sink2',
      'shower2',
    ] as const;

    for (const source of graySources) {
      for (const target of nonGrayTargets) {
        expect(check(conn(source, target), { viewMode: 'water' }), `${source} -> ${target}`).toBe(false);
      }
    }

    // Erlaubte Verbindungen: Frischwasser-Pfad, Abfluss in Grauwassertank, Dual-Tank-Verkettung
    expect(check(conn('fresh', 'pump'), { viewMode: 'water' })).toBe(true);
    expect(check(conn('fresh', 'fresh2'), { viewMode: 'water' })).toBe(true);
    expect(check(conn('sink', 'gray'), { viewMode: 'water' })).toBe(true);
    expect(check(conn('shower', 'gray'), { viewMode: 'water' })).toBe(true);
    expect(check(conn('gray', 'gray2'), { viewMode: 'water' })).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// AUDIT V1 — Deny-by-default
// ---------------------------------------------------------------------------
describe('V1 — Verbindungsregeln sind deny-by-default', () => {
  // Die fünf Fälle, die vor der Härtung alle ALLOWED waren.
  it('lehnt einen Self-Loop ab (Quelle = Ziel)', () => {
    expect(check(conn('bat', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('con', 'con', 'minus', 'minus'))).toBe(false);
    expect(check(conn('gray', 'gray'), { viewMode: 'water' })).toBe(false);
  });

  it('lehnt unbekannte Bauteiltypen ab statt sie als DC_12V durchzuwinken', () => {
    expect(check(conn('unknown', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat', 'unknown', 'plus', 'plus'))).toBe(false);
  });

  it('lehnt nicht-elektrische Bauteile im Stromplan ab (Dachfenster → Batterie)', () => {
    expect(check(conn('roofwin', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat', 'roofwin', 'plus', 'plus'))).toBe(false);
  });

  it('lehnt Leerrohre als Endpunkt mit non-connectable-node ab', () => {
    expect(
      evaluateConnection({
        connection: conn('bat', 'conduit', 'plus', 'in'),
        getNode: (id) => nodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      })
    ).toEqual({ allowed: false, reason: 'non-connectable-node' });
    expect(
      evaluateConnection({
        connection: conn('conduit', 'con', 'out', 'plus'),
        getNode: (id) => nodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      })
    ).toEqual({ allowed: false, reason: 'non-connectable-node' });
  });

  it('lehnt fehlende Endpunkte ab', () => {
    expect(check(conn('', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat', '', 'plus', 'plus'))).toBe(false);
    // Knoten-ID, die im Plan nicht existiert:
    expect(
      isConnectionAllowed({
        connection: conn('bat', 'gibt-es-nicht', 'plus', 'plus'),
        getNode: (id) => nodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      })
    ).toBe(false);
  });

  it('lehnt Bauteile des falschen Modus ab', () => {
    // Wasserbauteil im Stromplan und umgekehrt.
    expect(check(conn('pump', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat', 'con', 'plus', 'plus'), { viewMode: 'water' })).toBe(false);
  });

  it('lehnt Batterie ‖ Batterie anderer Chemie ab (Parität zu AUTO-003)', () => {
    expect(check(conn('lifelife', 'agm', 'plus', 'plus'))).toBe(false);
    expect(check(conn('agm', 'lifelife', 'plus', 'plus'))).toBe(false);
    // Positivkontrolle: gleiche Chemie bleibt erlaubt, sonst wäre der Test
    // auch durch ein pauschales Batterie-Verbot grün.
    expect(check(conn('bat', 'bat2', 'plus', 'plus'))).toBe(true);
    // Bekannte Chemie ↔ unbekannte Chemie fällt auf die Familienregel zurück
    // (Blei ↔ Nicht-Blei blockiert, innerhalb der Familie erlaubt) — exakt das
    // dokumentierte AUTO-003-Verhalten. Bewusst KEINE eigene Verschärfung hier:
    // Ziehen und AutoWire müssen dieselbe Autorität benutzen
    // (`chemistriesParallelSafe`), sonst entsteht der nächste Drift.
    expect(check(conn('agm', 'bat2', 'plus', 'plus'))).toBe(false); // Blei ↔ Nicht-Blei
    expect(check(conn('lifelife', 'bat2', 'plus', 'plus'))).toBe(true); // beides Nicht-Blei
  });

  it('lehnt Plus-Schiene ↔ Minus-Schiene ab (Kurzschluss über die Batterie)', () => {
    // Gleicher Handle-Name, entgegengesetzte Rolle — die Polaritätsregel sieht
    // das nicht (AUDIT AW-RAIL-01).
    expect(check(conn('plusRail', 'minusRail', 'plus', 'plus'))).toBe(false);
    expect(check(conn('minusRail', 'plusRail', 'minus', 'minus'))).toBe(false);
    // Positivkontrolle: gleiche Rolle und unbekannte Rolle bleiben erlaubt.
    expect(check(conn('plusRail', 'unlabeledRail', 'plus', 'plus'))).toBe(true);
  });

  it('erzwingt DC-Polaritätsregeln für ein- und zweipolige Sammelschienen nach Preset-Wechsel', () => {
    const swapNodes = new Map<string, ConnectionNode>(
      [
        node('bat', 'battery'),
        node('powerBarNeg', 'busbar', {
          label: 'Blue Sea PowerBar 600A',
          role: 'negative',
          rating: 600,
          presetId: 'blue-sea-powerbar-600a',
        }),
        node('powerBarPos', 'busbar', {
          label: 'Blue Sea PowerBar 600A',
          role: 'positive',
          rating: 600,
          presetId: 'blue-sea-powerbar-600a',
        }),
        node('dualBus', 'busbar', {
          label: 'Blue Sea DualBus Plus 150A',
          role: 'dual',
          rating: 150,
          presetId: 'blue-sea-dualbus-plus-150a',
        }),
      ].map((n) => [n.id, n])
    );
    const evalSwap = (connection: ReturnType<typeof conn>) =>
      evaluateConnection({
        connection,
        getNode: (id) => swapNodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      });

    // Negative PowerBar 600A: Minus erlaubt, Plus abgelehnt
    expect(evalSwap(conn('bat', 'powerBarNeg', 'minus', 'minus'))).toEqual({ allowed: true });
    expect(evalSwap(conn('bat', 'powerBarNeg', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });

    // Positive PowerBar 600A: Plus erlaubt, Minus abgelehnt
    expect(evalSwap(conn('bat', 'powerBarPos', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(evalSwap(conn('bat', 'powerBarPos', 'minus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });

    // Plus-PowerBar ↔ Minus-PowerBar bleibt Kurzschluss
    expect(evalSwap(conn('powerBarPos', 'powerBarNeg', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'busbar-short-circuit',
    });

    // DualBus Plus 150A (role: 'dual'): beide Pole erlaubt, Kreuzpolung weiter blockiert
    expect(evalSwap(conn('bat', 'dualBus', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(evalSwap(conn('bat', 'dualBus', 'minus', 'minus'))).toEqual({ allowed: true });
    expect(evalSwap(conn('bat', 'dualBus', 'plus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
  });

  it('Polarität kommt aus der Rollen-Tabelle, nicht aus dem Handle-Namen', () => {
    // `includes('plus')` machte aus Fantasie-Ids Pole: 'in-plus' galt als Plus.
    expect(check(conn('bat', 'con', 'plus', 'in-plus'))).toBe(false);
    expect(check(conn('bat', 'con', 'surplus', 'plus'))).toBe(false);
    // Die echten Handle-Ids der Bauteile bleiben erlaubt:
    expect(check(conn('bat', 'con', 'plus', 'plus'))).toBe(true);
    expect(check(conn('con', 'bat', 'minus', 'minus'))).toBe(true);
  });

  it('Solar bleibt an den Laderegler angebunden und trennt PV-Eingang von Batterie-Ausgang', () => {
    // Solar → MPPT PV-Eingang (target): erlaubt
    expect(check(conn('sol1', 'mppt', 'plus', 'plus'))).toBe(true);
    expect(check(conn('sol1', 'mppt', 'minus', 'minus'))).toBe(true);
    // MPPT Batterie-Ausgang (source) → Batterie/Verbraucher: erlaubt
    expect(check(conn('mppt', 'bat', 'plus', 'plus'))).toBe(true);
    expect(check(conn('mppt', 'bat', 'minus', 'minus'))).toBe(true);
    // Solar → MPPT-Ausgang (source→target umgekehrt) und Batterie/Last → MPPT PV-Eingang: blockiert
    expect(check(conn('mppt', 'sol1', 'plus', 'plus'))).toBe(false);
    expect(check(conn('mppt', 'sol1', 'minus', 'minus'))).toBe(false);
    expect(check(conn('bat', 'mppt', 'plus', 'plus'))).toBe(false);
    expect(check(conn('bat', 'mppt', 'minus', 'minus'))).toBe(false);
    expect(check(conn('con', 'mppt', 'plus', 'plus'))).toBe(false);
    // Alt-Typ charger bleibt als Fallback für Altdaten verbindbar
    expect(check(conn('sol1', 'legacyCharger', 'plus', 'plus'))).toBe(true);
    // AC-Ladegerät: Landstrom → ac_in (und Altplan plus) erlaubt, DC-Batterie → ac_in blockiert
    expect(check(conn('shore', 'acCharger', 'plus', 'ac_in'))).toBe(true);
    expect(check(conn('shore', 'acCharger', 'plus', 'plus'))).toBe(true);
    expect(check(conn('bat', 'acCharger', 'plus', 'ac_in'))).toBe(false);
    expect(check(conn('acCharger', 'bat', 'plus', 'plus'))).toBe(true);
    expect(check(conn('sol1', 'sol2', 'plus', 'minus'))).toBe(true); // String
    expect(check(conn('sol1', 'bat', 'plus', 'plus'))).toBe(false);
    expect(check(conn('sol1', 'shore', 'plus', 'plus'))).toBe(false); // Solar ↔ AC
  });

  it('erlaubt Batterie plus↔minus nur innerhalb derselben erklärten series-/series-parallel-Bank', () => {
    const seriesNodes = new Map<string, ConnectionNode>(
      [
        node('s1', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: '24V',
          bankTopology: 'series',
        }),
        node('s2', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: '24V',
          bankTopology: 'series',
        }),
        node('sp1', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        node('sp2', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        node('mixChem', 'battery', {
          chemistry: 'AGM',
          nominalVoltage: 12,
          bankId: '24V',
          bankTopology: 'series',
        }),
        node('mixVolt', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 24,
          bankId: '24V',
          bankTopology: 'series',
        }),
        node('otherBank', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: 'other',
          bankTopology: 'series',
        }),
        node('par1', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: 'par',
          bankTopology: 'parallel',
        }),
        node('par2', 'battery', {
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          bankId: 'par',
          bankTopology: 'parallel',
        }),
      ].map((n) => [n.id, n])
    );
    const checkSeries = (source: string, target: string, sH = 'plus', tH = 'minus') =>
      isConnectionAllowed({
        connection: conn(source, target, sH, tH),
        getNode: (id) => seriesNodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      });

    expect(checkSeries('s1', 's2', 'plus', 'minus')).toBe(true);
    expect(checkSeries('s1', 's2', 'minus', 'plus')).toBe(true);
    expect(checkSeries('sp1', 'sp2', 'plus', 'minus')).toBe(true);

    // Schutzregeln bleiben intakt:
    expect(checkSeries('s1', 'mixChem', 'plus', 'minus')).toBe(false);
    expect(checkSeries('s1', 'mixVolt', 'plus', 'minus')).toBe(false);
    expect(checkSeries('s1', 'otherBank', 'plus', 'minus')).toBe(false);
    expect(checkSeries('par1', 'par2', 'plus', 'minus')).toBe(false);
  });
});

describe('evaluateConnection — strukturierte Ablehnungsgründe', () => {
  const evalConn = (
    connection: ReturnType<typeof conn>,
    opts: Partial<{
      viewMode: 'electric' | 'water';
      activeEdges: {
        source: string;
        target: string;
        sourceHandle?: string | null;
        targetHandle?: string | null;
      }[];
    }> = {}
  ) =>
    evaluateConnection({
      connection,
      getNode: (id) => nodes.get(id),
      viewMode: opts.viewMode ?? 'electric',
      activeEdges: opts.activeEdges ?? [],
    });

  it('liefert { allowed: true } für zulässige Verbindungen', () => {
    expect(evalConn(conn('bat', 'con', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(evalConn(conn('sol1', 'mppt', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(evalConn(conn('fresh', 'pump'), { viewMode: 'water' })).toEqual({ allowed: true });
  });

  it('meldet fehlende Endpunkte als missing-endpoint', () => {
    expect(evalConn(conn('', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'missing-endpoint',
    });
    expect(evalConn(conn('bat', '', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'missing-endpoint',
    });
  });

  it('meldet Selbstschleifen als self-loop', () => {
    expect(evalConn(conn('bat', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'self-loop',
    });
  });

  it('meldet nicht vorhandene Knoten als unknown-node', () => {
    expect(evalConn(conn('bat', 'gibt-es-nicht', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'unknown-node',
    });
  });

  it('meldet nicht verbindbare oder modusfremde Knoten als non-connectable-node', () => {
    expect(evalConn(conn('roofwin', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'non-connectable-node',
    });
    expect(evalConn(conn('unknown', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'non-connectable-node',
    });
    expect(evalConn(conn('pump', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'non-connectable-node',
    });
    expect(evalConn(conn('bat', 'con', 'plus', 'plus'), { viewMode: 'water' })).toEqual({
      allowed: false,
      reason: 'non-connectable-node',
    });
  });

  it('meldet Grauwasser-Rückfluss aus Tank, Spüle oder Dusche als water-direction', () => {
    const graySources = ['gray', 'sink', 'shower'] as const;
    const nonGrayTargets = [
      'fresh',
      'pump',
      'accumulator',
      'preFilter',
      'boiler',
      'mixingValve',
      'drinkingFilter',
      'frostDrain',
      'sink2',
      'shower2',
    ] as const;

    for (const source of graySources) {
      for (const target of nonGrayTargets) {
        expect(evalConn(conn(source, target), { viewMode: 'water' }), `${source} -> ${target}`).toEqual({
          allowed: false,
          reason: 'water-direction',
        });
      }
      expect(evalConn(conn(source, 'gray2'), { viewMode: 'water' }), `${source} -> gray2`).toEqual({
        allowed: true,
      });
    }
  });

  it('meldet AC/DC-Mischung als ac-dc-mismatch', () => {
    expect(evalConn(conn('shore', 'con', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'ac-dc-mismatch',
    });
    expect(evalConn(conn('bat', 'c230', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'ac-dc-mismatch',
    });
    expect(evalConn(conn('sol1', 'shore', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'ac-dc-mismatch',
    });
  });

  it('meldet vertauschte DC-Polung als polarity-mismatch', () => {
    expect(evalConn(conn('bat', 'con', 'plus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(evalConn(conn('bat', 'bat2', 'plus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
  });

  it('meldet direkte Solar-Verbindungen ohne Laderegler als solar-requires-mppt', () => {
    expect(evalConn(conn('sol1', 'bat', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'solar-requires-mppt',
    });
    expect(evalConn(conn('con', 'sol1', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'solar-requires-mppt',
    });
  });

  it('meldet inkompatible Batterie-Chemien als incompatible-battery-chemistry', () => {
    expect(evalConn(conn('lifelife', 'agm', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'incompatible-battery-chemistry',
    });
  });

  it('meldet ungleiche Nennspannungen bei parallelen Batterien als incompatible-battery-voltage', () => {
    const voltageNodes = new Map<string, ConnectionNode>([
      ['b12', node('b12', 'battery', { chemistry: 'LiFePO4', nominalVoltage: 12.8 })],
      ['b12b', node('b12b', 'battery', { chemistry: 'LiFePO4', nominalVoltage: 12.8 })],
      ['b24', node('b24', 'battery', { chemistry: 'LiFePO4', nominalVoltage: 25.6 })],
      ['b24agm', node('b24agm', 'battery', { chemistry: 'AGM', nominalVoltage: 24 })],
    ]);
    const evalV = (c: ReturnType<typeof conn>) =>
      evaluateConnection({
        connection: c,
        getNode: (id) => voltageNodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      });

    // 12,8 V LiFePO4 ‖ 25,6 V LiFePO4 → blockiert als incompatible-battery-voltage
    expect(evalV(conn('b12', 'b24', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'incompatible-battery-voltage',
    });
    expect(evalV(conn('b12', 'b24', 'minus', 'minus'))).toEqual({
      allowed: false,
      reason: 'incompatible-battery-voltage',
    });

    // Gleiche Nennspannung + gleiche Chemie + gleiche Polarität → erlaubt
    expect(evalV(conn('b12', 'b12b', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(evalV(conn('b12', 'b12b', 'minus', 'minus'))).toEqual({ allowed: true });

    // Bei abweichender Chemie bleibt incompatible-battery-chemistry vorrangig
    expect(evalV(conn('b12', 'b24agm', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'incompatible-battery-chemistry',
    });
  });

  it('meldet Plus-Schiene ↔ Minus-Schiene als busbar-short-circuit', () => {
    expect(evalConn(conn('plusRail', 'minusRail', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'busbar-short-circuit',
    });
  });

  it('meldet identische bestehende Kanten als duplicate-edge', () => {
    const existing = [{ source: 'bat', target: 'con', sourceHandle: 'plus', targetHandle: 'plus' }];
    expect(evalConn(conn('bat', 'con', 'plus', 'plus'), { activeEdges: existing })).toEqual({
      allowed: false,
      reason: 'duplicate-edge',
    });
  });

  it('erzwingt Einpoligkeit an Shunt (nur Minus), Sicherung (nur Plus) und typisierter Sammelschiene', () => {
    const spNodes = new Map<string, ConnectionNode>([
      ['bat', node('bat', 'battery', { chemistry: 'LiFePO4' })],
      ['con', node('con', 'consumer')],
      ['shunt', node('shunt', 'shunt')],
      ['fuse', node('fuse', 'fuse')],
      ['plusRail', node('plusRail', 'busbar', { role: 'positive' })],
      ['minusRail', node('minusRail', 'busbar', { role: 'negative' })],
      ['legacyRail', node('legacyRail', 'busbar', {})],
    ]);
    const checkSp = (c: ReturnType<typeof conn>) =>
      evaluateConnection({
        connection: c,
        getNode: (id) => spNodes.get(id),
        viewMode: 'electric',
        activeEdges: [],
      });

    // Shunt: nur Minus erlaubt, Plus abgelehnt
    expect(checkSp(conn('bat', 'shunt', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('shunt', 'con', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('bat', 'shunt', 'minus', 'minus'))).toEqual({ allowed: true });
    expect(checkSp(conn('shunt', 'minusRail', 'minus', 'minus'))).toEqual({ allowed: true });

    // Sicherungskasten: nur Plus erlaubt, Minus abgelehnt
    expect(checkSp(conn('minusRail', 'fuse', 'minus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('fuse', 'con', 'minus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('plusRail', 'fuse', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(checkSp(conn('fuse', 'con', 'plus', 'plus'))).toEqual({ allowed: true });

    // Typisierte Sammelschiene: nur eigene Polarität erlaubt
    expect(checkSp(conn('bat', 'plusRail', 'minus', 'minus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('minusRail', 'con', 'plus', 'plus'))).toEqual({
      allowed: false,
      reason: 'polarity-mismatch',
    });
    expect(checkSp(conn('bat', 'plusRail', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(checkSp(conn('minusRail', 'con', 'minus', 'minus'))).toEqual({ allowed: true });

    // Untypisierte Alt-Sammelschiene bleibt verbindbar, bis eine Rolle gewählt wird
    expect(checkSp(conn('bat', 'legacyRail', 'plus', 'plus'))).toEqual({ allowed: true });
    expect(checkSp(conn('bat', 'legacyRail', 'minus', 'minus'))).toEqual({ allowed: true });
  });

  describe('230-V-Rückspeiseschutz (ac-dual-source-backfeed)', () => {
    const acNodes = new Map<string, ConnectionNode>([
      ['shore', node('shore', 'shorePower')],
      ['inv', node('inv', 'inverter')],
      ['combi', node('combi', 'inverter', { hasTransferSwitch: true })],
      ['atsOk', node('atsOk', 'transferSwitch', { interlocked: true, transferSwitchAmps: 16 })],
      ['atsOpen', node('atsOpen', 'transferSwitch', { interlocked: false, transferSwitchAmps: 16 })],
      ['atsOmitted', node('atsOmitted', 'transferSwitch', { transferSwitchAmps: 16 })],
      ['acCharger', node('acCharger', 'acBatteryCharger')],
      ['tv', node('tv', 'consumer230v')],
      ['tv2', node('tv2', 'consumer230v')],
    ]);

    const evalAc = (
      c: ReturnType<typeof conn>,
      activeEdges: Array<{
        source: string;
        target: string;
        sourceHandle?: string | null;
        targetHandle?: string | null;
      }> = []
    ) =>
      evaluateConnection({
        connection: c,
        getNode: (id) => acNodes.get(id),
        viewMode: 'electric',
        activeEdges,
      });

    it('blockiert shorePower + inverter direkt am selben consumer230v als ac-dual-source-backfeed', () => {
      const existing = [{ source: 'shore', target: 'tv', sourceHandle: 'plus', targetHandle: 'plus' }];
      expect(evalAc(conn('inv', 'tv', 'plus', 'plus'), existing)).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
    });

    it('blockiert shorePower + inverter am selben acBatteryCharger und direkte AC-Quellen-Kopplung', () => {
      const existing = [
        { source: 'shore', target: 'acCharger', sourceHandle: 'plus', targetHandle: 'ac_in' },
      ];
      expect(evalAc(conn('inv', 'acCharger', 'plus', 'ac_in'), existing)).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
      // Direkte Kopplung Wechselrichter-Ausgang → Landstrom
      expect(evalAc(conn('inv', 'shore', 'plus', 'plus'), [])).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
    });

    it('blockiert zweite AC-Quelle an nicht verriegelter oder unkonfigurierter transferSwitch', () => {
      expect(
        evalAc(conn('inv', 'atsOpen', 'plus', 'ac_inv_in'), [
          { source: 'shore', target: 'atsOpen', sourceHandle: 'plus', targetHandle: 'ac_shore_in' },
        ])
      ).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });

      expect(
        evalAc(conn('inv', 'atsOmitted', 'plus', 'ac_inv_in'), [
          { source: 'shore', target: 'atsOmitted', sourceHandle: 'plus', targetHandle: 'ac_shore_in' },
        ])
      ).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
    });

    it('erlaubt verriegelte transferSwitch (interlocked: true) zwischen shorePower, inverter und consumer230v', () => {
      const e1 = { source: 'shore', target: 'atsOk', sourceHandle: 'plus', targetHandle: 'ac_shore_in' };
      const e2 = { source: 'inv', target: 'atsOk', sourceHandle: 'plus', targetHandle: 'ac_inv_in' };
      expect(evalAc(conn('inv', 'atsOk', 'plus', 'ac_inv_in'), [e1])).toEqual({ allowed: true });
      expect(evalAc(conn('atsOk', 'tv', 'ac_out', 'plus'), [e1, e2])).toEqual({ allowed: true });
    });

    it('blockiert zwei Quellen an derselben Eingangsklemme und Rückspeisung auf ac_out einer verriegelten transferSwitch', () => {
      // 1. Zweite Quelle auf atsOk:ac_shore_in
      expect(
        evalAc(conn('inv', 'atsOk', 'plus', 'ac_shore_in'), [
          { source: 'shore', target: 'atsOk', sourceHandle: 'plus', targetHandle: 'ac_shore_in' },
        ])
      ).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });

      // 2. Zweite Quelle auf atsOk:ac_inv_in
      expect(
        evalAc(conn('shore', 'atsOk', 'plus', 'ac_inv_in'), [
          { source: 'inv', target: 'atsOk', sourceHandle: 'plus', targetHandle: 'ac_inv_in' },
        ])
      ).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });

      // 3. Externe Quelle rückgespeist auf atsOk:ac_out
      expect(evalAc(conn('shore', 'atsOk', 'plus', 'ac_out'), [])).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
      expect(evalAc(conn('inv', 'atsOk', 'plus', 'ac_out'), [])).toEqual({
        allowed: false,
        reason: 'ac-dual-source-backfeed',
      });
    });

    it('erlaubt Kombi-Wechselrichter mit Landstrom am ac_in und 230-V-Verbraucher am Ausgang', () => {
      const e1 = { source: 'shore', target: 'combi', sourceHandle: 'plus', targetHandle: 'ac_in' };
      expect(evalAc(conn('shore', 'combi', 'plus', 'ac_in'), [])).toEqual({ allowed: true });
      expect(evalAc(conn('combi', 'tv', 'plus', 'plus'), [e1])).toEqual({ allowed: true });
    });

    it('erlaubt getrennte 230-V-Stromkreise (shorePower → tv, inverter → tv2)', () => {
      const existing = [{ source: 'shore', target: 'tv', sourceHandle: 'plus', targetHandle: 'plus' }];
      expect(evalAc(conn('inv', 'tv2', 'plus', 'plus'), existing)).toEqual({ allowed: true });
    });

    it('ignoreEdgeId schließt die verschobene Kante aus Duplikat- und AC-Backfeed-Prüfungen aus', () => {
      const existing = [
        { id: 'e-ac-1', source: 'shore', target: 'tv', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      // Ohne ignoreEdgeId gilt dieselbe Verbindung als Duplikat
      expect(
        evaluateConnection({
          connection: conn('shore', 'tv', 'plus', 'plus'),
          getNode: (id) => acNodes.get(id),
          viewMode: 'electric',
          activeEdges: existing,
        })
      ).toEqual({ allowed: false, reason: 'duplicate-edge' });

      // Mit ignoreEdgeId wird die bewegte Kante beim Rückfall auf denselben Anschluss nicht blockiert
      expect(
        evaluateConnection({
          connection: conn('shore', 'tv', 'plus', 'plus'),
          getNode: (id) => acNodes.get(id),
          viewMode: 'electric',
          activeEdges: existing,
          ignoreEdgeId: 'e-ac-1',
        })
      ).toEqual({ allowed: true });

      // Umhängen einer AC-Leitung auf eine andere AC-Quelle (shore → tv wird zu inv → tv)
      // darf keinen falschen ac-dual-source-backfeed gegen sich selbst auslösen
      expect(
        evaluateConnection({
          connection: conn('inv', 'tv', 'plus', 'plus'),
          getNode: (id) => acNodes.get(id),
          viewMode: 'electric',
          activeEdges: existing,
          ignoreEdgeId: 'e-ac-1',
        })
      ).toEqual({ allowed: true });

      // Besteht eine WEITERE AC-Quelle am selben Verbraucher, bleibt der echte Backfeed blockiert
      const withSecondEdge = [
        { id: 'e-ac-1', source: 'shore', target: 'tv2', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e-ac-2', source: 'shore', target: 'tv', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      expect(
        evaluateConnection({
          connection: conn('inv', 'tv', 'plus', 'plus'),
          getNode: (id) => acNodes.get(id),
          viewMode: 'electric',
          activeEdges: withSecondEdge,
          ignoreEdgeId: 'e-ac-1',
        })
      ).toEqual({ allowed: false, reason: 'ac-dual-source-backfeed' });
    });
  });
});
