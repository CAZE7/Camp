import { render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import FusedBusbarNode from './FusedBusbarNode';
import { BUILTIN_COMPONENT_DEFAULTS } from '../../lib/domain/componentDefaults';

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
  });
});
