import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Node } from '@xyflow/react';

import type { ConsumerNodeData, MainSwitchNodeData } from '../nodes/types';
import { ConsumerInspector, MainSwitchInspector } from './NodeInspectors';

describe('MainSwitchInspector & ConsumerInspector (Dauerplus vor Hauptschalter)', () => {
  it('bearbeitet den Dauerstrom-Nennwert des Batterie-Hauptschalters', () => {
    const onUpdateNodeData = vi.fn();
    const node: Omit<Node, 'data'> & { type: 'mainSwitch'; data: MainSwitchNodeData } = {
      id: 'sw-1',
      type: 'mainSwitch',
      position: { x: 0, y: 0 },
      data: { label: 'Batterie-Hauptschalter', rating: 250 },
    };

    render(<MainSwitchInspector node={node} onUpdateNodeData={onUpdateNodeData} />);

    const ratingInput = screen.getByLabelText(/Dauerstrom \(A\)/i) as HTMLInputElement;
    expect(ratingInput.value).toBe('250');

    fireEvent.change(ratingInput, { target: { value: '300' } });
    fireEvent.blur(ratingInput);
    expect(onUpdateNodeData).toHaveBeenCalledWith('sw-1', { rating: 300 });
  });

  it('schaltet "Dauerplus vor Hauptschalter" im ConsumerInspector um', () => {
    const onUpdateNodeData = vi.fn();
    const node: Omit<Node, 'data'> & { type: 'consumer'; data: ConsumerNodeData } = {
      id: 'c-1',
      type: 'consumer',
      position: { x: 0, y: 0 },
      data: { label: 'Standheizung', watts: 48, hours: 4, unswitched: false },
    };

    render(<ConsumerInspector node={node} onUpdateNodeData={onUpdateNodeData} />);

    const checkbox = screen.getByLabelText(/Dauerplus vor Hauptschalter/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    fireEvent.click(checkbox);
    expect(onUpdateNodeData).toHaveBeenCalledWith('c-1', { unswitched: true });
  });
});
