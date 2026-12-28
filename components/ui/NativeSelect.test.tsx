import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { NativeSelect } from './NativeSelect';

describe('NativeSelect', () => {
  it('exposes native combobox semantics, label association, and 44px minimum touch target', () => {
    const onChange = vi.fn();

    render(
      <div>
        <label htmlFor="vehicle-select">Fahrzeug Modell</label>
        <NativeSelect id="vehicle-select" value="ducato-l1h1" onChange={onChange} className="h-12">
          <option value="ducato-l1h1">Fiat Ducato L1H1</option>
          <option value="sprinter-l2h2">Mercedes Sprinter L2H2</option>
        </NativeSelect>
      </div>
    );

    const select = screen.getByRole('combobox', { name: 'Fahrzeug Modell' }) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('ducato-l1h1');
    expect(select.className).toContain('min-h-11');
    expect(select.className).toContain('h-12');
    expect(select.className).toContain('focus-visible:ring-2');
    expect(select.className).not.toContain('outline-none');

    fireEvent.change(select, { target: { value: 'sprinter-l2h2' } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('renders formatted heater options including power range and recommended marker', () => {
    render(
      <NativeSelect aria-label="Heizgerät" value="autoterm-2d" onChange={() => {}}>
        <option value="autoterm-2d">Autoterm Air 2D (Diesel) (800–2000 W · Diesel) — Empfohlen</option>
        <option value="autoterm-4d">Autoterm Air 4D (Diesel) (1000–4000 W · Diesel)</option>
      </NativeSelect>
    );

    const select = screen.getByRole('combobox', { name: 'Heizgerät' }) as HTMLSelectElement;
    expect(select.options).toHaveLength(2);
    expect(select.options[0]?.textContent).toContain('800–2000 W');
    expect(select.options[0]?.textContent).toContain('Empfohlen');
  });
});
