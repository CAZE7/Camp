import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SolaranlageRechner } from './SolaranlageRechner';
import { EMPTY_SIZING_HANDOFF } from '@/lib/sizingHandoff';
import { useAppStore } from '@/lib/store';

describe('SolaranlageRechner — Fokus-Übergabe bei bedingtem Reset-Button', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/rechner/solaranlage/');
    useAppStore.setState({ sizingHandoff: EMPTY_SIZING_HANDOFF });
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('stellt den Fokus nach Aktivieren von „Regionswert nutzen“ auf #solar-ertrag wieder her', () => {
    render(
      <main id="main" tabIndex={-1}>
        <SolaranlageRechner />
      </main>
    );

    const yieldInput = document.getElementById('solar-ertrag') as HTMLInputElement;
    expect(yieldInput).toBeInTheDocument();

    fireEvent.change(yieldInput, { target: { value: '2,5' } });

    const resetButton = screen.getByRole('button', { name: /Regionswert nutzen/i });
    resetButton.focus();
    expect(document.activeElement).toBe(resetButton);

    fireEvent.click(resetButton);

    expect(screen.queryByRole('button', { name: /Regionswert nutzen/i })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(yieldInput);
  });

  it('stiehlt keinen Fokus, wenn ein Preset den manuellen Ertrag extern zurücksetzt', () => {
    render(
      <main id="main" tabIndex={-1}>
        <SolaranlageRechner />
      </main>
    );

    const yieldInput = document.getElementById('solar-ertrag') as HTMLInputElement;
    fireEvent.change(yieldInput, { target: { value: '2,5' } });
    expect(screen.getByRole('button', { name: /Regionswert nutzen/i })).toBeInTheDocument();

    const presetButton = screen.getByRole('button', { name: /Wochenend-Camper/i });
    presetButton.focus();
    fireEvent.click(presetButton);

    expect(screen.queryByRole('button', { name: /Regionswert nutzen/i })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(presetButton);
  });
});
