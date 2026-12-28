import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HEATER_CATALOG } from '@/lib/heaterCatalog';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import { useAppStore } from '@/lib/store';
import { HeizungRechnerClient } from './HeizungRechnerClient';

describe('HeizungRechnerClient handoff', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.getState().clearSizingHandoff();
  });

  it('transfers the selected heater model electricWatts and supportedVoltages via a single SizingHandoffFooter', () => {
    const defaultHeater = HEATER_CATALOG[0];
    render(<HeizungRechnerClient />);

    expect(screen.getByText(new RegExp(`${defaultHeater.electricWatts} W bei 12/24 V`))).toBeInTheDocument();

    // Only one /planer/ handoff link should render (duplicate Bridge card removed)
    const plannerLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.replace(/\/$/, '') === '/planer');
    expect(plannerLinks).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /Plane die Stromversorgung im Schaltplan/i })).toBeNull();

    const footerLink = screen.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    fireEvent.click(footerLink);
    const fromFooter = useAppStore.getState().sizingHandoff.heater;
    expect(fromFooter).toMatchObject({
      heaterId: defaultHeater.id,
      heaterName: defaultHeater.name,
      electricWatts: defaultHeater.electricWatts,
      supportedVoltages: [...defaultHeater.supportedVoltages],
    });
  });

  it('never exposes raw Q_total variable name in default or critical validation copy', () => {
    const { container } = render(<HeizungRechnerClient />);
    expect(container.textContent).not.toContain('Q_total');

    const tempInsideInput = screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' });
    const tempOutsideInput = screen.getByLabelText(/Außentemperatur/i, { selector: '#temp-outside' });
    fireEvent.change(tempInsideInput, { target: { value: '25' } });
    fireEvent.change(tempOutsideInput, { target: { value: '-25' } });

    expect(screen.getByText(/Die berechnete Heizlast/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('Q_total');
  });

  it('hydrates vehicle selection from PLANNER_STORAGE_KEY after mount', async () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({
        state: {
          vehicleTemplateId: 'sprinter-l3',
        },
        version: 2,
      })
    );

    render(<HeizungRechnerClient />);

    await waitFor(() => {
      expect(screen.getByLabelText('Fahrzeug')).toHaveValue('sprinter-l3');
    });
  });
});
