import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
} from './CalculatorPrimitives';

describe('CalculatorPrimitives — Workshop-Sheet-Layout', () => {
  it('rendert CalculatorShell und CalculatorResultPanel als flaches Sheet ohne verschachtelte 4-Seiten-Karten', () => {
    const { container } = render(
      <CalculatorShell
        inputs={<div>Eingabe</div>}
        result={
          <CalculatorResultPanel state={{ kind: 'result' }} emptyMessage="Leer">
            <div>Ergebnis</div>
          </CalculatorResultPanel>
        }
      />
    );

    const shell = container.firstElementChild as HTMLElement;
    expect(shell).toHaveClass('border-y', 'border-rule', 'bg-bone', 'md:grid-cols-2');
    expect(shell).not.toHaveClass('border');

    const panel = screen.getByRole('status');
    expect(panel).toHaveClass('border-t', 'border-rule', 'bg-surface-raised', 'md:border-t-0', 'md:border-l');
    expect(panel).not.toHaveClass('border');
  });

  it('setzt tabular-nums auf jeden Wert in CalculatorMetricList', () => {
    const { container } = render(
      <CalculatorMetricList
        items={[
          ['Auslegungsstrom', '99 A'],
          ['Lichtmaschinenlast', '130 A · 72 %'],
        ]}
      />
    );

    const values = Array.from(container.querySelectorAll('dd'));
    expect(values).toHaveLength(2);
    for (const dd of values) {
      expect(dd).toHaveClass('font-mono', 'tabular-nums');
    }
  });

  it('richtet drei Presets in CalculatorPresetStrip in einem gleichmäßigen 3-Spalten-Raster aus', () => {
    render(
      <CalculatorPresetStrip
        presets={[
          { id: 'a', label: 'A', active: true, onSelect: vi.fn() },
          { id: 'b', label: 'B', active: false, onSelect: vi.fn() },
          { id: 'c', label: 'C', active: false, onSelect: vi.fn() },
        ]}
      />
    );

    const group = screen.getByRole('group', { name: 'Schnellauswahl' });
    expect(group).toHaveClass('grid', 'grid-cols-1', 'sm:grid-cols-3');
    expect(group).not.toHaveClass('flex-wrap');
  });
});
