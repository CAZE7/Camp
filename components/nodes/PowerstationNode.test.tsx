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

    it('applies amber warning classes and surge banner when peakSurgeWatts exceeds surgePower within continuousPower, then clears', () => {
      const surgeConsumerNodes = [
        {
          id: 'fridge',
          type: 'consumer230v',
          position: { x: 300, y: 0 },
          data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        },
        {
          id: 'cooker',
          type: 'consumer230v',
          position: { x: 300, y: 120 },
          data: { label: 'Kocher', watts: 500 },
        },
      ];

      const { container, rerender } = render(
        <ReactFlowProvider initialNodes={surgeConsumerNodes}>
          <PowerstationNode
            id="ps-surge"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1600,
              surgePower: 2000,
              concurrentDevices: ['fridge', 'cooker'],
            }}
          />
        </ReactFlowProvider>
      );

      const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(card).not.toBeNull();
      expect(card?.className).toContain('node-card--warning');
      expect(card?.className).toContain('de-node-card--warning');
      expect(card?.className).toContain('bg-warn-warning-bg');
      expect(card?.className).not.toContain('node-card--error');
      expect(card?.className).not.toContain('bg-warn-critical-bg');

      const banner = screen.getByText('Anlaufspitze zu hoch! Spitzenleistung überschritten.');
      expect(banner).toBeInTheDocument();
      expect(banner.getAttribute('title')).toContain('2250 W');
      expect(banner.getAttribute('title')).toContain('2000 W');
      expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
      expect(card?.querySelectorAll('[role], [aria-label]')).toHaveLength(0);

      rerender(
        <ReactFlowProvider initialNodes={surgeConsumerNodes}>
          <PowerstationNode
            id="ps-surge"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1600,
              surgePower: 2000,
              concurrentDevices: ['cooker'],
            }}
          />
        </ReactFlowProvider>
      );

      const clearedCard = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(clearedCard?.className).not.toContain('node-card--warning');
      expect(clearedCard?.className).not.toContain('de-node-card--warning');
      expect(clearedCard?.className).not.toContain('bg-warn-warning-bg');
      expect(screen.queryByText(/Anlaufspitze zu hoch!/)).not.toBeInTheDocument();
    });

    it('keeps red error styling when both continuousPower and surgePower are exceeded', () => {
      const combinedConsumers = [
        {
          id: 'fridge',
          type: 'consumer230v',
          position: { x: 300, y: 0 },
          data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        },
        {
          id: 'heater',
          type: 'consumer230v',
          position: { x: 300, y: 120 },
          data: { label: 'Heizlüfter', watts: 1500 },
        },
      ];

      const { container } = render(
        <ReactFlowProvider initialNodes={combinedConsumers}>
          <PowerstationNode
            id="ps-combined"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1600,
              surgePower: 2000,
              concurrentDevices: ['fridge', 'heater'],
            }}
          />
        </ReactFlowProvider>
      );

      const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(card?.className).toContain('node-card--error');
      expect(card?.className).toContain('de-node-card--error');
      expect(card?.className).toContain('bg-warn-critical-bg');
      expect(card?.className).not.toContain('node-card--warning');
      expect(card?.className).not.toContain('bg-warn-warning-bg');
      expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
      expect(screen.queryByText(/Anlaufspitze zu hoch!/)).not.toBeInTheDocument();
    });

    it('does not show a surge warning when surgePower is omitted', () => {
      const surgeConsumerNodes = [
        {
          id: 'fridge',
          type: 'consumer230v',
          position: { x: 300, y: 0 },
          data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        },
        {
          id: 'cooker',
          type: 'consumer230v',
          position: { x: 300, y: 120 },
          data: { label: 'Kocher', watts: 500 },
        },
      ];

      const { container } = render(
        <ReactFlowProvider initialNodes={surgeConsumerNodes}>
          <PowerstationNode
            id="ps-no-surge"
            data={{
              label: 'EcoFlow DELTA 2',
              continuousPower: 1600,
              concurrentDevices: ['fridge', 'cooker'],
            }}
          />
        </ReactFlowProvider>
      );

      const card = container.querySelector<HTMLElement>('[data-multiport-handles="true"]');
      expect(card?.className).not.toContain('node-card--warning');
      expect(card?.className).not.toContain('node-card--error');
      expect(screen.queryByText(/Anlaufspitze zu hoch!/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
    });
  });

  describe('RCD status badge', () => {
    it('renders critical missing badge when hasRcd is omitted or false', () => {
      const { container, rerender } = render(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max' }} />
        </ReactFlowProvider>
      );

      const omittedBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(omittedBadge).toHaveTextContent('RCD (30mA): Fehlt');
      expect(omittedBadge).toHaveAttribute('data-rcd-status', 'missing');
      expect(omittedBadge.className).toContain('text-warn-critical');
      expect(omittedBadge.className).toContain('bg-warn-critical-bg');

      const portBand = container.querySelector<HTMLElement>('[data-port-band="true"]');
      expect(portBand?.contains(omittedBadge)).toBe(false);
      expect(container.querySelectorAll('[role], [aria-label]')).toHaveLength(0);

      rerender(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: false }} />
        </ReactFlowProvider>
      );

      const falseBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(falseBadge).toHaveTextContent('RCD (30mA): Fehlt');
      expect(falseBadge).toHaveAttribute('data-rcd-status', 'missing');
      expect(falseBadge.className).toContain('text-warn-critical');
    });

    it('renders unverified warning badge when rcdType is omitted or unproven A/F, critical for Type AC, and ok for Type B or proven A/F', () => {
      const { rerender } = render(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true }} />
        </ReactFlowProvider>
      );

      const omittedTypeBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(omittedTypeBadge).toHaveTextContent('RCD (30mA): Typ ungeklärt');
      expect(omittedTypeBadge).toHaveAttribute('data-rcd-status', 'unverified');
      expect(omittedTypeBadge.className).toContain('text-warn-warning');
      expect(omittedTypeBadge.className).toContain('bg-warn-warning-bg');
      expect(omittedTypeBadge.className).toContain('border-warn-warning-border');

      rerender(
        <ReactFlowProvider>
          <PowerstationNode
            id="ps-rcd"
            data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true, rcdType: 'AC' }}
          />
        </ReactFlowProvider>
      );

      const invalidBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(invalidBadge).toHaveTextContent('RCD (30mA): Typ AC (unzulässig)');
      expect(invalidBadge).toHaveAttribute('data-rcd-status', 'invalid');
      expect(invalidBadge.className).toContain('text-warn-critical');
      expect(invalidBadge.className).toContain('bg-warn-critical-bg');

      rerender(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true, rcdType: 'A' }} />
        </ReactFlowProvider>
      );

      const unprovenABadge = screen.getByTestId('powerstation-rcd-badge');
      expect(unprovenABadge).toHaveTextContent('RCD (30mA): Typ A (ungeprüft)');
      expect(unprovenABadge).toHaveAttribute('data-rcd-status', 'unverified');
      expect(unprovenABadge.className).toContain('text-warn-warning');

      rerender(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true, rcdType: 'F' }} />
        </ReactFlowProvider>
      );

      const unprovenFBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(unprovenFBadge).toHaveTextContent('RCD (30mA): Typ F (ungeprüft)');
      expect(unprovenFBadge).toHaveAttribute('data-rcd-status', 'unverified');
      expect(unprovenFBadge.className).toContain('text-warn-warning');

      rerender(
        <ReactFlowProvider>
          <PowerstationNode
            id="ps-rcd"
            data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true, rcdType: 'A', rcdProofNoSmoothDc: true }}
          />
        </ReactFlowProvider>
      );

      const provenABadge = screen.getByTestId('powerstation-rcd-badge');
      expect(provenABadge).toHaveTextContent('RCD (30mA): Typ A');
      expect(provenABadge).toHaveAttribute('data-rcd-status', 'ok');
      expect(provenABadge.className).toContain('text-success');

      rerender(
        <ReactFlowProvider>
          <PowerstationNode id="ps-rcd" data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: true, rcdType: 'B' }} />
        </ReactFlowProvider>
      );

      const typedBadge = screen.getByTestId('powerstation-rcd-badge');
      expect(typedBadge).toHaveTextContent('RCD (30mA): Typ B');
      expect(typedBadge).toHaveAttribute('data-rcd-status', 'ok');
      expect(typedBadge.className).toContain('text-success');
    });

    it('ignores stale rcdType when hasRcd is false', () => {
      render(
        <ReactFlowProvider>
          <PowerstationNode
            id="ps-rcd"
            data={{ label: 'EcoFlow DELTA 2 Max', hasRcd: false, rcdType: 'B' }}
          />
        </ReactFlowProvider>
      );

      const badge = screen.getByTestId('powerstation-rcd-badge');
      expect(badge).toHaveTextContent('RCD (30mA): Fehlt');
      expect(badge).toHaveAttribute('data-rcd-status', 'missing');
      expect(badge.className).toContain('text-warn-critical');
    });
  });
});
