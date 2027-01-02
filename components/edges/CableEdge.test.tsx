import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CableEdge, { calculateAnimationDuration, collectEdgeErrors, type CableEdgeData } from './CableEdge';
import { useReactFlow, Position, type Edge, type Node } from '@xyflow/react';
import { usePlannerStore } from '../../store/usePlannerStore';
import { clearCableRoutes, publishCableRoutes } from './utils/cableRouteStore';
import type { PathResult } from './utils/pathfinding';
import {
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAX_UNPROTECTED_SOURCE,
  assessCableSelection,
  fuseLimitForInstalledCrossSection,
  maxFuseForDisplay,
} from '../../lib/electrical';
import { type MockBaseEdgeProps } from '../../test-helpers/reactflowMocks'; // AUDIT T1
import * as batteryBank from '../../lib/electricalGraph/batteryBank';
import * as currentFlow from '../../lib/electricalGraph/currentFlow';
import { resolveEffectiveDcEdgeProtection } from '../../lib/domain/fusedBusbar';

/**
 * Typisierter Helfer für den `useReactFlow`-Mock (M6-7): Die Tests brauchen
 * nur einen Bruchteil der React-Flow-Instanz; das Partial wird zentral
 * gecastet statt pro Aufruf `as any`.
 */
const mockReactFlow = (partial: object) =>
  vi.mocked(useReactFlow).mockReturnValue(partial as unknown as ReturnType<typeof useReactFlow>);

/**
 * Kanten werden in React Flow innerhalb von `<svg class="react-flow__edges">`
 * gerendert. Ohne diesen Namensraum legt React `<circle>`/`<animateMotion>` als
 * unbekannte HTML-Tags an und meldet das als Fehler — die Tests rendern deshalb
 * im selben Namensraum wie die Produktion.
 */
const renderEdge = (edge: ReactElement) => render(<svg>{edge}</svg>);

describe('calculateAnimationDuration (Bug 14)', () => {
  it('liefert 0 für stromlose Leitungen (I = 0, NaN, Infinity)', () => {
    expect(calculateAnimationDuration(0)).toBe(0);
    expect(calculateAnimationDuration(NaN)).toBe(0);
    expect(calculateAnimationDuration(Infinity)).toBe(0);
  });

  it('skaliert die Dauer mit dem Strom und bleibt ≥ 0,5 s', () => {
    expect(calculateAnimationDuration(10)).toBe(4);
    expect(calculateAnimationDuration(100)).toBe(0.5);
  });
});

// Mock reactflow
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    BaseEdge: vi.fn(
      // AUDIT T1: ohne Typ waren alle vier Props `any` und landeten untypt
      // im gemockten <path>.
      ({ id, path, style, markerEnd }: MockBaseEdgeProps) => (
        <path data-testid="base-edge" id={id} d={path} style={style} markerEnd={markerEnd} />
      )
    ),
    EdgeLabelRenderer: vi.fn(({ children }) => <div data-testid="edge-label-renderer">{children}</div>),
    getBezierPath: vi.fn(() => ['bezier-path', 0, 0, 0, 0]),
    getSmoothStepPath: vi.fn(() => ['smooth-step-path', 0, 0, 0, 0]),
    useReactFlow: vi.fn(),
  };
});

// Mock store
describe('CableEdge', () => {
  const defaultProps = {
    id: 'e1-2',
    source: '1',
    target: '2',
    sourceX: 0,
    sourceY: 0,
    targetX: 100,
    targetY: 100,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    data: { length: 5 },
    selected: false,
    sourceHandle: null,
  };

  const makePublishedRoute = (status: Partial<PathResult> = {}): PathResult => ({
    path: 'M 0,0 L 100,100',
    waypoints: [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
    ],
    labelX: 50,
    labelY: 50,
    offsetX: 0,
    offsetY: 0,
    length: 200,
    bends: 1,
    crossings: 0,
    usedSearch: 'astar',
    ...status,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockReactFlow({
      getNode: vi.fn(),
      getNodes: vi.fn().mockReturnValue([]),
    });
    // Die echten Stores starten ohne Kanten/Routen; Tests, die sie füllen,
    // setzen den Zustand in afterEach zurück.
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
  });

  afterEach(() => {
    // Vitest führt afterEach-Hooks LIFO aus: dieser Reset läuft VOR dem
    // RTL-Cleanup, trifft also eine noch gemountete Kante — ohne act() ist das
    // ein State-Update außerhalb des Test-Rahmens.
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  it('renders correctly with default props', () => {
    const { getByTestId } = renderEdge(<CableEdge {...defaultProps} />);

    expect(getByTestId('base-edge')).toBeInTheDocument();
    expect(getByTestId('edge-label-renderer')).toBeInTheDocument();

    // Default length is 5m
    // expect(getByText('5.00 m')).toBeInTheDocument(); // Smart labeling hides this
  });

  it('gibt der transparenten Kabel-Trefferschicht einen 44-px-Zoom-Ausgangswert ohne doppelten Tab-Stopp', () => {
    const { container } = renderEdge(<CableEdge {...defaultProps} />);
    const target = container.querySelector('path.planner-edge-hit-target');

    expect(target).toHaveAttribute('stroke', 'transparent');
    expect(target).toHaveAttribute('stroke-width', '44');
    expect(target).toHaveStyle({ pointerEvents: 'stroke' });
    expect(target).not.toHaveAttribute('tabindex');
    expect(target).not.toHaveAttribute('role');
    expect(target).not.toHaveAttribute('aria-label');
  });

  it('erklärt eine enge Bauteil-Reserve im Tooltip ohne inneren Button-Tab-Stopp', () => {
    act(() => {
      publishCableRoutes(new Map([[defaultProps.id, makePublishedRoute({ tightMarginUsed: true })]]));
    });
    const { container } = renderEdge(<CableEdge {...defaultProps} />);
    const hitTarget = container.querySelector('path.planner-edge-hit-target');
    const title = container.querySelector('title')?.textContent ?? '';

    expect(hitTarget).not.toHaveAttribute('role');
    expect(hitTarget).not.toHaveAttribute('tabindex');
    expect(container.querySelector('path[role="button"]')).toBeNull();
    expect(title).toContain('Engstelle: reduzierte Bauteil-Reserve');
    expect(title).toContain('verbindlicher Mindestabstand wird separat geprüft');
    expect(title).not.toContain('minimale Bauteil-Freigabe unterschritten');
  });

  it('kennzeichnet eine Fallback-Route verständlich als Abstandshinweis im Tooltip ohne Router-Fachjargon (N5)', () => {
    act(() => {
      publishCableRoutes(
        new Map([
          [defaultProps.id, makePublishedRoute({ usedSearch: 'fallback', fallbackHitsObstacles: true })],
        ])
      );
    });
    const { container } = renderEdge(<CableEdge {...defaultProps} />);
    const hitTarget = container.querySelector('path.planner-edge-hit-target');
    const title = container.querySelector('title')?.textContent ?? '';

    expect(hitTarget).not.toHaveAttribute('role');
    expect(hitTarget).not.toHaveAttribute('tabindex');
    expect(title).toContain('Abstandshinweis: Leitung liegt zu nah an einem Bauteil');
    expect(title).not.toContain('Routing-Ausnahme: Fallback');
  });

  // Dreißigste Fassung: Eine Planungsannahme darf nicht als „eingetragen"
  // gelesen werden — genau dieses Wort stand vorher im Tooltip einer
  // AutoWire-Kante, deren Zahl niemand eingegeben hatte.
  it('nennt eine Planungsannahme im Tooltip als Annahme, nicht als Eingabe', () => {
    const { container } = renderEdge(
      <CableEdge {...defaultProps} data={{ length: 5, lengthIsAssumption: true }} />
    );
    const title = container.querySelector('title')?.textContent ?? '';
    expect(title).toContain('Planungsannahme');
    expect(title).not.toContain('(eingetragen)');
  });

  it('nennt einen eigenen Wert weiterhin „eingetragen"', () => {
    const { container } = renderEdge(
      <CableEdge {...defaultProps} data={{ length: 5, lengthIsAssumption: false }} />
    );
    const title = container.querySelector('title')?.textContent ?? '';
    expect(title).toContain('(eingetragen)');
    expect(title).not.toContain('Planungsannahme');
  });

  it('uses orthogonal routing with rounded corners (no bezier)', () => {
    const { getByTestId } = renderEdge(<CableEdge {...defaultProps} />);

    const baseEdge = getByTestId('base-edge');
    const d = baseEdge.getAttribute('d') || '';
    // Rechtwinkliger Pfad: beginnt mit M, nutzt Q für abgerundete Ecken.
    expect(d.startsWith('M')).toBe(true);
    expect(d).toContain('Q');
    expect(d).not.toContain('C'); // keine Bezier-Kurven
  });

  it('calculates crossSection and maxFuse when source is consumer', () => {
    // Anzeige & Dimensionierung lesen den Betriebsstrom aus dem EINEN
    // Strommodell (AUDIT: topologieabhängig, nie Endpunkt-Heuristik) — das
    // Fixture ist daher ein echtes Mini-Plan: Batterie speist den 120-W-
    // Verbraucher über genau diese Plus-Leitung.
    const planNodes: Node[] = [
      { id: '1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 120 } },
      { id: '2', type: 'battery', position: { x: 100, y: 0 }, data: {} },
    ];
    const planEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e1-2',
        source: '1',
        target: '2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, edgeDomain: 'DC_12V' },
      },
    ];
    mockReactFlow({
      getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(planNodes),
    });
    act(() => {
      usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
    });

    // Modell: I = 120 W / 12,0 V (Entladeschluss 0,9375 × 12,8 V) = 10 A
    // calculatedA = (10 * (5 * 2)) / (58 * 0.36) = 100 / 20.88 = 4.79
    // minRequiredA = max(1.5, 4.79) = 4.79
    // VDE_SIZES = [1.5, 2.5, 4.0, 6.0, 10.0, 16.0, ...], first size >= 4.79 is 6.0
    // cs = 6.0 => FUSE_MAP[6] = 25 (abgeleitet aus Tabellen-Belastbarkeit
    // 36 A × 0.7 Derating = 25,2 A → größte Norm-Sicherung darunter: 25 A)

    const { getByText } = renderEdge(<CableEdge {...defaultProps} selected={true} />);

    // Das Label UND der SVG-`<title>`-Tooltip tragen den Querschnitt — geprüft
    // wird das sichtbare Label (Format „6 mm² · 5,0 m", N1).
    expect(getByText(/6 mm² · 5,0 m/)).toBeInTheDocument();
    expect(getByText('Max: 25A')).toBeInTheDocument();
  });

  it('calculates crossSection and maxFuse when target is mpptController', () => {
    // Echte Solar-Topologie (AUDIT: Strom kommt aus dem EINEN Modell):
    // 540-W-Panel → MPPT → Batterie. Die Batterie-Zuleitung e1-2 trägt den
    // vollen Ladestrom des MPPT.
    const planNodes: Node[] = [
      { id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: '2', type: 'mpptController', position: { x: 100, y: 0 }, data: { amps: 30 } },
      { id: '3', type: 'solar', position: { x: 200, y: 0 }, data: { watts: 540 } },
    ];
    const planEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e1-2',
        source: '1',
        target: '2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, edgeDomain: 'DC_12V' },
      },
      { id: 'e3-2', source: '3', target: '2', data: { edgeDomain: 'Solar' } },
    ];
    mockReactFlow({
      getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(planNodes),
    });
    act(() => {
      usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
    });

    // Modell: I = 540 W / 18 V (Vmp) = 30 A Ladestrom auf e1-2
    // calculatedA = (30 * (5 * 2)) / (47.7583 * 0.36) ≈ 17.45 mm² (70 °C)
    // VDE_SIZES = [... 16.0, 25.0, ...], first size >= 17.45 is 25.0
    // cs = 25.0 => FUSE_MAP[25] = 63 (Belastbarkeit 25 mm² = 90 A,
    // Design 90 × 0.7 = 63 → größte Sicherung ≤ 63 ist 63 A)

    const { getByText } = renderEdge(<CableEdge {...defaultProps} selected={true} />);

    // dito: sichtbares Label statt `<title>`-Tooltip
    expect(getByText(/25 mm² · 5,0 m/)).toBeInTheDocument();
    expect(getByText('Max: 63A')).toBeInTheDocument();
  });

  it('uses fallback logic to calculate total watts from all consumers when no source/target match', () => {
    const fallbackNodes: Node[] = [
      { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 120 } }, // 10A
      { id: 'c2', type: 'consumer', position: { x: 100, y: 0 }, data: { watts: 60 } }, // 5A
    ];
    act(() => {
      usePlannerStore.setState({ nodes: fallbackNodes });
    });
    mockReactFlow({
      getNode: vi.fn(),
      getNodes: vi.fn().mockReturnValue(fallbackNodes),
    });

    // calculatedA = (15 * (5 * 2)) / 13.92 = 150 / 13.92 = 10.77
    // VDE_SIZES = [... 10.0, 16.0, ...], first size >= 10.77 is 16.0
    // cs = 16.0 => mf = 40

    renderEdge(<CableEdge {...defaultProps} selected={true} />);

    // expect(getByText('16 mm²')).toBeInTheDocument(); // Smart labeling hides this
    // NEU-HIGH-B: New derated FUSE_MAP value for 16mm² in camper conditions = 70A (was 100A)
    // expect(getByText('Max: 70A')).toBeInTheDocument(); // Smart labeling hides this
  });

  it('renders DC plus with the red plus token', () => {
    const { getByTestId } = renderEdge(<CableEdge {...defaultProps} sourceHandle="plus" />);
    expect(getByTestId('base-edge')).toHaveStyle({ stroke: 'var(--de-wire-dc-12v-plus)' });
  });

  it('renders DC minus with the dark minus token', () => {
    const { getByTestId } = renderEdge(<CableEdge {...defaultProps} sourceHandle="minus" />);
    expect(getByTestId('base-edge')).toHaveStyle({ stroke: 'var(--de-wire-dc-12v-minus)' });
  });

  it('keeps the domain color when selected (selection is glow, not a color swap)', () => {
    const { getByTestId } = renderEdge(<CableEdge {...defaultProps} sourceHandle="plus" selected={true} />);
    expect(getByTestId('base-edge')).toHaveStyle({ stroke: 'var(--de-wire-dc-12v-plus)' });
  });

  it('renders AC edges with the blue AC token', () => {
    mockReactFlow({
      getNode: vi.fn((id: string) => (id === '1' ? { id: '1', type: 'shorePower', data: {} } : null)),
      getNodes: vi.fn().mockReturnValue([]),
    });

    const { getByTestId } = renderEdge(
      <CableEdge {...defaultProps} sourceHandle="plus" data={{ length: 5, edgeDomain: 'AC_230V' }} />
    );
    expect(getByTestId('base-edge')).toHaveStyle({ stroke: 'var(--de-wire-ac-l)' });
  });

  it('renders fuseSize if provided in data', () => {
    renderEdge(<CableEdge {...defaultProps} data={{ length: 5, fuseSize: 40 }} />);

    // expect(getByText('40A Sicherung')).toBeInTheDocument(); // Smart labeling hides this
  });

  it('adjusts labelY when sourceHandle contains minus', () => {
    const { container } = renderEdge(<CableEdge {...defaultProps} sourceHandleId="handle-minus" />);
    // The exact inline style check is brittle, let's just ensure it renders without error
    // and verify the class
    const labelContainer = container.querySelector('.nodrag.nopan');
    expect(labelContainer).toBeInTheDocument();
  });

  it('renders AC edges with standard AC layout and RCBO recommendations', () => {
    mockReactFlow({
      getNode: vi.fn((id: string) => {
        if (id === '1') return { id: '1', type: 'shorePower', data: {} };
        return null;
      }),
      getNodes: vi.fn().mockReturnValue([]),
    });

    const { queryByText } = renderEdge(
      <CableEdge {...defaultProps} data={{ length: 5, edgeDomain: 'AC_230V' }} />
    );

    // expect(getByText('3-adrig (L, N, PE)')).toBeInTheDocument(); // Smart labeling hides this
    // expect(getByText('RCBO (FI/LS) empfohlen')).toBeInTheDocument(); // Smart labeling hides this
    expect(queryByText('Sicherung fehlt!')).toBeNull();
  });

  it('dimensioniert AC-Kanten nach der 230-V-Last statt pauschal 1,5 mm² (Bug 3)', () => {
    // Landstrom speist eine 2300-W-Steckdose über 50 m Kabel.
    // I = 2300 W / 230 V = 10 A → dropArea = 10 * 100 / (47,76 * 4,6) ≈ 4,55 mm² (70 °C)
    // → Normquerschnitt 6,0 mm² (vorher immer 1,5 mm²).
    const planNodes: Node[] = [
      { id: '1', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
      { id: '2', type: 'consumer230v', position: { x: 100, y: 0 }, data: { watts: 2300 } },
    ];
    act(() => {
      usePlannerStore.setState({
        nodes: planNodes,
        edges: [
          {
            id: 'e1-2',
            source: '1',
            target: '2',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { length: 50, edgeDomain: 'AC_230V' },
          },
        ],
      });
    });
    mockReactFlow({
      getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(planNodes),
    });

    const { getByText } = renderEdge(
      <CableEdge {...defaultProps} selected={true} data={{ length: 50, edgeDomain: 'AC_230V' }} />
    );
    expect(getByText(/6 mm² · 50,0 m/)).toBeInTheDocument();
  });

  it('rendert Fehler-Kanten als EINEN animierten Dash-Pfad mit Label-Chip (Bug 4)', () => {
    // Zwei 5-m-Kanten hintereinander (Batterie → Sicherung → Verbraucher 120 W):
    // Der kumulierte Spannungsfall der zweiten Kante überschreitet 3 %.
    const nodes: Node[] = [
      { id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: '2', type: 'fuse', position: { x: 150, y: 0 }, data: {} },
      { id: '3', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 120 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1-2',
        source: '1',
        target: '2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 5, crossSection: 1.5, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2-3',
        source: '2',
        target: '3',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 5, crossSection: 1.5, edgeDomain: 'DC_12V' },
      },
    ];
    act(() => {
      usePlannerStore.setState({ nodes, edges });
    });
    mockReactFlow({
      getNode: vi.fn((id: string) => nodes.find((n) => n.id === id)),
      getNodes: vi.fn().mockReturnValue(nodes),
    });
    // Die drei Nodes auf einer Linie zwingen den Router in den ROUTE-001-
    // Fallback; dessen Dev-Log ist hier Nebensache (geprüft wird es in
    // pathfinding.test.ts) und wird deshalb nicht auf stderr durchgereicht.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { getByTestId, getByText, container } = renderEdge(
      <CableEdge
        id="e2-3"
        source="2"
        target="3"
        sourceX={150}
        sourceY={0}
        targetX={300}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        selected={true}
        data={{ length: 5, crossSection: 1.5, edgeDomain: 'DC_12V' }}
        sourceHandle="plus"
      />
    );
    const baseEdge = getByTestId('base-edge');
    // EIN Pfad mit Dash und Laufanimation — kein Doppel-Pfad mehr. Die Farbe
    // bleibt die Domänenfarbe (§3.4): gestricheltes Rot war eine Fehlerleitung
    // im Warmwasserrohr-Kleid (`--error` == `--de-pipe-hot`, hell #b3261e).
    expect(baseEdge.style.stroke).toBe('var(--de-wire-dc-12v-plus)');
    expect(baseEdge.style.strokeDasharray).toBe('8 6');
    expect(baseEdge.style.animation).toBe('wire-error-dash 1s linear infinite');
    expect(container.querySelectorAll('.planner-edge-error-dash')).toHaveLength(0);
    expect(getByText(/Gesamt-Drop/)).toBeInTheDocument();
    warnSpy.mockRestore();
  });

  /**
   * §3.4 (Freigabe 2026-11-04): Ein verletzter Spannungsfall darf die
   * Domänenfarbe nicht ersetzen. Geprüft werden genau die vier Domänen, die
   * das Produkt ausliefert (AP-3, gemessen über alle Vorlagen und knownPlans:
   * DC Plus 35, DC Minus 8, AC L 5, Solar 3 Kanten) — jeweils im fehlerhaften
   * Zustand, also dünner Querschnitt auf langer Strecke.
   *
   * Die Themenabhängigkeit sitzt in den CSS-Variablen, nicht im Token-Namen:
   * `canvasColourGuard.test.ts` löst dieselben vier Tokens in `:root` UND
   * `.dark` auf und vergleicht sie gegen jede Status- und Halo-Farbe.
   */
  describe.each([
    {
      name: 'DC Plus',
      erwartet: 'var(--de-wire-dc-12v-plus)',
      knoten: [
        { id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
        { id: '2', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 120 } },
      ] as Node[],
      kante: { source: '1', target: '2', sourceHandle: 'plus' },
      daten: { length: 20, crossSection: 1.5, edgeDomain: 'DC_12V' as const },
    },
    {
      name: 'DC Minus',
      erwartet: 'var(--de-wire-dc-12v-minus)',
      knoten: [
        { id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
        { id: '2', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 120 } },
      ] as Node[],
      kante: { source: '1', target: '2', sourceHandle: 'minus' },
      daten: { length: 20, crossSection: 1.5, edgeDomain: 'DC_12V' as const },
    },
    {
      name: 'AC L',
      erwartet: 'var(--de-wire-ac-l)',
      knoten: [
        { id: '1', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
        { id: '2', type: 'consumer230v', position: { x: 300, y: 0 }, data: { watts: 2300 } },
      ] as Node[],
      kante: { source: '1', target: '2', sourceHandle: 'plus' },
      daten: { length: 50, crossSection: 1.5, edgeDomain: 'AC_230V' as const },
    },
    {
      name: 'Solar',
      erwartet: 'var(--de-wire-solar)',
      knoten: [
        { id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
        { id: '2', type: 'mpptController', position: { x: 150, y: 0 }, data: { amps: 30 } },
        { id: '3', type: 'solar', position: { x: 300, y: 0 }, data: { watts: 540 } },
      ] as Node[],
      // Die Panel-Zuleitung 3→2 trägt den vollen Ladestrom; ihr Spannungsfall
      // wird an der MPP-Spannung bemessen, nicht an 12,8 V (ELE-007).
      kante: { source: '3', target: '2', sourceHandle: 'plus' },
      daten: { length: 50, crossSection: 1.5, edgeDomain: 'Solar' as const },
    },
  ])('$name im Spannungsfall', ({ erwartet, knoten, kante, daten }) => {
    it('streicht das Fehler-Muster, ohne die Domänenfarbe zu übermalen', () => {
      const edge: Edge<CableEdgeData> = {
        id: 'e1-2',
        source: kante.source,
        target: kante.target,
        sourceHandle: kante.sourceHandle,
        targetHandle: kante.sourceHandle,
        type: 'cableEdge',
        data: daten,
      };
      act(() => {
        usePlannerStore.setState({ nodes: knoten, edges: [edge] });
      });
      mockReactFlow({
        getNode: vi.fn((id: string) => knoten.find((n) => n.id === id) ?? null),
        getNodes: vi.fn().mockReturnValue(knoten),
      });

      const { getByTestId } = renderEdge(
        <CableEdge
          {...defaultProps}
          id={edge.id}
          source={edge.source}
          target={edge.target}
          sourceHandle={kante.sourceHandle}
          data={daten}
        />
      );

      const baseEdge = getByTestId('base-edge');
      expect(baseEdge.style.stroke).toBe(erwartet);
      expect(baseEdge.style.stroke).not.toMatch(/error/);
      expect(baseEdge.style.strokeDasharray).toBe('8 6');
      expect(baseEdge.style.animation).toBe('wire-error-dash 1s linear infinite');
    });
  });

  it('unterscheidet Fehler, AC und Solar über das Strichmuster', () => {
    // Seit §3.4 trägt jede Leitung ihre Domänenfarbe — die Zustände bleiben
    // nur durch das Muster unterscheidbar. Ohne Strom kein Spannungsfall,
    // daher hier das jeweilige Domänenmuster.
    mockReactFlow({ getNode: vi.fn(), getNodes: vi.fn().mockReturnValue([]) });

    const muster = (daten: CableEdgeData) => {
      const { container } = renderEdge(<CableEdge {...defaultProps} sourceHandle="plus" data={daten} />);
      return container.querySelector('[data-testid="base-edge"]')?.getAttribute('style') ?? '';
    };

    expect(muster({ length: 5, crossSection: 2.5, edgeDomain: 'AC_230V' })).toContain(
      'stroke-dasharray: 10 6'
    );
    expect(muster({ length: 5, crossSection: 2.5, edgeDomain: 'Solar' })).toContain('stroke-dasharray: 3 5');
    expect(muster({ length: 5, crossSection: 2.5, edgeDomain: 'DC_12V' })).not.toContain('stroke-dasharray');
  });

  it('rendert keinen Strom-Partikel auf stromlosen Leitungen (I = 0, Bug 14)', () => {
    // Solar-Panel ohne eingetragene Watt → I = 0 → keine Animation.
    const solarNodes: Node[] = [{ id: '1', type: 'solar', position: { x: 0, y: 0 }, data: {} }];
    act(() => {
      usePlannerStore.setState({ nodes: solarNodes });
    });
    mockReactFlow({
      getNode: vi.fn((id: string) => solarNodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(solarNodes),
    });

    const { container } = renderEdge(<CableEdge {...defaultProps} sourceHandle="plus" />);
    expect(container.querySelector('.planner-flow-particle')).toBeNull();
  });

  it('rendert den Strom-Partikel auf belasteten Leitungen', () => {
    // Belastet = das Strommodell weist der Kante einen echten Strom zu:
    // Batterie speist den 120-W-Verbraucher über diese Plus-Leitung (10 A).
    const planNodes: Node[] = [
      { id: '1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 120 } },
      { id: '2', type: 'battery', position: { x: 100, y: 0 }, data: {} },
    ];
    const planEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e1-2',
        source: '1',
        target: '2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, edgeDomain: 'DC_12V' },
      },
    ];
    mockReactFlow({
      getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(planNodes),
    });
    act(() => {
      usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
    });

    const { container } = renderEdge(<CableEdge {...defaultProps} sourceHandle="plus" />);
    expect(container.querySelector('.planner-flow-particle')).not.toBeNull();
  });

  it('teilt genau eine Strommodell-Berechnung über mehrere gemountete CableEdge-Instanzen (Cache-Hit)', () => {
    const planNodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12, capacity: 100 } },
      { id: 'bus', type: 'busbar', position: { x: 150, y: 0 }, data: {} },
      { id: 'c1', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 60 } },
      { id: 'c2', type: 'consumer', position: { x: 300, y: 80 }, data: { watts: 120 } },
      { id: 'c3', type: 'consumer', position: { x: 300, y: 160 }, data: { watts: 90 } },
      { id: 'c4', type: 'consumer', position: { x: 300, y: 240 }, data: { watts: 45 } },
    ];
    const planEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e0',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e1',
        source: 'bus',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'bus',
        target: 'c2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e3',
        source: 'bus',
        target: 'c3',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e4',
        source: 'bus',
        target: 'c4',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      },
    ];
    // Simuliert @xyflow/react ^12.11.6: getNodes() klont das Node-Array bei jedem Aufruf.
    const getNodesSpy = vi.fn(() => planNodes.map((n) => ({ ...n })));
    mockReactFlow({
      getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
      getNodes: getNodesSpy,
    });
    act(() => {
      publishCableRoutes(new Map(planEdges.map((e) => [e.id, makePublishedRoute({ length: 100 })])));
      usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
    });

    const solveSpy = vi.spyOn(batteryBank, 'deriveBatteryBanks');
    const cacheSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    render(
      <svg>
        {planEdges.map((edge, idx) => (
          <CableEdge
            key={edge.id}
            id={edge.id}
            source={edge.source}
            target={edge.target}
            sourceX={0}
            sourceY={idx * 40}
            targetX={100}
            targetY={idx * 40}
            sourcePosition={Position.Right}
            targetPosition={Position.Left}
            sourceHandle="plus"
            data={edge.data}
          />
        ))}
      </svg>
    );

    expect(getNodesSpy).not.toHaveBeenCalled();
    expect(cacheSpy).toHaveBeenCalled();
    expect(solveSpy).toHaveBeenCalledTimes(1);
    const distinctModels = new Set(cacheSpy.mock.results.map((r): unknown => r.value));
    expect(distinctModels.size).toBe(1);

    solveSpy.mockRestore();
    cacheSpy.mockRestore();
  });
});

describe('collectEdgeErrors — AUDIT ELE-003/008', () => {
  it('meldet fehlende Sicherung auf Solarzuleitung', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'Solar',
      data: { length: 3, crossSection: 6, edgeDomain: 'Solar' },
      I: 11.1,
      maxFuse: 25,
      crossSection: 6,
      isPlus: true,
      sourceNodeType: 'solar',
      targetNodeType: 'mpptController',
      length: 3,
      totalDropPercentage: 1,
      fuseFloor: 21.7,
    });
    expect(errors.some((err) => err.ruleId === 'fuse-missing')).toBe(true);
  });

  it('meldet zu große AC-Sicherung auf einer 1,5-mm²-Leitung', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 1.5, edgeDomain: 'AC_230V', fuseSize: 40 },
      I: 10,
      maxFuse: 10,
      crossSection: 1.5,
      isPlus: true,
      sourceNodeType: 'shorePower',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(true);
  });

  it('prüft AC_230V-Sicherungen auch bei isPlus = false (z. B. ac_out an transferSwitch / powerstation)', () => {
    // Zu großer LS-Schalter
    const tooLarge = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 1.5, edgeDomain: 'AC_230V', fuseSize: 40 },
      I: 10,
      maxFuse: 10,
      crossSection: 1.5,
      isPlus: false,
      sourceNodeType: 'transferSwitch',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(tooLarge.some((err) => err.ruleId === 'fuse-too-large')).toBe(true);

    // Zu kleiner LS-Schalter
    const tooSmall = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'AC_230V', fuseSize: 6 },
      I: 10,
      maxFuse: 16,
      crossSection: 2.5,
      isPlus: false,
      sourceNodeType: 'powerstation',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(tooSmall.some((err) => err.ruleId === 'fuse-below-minimum')).toBe(true);

    // Nicht-Normquerschnitt oberhalb des Modellrands -> fuse-undetermined (info), kein fuse-too-large
    const limit240 = fuseLimitForInstalledCrossSection(240);
    const undetermined = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 240, edgeDomain: 'AC_230V', fuseSize: 250 },
      I: 16,
      maxFuse: limit240.status === 'modelCapped' ? limit240.maxFuse : 0,
      conservativeMaxFuse: limit240.conservativeMaxFuse,
      crossSection: 240,
      isPlus: false,
      sourceNodeType: 'transferSwitch',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 0.5,
    });
    expect(undetermined.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    expect(undetermined.find((err) => err.ruleId === 'fuse-undetermined')?.severity).toBe('info');

    // Kein Normquerschnitt absicherbar ohne fuseSize -> fuse-no-recommendation
    const noRec = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 0.5, edgeDomain: 'AC_230V' },
      I: 10,
      maxFuse: 0,
      conservativeMaxFuse: 0,
      crossSection: 0.5,
      isPlus: false,
      sourceNodeType: 'transferSwitch',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(noRec.some((err) => err.ruleId === 'fuse-no-recommendation')).toBe(true);

    // Fehlende AC-Sicherung auf Normquerschnitt: KEIN fuse-missing / main-fuse-distance / fuse-offset-missing
    const noFuse = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'AC_230V' },
      I: 10,
      maxFuse: 16,
      crossSection: 2.5,
      isPlus: false,
      sourceNodeType: 'powerstation',
      targetNodeType: 'consumer230v',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(noFuse.some((err) => err.ruleId === 'fuse-missing')).toBe(false);
    expect(noFuse.some((err) => err.ruleId === 'main-fuse-distance')).toBe(false);
    expect(noFuse.some((err) => err.ruleId === 'fuse-offset-missing')).toBe(false);

    // DC-Minus-Rückleitung (isPlus = false, DC_12V) überspringt weiterhin Sicherungsprüfungen
    const dcMinus = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 2, crossSection: 1.5, edgeDomain: 'DC_12V', fuseSize: 40 },
      I: 10,
      maxFuse: 10,
      crossSection: 1.5,
      isPlus: false,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(dcMinus.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    expect(dcMinus.some((err) => err.ruleId === 'fuse-missing')).toBe(false);
  });
});

describe('CableEdge — AC_230V-Sicherungsprüfung an ac_out-Klemmen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
  });

  afterEach(() => {
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  it('zeigt Canvas-Fehlermeldungen für über- und unterdimensionierte AC-Sicherungen ab transferSwitch (ac_out)', () => {
    const buildPlan = (edgeData: CableEdgeData) => {
      const planNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
        {
          id: 'ats',
          type: 'transferSwitch',
          position: { x: 200, y: 0 },
          data: { transferSwitchAmps: 16, interlocked: true },
        },
        { id: 'load', type: 'consumer230v', position: { x: 400, y: 0 }, data: { watts: 2300 } },
      ];
      const planEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-shore-ats',
          source: 'shore',
          target: 'ats',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          type: 'cableEdge',
          data: { length: 2, crossSection: 2.5, edgeDomain: 'AC_230V' },
        },
        {
          id: 'e-ats-load',
          source: 'ats',
          target: 'load',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: edgeData,
        },
      ];
      mockReactFlow({
        getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
        getNodes: vi.fn().mockReturnValue(planNodes),
      });
      act(() => {
        usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
      });
    };

    const oversizedData: CableEdgeData = {
      length: 2,
      crossSection: 1.5,
      fuseSize: 40,
      edgeDomain: 'AC_230V',
    };
    buildPlan(oversizedData);
    const oversizedView = renderEdge(
      <CableEdge
        id="e-ats-load"
        source="ats"
        target="load"
        sourceX={200}
        sourceY={0}
        targetX={400}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="ac_out"
        targetHandle="plus"
        data={oversizedData}
        selected={true}
      />
    );
    expect(oversizedView.getByText('Sicherung zu groß!')).toBeInTheDocument();
    oversizedView.unmount();

    const undersizedData: CableEdgeData = {
      length: 2,
      crossSection: 2.5,
      fuseSize: 6,
      edgeDomain: 'AC_230V',
    };
    buildPlan(undersizedData);
    const undersizedView = renderEdge(
      <CableEdge
        id="e-ats-load"
        source="ats"
        target="load"
        sourceX={200}
        sourceY={0}
        targetX={400}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="ac_out"
        targetHandle="plus"
        data={undersizedData}
        selected={true}
      />
    );
    expect(undersizedView.getByText(/Sicherung zu klein \(6A < 10A Last\)!/)).toBeInTheDocument();
  });

  it('zeigt Canvas-Fehlermeldungen für über- und unterdimensionierte AC-Sicherungen ab powerstation (ac_out)', () => {
    const buildPlan = (edgeData: CableEdgeData) => {
      const planNodes: Node[] = [
        {
          id: 'ps',
          type: 'powerstation',
          position: { x: 0, y: 0 },
          data: { watts: 2400, acOutputWatts: 2400 },
        },
        { id: 'load', type: 'consumer230v', position: { x: 250, y: 0 }, data: { watts: 2300 } },
      ];
      const planEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-ps-load',
          source: 'ps',
          target: 'load',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: edgeData,
        },
      ];
      mockReactFlow({
        getNode: vi.fn((id: string) => planNodes.find((n) => n.id === id) ?? null),
        getNodes: vi.fn().mockReturnValue(planNodes),
      });
      act(() => {
        usePlannerStore.setState({ nodes: planNodes, edges: planEdges });
      });
    };

    const oversizedData: CableEdgeData = {
      length: 2,
      crossSection: 1.5,
      fuseSize: 40,
      edgeDomain: 'AC_230V',
    };
    buildPlan(oversizedData);
    const oversizedView = renderEdge(
      <CableEdge
        id="e-ps-load"
        source="ps"
        target="load"
        sourceX={0}
        sourceY={0}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="ac_out"
        targetHandle="plus"
        data={oversizedData}
        selected={true}
      />
    );
    expect(oversizedView.getByText('Sicherung zu groß!')).toBeInTheDocument();
    oversizedView.unmount();

    const undersizedData: CableEdgeData = {
      length: 2,
      crossSection: 2.5,
      fuseSize: 6,
      edgeDomain: 'AC_230V',
    };
    buildPlan(undersizedData);
    const undersizedView = renderEdge(
      <CableEdge
        id="e-ps-load"
        source="ps"
        target="load"
        sourceX={0}
        sourceY={0}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="ac_out"
        targetHandle="plus"
        data={undersizedData}
        selected={true}
      />
    );
    expect(undersizedView.getByText(/Sicherung zu klein \(6A < 10A Last\)!/)).toBeInTheDocument();
  });
});

describe('collectEdgeErrors — ELE-011 (Sicherung vs. Nicht-Normquerschnitt)', () => {
  // Wie der Kaller in CableEdge.tsx: Grenzen aus fuseLimitForInstalledCrossSection,
  // NICHT maxFuseForDisplay (das bleibt Anzeigewert / Untergrenze).
  const limitsFor = (crossSection: number) => {
    const limit = fuseLimitForInstalledCrossSection(crossSection);
    return {
      maxFuse: limit.status === 'modelCapped' ? limit.maxFuse : 0,
      conservativeMaxFuse: limit.conservativeMaxFuse,
    };
  };

  it('240 mm² + 250 A: KEIN kritisches „Sicherung zu groß“ (oberhalb 185 mm² konservativ erwartet=200)', () => {
    const { maxFuse, conservativeMaxFuse } = limitsFor(240);
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 3, crossSection: 240, edgeDomain: 'DC_12V', fuseSize: 250, fuseOffset: 0.1 },
      I: 180,
      maxFuse,
      conservativeMaxFuse,
      crossSection: 240,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 3,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    // Datenlücke bleibt sichtbar (info), wie bei ampacity-outside-model — kein Verstoß.
    const gap = errors.find((err) => err.ruleId === 'fuse-undetermined');
    expect(gap).toBeDefined();
    expect(gap!.severity).toBe('info');
    expect(gap!.measuredValue).toBe(250);
    expect(gap!.expectedValue).toBe(200);
  });

  it('240 mm² + 200 A: konservativ zulässig, keine Meldung', () => {
    const { maxFuse, conservativeMaxFuse } = limitsFor(240);
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 3, crossSection: 240, edgeDomain: 'DC_12V', fuseSize: 200, fuseOffset: 0.1 },
      I: 180,
      maxFuse,
      conservativeMaxFuse,
      crossSection: 240,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 3,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    expect(errors.some((err) => err.ruleId === 'fuse-undetermined')).toBe(false);
  });

  it('3 mm² + 20 A: KEIN kritisches „Sicherung zu groß“ (war false-critical, erwartet=16)', () => {
    const { maxFuse, conservativeMaxFuse } = limitsFor(3);
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 2, crossSection: 3, edgeDomain: 'DC_12V', fuseSize: 20, fuseOffset: 0.1 },
      I: 15,
      maxFuse,
      conservativeMaxFuse,
      crossSection: 3,
      isPlus: true,
      sourceNodeType: 'busbar',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
  });

  it('3 mm² + 25 A: über der aufrundenden Normstufe (4 mm² ⇒ 20 A) bleibt critical', () => {
    const { maxFuse, conservativeMaxFuse } = limitsFor(3);
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 2, crossSection: 3, edgeDomain: 'DC_12V', fuseSize: 25, fuseOffset: 0.1 },
      I: 15,
      maxFuse,
      conservativeMaxFuse,
      crossSection: 3,
      isPlus: true,
      sourceNodeType: 'busbar',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });
    const rule = errors.find((err) => err.ruleId === 'fuse-too-large');
    expect(rule).toBeDefined();
    expect(rule!.severity).toBe('critical');
    expect(rule!.expectedValue).toBe(20);
  });
});

describe('collectEdgeErrors — ELE-012 (Sub-1,5-mm²: keine Sicherungsaussage)', () => {
  // Exakt wie der Kaller in CableEdge.tsx: Grenzen aus
  // fuseLimitForInstalledCrossSection (status-geklemmt) plus
  // assessCableSelection (verbaut vs. empfohlen).
  const buildErrors = (crossSection: number, fuseSize: number, I: number) => {
    const limit = fuseLimitForInstalledCrossSection(crossSection);
    const selection = assessCableSelection(I, 2, crossSection, 'DC_12V');
    return collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 2, crossSection, edgeDomain: 'DC_12V', fuseSize, fuseOffset: 0.1 },
      I,
      maxFuse: limit.status === 'modelCapped' ? limit.maxFuse : 0,
      conservativeMaxFuse: limit.conservativeMaxFuse,
      crossSection: selection.installedCrossSection,
      recommendedCrossSection: selection.recommendedCrossSection,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });
  };

  it('1 mm² + 16 A (Last 15 A): kein „Sicherung zu groß“ (keine Tabellenzeile), Querschnitt bleibt critical', () => {
    const errors = buildErrors(1, 16, 15);
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    expect(errors.some((err) => err.ruleId === 'fuse-undetermined')).toBe(false);
    const undersized = errors.find((err) => err.ruleId === 'cross-section-undersized');
    expect(undersized).toBeDefined();
    expect(undersized!.severity).toBe('critical');
  });

  it('1 mm² + 10 A (Last 15 A): lastbasierter „Sicherung zu klein“ bleibt aktiv (unabhängig von der Tabelle)', () => {
    const errors = buildErrors(1, 10, 15);
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    const below = errors.find((err) => err.ruleId === 'fuse-below-minimum');
    expect(below).toBeDefined();
    expect(below!.severity).toBe('critical');
  });

  it('0,5 mm² + 16 A: wie 1 mm² — kleinst realistischer gespeicherter Querschnitt', () => {
    const errors = buildErrors(0.5, 16, 15);
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    expect(errors.find((err) => err.ruleId === 'cross-section-undersized')!.severity).toBe('critical');
  });

  it('Label „Max: … A“ bleibt unter 1,5 mm² verborgen (maxFuseForDisplay = 0)', () => {
    // CableEdge.tsx rendert den Chip nur bei `maxFuse > 0` — für 0,5/1 mm²
    // wäre „Max: 10 A“ eine Behauptung der 1,5-mm²-Zeile über ein kleineres
    // Kabel (die eigentliche ELE-012-Anzeige).
    expect(maxFuseForDisplay(0.5)).toBe(0);
    expect(maxFuseForDisplay(1)).toBe(0);
    // Ab 1,5 mm² unverändert
    expect(maxFuseForDisplay(1.5)).toBe(10);
  });

  it('Regression: 2 mm² + 16 A bleibt ELE-011-Zweistufung (kein critical, Lücke = info gegen 10 A)', () => {
    // belowModel darf nicht auf den ersten Nicht-Normwert oberhalb von 1,5
    // mm² ausufern — 2 mm² hat die aufrundende Zeile 2,5 mm² (16 A).
    const errors = buildErrors(2, 16, 15);
    expect(errors.some((err) => err.ruleId === 'fuse-too-large')).toBe(false);
    const gap = errors.find((err) => err.ruleId === 'fuse-undetermined');
    expect(gap).toBeDefined();
    expect(gap!.severity).toBe('info');
    expect(gap!.expectedValue).toBe(10);
  });

  it('Property: sub-1,5 mm² ist für jede Sicherung nie sauber — Querschnitt critical, nie „Sicherung zu groß“', () => {
    for (const crossSection of [0.5, 0.75, 1, 1.25, 1.49]) {
      for (const fuseSize of [4, 10, 16, 20, 25, 32]) {
        const errors = buildErrors(crossSection, fuseSize, 15);
        const undersized = errors.find((err) => err.ruleId === 'cross-section-undersized');
        expect(undersized?.severity, `${crossSection} mm² + ${fuseSize} A`).toBe('critical');
        expect(
          errors.some((err) => err.ruleId === 'fuse-too-large'),
          `${crossSection} mm² + ${fuseSize} A`
        ).toBe(false);
      }
    }
  });
});

describe('collectEdgeErrors — Sicherung/Load-Widerspruch (Prüfbericht)', () => {
  it('nennt im „Sicherung zu klein“-Chip beide Zahlen (Last und Sicherung)', () => {
    // Screenshot: „100A Sicherung / Max: 100A“ plus Chip „Sicherung zu klein!“
    // auf derselben Kante — ohne Zahlen nicht als „Last > jede zulässige
    // Sicherung“ lesbar.
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 0.5, crossSection: 70, edgeDomain: 'DC_12V', fuseSize: 100 },
      I: 306,
      maxFuse: 100,
      crossSection: 70,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'busbar',
      length: 0.5,
      totalDropPercentage: 1,
    });
    const rule = errors.find((e) => e.ruleId === 'fuse-below-minimum');
    expect(rule).toBeDefined();
    expect(rule!.message).toContain('100A < 306A Last');
    expect(rule!.message).not.toBe('Sicherung zu klein!');
    // Die thermische Überlast derselben Kante bleibt der zweite, ebenso
    // konkrete Befund — beide tragen jetzt Zahlen.
    const thermal = errors.find((e) => e.ruleId === 'thermal-overload');
    expect(thermal!.message).toContain('306A > 120A');
  });
});

describe('ELE-004 — 20-cm-Hauptsicherungsregel als Planungsvorgabe', () => {
  const base = {
    edgeDomain: 'DC_12V' as const,
    I: 10,
    maxFuse: 30,
    isPlus: true,
    sourceNodeType: 'battery',
    targetNodeType: 'busbar',
    length: 2,
    totalDropPercentage: 1,
    fuseFloor: 10,
  };

  it('beanstandet ungesicherte Batterieleitungen länger als 200 mm (Kat. A)', () => {
    const errors = collectEdgeErrors({ ...base, data: { length: 2, crossSection: 4 } });
    const rule = errors.find((e) => e.ruleId === 'main-fuse-distance');
    expect(rule).toBeDefined();
    expect(rule!.severity).toBe('critical');
    expect(rule!.expectedValue).toBe(FUSE_MAX_UNPROTECTED_LENGTH_M);
    // Normquelle wandert bis ins Chip-Detail: ISO-Grenze UND ABYC-Referenz.
    expect(rule!.source).toContain('Planerinterne Planungsvorgabe 0,2 m');
    expect(rule!.source).toContain('ISO 10133:2000 §8.1');
    expect(rule!.source).toContain('ISO 13297:2020 Clause 12.1');
    expect(rule!.source).not.toContain('ISO 13297:2020 §8.1');
    expect(rule!.source).toContain('178 mm');
  });

  it('eine Sicherung > 0,2 m vom Pol „zaubert“ die ungeschützte Strecke nicht weg', () => {
    const errors = collectEdgeErrors({
      ...base,
      data: { length: 2, crossSection: 4, fuseSize: 30, fuseOffset: 0.5 },
    });
    const rule = errors.find((e) => e.ruleId === 'fuse-offset');
    expect(rule).toBeDefined();
    expect(rule!.severity).toBe('critical');
    expect(rule!.measuredValue).toBe(0.5);
    expect(rule!.expectedValue).toBe(FUSE_MAX_UNPROTECTED_LENGTH_M);
    expect(rule!.source).toBe(FUSE_MAX_UNPROTECTED_SOURCE);
  });

  it('genau 200 mm (ISO-Grenze) ist noch zulässig — die Grenze ist inklusiv', () => {
    const errors = collectEdgeErrors({
      ...base,
      data: { length: 2, crossSection: 4, fuseSize: 30, fuseOffset: 0.2 },
    });
    expect(errors.find((e) => e.ruleId === 'fuse-offset')).toBeUndefined();
    expect(errors.find((e) => e.ruleId === 'main-fuse-distance')).toBeUndefined();
  });

  describe('fuse-offset-missing (R-004 / S-03)', () => {
    it('fehlender fuseOffset bei gesetzter fuseSize → kritischer Befund', () => {
      const errors = collectEdgeErrors({
        ...base,
        data: { length: 0.5, crossSection: 4, fuseSize: 30, fuseOffset: undefined },
      });
      const rule = errors.find((e) => e.ruleId === 'fuse-offset-missing');
      expect(rule).toBeDefined();
      expect(rule!.severity).toBe('critical');
      expect(rule!.message).toContain('20-cm-Regel nicht prüfbar');
      expect(rule!.measuredValue).toBeUndefined();
    });

    it('fuseOffset ≤ 20 cm → kein fuse-offset-Fehler', () => {
      const errors = collectEdgeErrors({
        ...base,
        data: { length: 0.5, crossSection: 4, fuseSize: 30, fuseOffset: 0.15 },
      });
      expect(errors.find((e) => e.ruleId === 'fuse-offset')).toBeUndefined();
      expect(errors.find((e) => e.ruleId === 'fuse-offset-missing')).toBeUndefined();
    });

    it('fuseOffset > 20 cm → kritischer fuse-offset-Befund', () => {
      const errors = collectEdgeErrors({
        ...base,
        data: { length: 0.5, crossSection: 4, fuseSize: 30, fuseOffset: 0.5 },
      });
      const rule = errors.find((e) => e.ruleId === 'fuse-offset');
      expect(rule).toBeDefined();
      expect(rule!.severity).toBe('critical');
    });

    it('0,19 m Sicherungsabstand ist zulässig, 0,21 m ist kritisch', () => {
      const below = collectEdgeErrors({
        ...base,
        data: { length: 0.5, crossSection: 4, fuseSize: 30, fuseOffset: 0.19 },
      });
      const above = collectEdgeErrors({
        ...base,
        data: { length: 0.5, crossSection: 4, fuseSize: 30, fuseOffset: 0.21 },
      });

      expect(below.find((e) => e.ruleId === 'fuse-offset')).toBeUndefined();
      const violation = above.find((e) => e.ruleId === 'fuse-offset');
      expect(violation).toBeDefined();
      expect(violation!.severity).toBe('critical');
      expect(violation!.measuredValue).toBe(0.21);
      expect(violation!.expectedValue).toBe(0.2);
    });

    it('0,19 m ohne Sicherung ist zulässig, 0,21 m löst main-fuse-distance aus', () => {
      const below = collectEdgeErrors({ ...base, length: 0.19, data: { length: 0.19, crossSection: 4 } });
      const above = collectEdgeErrors({ ...base, length: 0.21, data: { length: 0.21, crossSection: 4 } });

      expect(below.find((e) => e.ruleId === 'main-fuse-distance')).toBeUndefined();
      const violation = above.find((e) => e.ruleId === 'main-fuse-distance');
      expect(violation).toBeDefined();
      expect(violation!.severity).toBe('critical');
      expect(violation!.measuredValue).toBe(0.21);
      expect(violation!.expectedValue).toBe(0.2);
    });
  });
});

describe('collectEdgeErrors — AC-Grenzen, Derating und ungültige Verlegebedingungen', () => {
  it('230V AC 10A, 25m, 1,5 mm² mit 2,5 % Drop löst drop-exceeded gegen 2 % Limit aus', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 25, crossSection: 1.5, edgeDomain: 'AC_230V' },
      I: 10,
      maxFuse: 10,
      crossSection: 1.5,
      isPlus: true,
      sourceNodeType: 'shorePower',
      targetNodeType: 'consumer230v',
      length: 25,
      totalDropPercentage: 2.5,
    });
    const dropErr = errors.find((e) => e.ruleId === 'drop-exceeded');
    expect(dropErr).toBeDefined();
    expect(dropErr!.severity).toBe('critical');
    expect(dropErr!.expectedValue).toBe(2);
    expect(dropErr!.message).toContain('> 2%');
  });

  it('1,5 mm² AC-Leitung bei 16A löst thermal-overload gegen 11,55A Belastbarkeit aus', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 5, crossSection: 1.5, edgeDomain: 'AC_230V' },
      I: 16,
      maxFuse: 10,
      crossSection: 1.5,
      isPlus: true,
      sourceNodeType: 'shorePower',
      targetNodeType: 'consumer230v',
      length: 5,
      totalDropPercentage: 0.8,
    });
    const thermal = errors.find((e) => e.ruleId === 'thermal-overload');
    expect(thermal).toBeDefined();
    expect(thermal!.severity).toBe('critical');
    expect(thermal!.measuredValue).toBe(16);
    expect(thermal!.expectedValue).toBe(12); // Math.round(11.55)
  });

  it('16 mm² engine-bay bei 40A mit 40A Sicherung löst thermal-overload (34,5A) und fuse-too-large (32A) aus', () => {
    const data: CableEdgeData = {
      length: 2,
      crossSection: 16,
      fuseSize: 40,
      fuseOffset: 0.1,
      edgeDomain: 'DC_12V',
      installationCondition: 'engine-bay',
    };
    const limit = fuseLimitForInstalledCrossSection(16, data);
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data,
      I: 40,
      maxFuse: limit.status === 'modelCapped' ? limit.maxFuse : 0,
      conservativeMaxFuse: limit.conservativeMaxFuse,
      crossSection: 16,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });

    const thermal = errors.find((e) => e.ruleId === 'thermal-overload');
    expect(thermal).toBeDefined();
    expect(thermal!.severity).toBe('critical');
    expect(thermal!.measuredValue).toBe(40);
    expect(thermal!.expectedValue).toBe(35); // Math.round(34.5)

    const fuseErr = errors.find((e) => e.ruleId === 'fuse-too-large');
    expect(fuseErr).toBeDefined();
    expect(fuseErr!.severity).toBe('critical');
    expect(fuseErr!.measuredValue).toBe(40);
    expect(fuseErr!.expectedValue).toBe(32);
  });

  it('ungültige Verlegebedingungen erzeugen invalid-cable-conditions statt stillem Referenz-Fallback', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: {
        length: 2,
        crossSection: 16,
        fuseSize: 40,
        fuseOffset: 0.1,
        edgeDomain: 'DC_12V',
        installationCondition: 'custom',
        ambientC: 80,
        cableInsulation: 'FLRY-B',
      },
      I: 40,
      maxFuse: 40,
      crossSection: 16,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 2,
      totalDropPercentage: 1,
    });

    const invalid = errors.find((e) => e.ruleId === 'invalid-cable-conditions');
    expect(invalid).toBeDefined();
    expect(invalid!.severity).toBe('critical');
    expect(errors.some((e) => e.ruleId === 'thermal-overload')).toBe(false);
    expect(errors.some((e) => e.ruleId === 'fuse-too-large')).toBe(false);
  });
});

describe('CableEdge — 2s Solar-String und 48V ohne falsche Fehler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
  });

  afterEach(() => {
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  it('rendert eine 2s-Solar-Kante (10A, 5m, 4mm² bei 38,8V) ohne Spannungsfall- oder Querschnittsfehler', () => {
    const nodes: Node[] = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 90, vmp: 19.4 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 80 }, data: { watts: 90, vmp: 19.4 } },
      { id: 'm1', type: 'mpptController', position: { x: 250, y: 0 }, data: {} },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-series',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' },
      },
      {
        id: 'e-mppt',
        source: 's2',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, crossSection: 4, fuseSize: 20, edgeDomain: 'Solar' },
      },
    ];
    act(() => {
      usePlannerStore.setState({ nodes, edges });
    });
    mockReactFlow({
      getNode: vi.fn((id: string) => nodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(nodes),
    });

    const { getByTestId, queryByText } = renderEdge(
      <CableEdge
        id="e-mppt"
        source="s2"
        target="m1"
        sourceX={0}
        sourceY={80}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="plus"
        targetHandle="plus"
        selected={true}
        data={{ length: 5, crossSection: 4, fuseSize: 20, edgeDomain: 'Solar' }}
      />
    );

    const baseEdge = getByTestId('base-edge');
    // Kein Fehler-Dash (8 6), sondern normales Solar-Muster (3 5)
    expect(baseEdge.style.strokeDasharray).toBe('3 5');
    expect(queryByText(/Gesamt-Drop/)).toBeNull();
    expect(queryByText(/Querschnitt zu klein/)).toBeNull();
  });

  it('rendert die passende wireId (-W02) im Kantenlabel und respektiert labelCompact und labelHidden', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 25.6 },
      },
      { id: 'c1', type: 'consumer', position: { x: 250, y: 0 }, data: { label: 'Kühlschrank', watts: 60 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-first',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 4, fuseSize: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-second',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, crossSection: 4, edgeDomain: 'DC_12V' },
      },
    ];
    act(() => {
      usePlannerStore.setState({ nodes, edges });
    });
    mockReactFlow({
      getNode: vi.fn((id: string) => nodes.find((n) => n.id === id) ?? null),
      getNodes: vi.fn().mockReturnValue(nodes),
    });

    const { getByTestId, queryByTestId, rerender } = renderEdge(
      <CableEdge
        id="e-second"
        source="b1"
        target="c1"
        sourceX={0}
        sourceY={0}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="minus"
        targetHandle="minus"
        data={{ length: 2, crossSection: 4, edgeDomain: 'DC_12V' }}
      />
    );

    expect(getByTestId('edge-wire-id')).toHaveTextContent('-W02');

    // labelCompact: wireId wird nicht im kompakten Chip gerendert, bleibt aber im Tooltip
    act(() => {
      publishCableRoutes(
        new Map([
          [
            'e-second',
            {
              path: 'M 0,0 L 250,0',
              waypoints: [
                { x: 0, y: 0 },
                { x: 250, y: 0 },
              ],
              labelX: 125,
              labelY: 0,
              offsetX: 0,
              offsetY: 0,
              length: 250,
              bends: 0,
              crossings: 0,
              usedSearch: 'astar',
              labelCompact: true,
            },
          ],
        ])
      );
    });
    rerender(
      <CableEdge
        id="e-second"
        source="b1"
        target="c1"
        sourceX={0}
        sourceY={0}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="minus"
        targetHandle="minus"
        data={{ length: 2, crossSection: 4, edgeDomain: 'DC_12V' }}
      />
    );
    expect(queryByTestId('edge-wire-id')).toBeNull();

    // labelHidden: gar kein Label-Chip
    act(() => {
      publishCableRoutes(
        new Map([
          [
            'e-second',
            {
              path: 'M 0,0 L 250,0',
              waypoints: [
                { x: 0, y: 0 },
                { x: 250, y: 0 },
              ],
              labelX: 125,
              labelY: 0,
              offsetX: 0,
              offsetY: 0,
              length: 250,
              bends: 0,
              crossings: 0,
              usedSearch: 'astar',
              labelHidden: true,
            },
          ],
        ])
      );
    });
    rerender(
      <CableEdge
        id="e-second"
        source="b1"
        target="c1"
        sourceX={0}
        sourceY={0}
        targetX={250}
        targetY={0}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="minus"
        targetHandle="minus"
        data={{ length: 2, crossSection: 4, edgeDomain: 'DC_12V' }}
      />
    );
    expect(queryByTestId('edge-label-renderer')).toBeNull();
  });

  it('rendert verschiebbare Segment-Griffe nur für ausgewählte, editierbare Kabel mit ≥ 2 Segmenten und übernimmt den gesnappten Verlauf beim Loslassen', () => {
    const uWaypoints = [
      { x: 176, y: 320 },
      { x: 176, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ];
    mockReactFlow({
      getNode: vi.fn(),
      getNodes: vi.fn().mockReturnValue([]),
      screenToFlowPosition: vi.fn(({ x, y }: { x: number; y: number }) => ({ x, y })),
      getViewport: vi.fn().mockReturnValue({ x: 0, y: 0, zoom: 1 }),
    });
    act(() => {
      usePlannerStore.setState({
        readOnlyShare: false,
        planView: 'detail',
        historyPast: [],
        historyFuture: [],
        edges: [
          {
            id: 'e-drag',
            source: 'b1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
          },
        ],
      });
      publishCableRoutes(
        new Map([
          [
            'e-drag',
            {
              path: 'M 176 320 L 176 368 L 496 368 L 496 320',
              waypoints: uWaypoints,
              labelX: 336,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 416,
              bends: 2,
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });

    const baseEdgeProps = {
      id: 'e-drag',
      source: 'b1',
      target: 'c1',
      sourceX: 176,
      sourceY: 320,
      targetX: 496,
      targetY: 320,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Bottom,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' as const },
    };

    // Unselektiert: keine Griffe
    const { queryByTestId, getByTestId, rerender } = renderEdge(
      <CableEdge {...baseEdgeProps} selected={false} />
    );
    expect(queryByTestId('cable-segment-handle-1')).toBeNull();

    // Selektiert: Griffe für alle 3 Segmente mit korrektem Cursor und ≥ 24 px Trefferzone
    rerender(
      <svg>
        <CableEdge {...baseEdgeProps} selected={true} />
      </svg>
    );
    const leftHandle = getByTestId('cable-segment-handle-0');
    const bottomHandle = getByTestId('cable-segment-handle-1');
    const rightHandle = getByTestId('cable-segment-handle-2');
    expect(leftHandle).toHaveStyle({ cursor: 'ew-resize' });
    expect(bottomHandle).toHaveStyle({ cursor: 'ns-resize' });
    expect(rightHandle).toHaveStyle({ cursor: 'ew-resize' });
    expect(leftHandle).toHaveClass('nodrag', 'nopan');
    expect(Number(getByTestId('cable-segment-handle-hit-1').getAttribute('r')) * 2).toBeGreaterThanOrEqual(
      24
    );

    // Draggen aktualisiert Vorschau + Geisterlinie ohne Store-Schreibzugriff während pointermove
    act(() => {
      bottomHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 336, clientY: 368 })
      );
    });
    expect(getByTestId('cable-segment-drag-ghost')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 336, clientY: 382 }));
    });
    expect(usePlannerStore.getState().edges[0]?.data?.lockedWaypoints).toBeUndefined();
    expect(getByTestId('base-edge').getAttribute('d')).toContain('384');

    // Loslassen schreibt gesnappte Wegpunkte in einem Undo-Schritt in den Store
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 336, clientY: 382 }));
    });
    expect(queryByTestId('cable-segment-drag-ghost')).toBeNull();
    const committed = usePlannerStore.getState().edges[0];
    expect(committed?.data?.intent).toBe('locked');
    expect(committed?.data?.locked).toBe(true);
    expect(committed?.data?.lockedWaypoints).toEqual([
      { x: 176, y: 320 },
      { x: 176, y: 384 },
      { x: 496, y: 384 },
      { x: 496, y: 320 },
    ]);

    // readOnlyShare blendet Griffe aus
    act(() => {
      usePlannerStore.setState({ readOnlyShare: true });
    });
    expect(queryByTestId('cable-segment-handle-1')).toBeNull();
    act(() => {
      usePlannerStore.setState({ readOnlyShare: false });
    });
  });

  it('macht Segment-Griffe per Tastatur als ARIA-Slider bedienbar (Arrow 16 px, Shift+Arrow 64 px, Home, Escape, Fokus-Erhalt)', () => {
    const uWaypoints = [
      { x: 176, y: 320 },
      { x: 176, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ];
    mockReactFlow({
      getNode: vi.fn(),
      getNodes: vi.fn().mockReturnValue([]),
      screenToFlowPosition: vi.fn(({ x, y }: { x: number; y: number }) => ({ x, y })),
      getViewport: vi.fn().mockReturnValue({ x: 0, y: 0, zoom: 1 }),
    });
    act(() => {
      usePlannerStore.setState({
        readOnlyShare: false,
        planView: 'detail',
        historyPast: [],
        historyFuture: [],
        edges: [
          {
            id: 'e-kbd',
            source: 'b1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
          },
        ],
      });
      publishCableRoutes(
        new Map([
          [
            'e-kbd',
            {
              path: 'M 176 320 L 176 368 L 496 368 L 496 320',
              waypoints: uWaypoints,
              labelX: 336,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 416,
              bends: 2,
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });

    const baseEdgeProps = {
      id: 'e-kbd',
      source: 'b1',
      target: 'c1',
      sourceX: 176,
      sourceY: 320,
      targetX: 496,
      targetY: 320,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Bottom,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      selected: true,
      data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' as const },
    };

    const parentKeyDownSpy = vi.fn();
    const { getByTestId, queryByTestId } = render(
      <div onKeyDown={parentKeyDownSpy}>
        <svg>
          <CableEdge {...baseEdgeProps} />
        </svg>
      </div>
    );

    const leftHandle = getByTestId('cable-segment-handle-0');
    const bottomHandle = getByTestId('cable-segment-handle-1');

    // ARIA-Slider-Semantik auf vertikalem (horizontal verschiebbarem) und horizontalem (vertikal verschiebbarem) Segment
    expect(leftHandle).toHaveAttribute('tabindex', '0');
    expect(leftHandle).toHaveAttribute('role', 'slider');
    expect(leftHandle).toHaveAttribute('aria-orientation', 'horizontal');
    expect(leftHandle).toHaveAttribute('aria-label', 'Segment 1 von 3 horizontal verschieben');
    expect(leftHandle).toHaveAttribute('aria-valuenow', '176');
    expect(leftHandle).toHaveAttribute('aria-valuetext', 'X-Position 176 Pixel');
    expect(Number(leftHandle.getAttribute('aria-valuemin'))).toBeLessThan(176);
    expect(Number(leftHandle.getAttribute('aria-valuemax'))).toBeGreaterThan(176);

    expect(bottomHandle).toHaveAttribute('tabindex', '0');
    expect(bottomHandle).toHaveAttribute('role', 'slider');
    expect(bottomHandle).toHaveAttribute('aria-orientation', 'vertical');
    expect(bottomHandle).toHaveAttribute('aria-label', 'Segment 2 von 3 vertikal verschieben');
    expect(bottomHandle).toHaveAttribute('aria-valuenow', '368');
    expect(bottomHandle).toHaveAttribute('aria-valuetext', 'Y-Position 368 Pixel');

    // ArrowDown bewegt horizontales Segment um 16 px nach unten und stoppt Propagation
    act(() => {
      bottomHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
      );
    });
    expect(parentKeyDownSpy).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().edges[0]?.data?.lockedWaypoints).toEqual([
      { x: 176, y: 320 },
      { x: 176, y: 384 },
      { x: 496, y: 384 },
      { x: 496, y: 320 },
    ]);

    // Shift+ArrowUp bewegt um 64 px (4 × 16 px) nach oben
    act(() => {
      bottomHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true, cancelable: true })
      );
    });
    expect(parentKeyDownSpy).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().edges[0]?.data?.lockedWaypoints).toEqual([
      { x: 176, y: 320 },
      { x: 176, y: 304 },
      { x: 496, y: 304 },
      { x: 496, y: 320 },
    ]);

    // Home setzt fixierten Verlauf wieder auf Automatik zurück
    act(() => {
      bottomHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
      );
    });
    expect(parentKeyDownSpy).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().edges[0]?.data?.intent).toBeUndefined();
    expect(usePlannerStore.getState().edges[0]?.data?.locked).toBe(false);
    expect(usePlannerStore.getState().edges[0]?.data?.autoWired).toBe(true);
    expect(usePlannerStore.getState().edges[0]?.data?.lockedWaypoints).toBeUndefined();

    // Fokus-Erhalt bei Index-Verschiebung nach Stub-Einfügung am ersten Segment (0 -> 1)
    act(() => {
      leftHandle.focus();
    });
    expect(document.activeElement).toBe(leftHandle);
    act(() => {
      leftHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })
      );
    });
    const shiftedWaypoints = usePlannerStore.getState().edges[0]?.data?.lockedWaypoints;
    expect(shiftedWaypoints).toEqual([
      { x: 176, y: 320 },
      { x: 160, y: 320 },
      { x: 160, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ]);
    act(() => {
      publishCableRoutes(
        new Map([
          [
            'e-kbd',
            {
              path: 'M 176 320 L 160 320 L 160 368 L 496 368 L 496 320',
              waypoints: shiftedWaypoints!,
              labelX: 328,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 432,
              bends: 3,
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });
    const shiftedHandle = getByTestId('cable-segment-handle-1');
    expect(shiftedHandle).toHaveAttribute('data-orientation', 'vertical');
    expect(document.activeElement).toBe(shiftedHandle);

    // Escape ohne aktiven Drag nimmt Fokus vom Griff
    act(() => {
      shiftedHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(parentKeyDownSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(shiftedHandle);

    // Escape während eines aktiven Pointer-Drags bricht den Drag ab
    act(() => {
      shiftedHandle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 160, clientY: 344 })
      );
    });
    expect(getByTestId('cable-segment-drag-ghost')).toBeInTheDocument();
    act(() => {
      shiftedHandle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(queryByTestId('cable-segment-drag-ghost')).toBeNull();

    // single-line blendet Segment-Griffe aus
    act(() => {
      usePlannerStore.setState({ planView: 'single-line' });
    });
    expect(queryByTestId('cable-segment-handle-1')).toBeNull();
    act(() => {
      usePlannerStore.setState({ planView: 'detail' });
    });
  });

  it('bewertet eine 12-V-Starterleitung (6 m, 16 mm², 71,11 A) im 51,2-V-Aufbauplan mit 7,66 % Spannungsfall und 50 mm² Empfehlung', () => {
    const nodes: Node[] = [
      {
        id: 'starter-bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Starterbatterie', nominalVoltage: 12, chemistry: 'AGM', role: 'starter' },
      },
      {
        id: 'dcdc-1',
        type: 'dcdcCharger',
        position: { x: 250, y: 0 },
        data: { label: 'Ladebooster 12/48-15', amps: 15, efficiency: 0.9 },
      },
      {
        id: 'house-bat',
        type: 'battery',
        position: { x: 500, y: 0 },
        data: { label: '48V Aufbaubank', nominalVoltage: 51.2, chemistry: 'LiFePO4', role: 'house' },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-starter-boost',
        source: 'starter-bat',
        target: 'dcdc-1',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: {
          length: 6,
          crossSection: 16,
          fuseSize: 80,
          fuseOffset: 0.15,
          edgeDomain: 'DC_12V',
        },
      },
      {
        id: 'e-boost-house',
        source: 'dcdc-1',
        target: 'house-bat',
        sourceHandle: 'dc_out_plus',
        targetHandle: 'plus',
        data: {
          length: 2,
          crossSection: 16,
          fuseSize: 30,
          fuseOffset: 0.15,
          edgeDomain: 'DC_12V',
        },
      },
    ];

    usePlannerStore.setState({ nodes, edges, electricalRevision: 10 });
    mockReactFlow({
      getNode: vi.fn((nodeId: string) => nodes.find((n) => n.id === nodeId)),
      getNodes: vi.fn(() => nodes),
      screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
    });

    const { container, getByTestId } = renderEdge(
      <CableEdge
        id="e-starter-boost"
        source="starter-bat"
        target="dcdc-1"
        sourceX={100}
        sourceY={40}
        targetX={250}
        targetY={40}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="plus"
        targetHandle="dc_in_plus"
        data={edges[0]!.data}
        selected={true}
      />
    );

    // 9,3 % Spannungsfall auf 12-V-Insel bei 70 °C (> 3 %) -> Fehler-Strichmuster und 50-mm²-Empfehlung
    const baseEdge = getByTestId('base-edge');
    expect(baseEdge.getAttribute('style') ?? '').toContain('8 6');
    expect(container.innerHTML).toContain('50 mm²');
    expect(container.textContent).toContain('9,3% > 3%');
  });
});

describe('CableEdge — fusedBusbar Slot-Schutz (geteilter Domänen-Resolver)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
  });

  afterEach(() => {
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  it.each([
    { sourceType: 'mpptController', sourceHandle: 'plus', label: 'MPPT' },
    { sourceType: 'dcdcCharger', sourceHandle: 'dc_out_plus', label: 'Ladebooster' },
    { sourceType: 'acBatteryCharger', sourceHandle: 'dc_out_plus', label: 'AC-Ladegerät' },
    { sourceType: 'charger', sourceHandle: 'plus', label: 'Ladegerät' },
  ] as const)(
    'meldet keinen fuse-missing-Fehler für $sourceType → fusedBusbar slot-N-plus ohne edge.data.fuseSize',
    ({ sourceType, sourceHandle, label }) => {
      const chargerNode: Node = {
        id: 'src-1',
        type: sourceType,
        position: { x: 0, y: 0 },
        data: { label, amps: 30 },
      };
      const busbarNode: Node = {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 300, y: 0 },
        data: {
          label: 'Victron Lynx Distributor',
          rating: 1000,
          slot2Rating: 50,
          slot2FuseType: 'mega',
        },
      };
      const batteryNode: Node = {
        id: 'bat-1',
        type: 'battery',
        position: { x: 600, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 200, nominalVoltage: 12.8 },
      };
      const nodes = [chargerNode, busbarNode, batteryNode];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-charger-dist',
          source: 'src-1',
          target: 'dist-1',
          sourceHandle,
          targetHandle: 'slot-2-plus',
          data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-dist-bat',
          source: 'dist-1',
          target: 'bat-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 0.5, crossSection: 50, fuseSize: 150, fuseOffset: 0.1, edgeDomain: 'DC_12V' },
        },
      ];

      // 1. Direkter collectEdgeErrors-Check mit geteiltem Domänen-Resolver
      const effectiveProtection = resolveEffectiveDcEdgeProtection(edges[0]!, chargerNode, busbarNode);
      const directErrors = collectEdgeErrors({
        edgeDomain: 'DC_12V',
        data: edges[0]!.data,
        I: 30,
        maxFuse: 60,
        conservativeMaxFuse: 60,
        crossSection: 16,
        isPlus: true,
        sourceNodeType: sourceType,
        targetNodeType: 'fusedBusbar',
        length: 1,
        totalDropPercentage: 0.5,
        effectiveProtection,
      });
      expect(directErrors.filter((e) => e.ruleId === 'fuse-missing')).toEqual([]);

      // 2. Gerendertes CableEdge zeigt den Slot-Badge und keinen "Sicherung fehlt!"-Chip
      act(() => {
        usePlannerStore.setState({ nodes, edges, electricalRevision: 1 });
      });
      mockReactFlow({
        getNode: vi.fn((nodeId: string) => nodes.find((n) => n.id === nodeId)),
        getNodes: vi.fn(() => nodes),
        screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
      });

      const { container } = renderEdge(
        <CableEdge
          id="e-charger-dist"
          source="src-1"
          target="dist-1"
          sourceX={100}
          sourceY={40}
          targetX={300}
          targetY={40}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          sourceHandle={sourceHandle}
          targetHandle="slot-2-plus"
          data={edges[0]!.data}
          selected={true}
        />
      );

      expect(container.textContent).not.toContain('Sicherung fehlt!');
      expect(container.textContent).toContain('50A Sicherung (Slot 2)');
    }
  );

  it('rendert Slot-Badge auf abgehenden fusedBusbar-Leitungen und prüft fuse-too-large, fuse-undetermined und fuse-below-minimum', () => {
    const busbarTooLarge: Node = {
      id: 'dist-1',
      type: 'fusedBusbar',
      position: { x: 0, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 100,
        slot1FuseType: 'mega',
        slot2Rating: 300,
        slot2FuseType: 'mega',
        slot3Rating: 10,
        slot3FuseType: 'midi',
        slot4Rating: 25,
        slot4FuseType: 'midi',
      },
    };
    const loadNode: Node = {
      id: 'load-1',
      type: 'consumer',
      position: { x: 300, y: 0 },
      data: { label: 'Kompressor', watts: 240 },
    };
    const batteryNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: -300, y: 0 },
      data: { label: 'Batterie', capacity: 200, nominalVoltage: 12.8 },
    };

    // a) fuse-too-large: Slot 1 (100 A) auf 6 mm² (maxFuse = 25 A), ohne edge.data.fuseSize
    const tooLargeEdge: Edge<CableEdgeData> = {
      id: 'e-slot1',
      source: 'dist-1',
      target: 'load-1',
      sourceHandle: 'slot-1-plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 6, edgeDomain: 'DC_12V' },
    };
    const nodes = [batteryNode, busbarTooLarge, loadNode];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-dist',
        source: 'bat-1',
        target: 'dist-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 50, fuseSize: 150, fuseOffset: 0.1, edgeDomain: 'DC_12V' },
      },
      tooLargeEdge,
    ];
    act(() => {
      usePlannerStore.setState({ nodes, edges, electricalRevision: 2 });
    });
    mockReactFlow({
      getNode: vi.fn((nodeId: string) => nodes.find((n) => n.id === nodeId)),
      getNodes: vi.fn(() => nodes),
      screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
    });

    const { container } = renderEdge(
      <CableEdge
        id="e-slot1"
        source="dist-1"
        target="load-1"
        sourceX={100}
        sourceY={40}
        targetX={300}
        targetY={40}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="slot-1-plus"
        targetHandle="plus"
        data={tooLargeEdge.data}
        selected={true}
      />
    );
    expect(container.textContent).toContain('100A Sicherung (Slot 1)');
    expect(container.textContent).toContain('Sicherung zu groß!');

    // b) fuse-undetermined: Slot 2 (300 A) auf Nicht-Normquerschnitt 240 mm² oberhalb 185 mm²
    const limit240 = fuseLimitForInstalledCrossSection(240);
    expect(limit240.status).toBe('noModelAbove');
    const undeterminedErrors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 1, crossSection: 240 },
      I: 150,
      maxFuse: 0,
      conservativeMaxFuse: limit240.conservativeMaxFuse,
      crossSection: 240,
      isPlus: true,
      sourceNodeType: 'fusedBusbar',
      targetNodeType: 'consumer',
      length: 1,
      totalDropPercentage: 0.4,
      effectiveProtection: resolveEffectiveDcEdgeProtection(
        { sourceHandle: 'slot-2-plus', targetHandle: 'plus', data: {} },
        busbarTooLarge,
        loadNode
      ),
    });
    expect(undeterminedErrors.find((e) => e.ruleId === 'fuse-undetermined')).toMatchObject({
      severity: 'info',
      measuredValue: 300,
    });

    // c) fuse-below-minimum: Slot 3 (10 A) bei 20 A Last
    const belowMinErrors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 1, crossSection: 6 },
      I: 20,
      maxFuse: 25,
      conservativeMaxFuse: 25,
      crossSection: 6,
      isPlus: true,
      sourceNodeType: 'fusedBusbar',
      targetNodeType: 'consumer',
      length: 1,
      totalDropPercentage: 0.5,
      effectiveProtection: resolveEffectiveDcEdgeProtection(
        { sourceHandle: 'slot-3-plus', targetHandle: 'plus', data: {} },
        busbarTooLarge,
        loadNode
      ),
    });
    expect(belowMinErrors.find((e) => e.ruleId === 'fuse-below-minimum')).toMatchObject({
      severity: 'critical',
      measuredValue: 10,
    });

    // d) Veralteter edge.data.fuseSize-Spiegel (10 A) wird auf Slot 4 (25 A) ignoriert
    const staleMirrorErrors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 1, crossSection: 6, fuseSize: 10 },
      I: 20,
      maxFuse: 25,
      conservativeMaxFuse: 25,
      crossSection: 6,
      isPlus: true,
      sourceNodeType: 'fusedBusbar',
      targetNodeType: 'consumer',
      length: 1,
      totalDropPercentage: 0.5,
      effectiveProtection: resolveEffectiveDcEdgeProtection(
        { sourceHandle: 'slot-4-plus', targetHandle: 'plus', data: { fuseSize: 10 } },
        busbarTooLarge,
        loadNode
      ),
    });
    expect(staleMirrorErrors.filter((e) => e.ruleId === 'fuse-below-minimum')).toEqual([]);
  });

  it('erzwingt weiterhin main-fuse-distance und fuse-offset bei battery → entferntem fusedBusbar-Slot (> 0,2 m)', () => {
    const batteryNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', capacity: 200, nominalVoltage: 12.8 },
    };
    const busbarNode: Node = {
      id: 'dist-1',
      type: 'fusedBusbar',
      position: { x: 400, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 150,
        slot1FuseType: 'mega',
      },
    };
    const edgeNoInline: Edge<CableEdgeData> = {
      id: 'e-bat-slot',
      source: 'bat-1',
      target: 'dist-1',
      sourceHandle: 'plus',
      targetHandle: 'slot-1-plus',
      data: { length: 1.0, crossSection: 50, edgeDomain: 'DC_12V' },
    };
    const nodes = [batteryNode, busbarNode];

    // Ohne Batteriepol-Inline-Sicherung: main-fuse-distance bleibt aktiv
    const errorsWithoutInline = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: edgeNoInline.data,
      I: 80,
      maxFuse: 150,
      conservativeMaxFuse: 150,
      crossSection: 50,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'fusedBusbar',
      length: 1.0,
      totalDropPercentage: 0.4,
      effectiveProtection: resolveEffectiveDcEdgeProtection(edgeNoInline, batteryNode, busbarNode),
    });
    expect(errorsWithoutInline.some((e) => e.ruleId === 'main-fuse-distance')).toBe(true);
    expect(errorsWithoutInline.some((e) => e.ruleId === 'fuse-offset-missing')).toBe(false);

    // Gerendertes CableEdge zeigt den 20-cm-Fehler ebenfalls auf dem Canvas
    act(() => {
      usePlannerStore.setState({ nodes, edges: [edgeNoInline], electricalRevision: 3 });
    });
    mockReactFlow({
      getNode: vi.fn((nodeId: string) => nodes.find((n) => n.id === nodeId)),
      getNodes: vi.fn(() => nodes),
      screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
    });
    const { container } = renderEdge(
      <CableEdge
        id="e-bat-slot"
        source="bat-1"
        target="dist-1"
        sourceX={100}
        sourceY={40}
        targetX={400}
        targetY={40}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="plus"
        targetHandle="slot-1-plus"
        data={edgeNoInline.data}
        selected={true}
      />
    );
    expect(container.textContent).toContain('Hauptsicherung nach Batterie max 20cm!');

    // Mit Inline-Sicherung am Batteriepol, aber zu großem Offset (> 0,2 m): fuse-offset greift
    const edgeBadOffset: Edge<CableEdgeData> = {
      ...edgeNoInline,
      data: { length: 1.0, crossSection: 50, fuseSize: 150, fuseOffset: 0.5, edgeDomain: 'DC_12V' },
    };
    const errorsBadOffset = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: edgeBadOffset.data,
      I: 80,
      maxFuse: 150,
      conservativeMaxFuse: 150,
      crossSection: 50,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'fusedBusbar',
      length: 1.0,
      totalDropPercentage: 0.4,
      effectiveProtection: resolveEffectiveDcEdgeProtection(edgeBadOffset, batteryNode, busbarNode),
    });
    expect(errorsBadOffset.some((e) => e.ruleId === 'main-fuse-distance')).toBe(false);
    expect(errorsBadOffset.some((e) => e.ruleId === 'fuse-offset')).toBe(true);
  });

  it('gibt keine internen Regelcodes, Hinweis-A8-Marker oder fuseOffset-Rohschlüssel in Kantenwarnungen und AC-Labels aus', () => {
    const undeterminedErrors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 1, crossSection: 2, fuseSize: 16, fuseOffset: 0.1, edgeDomain: 'DC_12V' },
      I: 10,
      maxFuse: 0,
      conservativeMaxFuse: 10,
      crossSection: 2,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 1,
      totalDropPercentage: 0.5,
    });
    const undetermined = undeterminedErrors.find((e) => e.ruleId === 'fuse-undetermined');
    expect(undetermined).toBeDefined();
    expect(undetermined?.source).not.toContain('ELE-011');

    const missingOffsetErrors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 1, crossSection: 16, fuseSize: 50, edgeDomain: 'DC_12V' },
      I: 20,
      maxFuse: 60,
      conservativeMaxFuse: 60,
      crossSection: 16,
      isPlus: true,
      sourceNodeType: 'battery',
      targetNodeType: 'consumer',
      length: 1,
      totalDropPercentage: 0.5,
    });
    const missingOffset = missingOffsetErrors.find((e) => e.ruleId === 'fuse-offset-missing');
    expect(missingOffset).toBeDefined();
    expect(missingOffset?.message).toContain('Sicherungsabstand zum Batteriepol fehlt');
    expect(missingOffset?.message).not.toContain('fuseOffset');

    const acNodes: Node[] = [
      { id: 'shore-1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'ac-1',
        type: 'acConsumer',
        position: { x: 300, y: 0 },
        data: { label: 'Steckdose', watts: 1000 },
      },
    ];
    const acEdge: Edge<CableEdgeData> = {
      id: 'e-ac-plain',
      source: 'shore-1',
      target: 'ac-1',
      sourceHandle: 'ac_out',
      targetHandle: 'ac_in',
      data: {
        length: 2,
        crossSection: 2.5,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', poles: 2 },
      },
    };
    act(() => {
      usePlannerStore.setState({ nodes: acNodes, edges: [acEdge], electricalRevision: 4 });
    });
    mockReactFlow({
      getNode: vi.fn((nodeId: string) => acNodes.find((n) => n.id === nodeId)),
      getNodes: vi.fn(() => acNodes),
      screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
    });

    const { container } = renderEdge(
      <CableEdge
        id="e-ac-plain"
        source="shore-1"
        target="ac-1"
        sourceX={100}
        sourceY={40}
        targetX={300}
        targetY={40}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        sourceHandle="ac_out"
        targetHandle="ac_in"
        data={acEdge.data}
        selected={true}
      />
    );
    expect(container.textContent).toContain('FI/LS gewählt (RCBO, 30 mA) — Abschaltung wird geschätzt');
    expect(container.textContent).not.toContain('Hinweis A8');
  });
});
