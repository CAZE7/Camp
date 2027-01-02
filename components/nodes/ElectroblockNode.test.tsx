import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ElectroblockNode from './ElectroblockNode';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('ElectroblockNode', () => {
  const originalUpdateNodeData = usePlannerStore.getState().updateNodeData;

  afterEach(() => {
    cleanup();
    usePlannerStore.setState({ updateNodeData: originalUpdateNodeData, readOnlyShare: false });
  });

  it('renders default title, badges, and omits role/aria-label inside card', () => {
    const { container } = render(
      <ReactFlowProvider>
        <ElectroblockNode id="ebl-1" data={{ amps: 18, eblModel: 'Schaudt EBL 99' }} />
      </ReactFlowProvider>
    );

    expect(screen.getByText('Schaudt EBL 99')).toBeInTheDocument();
    expect(screen.getByText('Lader: 18 A · 230 V')).toBeInTheDocument();
    expect(container.querySelectorAll('[role], [aria-label]')).toHaveLength(0);
  });

  it('renders a natively labeled input for Elektroblock (EBL) Bezeichnung on double-click and commits on blur', () => {
    const mockUpdateNodeData = vi.fn();
    usePlannerStore.setState({ updateNodeData: mockUpdateNodeData, readOnlyShare: false });

    render(
      <ReactFlowProvider>
        <ElectroblockNode id="ebl-1" data={{ label: 'Schaudt EBL 99' }} />
      </ReactFlowProvider>
    );

    fireEvent.doubleClick(screen.getByText('Schaudt EBL 99'));

    const input = screen.getByLabelText('Elektroblock (EBL) Bezeichnung') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('Schaudt EBL 99');
    expect(document.querySelector(`label[for="${input.id}"]`)?.className).toContain('sr-only');

    fireEvent.change(input, { target: { value: 'Schaudt EBL 119' } });
    fireEvent.blur(input);

    expect(mockUpdateNodeData).toHaveBeenCalledWith('ebl-1', { label: 'Schaudt EBL 119' });
  });
});
