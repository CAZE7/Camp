import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

describe('Select label resolution', () => {
  it('renders the human-readable label when explicit items map is passed', () => {
    render(
      <Select
        value="ducato-l1h1"
        items={{
          'ducato-l1h1': 'Fiat Ducato L1H1',
          'sprinter-l2h2': 'Mercedes Sprinter L2H2',
        }}
      >
        <SelectTrigger aria-label="Fahrzeug Modell">
          <SelectValue placeholder="Fahrzeug auswählen" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ducato-l1h1">Fiat Ducato L1H1</SelectItem>
          <SelectItem value="sprinter-l2h2">Mercedes Sprinter L2H2</SelectItem>
        </SelectContent>
      </Select>
    );

    const trigger = screen.getByRole('combobox', { name: 'Fahrzeug Modell' });
    expect(trigger).toHaveTextContent('Fiat Ducato L1H1');
    expect(trigger).not.toHaveTextContent('ducato-l1h1');
  });

  it('automatically derives labels from SelectItem children when items is omitted', () => {
    render(
      <Select value="autoterm-2d">
        <SelectTrigger aria-label="Heizgerät">
          <SelectValue placeholder="Wähle dein Heizgerät" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="autoterm-2d">Autoterm Air 2D (Diesel)</SelectItem>
          <SelectItem value="autoterm-4d">Autoterm Air 4D (Diesel)</SelectItem>
        </SelectContent>
      </Select>
    );

    const trigger = screen.getByRole('combobox', { name: 'Heizgerät' });
    expect(trigger).toHaveTextContent('Autoterm Air 2D (Diesel)');
    expect(trigger).not.toHaveTextContent('autoterm-2d');
  });
});
