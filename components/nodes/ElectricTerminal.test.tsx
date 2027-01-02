import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { BUILTIN_COMPONENT_SPECS } from '../registry/builtinComponents';
import { resolveHandleAccessibleName } from '../planner/FlowCanvas';
import {
  getTerminalAccessibleLabel,
  getTerminalDotColor,
  getTerminalPinLabel,
  TERMINAL_TOP_CENTER,
  TERMINAL_TOP_DUAL_MINUS,
  TERMINAL_TOP_DUAL_PLUS,
} from './ElectricTerminal';
import BusbarNode from './BusbarNode';
import FusedBusbarNode from './FusedBusbarNode';
import PowerstationNode from './PowerstationNode';

const CONNECTABLE_ELECTRIC_SPECS = BUILTIN_COMPONENT_SPECS.filter(
  (spec) => spec.mode === 'electric' && spec.id !== 'conduit'
);

describe('ElectricTerminal — unified domain handles across all 18 electric nodes', () => {
  it('covers all 19 connectable electric components', () => {
    expect(CONNECTABLE_ELECTRIC_SPECS).toHaveLength(19);
  });

  it.each(CONNECTABLE_ELECTRIC_SPECS.map((spec) => [spec.id, spec] as const))(
    '%s renders visible pin markings, domain metadata, and preserved handle IDs',
    (nodeType, spec) => {
      const NodeComponent = spec.node;
      // Busbar with unknown role and combi inverter render all declared handles matching builtinComponents.ts
      const data =
        nodeType === 'busbar'
          ? { rating: 250 }
          : nodeType === 'inverter'
            ? { ...(spec.defaults ?? {}), hasTransferSwitch: true }
            : { ...(spec.defaults ?? {}) };
      const { container } = render(
        <ReactFlowProvider>
          <NodeComponent
            id={`node-${nodeType}`}
            type={nodeType}
            data={data}
            isConnectable={true}
            selected={false}
            dragging={false}
            draggable={true}
            selectable={true}
            deletable={true}
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );

      const handles = Array.from(container.querySelectorAll<HTMLElement>('.react-flow__handle'));
      expect(handles).toHaveLength(spec.handles.length);

      for (const expectedHandle of spec.handles) {
        const match = handles.find(
          (el) =>
            el.getAttribute('data-handleid') === expectedHandle.id &&
            el.classList.contains(expectedHandle.type)
        );
        expect(
          match,
          `Missing handle ${expectedHandle.type}:${expectedHandle.id} on ${nodeType}`
        ).toBeDefined();

        if (!match) continue;
        // PowerstationNode overrides DC-Out labels dynamically from nominalVoltage (default 12.8 V -> 12V)
        const expectedPin =
          nodeType === 'powerstation' && expectedHandle.id === 'dc_out_plus'
            ? '12V+'
            : nodeType === 'powerstation' && expectedHandle.id === 'dc_out_minus'
              ? '12V−'
              : getTerminalPinLabel(nodeType, expectedHandle.id, expectedHandle.type);
        const expectedLabel =
          nodeType === 'powerstation' && expectedHandle.id === 'dc_out_plus'
            ? '12V Out Plus – DC-Ausgang'
            : nodeType === 'powerstation' && expectedHandle.id === 'dc_out_minus'
              ? '12V Out Minus – DC-Ausgang'
              : getTerminalAccessibleLabel(nodeType, expectedHandle.id, expectedHandle.type);
        const pin = match.querySelector<HTMLElement>('.electric-terminal__pin');
        expect(pin, `Missing visible pin marking on ${nodeType} ${expectedHandle.id}`).not.toBeNull();
        expect(pin?.textContent).toBe(expectedPin);
        expect(match.getAttribute('data-handle-domain')).toBe(expectedHandle.domain);
        expect(match.getAttribute('data-handle-label')).toBe(expectedLabel);
        // WCAG 2.5.3 (axe-core label-content-name-mismatch): axe strips parentheticals
        // and checks that visible alphanumeric word tokens appear as whole tokens in the accessible name.
        const toAxeTokens = (text: string) =>
          text
            .replace(/\([^()]*\)/g, ' ')
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(Boolean);
        const visibleTokens = toAxeTokens(expectedPin);
        if (visibleTokens.length > 0) {
          const nameTokens = toAxeTokens(expectedLabel);
          for (const token of visibleTokens) {
            expect(
              nameTokens,
              `WCAG 2.5.3: visible pin token "${token}" from "${expectedPin}" must appear as a non-parenthetical word token in "${expectedLabel}" on ${nodeType}:${expectedHandle.id}`
            ).toContain(token);
          }
        }

        const dot = match.querySelector<HTMLElement>(':scope > div');
        expect(dot?.style.background).toBe(
          getTerminalDotColor(nodeType, expectedHandle.id, expectedHandle.type)
        );
      }
    }
  );

  it('styles all 8 AC 230V handles with var(--wire-ac) and announces 230V', () => {
    const acHandles: Array<{
      nodeType: string;
      id: string;
      type: 'source' | 'target';
      expectedPin: string;
      expectedLabel: string;
    }> = [
      {
        nodeType: 'inverter',
        id: 'ac_in',
        type: 'target',
        expectedPin: '230V',
        expectedLabel: '230V Landstrom',
      },
      {
        nodeType: 'inverter',
        id: 'plus',
        type: 'source',
        expectedPin: '230V',
        expectedLabel: '230V',
      },
      {
        nodeType: 'shorePower',
        id: 'plus',
        type: 'source',
        expectedPin: '230V',
        expectedLabel: '230V',
      },
      {
        nodeType: 'consumer230v',
        id: 'plus',
        type: 'target',
        expectedPin: '230V',
        expectedLabel: '230V',
      },
      {
        nodeType: 'acBatteryCharger',
        id: 'ac_in',
        type: 'target',
        expectedPin: '230V',
        expectedLabel: '230V',
      },
      {
        nodeType: 'transferSwitch',
        id: 'ac_shore_in',
        type: 'target',
        expectedPin: 'Land',
        expectedLabel: 'Land – Landstrom 230V',
      },
      {
        nodeType: 'transferSwitch',
        id: 'ac_inv_in',
        type: 'target',
        expectedPin: 'WR',
        expectedLabel: 'WR – Wechselrichter 230V',
      },
      {
        nodeType: 'transferSwitch',
        id: 'ac_out',
        type: 'source',
        expectedPin: '230V',
        expectedLabel: '230V',
      },
    ];

    expect(acHandles).toHaveLength(8);
    for (const item of acHandles) {
      expect(getTerminalDotColor(item.nodeType, item.id, item.type)).toBe('var(--wire-ac)');
      expect(getTerminalPinLabel(item.nodeType, item.id, item.type)).toBe(item.expectedPin);
      expect(getTerminalAccessibleLabel(item.nodeType, item.id, item.type)).toBe(item.expectedLabel);
      expect(getTerminalAccessibleLabel(item.nodeType, item.id, item.type)).toContain('230V');
    }
  });

  it('gives TransferSwitchNode distinct accessible labels and pin markings for ac_shore_in and ac_inv_in', () => {
    const shoreLabel = getTerminalAccessibleLabel('transferSwitch', 'ac_shore_in', 'target');
    const invLabel = getTerminalAccessibleLabel('transferSwitch', 'ac_inv_in', 'target');
    expect(shoreLabel).not.toBe(invLabel);
    expect(shoreLabel).toBe('Land – Landstrom 230V');
    expect(invLabel).toBe('WR – Wechselrichter 230V');

    expect(getTerminalPinLabel('transferSwitch', 'ac_shore_in', 'target')).toBe('Land');
    expect(getTerminalPinLabel('transferSwitch', 'ac_inv_in', 'target')).toBe('WR');
    expect(getTerminalPinLabel('transferSwitch', 'ac_out', 'source')).toBe('230V');
  });

  it('resolveHandleAccessibleName prefers data-handle-label and falls back to handleDomain', () => {
    // 1. Explicit data-handle-label wins
    const explicitHandle = document.createElement('div');
    explicitHandle.className = 'react-flow__handle source';
    explicitHandle.dataset.handleid = 'plus';
    explicitHandle.dataset.handleLabel = '230V';
    expect(resolveHandleAccessibleName(explicitHandle)).toBe('230V');

    // 2. Fallback via enclosing node class + handleDomain (even without data-handle-label)
    const inverterWrapper = document.createElement('div');
    inverterWrapper.className = 'react-flow__node react-flow__node-inverter';
    const invOutHandle = document.createElement('div');
    invOutHandle.className = 'react-flow__handle source';
    invOutHandle.dataset.handleid = 'plus';
    inverterWrapper.appendChild(invOutHandle);
    expect(resolveHandleAccessibleName(invOutHandle)).toBe('230V');

    const shoreWrapper = document.createElement('div');
    shoreWrapper.className = 'react-flow__node react-flow__node-shorePower';
    const shoreHandle = document.createElement('div');
    shoreHandle.className = 'react-flow__handle source';
    shoreHandle.dataset.handleid = 'plus';
    shoreWrapper.appendChild(shoreHandle);
    expect(resolveHandleAccessibleName(shoreHandle)).toBe('230V');

    const consumerAcWrapper = document.createElement('div');
    consumerAcWrapper.className = 'react-flow__node react-flow__node-consumer230v';
    const consumerAcHandle = document.createElement('div');
    consumerAcHandle.className = 'react-flow__handle target';
    consumerAcHandle.dataset.handleid = 'plus';
    consumerAcWrapper.appendChild(consumerAcHandle);
    expect(resolveHandleAccessibleName(consumerAcHandle)).toBe('230V');

    const atsWrapper = document.createElement('div');
    atsWrapper.className = 'react-flow__node react-flow__node-transferSwitch';
    const atsShore = document.createElement('div');
    atsShore.className = 'react-flow__handle target';
    atsShore.dataset.handleid = 'ac_shore_in';
    const atsInv = document.createElement('div');
    atsInv.className = 'react-flow__handle target';
    atsInv.dataset.handleid = 'ac_inv_in';
    atsWrapper.append(atsShore, atsInv);
    expect(resolveHandleAccessibleName(atsShore)).toBe('Land – Landstrom 230V');
    expect(resolveHandleAccessibleName(atsInv)).toBe('WR – Wechselrichter 230V');

    const groundWrapper = document.createElement('div');
    groundWrapper.className = 'react-flow__node react-flow__node-ground';
    const groundHandle = document.createElement('div');
    groundHandle.className = 'react-flow__handle target';
    groundHandle.dataset.handleid = 'minus';
    groundWrapper.appendChild(groundHandle);
    expect(resolveHandleAccessibleName(groundHandle)).toBe('GND Masse');
  });

  it('uses GND and GND Masse (not PE) for ground terminal pins and accessible labels', () => {
    expect(getTerminalPinLabel('ground', 'minus', 'target')).toBe('GND');
    expect(getTerminalPinLabel('ground', 'minus', 'source')).toBe('GND');
    expect(getTerminalAccessibleLabel('ground', 'minus', 'target')).toBe('GND Masse');
    expect(getTerminalAccessibleLabel('ground', 'minus', 'source')).toBe('GND Masse');
  });

  it('distinguishes fusedBusbar slot inputs (Eingang) from slot outputs (Abgang)', () => {
    expect(getTerminalAccessibleLabel('fusedBusbar', 'slot-1-plus', 'target')).toBe('F1 Plus – Eingang');
    expect(getTerminalAccessibleLabel('fusedBusbar', 'slot-1-minus', 'target')).toBe('F1 Minus – Eingang');
    expect(getTerminalAccessibleLabel('fusedBusbar', 'slot-1-plus', 'source')).toBe('F1 Plus – Abgang');
    expect(getTerminalAccessibleLabel('fusedBusbar', 'slot-1-minus', 'source')).toBe('F1 Minus – Abgang');
    expect(getTerminalPinLabel('fusedBusbar', 'slot-3-plus', 'target')).toBe('F3+');
    expect(getTerminalPinLabel('fusedBusbar', 'slot-3-minus', 'target')).toBe('F3−');
  });

  it('does not reuse var(--wire-ac) in .node-symbol--measure', () => {
    const plannerCss = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');
    const measureBlock = plannerCss.match(/\.node-symbol--measure\s*\{[^}]*\}/)?.[0] ?? '';
    expect(measureBlock).not.toBe('');
    expect(measureBlock).not.toContain('--wire-ac');
    expect(measureBlock).toContain('--node-measure');
  });

  it('uses voltage-neutral DC-Out defaults in ElectricTerminal and dynamic voltage labels on PowerstationNode', () => {
    expect(getTerminalPinLabel('powerstation', 'dc_out_plus', 'source')).toBe('DC-Out+');
    expect(getTerminalPinLabel('powerstation', 'dc_out_minus', 'source')).toBe('DC-Out−');
    expect(getTerminalAccessibleLabel('powerstation', 'dc_out_plus', 'source')).toBe(
      'DC-Out Plus – DC-Ausgang'
    );
    expect(getTerminalAccessibleLabel('powerstation', 'dc_out_minus', 'source')).toBe(
      'DC-Out Minus – DC-Ausgang'
    );

    const cases: Array<{ nominalVoltage: number | undefined; expectedClass: number }> = [
      { nominalVoltage: 25.6, expectedClass: 24 },
      { nominalVoltage: 51.2, expectedClass: 48 },
      { nominalVoltage: undefined, expectedClass: 12 },
      { nominalVoltage: 0, expectedClass: 12 },
    ];

    for (const { nominalVoltage, expectedClass } of cases) {
      const { container, unmount } = render(
        <ReactFlowProvider>
          <PowerstationNode
            id={`ps-${expectedClass}`}
            type="powerstation"
            data={{
              label: `PS ${expectedClass}V`,
              nominalVoltage,
            }}
            isConnectable
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );

      const dcPlus = container.querySelector<HTMLElement>('.react-flow__handle[data-handleid="dc_out_plus"]');
      const dcMinus = container.querySelector<HTMLElement>(
        '.react-flow__handle[data-handleid="dc_out_minus"]'
      );
      expect(dcPlus?.querySelector('.electric-terminal__pin')?.textContent).toBe(`${expectedClass}V+`);
      expect(dcPlus?.getAttribute('data-handle-label')).toBe(`${expectedClass}V Out Plus – DC-Ausgang`);
      expect(dcMinus?.querySelector('.electric-terminal__pin')?.textContent).toBe(`${expectedClass}V−`);
      expect(dcMinus?.getAttribute('data-handle-label')).toBe(`${expectedClass}V Out Minus – DC-Ausgang`);
      unmount();
    }
  });

  it('sets explicit inline top positions in JSX for single-pole, 230V AC, dual-pole DC, and multiport nodes', () => {
    const dualPoleDcKinds = [
      'battery',
      'solar',
      'consumer',
      'charger',
      'electroblock',
      'mpptController',
      'dcdcCharger',
    ] as const;

    for (const kind of dualPoleDcKinds) {
      const spec = CONNECTABLE_ELECTRIC_SPECS.find((item) => item.id === kind);
      expect(spec, `missing spec for ${kind}`).toBeDefined();
      if (!spec) continue;
      const NodeComponent = spec.node;
      const { container, unmount } = render(
        <ReactFlowProvider>
          <NodeComponent
            id={`dual-${kind}`}
            type={kind}
            data={{ ...(spec.defaults ?? {}) }}
            isConnectable
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );
      const plusHandles = Array.from(
        container.querySelectorAll<HTMLElement>('.react-flow__handle[data-handleid="plus"]')
      );
      const minusHandles = Array.from(
        container.querySelectorAll<HTMLElement>('.react-flow__handle[data-handleid="minus"]')
      );
      expect(plusHandles.length, `expected plus handles on ${kind}`).toBeGreaterThan(0);
      expect(minusHandles.length, `expected minus handles on ${kind}`).toBeGreaterThan(0);
      for (const handle of plusHandles) {
        expect(handle.style.top, `${kind} plus handle top`).toBe(TERMINAL_TOP_DUAL_PLUS);
      }
      for (const handle of minusHandles) {
        expect(handle.style.top, `${kind} minus handle top`).toBe(TERMINAL_TOP_DUAL_MINUS);
      }
      unmount();
    }

    // Single-pole DC and 230 V AC nodes centered at 50%
    const centeredCases: Array<{ kind: string; handleId: string; roleClass: 'source' | 'target' }> = [
      { kind: 'fuse', handleId: 'plus', roleClass: 'target' },
      { kind: 'fuse', handleId: 'plus', roleClass: 'source' },
      { kind: 'mainSwitch', handleId: 'plus', roleClass: 'target' },
      { kind: 'mainSwitch', handleId: 'plus', roleClass: 'source' },
      { kind: 'shunt', handleId: 'minus', roleClass: 'target' },
      { kind: 'shunt', handleId: 'minus', roleClass: 'source' },
      { kind: 'ground', handleId: 'minus', roleClass: 'target' },
      { kind: 'ground', handleId: 'minus', roleClass: 'source' },
      { kind: 'shorePower', handleId: 'plus', roleClass: 'source' },
      { kind: 'consumer230v', handleId: 'plus', roleClass: 'target' },
      { kind: 'inverter', handleId: 'plus', roleClass: 'source' },
      { kind: 'acBatteryCharger', handleId: 'ac_in', roleClass: 'target' },
    ];

    for (const { kind, handleId, roleClass } of centeredCases) {
      const spec = CONNECTABLE_ELECTRIC_SPECS.find((item) => item.id === kind);
      expect(spec, `missing spec for ${kind}`).toBeDefined();
      if (!spec) continue;
      const NodeComponent = spec.node;
      const { container, unmount } = render(
        <ReactFlowProvider>
          <NodeComponent
            id={`center-${kind}`}
            type={kind}
            data={{ ...(spec.defaults ?? {}) }}
            isConnectable
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );
      const handle = container.querySelector<HTMLElement>(
        `.react-flow__handle.${roleClass}[data-handleid="${handleId}"]`
      );
      expect(handle, `missing ${roleClass}:${handleId} on ${kind}`).not.toBeNull();
      expect(handle?.style.top, `${kind} ${roleClass}:${handleId} top`).toBe(TERMINAL_TOP_CENTER);
      unmount();
    }

    // Inverter DC inputs and AcBatteryCharger DC outputs at 20%/80%
    const mixedDcAcCases: Array<{ kind: string; roleClass: 'source' | 'target' }> = [
      { kind: 'inverter', roleClass: 'target' },
      { kind: 'acBatteryCharger', roleClass: 'source' },
    ];
    for (const { kind, roleClass } of mixedDcAcCases) {
      const spec = CONNECTABLE_ELECTRIC_SPECS.find((item) => item.id === kind);
      if (!spec) continue;
      const NodeComponent = spec.node;
      const { container, unmount } = render(
        <ReactFlowProvider>
          <NodeComponent
            id={`mixed-${kind}`}
            type={kind}
            data={{ ...(spec.defaults ?? {}) }}
            isConnectable
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );
      const plus = container.querySelector<HTMLElement>(
        `.react-flow__handle.${roleClass}[data-handleid="plus"]`
      );
      const minus = container.querySelector<HTMLElement>(
        `.react-flow__handle.${roleClass}[data-handleid="minus"]`
      );
      expect(plus?.style.top, `${kind} ${roleClass}:plus top`).toBe(TERMINAL_TOP_DUAL_PLUS);
      expect(minus?.style.top, `${kind} ${roleClass}:minus top`).toBe(TERMINAL_TOP_DUAL_MINUS);
      unmount();
    }

    // Busbar switches cleanly between dual-pole (20%/80%) and single-pole (50%)
    const busbarCases: Array<{
      role: 'dual' | 'positive' | 'negative' | undefined;
      expectedPlus?: string;
      expectedMinus?: string;
    }> = [
      { role: undefined, expectedPlus: TERMINAL_TOP_DUAL_PLUS, expectedMinus: TERMINAL_TOP_DUAL_MINUS },
      { role: 'dual', expectedPlus: TERMINAL_TOP_DUAL_PLUS, expectedMinus: TERMINAL_TOP_DUAL_MINUS },
      { role: 'positive', expectedPlus: TERMINAL_TOP_CENTER },
      { role: 'negative', expectedMinus: TERMINAL_TOP_CENTER },
    ];
    for (const { role, expectedPlus, expectedMinus } of busbarCases) {
      const { container, unmount } = render(
        <ReactFlowProvider>
          <BusbarNode
            id={`busbar-${role ?? 'unknown'}`}
            type="busbar"
            data={role ? { role, rating: 250 } : { rating: 250 }}
            isConnectable
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
        </ReactFlowProvider>
      );
      if (expectedPlus) {
        const plusHandles = Array.from(
          container.querySelectorAll<HTMLElement>('.react-flow__handle[data-handleid="plus"]')
        );
        expect(plusHandles).toHaveLength(2);
        for (const handle of plusHandles) {
          expect(handle.style.top).toBe(expectedPlus);
        }
      }
      if (expectedMinus) {
        const minusHandles = Array.from(
          container.querySelectorAll<HTMLElement>('.react-flow__handle[data-handleid="minus"]')
        );
        expect(minusHandles).toHaveLength(2);
        for (const handle of minusHandles) {
          expect(handle.style.top).toBe(expectedMinus);
        }
      }
      unmount();
    }

    // FusedBusbarNode multiport handles use inline top directly without --multiport-handle-top
    const { container: fusedContainer, unmount: unmountFused } = render(
      <ReactFlowProvider>
        <FusedBusbarNode
          id="fused-busbar-top"
          type="fusedBusbar"
          data={{ rating: 1000 }}
          isConnectable
          selected={false}
          dragging={false}
          draggable
          selectable
          deletable
          zIndex={0}
          positionAbsoluteX={0}
          positionAbsoluteY={0}
        />
      </ReactFlowProvider>
    );
    const fusedHandles = Array.from(fusedContainer.querySelectorAll<HTMLElement>('.react-flow__handle'));
    expect(fusedHandles).toHaveLength(20);
    for (const handle of fusedHandles) {
      expect(handle.style.top).toMatch(/^\d+%$/);
      expect(handle.style.getPropertyValue('--multiport-handle-top')).toBe('');
    }
    unmountFused();
  });
});
