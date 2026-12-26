import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HEATER_CATALOG } from '@/lib/heaterCatalog';
import { useAppStore } from '@/lib/store';
import { HeizungRechnerClient } from './HeizungRechnerClient';

describe('HeizungRechnerClient handoff', () => {
  beforeEach(() => {
    useAppStore.getState().clearSizingHandoff();
  });

  it('transfers the selected heater model electricWatts and supportedVoltages in both SizingHandoffFooter and bridge link', () => {
    const defaultHeater = HEATER_CATALOG[0];
    render(<HeizungRechnerClient />);

    expect(screen.getByText(new RegExp(`${defaultHeater.electricWatts} W bei 12/24 V`))).toBeInTheDocument();

    // 1) SizingHandoffFooter CTA
    const footerLink = screen.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    fireEvent.click(footerLink);
    const fromFooter = useAppStore.getState().sizingHandoff.heater;
    expect(fromFooter).toMatchObject({
      heaterId: defaultHeater.id,
      heaterName: defaultHeater.name,
      electricWatts: defaultHeater.electricWatts,
      supportedVoltages: [...defaultHeater.supportedVoltages],
    });

    // 2) Bridge link
    useAppStore.getState().clearSizingHandoff();
    const bridgeLink = screen.getByRole('link', { name: /Plane die Stromversorgung im Schaltplan/i });
    fireEvent.click(bridgeLink);
    const fromBridge = useAppStore.getState().sizingHandoff.heater;
    expect(fromBridge).toMatchObject({
      heaterId: defaultHeater.id,
      heaterName: defaultHeater.name,
      electricWatts: defaultHeater.electricWatts,
      supportedVoltages: [...defaultHeater.supportedVoltages],
    });
  });
});
