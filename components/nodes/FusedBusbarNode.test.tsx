import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FusedBusbarNode from './FusedBusbarNode';
import { BUILTIN_COMPONENT_DEFAULTS } from '../../lib/domain/componentDefaults';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('FusedBusbarNode', () => {
  it('renders rail rating, 4 branch fuse slots, all 20 handles, and no role/aria-label inside card', () => {
    const { container } = render(
      <ReactFlowProvider>
        <FusedBusbarNode
          id="dist-1"
          data={{
            label: 'Victron Lynx Distributor',
            ...BUILTIN_COMPONENT_DEFAULTS.fusedBusbar,
          }}
        />
      </ReactFlowProvider>
    );

    expect(screen.getByText('Victron Lynx Distributor')).toBeInTheDocument();
    expect(screen.getByText('1000 A Bus')).toBeInTheDocument();
    expect(screen.getByTestId('fused-busbar-slot-1')).toHaveTextContent('F1 · 250 A');
    expect(screen.getByTestId('fused-busbar-slot-4')).toHaveTextContent('F4 · 40 A');

    // 2 bus target handles + 8 slot target handles + 2 bus source handles + 8 slot source handles = 20 handles
    const handles = Array.from(container.querySelectorAll<HTMLElement>('.react-flow__handle'));
    expect(handles).toHaveLength(20);

    const slot2TargetPlus = handles.find(
      (el) => el.getAttribute('data-handleid') === 'slot-2-plus' && el.classList.contains('target')
    );
    const slot2SourcePlus = handles.find(
      (el) => el.getAttribute('data-handleid') === 'slot-2-plus' && el.classList.contains('source')
    );
    expect(slot2TargetPlus?.getAttribute('data-handle-label')).toBe('F2 Plus – Eingang');
    expect(slot2SourcePlus?.getAttribute('data-handle-label')).toBe('F2 Plus – Abgang');

    // bauteilGruppe.dom.test.tsx guardrail: no role or aria-label inside node card
    const card = screen.getByTestId('fused-busbar-node');
    expect(card.querySelectorAll('[role], [aria-label]')).toHaveLength(0);
    expect(card.className).toContain('min-h-[460px]');

    // All 10 right-side handles must be spaced >= 9% (>= 41.4 px on 460 px card) so pin badges never overlap
    const rightTops = handles
      .filter((el) => el.classList.contains('source'))
      .map((el) => Number.parseFloat(el.style.top))
      .sort((a, b) => a - b);
    expect(rightTops).toHaveLength(10);
    for (let i = 1; i < rightTops.length; i += 1) {
      expect(rightTops[i]! - rightTops[i - 1]!).toBeGreaterThanOrEqual(9);
    }
  });

  it('formats mega and ul248-classT labels, renders F4 · offen when rating is null, and omits empty fuse-type pills', () => {
    render(
      <ReactFlowProvider>
        <FusedBusbarNode
          id="dist-48v"
          data={{
            label: 'Sicherungsverteiler',
            rating: 1000,
            slot1Rating: 200,
            slot1FuseType: 'ul248-classT' as unknown as 'classT',
            slot1Label: 'Wechselrichter',
            slot2Rating: 100,
            slot2FuseType: 'mrbf',
            slot2Label: 'DC-DC Ladebooster',
            slot3Rating: 60,
            slot3FuseType: 'mega',
            slot3Label: 'MPPT Solarregler',
            slot4Label: 'Abgang 4',
          }}
        />
      </ReactFlowProvider>
    );

    const slot1 = screen.getByTestId('fused-busbar-slot-1');
    expect(slot1).toHaveTextContent('F1 · 200 A');
    expect(slot1).toHaveTextContent('Class T');
    expect(slot1).not.toHaveTextContent('ul248-classT');

    const slot2 = screen.getByTestId('fused-busbar-slot-2');
    expect(slot2).toHaveTextContent('F2 · 100 A');
    expect(slot2).toHaveTextContent('MRBF');

    const slot3 = screen.getByTestId('fused-busbar-slot-3');
    expect(slot3).toHaveTextContent('F3 · 60 A');
    expect(slot3).toHaveTextContent('MEGA');
    expect(slot3).not.toHaveTextContent(/\bmega\b/);

    const slot4 = screen.getByTestId('fused-busbar-slot-4');
    expect(slot4).toHaveTextContent('F4 · offen');
    expect(slot4).not.toHaveTextContent('F4 ·  A');
    expect(slot4.querySelectorAll('span')).toHaveLength(1);
  });

  describe('inline editing', () => {
    const originalUpdateNodeData = usePlannerStore.getState().updateNodeData;

    afterEach(() => {
      cleanup();
      usePlannerStore.setState({ updateNodeData: originalUpdateNodeData, readOnlyShare: false });
    });

    it('renders a natively labeled title input on double-click and commits on blur', () => {
      const mockUpdateNodeData = vi.fn();
      usePlannerStore.setState({ updateNodeData: mockUpdateNodeData, readOnlyShare: false });

      render(
        <ReactFlowProvider>
          <FusedBusbarNode
            id="dist-1"
            data={{
              label: 'Victron Lynx Distributor',
              ...BUILTIN_COMPONENT_DEFAULTS.fusedBusbar,
            }}
          />
        </ReactFlowProvider>
      );

      fireEvent.doubleClick(screen.getByText('Victron Lynx Distributor'));

      const input = screen.getByLabelText('Sicherungsverteiler Bezeichnung') as HTMLInputElement;
      expect(input).toBeInTheDocument();
      expect(input.value).toBe('Victron Lynx Distributor');
      expect(document.querySelector(`label[for="${input.id}"]`)?.className).toContain('sr-only');

      fireEvent.change(input, { target: { value: 'Lynx Hauptverteiler' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).toHaveBeenCalledWith('dist-1', { label: 'Lynx Hauptverteiler' });
    });

    it('renders a compact natively labeled rating input with sr-only prefix on double-click and commits on blur', () => {
      const mockUpdateNodeData = vi.fn();
      usePlannerStore.setState({ updateNodeData: mockUpdateNodeData, readOnlyShare: false });

      render(
        <ReactFlowProvider>
          <FusedBusbarNode
            id="dist-1"
            data={{
              label: 'Victron Lynx Distributor',
              ...BUILTIN_COMPONENT_DEFAULTS.fusedBusbar,
              rating: 1000,
            }}
          />
        </ReactFlowProvider>
      );

      fireEvent.doubleClick(screen.getByText('1000 A Bus'));

      const input = screen.getByLabelText(/Sammelschienen-Belastbarkeit.*A/) as HTMLInputElement;
      expect(input).toBeInTheDocument();
      expect(input.value).toBe('1000');
      expect(input.className).toContain('min-h-8');

      const label = input.closest('label');
      expect(label?.getAttribute('for')).toBe(input.id);
      const spans = label?.querySelectorAll('span') ?? [];
      expect(spans[0]?.className).toContain('sr-only');
      expect(spans[1]?.textContent).toBe('A');

      fireEvent.change(input, { target: { value: '600' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).toHaveBeenCalledWith('dist-1', { rating: 600 });
    });

    it.each([
      { label: 'undefined', rating: undefined },
      { label: '0', rating: 0 },
      { label: 'negative', rating: -50 },
      { label: 'NaN', rating: Number.NaN },
    ])(
      'shows Bus: nicht angegeben for $label rating and opens an empty inline input that commits 1000 on blur',
      ({ rating }) => {
        const mockUpdateNodeData = vi.fn();
        usePlannerStore.setState({ updateNodeData: mockUpdateNodeData, readOnlyShare: false });

        render(
          <ReactFlowProvider>
            <FusedBusbarNode
              id="dist-unset"
              data={{
                label: 'Sicherungsverteiler ohne Angabe',
                rating,
              }}
            />
          </ReactFlowProvider>
        );

        const card = screen.getByTestId('fused-busbar-node');
        expect(card.querySelectorAll('[role], [aria-label]')).toHaveLength(0);
        expect(screen.getByText('Bus: nicht angegeben')).toBeInTheDocument();
        expect(screen.queryByText('1000 A Bus')).not.toBeInTheDocument();
        expect(screen.queryByText('0 A Bus')).not.toBeInTheDocument();

        fireEvent.doubleClick(screen.getByText('Bus: nicht angegeben'));

        const input = screen.getByLabelText(/Sammelschienen-Belastbarkeit.*A/) as HTMLInputElement;
        expect(input.value).toBe('');

        // 0 must be rejected by useInlineNodeEditing
        fireEvent.change(input, { target: { value: '0' } });
        fireEvent.blur(input);
        expect(mockUpdateNodeData).not.toHaveBeenCalled();

        // Re-open inline input, enter 1000, and commit on blur
        fireEvent.doubleClick(screen.getByText('Bus: nicht angegeben'));
        const reopenedInput = screen.getByLabelText(/Sammelschienen-Belastbarkeit.*A/) as HTMLInputElement;
        expect(reopenedInput.value).toBe('');
        fireEvent.change(reopenedInput, { target: { value: '1000' } });
        fireEvent.blur(reopenedInput);

        expect(mockUpdateNodeData).toHaveBeenCalledWith('dist-unset', { rating: 1000 });
      }
    );
  });
});
