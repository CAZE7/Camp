import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PowerstationNode from './PowerstationNode';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('PowerstationNode', () => {
  it('marks card with data-multiport-handles, aligns all 8 handles to port rows, and omits role/aria-label inside card', () => {
    const { container } = render(
      <ReactFlowProvider>
        <PowerstationNode
          id="ps-1"
          data={{
            label: 'EcoFlow DELTA 2 Max',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            maxPvVoltage: 60,
            maxDcOutAmps: 30,
            continuousPower: 2400,
            neutralEarthBond: 'never',
          }}
        />
      </ReactFlowProvider>
    );

    expect(screen.getByText('EcoFlow DELTA 2 Max')).toBeInTheDocument();

    const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
    expect(card).not.toBeNull();
    // bauteilGruppe.dom.test.tsx guardrail: no role or aria-label inside canvas node card
    expect(card?.querySelectorAll('[role], [aria-label]')).toHaveLength(0);

    const portBand = card?.querySelector<HTMLElement>('[data-port-band="true"]');
    expect(portBand).not.toBeNull();

    const handles = Array.from(portBand?.querySelectorAll<HTMLElement>('.react-flow__handle') ?? []);
    expect(handles).toHaveLength(8);

    const expectedHandles = [
      'pv_plus',
      'pv_minus',
      'dc_in_plus',
      'dc_in_minus',
      'ac_in',
      'dc_out_plus',
      'dc_out_minus',
      'ac_out',
    ];
    for (const handleId of expectedHandles) {
      const handle = portBand?.querySelector<HTMLElement>(`.react-flow__handle[data-handleid="${handleId}"]`);
      expect(handle, `missing handle ${handleId}`).not.toBeNull();
      expect(handle?.style.top).toBe('50%');
      expect(handle?.style.getPropertyValue('--multiport-handle-top')).toBe('50%');
      const label = portBand?.querySelector<HTMLElement>(`[data-port-label="${handleId}"]`);
      expect(label, `missing port label ${handleId}`).not.toBeNull();
      expect(handle?.parentElement).toBe(label?.parentElement);
    }
  });

  describe('inline label editing', () => {
    const originalUpdateNodeData = usePlannerStore.getState().updateNodeData;

    afterEach(() => {
      cleanup();
      usePlannerStore.setState({ updateNodeData: originalUpdateNodeData, readOnlyShare: false });
    });

    it('renders a natively labeled input for Powerstation Bezeichnung on double-click and commits on blur', () => {
      const mockUpdateNodeData = vi.fn();
      usePlannerStore.setState({ updateNodeData: mockUpdateNodeData, readOnlyShare: false });

      render(
        <ReactFlowProvider>
          <PowerstationNode id="ps-1" data={{ label: 'EcoFlow DELTA 2 Max' }} />
        </ReactFlowProvider>
      );

      fireEvent.doubleClick(screen.getByText('EcoFlow DELTA 2 Max'));

      const input = screen.getByLabelText('Powerstation Bezeichnung') as HTMLInputElement;
      expect(input).toBeInTheDocument();
      expect(input.value).toBe('EcoFlow DELTA 2 Max');
      expect(document.querySelector(`label[for="${input.id}"]`)?.className).toContain('sr-only');

      fireEvent.change(input, { target: { value: 'Bluetti AC200L' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).toHaveBeenCalledWith('ps-1', { label: 'Bluetti AC200L' });
    });
  });

  describe('continuous overload state', () => {
    const consumerNodes = [
      {
        id: 'ac-1',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Induktionskochfeld', watts: 1500 },
      },
      {
        id: 'ac-2',
        type: 'consumer230v',
        position: { x: 300, y: 120 },
        data: { label: 'Wasserkocher', watts: 1000 },
      },
    ];

    it('applies error classes and renders overload banner when selected 230V loads exceed continuousPower, then clears when within limit', () => {
      const { container, rerender } = render(
        <ReactFlowProvider initialNodes={consumerNodes}>
          <PowerstationNode
            id="ps-1"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1800,
              concurrentDevices: ['ac-1', 'ac-2'],
            }}
          />
        </ReactFlowProvider>
      );

      const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(card).not.toBeNull();
      expect(card?.className).toContain('node-card--error');
      expect(card?.className).toContain('de-node-card--error');
      expect(card?.className).toContain('bg-warn-critical-bg');
      expect(
        screen.getByText('Überlastung! Zu schwach für die gleichzeitig ausgewählten Geräte.')
      ).toBeInTheDocument();
      // bauteilGruppe.dom.test.tsx guardrail: still no role or aria-label inside card
      expect(card?.querySelectorAll('[role], [aria-label]')).toHaveLength(0);

      rerender(
        <ReactFlowProvider initialNodes={consumerNodes}>
          <PowerstationNode
            id="ps-1"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1800,
              concurrentDevices: ['ac-1'],
            }}
          />
        </ReactFlowProvider>
      );

      const clearedCard = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(clearedCard?.className).not.toContain('node-card--error');
      expect(clearedCard?.className).not.toContain('de-node-card--error');
      expect(clearedCard?.className).not.toContain('bg-warn-critical-bg');
      expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
    });

    it('falls back to watts when continuousPower is omitted', () => {
      const { container } = render(
        <ReactFlowProvider initialNodes={consumerNodes}>
          <PowerstationNode
            id="ps-legacy"
            data={{
              label: 'Legacy Powerstation',
              watts: 1200,
              concurrentDevices: ['ac-1'],
            }}
          />
        </ReactFlowProvider>
      );

      const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(card?.className).toContain('node-card--error');
      expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
      expect(screen.getByText(/1\.200 W AC/)).toBeInTheDocument();
    });
  });
});
