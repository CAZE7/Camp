import { render } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { BUILTIN_COMPONENT_SPECS } from '../registry/builtinComponents';
import { resolveHandleAccessibleName } from '../planner/FlowCanvas';
import {
  getWaterTerminalAccessibleLabel,
  getWaterTerminalDotColor,
  getWaterTerminalPinLabel,
} from './WaterTerminal';

const WATER_SPECS = BUILTIN_COMPONENT_SPECS.filter((spec) => spec.mode === 'water');

const toAxeTokens = (text: string) =>
  text
    .replace(/\([^()]*\)/g, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

describe('WaterTerminal — unified schematic handles across all 11 water nodes', () => {
  it('covers all 11 water components', () => {
    expect(WATER_SPECS).toHaveLength(11);
  });

  it.each(WATER_SPECS.map((spec) => [spec.id, spec] as const))(
    '%s renders WATER domain metadata, tooltips, pipe dot colors, and visible IN/OUT pin markings',
    (nodeType, spec) => {
      const NodeComponent = spec.node;
      const { container } = render(
        <ReactFlowProvider>
          <NodeComponent
            id={`node-${nodeType}`}
            type={nodeType}
            data={{ ...(spec.defaults ?? {}), label: spec.label }}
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
      expect(handles).toHaveLength(2);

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

        const expectedPin = getWaterTerminalPinLabel(expectedHandle.type);
        const expectedLabel = getWaterTerminalAccessibleLabel(expectedHandle.type, nodeType);
        const expectedDotColor = getWaterTerminalDotColor(nodeType, expectedHandle.type);

        expect(match.getAttribute('data-handle-domain')).toBe('WATER');
        expect(match.getAttribute('data-handle-domain')).toBe(expectedHandle.domain);
        expect(match.getAttribute('data-handle-label')).toBe(expectedLabel);
        expect(match.getAttribute('title')).toBe(expectedLabel);

        const pin = match.querySelector<HTMLElement>('.electric-terminal__pin');
        expect(pin, `Missing visible pin marking on ${nodeType} ${expectedHandle.id}`).not.toBeNull();
        expect(pin?.tagName).toBe('SPAN');
        expect(pin?.getAttribute('aria-hidden')).toBe('true');
        expect(pin?.getAttribute('data-pin-label')).toBe(expectedPin);
        expect(pin?.textContent).toBe(expectedPin);

        // WCAG 2.5.3 (axe-core label-content-name-mismatch): visible alphanumeric tokens
        // must appear as whole non-parenthetical word tokens in the accessible name.
        const visibleTokens = toAxeTokens(expectedPin);
        expect(visibleTokens.length).toBeGreaterThan(0);
        const nameTokens = toAxeTokens(expectedLabel);
        for (const token of visibleTokens) {
          expect(
            nameTokens,
            `WCAG 2.5.3: visible pin token "${token}" from "${expectedPin}" must appear in "${expectedLabel}" on ${nodeType}:${expectedHandle.id}`
          ).toContain(token);
        }

        // Only the 8px port dot is rendered as a direct <div> child (.react-flow__handle > div)
        const directDivChildren = match.querySelectorAll<HTMLElement>(':scope > div');
        expect(directDivChildren).toHaveLength(1);
        const dot = directDivChildren[0];
        expect(dot?.style.background).toBe(expectedDotColor);
        expect(dot?.style.background).not.toBe('var(--wire-dc)');
        expect(dot?.style.background).not.toBe('var(--wire-dc-minus)');

        // FlowCanvas resolveHandleAccessibleName resolves directly from data-handle-label
        expect(resolveHandleAccessibleName(match)).toBe(expectedLabel);
      }
    }
  );

  it('derives water port dot colors matching WaterPipeEdge pipe tokens', () => {
    // Fresh water components: fresh on both sides
    for (const freshType of [
      'freshWaterTank',
      'pump',
      'accumulator',
      'preFilter',
      'frostDrain',
      'drinkingFilter',
    ]) {
      expect(getWaterTerminalDotColor(freshType, 'target')).toBe('var(--pipe-fresh)');
      expect(getWaterTerminalDotColor(freshType, 'source')).toBe('var(--pipe-fresh)');
    }

    // Hot water components: boiler heats fresh -> hot; mixingValve carries hot -> hot
    expect(getWaterTerminalDotColor('boiler', 'target')).toBe('var(--pipe-fresh)');
    expect(getWaterTerminalDotColor('boiler', 'source')).toBe('var(--de-pipe-hot)');
    expect(getWaterTerminalDotColor('mixingValve', 'target')).toBe('var(--de-pipe-hot)');
    expect(getWaterTerminalDotColor('mixingValve', 'source')).toBe('var(--de-pipe-hot)');

    // Consumers & gray water: sink/shower take fresh in, discharge gray out; grayWaterTank is gray on both sides
    expect(getWaterTerminalDotColor('sink', 'target')).toBe('var(--pipe-fresh)');
    expect(getWaterTerminalDotColor('sink', 'source')).toBe('var(--pipe-gray)');
    expect(getWaterTerminalDotColor('shower', 'target')).toBe('var(--pipe-fresh)');
    expect(getWaterTerminalDotColor('shower', 'source')).toBe('var(--pipe-gray)');
    expect(getWaterTerminalDotColor('grayWaterTank', 'target')).toBe('var(--pipe-gray)');
    expect(getWaterTerminalDotColor('grayWaterTank', 'source')).toBe('var(--pipe-gray)');
  });

  it('labels graywater outputs and grayWaterTank inputs explicitly as Abwasser while keeping IN/OUT prefixes', () => {
    expect(getWaterTerminalAccessibleLabel('source', 'grayWaterTank')).toBe('OUT – Abwasserausgang');
    expect(getWaterTerminalAccessibleLabel('source', 'sink')).toBe('OUT – Abwasserausgang');
    expect(getWaterTerminalAccessibleLabel('source', 'shower')).toBe('OUT – Abwasserausgang');
    expect(getWaterTerminalAccessibleLabel('target', 'grayWaterTank')).toBe('IN – Abwassereingang');

    expect(getWaterTerminalAccessibleLabel('target', 'sink')).toBe('IN – Wassereingang');
    expect(getWaterTerminalAccessibleLabel('target', 'shower')).toBe('IN – Wassereingang');
    expect(getWaterTerminalAccessibleLabel('source', 'freshWaterTank')).toBe('OUT – Wasserausgang');
    expect(getWaterTerminalAccessibleLabel('target', 'freshWaterTank')).toBe('IN – Wassereingang');
    expect(getWaterTerminalAccessibleLabel('source', 'boiler')).toBe('OUT – Wasserausgang');
    expect(getWaterTerminalAccessibleLabel('source')).toBe('OUT – Wasserausgang');
    expect(getWaterTerminalAccessibleLabel('target')).toBe('IN – Wassereingang');
  });

  it('keeps legacy handle-ID fallback in resolveHandleAccessibleName when data-handle-label is absent', () => {
    const legacyIn = document.createElement('div');
    legacyIn.className = 'react-flow__handle target';
    legacyIn.dataset.handleid = 'in';
    expect(resolveHandleAccessibleName(legacyIn)).toBe('Wassereingang');

    const legacyOut = document.createElement('div');
    legacyOut.className = 'react-flow__handle source';
    legacyOut.dataset.handleid = 'out';
    expect(resolveHandleAccessibleName(legacyOut)).toBe('Wasserausgang');
  });
});
