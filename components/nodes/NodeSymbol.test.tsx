import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodeSymbol, type NodeSymbolKind } from './NodeSymbol';
import { IEC_SYMBOLS } from './iecSymbols';
import { NODE_TYPE_DESIGNATOR_BASE, designatorMapFor } from './designatorModel';
import { BUILTIN_COMPONENT_SPECS } from '../registry/builtinComponents';
import GroundNode from './GroundNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => (
      <div data-testid={testId || 'react-flow-handle'} {...asDivProps(props)} />
    ),
    Position: {
      Left: 'left',
      Right: 'right',
      Top: 'top',
      Bottom: 'bottom',
    },
  };
});

const ALL_SYMBOL_KINDS: readonly NodeSymbolKind[] = [
  'battery',
  'charger',
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'consumer',
  'consumer-ac',
  'fuse',
  'mainSwitch',
  'ground',
  'inverter',
  'shore',
  'transferSwitch',
  'electroblock',
  'powerstation',
  'shunt',
  'solar',
  'busbar',
  'fusedBusbar',
  'conduit',
];

const SPEC_ID_TO_SYMBOL_KIND: Readonly<Record<string, NodeSymbolKind>> = {
  battery: 'battery',
  charger: 'charger',
  mpptController: 'mpptController',
  dcdcCharger: 'dcdcCharger',
  acBatteryCharger: 'acBatteryCharger',
  consumer: 'consumer',
  consumer230v: 'consumer-ac',
  fuse: 'fuse',
  mainSwitch: 'mainSwitch',
  ground: 'ground',
  inverter: 'inverter',
  shorePower: 'shore',
  transferSwitch: 'transferSwitch',
  electroblock: 'electroblock',
  powerstation: 'powerstation',
  shunt: 'shunt',
  solar: 'solar',
  busbar: 'busbar',
  fusedBusbar: 'fusedBusbar',
  conduit: 'conduit',
};

describe('IEC 60617 NodeSymbol & palette symbol coverage', () => {
  it('renders a distinct inline 24x24 IEC 60617 SVG with 1.5px non-scaling stroke and no Lucide fallback for all 19 electric symbol kinds', () => {
    const geometrySignatures = new Map<NodeSymbolKind, string>();

    for (const kind of ALL_SYMBOL_KINDS) {
      const { container, unmount } = render(<NodeSymbol kind={kind} />);
      const svg = container.querySelector('svg');
      expect(svg, `${kind} should render an inline SVG`).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('stroke')).toBe('currentColor');
      expect(svg?.getAttribute('stroke-width')).toBe('1.5');
      expect(svg?.getAttribute('data-iec-symbol')).toBe(kind);
      expect(svg?.style.vectorEffect).toBe('non-scaling-stroke');
      expect(svg?.classList.contains('lucide')).toBe(false);

      // Capture inner SVG geometry so we can verify zero duplicated symbols
      geometrySignatures.set(kind, svg?.innerHTML ?? '');
      unmount();
    }

    expect(geometrySignatures.size).toBe(20);
    expect(new Set(geometrySignatures.values()).size).toBe(20);

    // Explicitly verify previously duplicated pairs have distinct geometry
    expect(geometrySignatures.get('busbar')).not.toBe(geometrySignatures.get('fusedBusbar'));
    expect(geometrySignatures.get('shore')).not.toBe(geometrySignatures.get('acBatteryCharger'));
    expect(geometrySignatures.get('shore')).not.toBe(geometrySignatures.get('charger'));
    expect(geometrySignatures.get('acBatteryCharger')).not.toBe(geometrySignatures.get('charger'));
  });

  it('wires the exact same shared IEC 60617 SVG icons into all 19 electric specs (18 selectable + legacy charger) in builtinComponents', () => {
    const electricSpecs = BUILTIN_COMPONENT_SPECS.filter((spec) => spec.mode === 'electric');
    const selectableElectric = electricSpecs.filter((spec) => spec.selectable !== false);
    expect(electricSpecs).toHaveLength(20);
    expect(selectableElectric).toHaveLength(19);

    for (const spec of electricSpecs) {
      const kind = SPEC_ID_TO_SYMBOL_KIND[spec.id];
      expect(kind, `missing symbol kind mapping for ${spec.id}`).toBeDefined();
      expect(spec.icon).toBe(IEC_SYMBOLS[kind!]);

      // Verify sidebar palette size (16px via className="h-4 w-4") renders cleanly
      const Icon = spec.icon;
      const { container, unmount } = render(<Icon className="h-4 w-4" aria-hidden="true" />);
      const svg = container.querySelector('svg');
      expect(svg?.getAttribute('data-iec-symbol')).toBe(kind);
      expect(svg?.classList.contains('lucide')).toBe(false);
      unmount();
    }
  });

  it('renders IEC 60617-S00194 chassis rake and GND (not PE) on GroundNode', () => {
    const { container } = render(<GroundNode id="gnd-1" data={{}} isConnectable={true} />);
    expect(screen.getByTestId('din-code')).toHaveTextContent('GND');
    const symbolRoot = container.querySelector('[data-designator]');
    expect(symbolRoot).toHaveAttribute('data-designator', 'GND');
    expect(symbolRoot).toHaveAttribute('data-din', 'GND');
    expect(symbolRoot?.textContent).not.toContain('PE');

    const svg = container.querySelector('svg[data-iec-symbol="ground"]');
    expect(svg).not.toBeNull();
    // Chassis rake has 5 lines: vertical stem, horizontal bar, and 3 diagonal rake teeth
    const lines = Array.from(svg!.querySelectorAll('line'));
    expect(lines).toHaveLength(5);
    const diagonalTeeth = lines.filter(
      (line) =>
        line.getAttribute('x1') !== line.getAttribute('x2') &&
        line.getAttribute('y1') !== line.getAttribute('y2')
    );
    expect(diagonalTeeth).toHaveLength(3);
  });

  it('repairs IEC 60617 geometry on battery, fuse, mainSwitch, inverter, and solar', () => {
    // Battery: 4 solid plates (no hollow rect with fill="none")
    const bat = render(<NodeSymbol kind="battery" />);
    const batRects = Array.from(bat.container.querySelectorAll('rect'));
    expect(batRects.every((rect) => rect.getAttribute('fill') !== 'none')).toBe(true);
    bat.unmount();

    // Fuse: straight conductor line through rectangle, no ANSI zigzag path
    const fuse = render(<NodeSymbol kind="fuse" />);
    expect(fuse.container.querySelectorAll('path')).toHaveLength(0);
    expect(fuse.container.querySelectorAll('line')).toHaveLength(1);
    expect(fuse.container.querySelectorAll('rect')).toHaveLength(1);
    fuse.unmount();

    // Main switch: includes perpendicular disconnector bar (vertical line x1 === x2)
    const sw = render(<NodeSymbol kind="mainSwitch" />);
    const verticalBars = Array.from(sw.container.querySelectorAll('line')).filter(
      (line) => line.getAttribute('x1') === line.getAttribute('x2')
    );
    expect(verticalBars.length).toBeGreaterThanOrEqual(1);
    sw.unmount();

    // Inverter: diagonal divider + DC equals lines + AC sine path
    const inv = render(<NodeSymbol kind="inverter" />);
    expect(inv.container.querySelectorAll('rect')).toHaveLength(1);
    expect(inv.container.querySelectorAll('path')).toHaveLength(1);
    const invDiagonal = Array.from(inv.container.querySelectorAll('line')).filter(
      (line) =>
        line.getAttribute('x1') !== line.getAttribute('x2') &&
        line.getAttribute('y1') !== line.getAttribute('y2')
    );
    expect(invDiagonal).toHaveLength(1);
    inv.unmount();

    // Solar: 1.5px stroke width
    const solar = render(<NodeSymbol kind="solar" />);
    expect(solar.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.5');
    solar.unmount();
  });

  it('separates shore icon left conductor and right plug lines around the socket arc vertex', () => {
    const { container } = render(<NodeSymbol kind="shore" />);
    const svg = container.querySelector('svg[data-iec-symbol="shore"]');
    expect(svg).not.toBeNull();

    const lines = Array.from(svg!.querySelectorAll('line'));
    expect(lines).toHaveLength(2);

    const [leftLine, rightLine] = lines.map((line) => ({
      x1: Number(line.getAttribute('x1')),
      y1: Number(line.getAttribute('y1')),
      x2: Number(line.getAttribute('x2')),
      y2: Number(line.getAttribute('y2')),
    }));

    expect(leftLine).toEqual({ x1: 2, y1: 14.5, x2: 11, y2: 14.5 });
    expect(rightLine).toEqual({ x1: 14.5, y1: 14.5, x2: 22, y2: 14.5 });
    expect(leftLine!.x2).toBeLessThan(rightLine!.x1);
  });

  it('assigns 19 unique collision-free 1-based IEC 81346 designators across all 19 electric types', () => {
    const allTypes = Object.keys(NODE_TYPE_DESIGNATOR_BASE);
    expect(allTypes).toHaveLength(20);

    // Standalone defaults are all unique with no PE, W0, U1, or dot suffixes
    const baseValues = Object.values(NODE_TYPE_DESIGNATOR_BASE);
    expect(new Set(baseValues).size).toBe(20);
    expect(baseValues).not.toContain('PE');
    expect(baseValues).not.toContain('W0');
    expect(baseValues).not.toContain('U1');
    expect(baseValues.every((value) => !value.includes('.'))).toBe(true);

    // Combined plan with all 19 types yields 19 unique sequential designators
    const nodes = allTypes.map((type, idx) => ({ id: `node-${idx}`, type }));
    const map = designatorMapFor(nodes);
    const assigned = Array.from(map.values());
    expect(assigned).toHaveLength(20);
    expect(new Set(assigned).size).toBe(20);
    expect(assigned).not.toContain('PE');
    expect(assigned).not.toContain('W0');
    expect(assigned).not.toContain('U1');
    expect(assigned.every((value) => !value.includes('.'))).toBe(true);
  });
});
