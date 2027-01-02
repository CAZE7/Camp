import type React from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge } from '@xyflow/react';
import ConduitNode from './ConduitNode';
import type { MockHandleProps } from '../../test-helpers/reactflowMocks';
import { usePlannerStore } from '../../store/usePlannerStore';

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => {
      const { type, position, id, style } = props;
      return (
        <div
          className="react-flow__handle"
          data-testid={testId || 'react-flow-handle'}
          data-type={type}
          data-position={position}
          data-id={id}
          style={style}
        />
      );
    },
    Position: {
      Left: 'left',
      Right: 'right',
      Top: 'top',
      Bottom: 'bottom',
    },
  };
});

function setPlannerEdges(edges: Array<Partial<Edge> & { id: string }>): void {
  const normalized: Edge[] = edges.map((edge) => ({
    source: 'n1',
    target: 'n2',
    ...edge,
  }));
  act(() => {
    usePlannerStore.setState((state) => ({
      nodes: [],
      edges: normalized,
      waterNodes: [],
      waterEdges: [],
      electricalRevision: state.electricalRevision + 1,
    }));
  });
}

/**
 * Der Füllgrad ist eine AUSSAGE ÜBER DIE VERLEGUNG — er darf nur erscheinen,
 * wenn Rohrtyp und alle Querschnitte bekannt sind. Diese Datei prüft beides:
 * die Zahl im Normalfall und das „nicht bewertet“ in den beiden Fällen, in
 * denen die Karte früher mit einem unterstellten 2,5-mm²-Kabel gerechnet hat
 * (Regel M — keine stille Annahme).
 */
describe('ConduitNode Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPlannerEdges([]);
  });

  afterEach(() => {
    setPlannerEdges([]);
  });

  it('renders Leerrohr without declared type as not evaluated', () => {
    render(<ConduitNode id="1" data={{}} />);
    expect(screen.getByText(/^Leerrohr \(Typ nicht angegeben\)$/)).toBeInTheDocument();
    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/kein Typ hinterlegt/i)).toBeInTheDocument();
  });

  it('renders custom label and conduitType when provided in data', () => {
    render(<ConduitNode id="1" data={{ label: 'Main Conduit', conduitType: 'EN 32' }} />);
    expect(screen.getByText(/Main Conduit/i)).toBeInTheDocument();
    expect(screen.getByText(/\(EN 32\)/i)).toBeInTheDocument();
  });

  it('does not claim a 0% fill when no cables are assigned', () => {
    render(<ConduitNode id="1" data={{ conduitType: 'EN 20' }} />);
    expect(screen.getByText('Zugewiesene Kabel: 0')).toBeInTheDocument();
    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
  });

  it('calculates fill correctly with assigned cables', () => {
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 1.5 } }]);

    render(<ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['edge-1'] }} />);
    expect(screen.getByText('Zugewiesene Kabel: 1')).toBeInTheDocument();
    // EN 20 inner diam = 16.9 (area = 224.3). 1.5mm2 outer = 2.4 (area = 4.52). 4.52 / 224.3 * 100 = ~2%
    expect(screen.getByText(/Füllgrad: 2.0%/i)).toBeInTheDocument();
  });

  it('shows overfill warning when capacity exceeds 60%', () => {
    // EN 20 area ~224.3, 60% = ~134.5
    // 50mm2 cable outer diam = 13.5 (area ~143.1). 143.1 / 224.3 = 63.8%
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 50.0 } }]);

    const { container } = render(
      <ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['edge-1'] }} />
    );

    // Check main warning text
    expect(
      screen.getByText('Kanal überfüllt! Gefahr durch Hitzestau in der Kabelbündelung.')
    ).toBeInTheDocument();
    // Check recommendation text
    expect(screen.getByText(/Bitte mindestens EN 25 Rohr verwenden./i)).toBeInTheDocument();

    // Check if the overfill token classes are present
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('bg-warn-critical-bg');
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
  });

  it('does not invent a percentage for an unknown conduit type', () => {
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 1.5 } }]);

    render(<ConduitNode id="1" data={{ conduitType: 'M20', assignedEdges: ['edge-1'] }} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/Innendurchmesser in der Tabelle/i)).toBeInTheDocument();
    expect(screen.queryByText(/Füllgrad: 2.0%/i)).not.toBeInTheDocument();
  });

  it('does not fall back to 2,5 mm² when a cable has no cross-section', () => {
    // 2,5 mm² in EN 20 ergäbe ~3,1 % — genau diese (erfundene) Zahl darf nicht erscheinen.
    setPlannerEdges([{ id: 'edge-1', data: {} }]);

    render(<ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['edge-1'] }} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/fehlt der Querschnitt/i)).toBeInTheDocument();
    expect(screen.queryByText(/Füllgrad: 3.1%/i)).not.toBeInTheDocument();
  });

  it('does not count a stale assignment as an empty, passing conduit', () => {
    setPlannerEdges([]);

    render(<ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['deleted-edge'] }} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/fehlende Kante/i)).toBeInTheDocument();
  });

  it('does not calculate fill from a duplicate valid assignment', () => {
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 1.5 } }]);

    render(<ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['edge-1', 'edge-1'] }} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/1 doppelte oder leere\/ungültige Kabelzuordnung/i)).toBeInTheDocument();
    expect(screen.queryByText(/Füllgrad: 2,0%/i)).not.toBeInTheDocument();
  });

  it('shows both duplicate and stale references as invalid without partially evaluating', () => {
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 1.5 } }]);

    render(
      <ConduitNode
        id="1"
        data={{ conduitType: 'EN 20', assignedEdges: ['edge-1', 'edge-1', 'deleted-edge'] }}
      />
    );

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/1 weitere eindeutige ID.*keine vorhandene Kante/i)).toBeInTheDocument();
  });

  it('marks malformed persisted assignment entries invalid', () => {
    setPlannerEdges([]);
    const corruptData = {
      conduitType: 'EN 20',
      assignedEdges: [null, ''],
    } as unknown as React.ComponentProps<typeof ConduitNode>['data'];

    render(<ConduitNode id="1" data={corruptData} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/2 doppelte oder leere\/ungültige Kabelzuordnung/i)).toBeInTheDocument();
  });

  it('does not estimate an unsupported cable section from the 2.5 mm² fallback', () => {
    setPlannerEdges([{ id: 'edge-1', data: { crossSection: 121 } }]);

    render(<ConduitNode id="1" data={{ conduitType: 'EN 20', assignedEdges: ['edge-1'] }} />);

    expect(screen.getByText(/Füllgrad: nicht bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/kein Außendurchmesser hinterlegt/i)).toBeInTheDocument();
    expect(screen.queryByText(/Füllgrad: 3.1%/i)).not.toBeInTheDocument();
  });

  it('applies selected styling when selected is true and not overfilled', () => {
    const { container } = render(<ConduitNode id="1" data={{ conduitType: 'EN 20' }} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('renders no React Flow Handle elements', () => {
    const { container } = render(<ConduitNode id="1" data={{ conduitType: 'EN 20' }} />);
    expect(screen.queryAllByTestId('react-flow-handle')).toHaveLength(0);
    expect(container.querySelectorAll('.react-flow__handle')).toHaveLength(0);
  });
});
