import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { KabelquerschnittRechner } from '@/components/elektrik/KabelquerschnittRechner';
import { BATTERY_CHEMISTRIES } from '@/lib/batterySizing';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { VDE_SIZES } from '@/lib/electrical';
import { HEATER_CATALOG } from '@/lib/heaterCatalog';
import { HEIZUNG_INSULATION_THICKNESS_OPTIONS } from '@/lib/heizlast';
import { INVERTER_LOAD_CATEGORIES } from '@/lib/inverterSizing';
import { LADEBOOSTER_CHEMISTRIES } from '@/lib/ladeboosterSizing';
import { vehicleTemplates } from '@/lib/vehicleTemplates';
import { BatteriekapazitaetRechner } from './BatteriekapazitaetRechner';
import { SolaranlageRechner } from './SolaranlageRechner';
import { SpannungsabfallRechner } from './SpannungsabfallRechner';
import { WechselrichterRechner } from './WechselrichterRechner';
import {
  parseBatterySizingQuery,
  parseCableSizingQuery,
  parseHeizungQuery,
  parseInverterSizingQuery,
  parseLadeboosterSizingQuery,
  parseSolarSizingQuery,
  parseVoltageDropQuery,
  serializeBatterySizingQuery,
  serializeCableSizingQuery,
  serializeHeizungQuery,
  serializeInverterSizingQuery,
  serializeSolarSizingQuery,
  serializeVoltageDropQuery,
  useSyncCalculatorQuery,
} from './queryParams';

function setUrlSearch(search: string, hash = ''): void {
  window.history.replaceState(null, '', `${search ? `/${search}` : '/'}${hash}`);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setUrlSearch('');
});

describe('queryParams parser functions', () => {
  it('parst Kabelquerschnitt-Parameter und verwirft fehlerhafte Werte sicher', () => {
    expect(parseCableSizingQuery('?currentA=15&lengthM=6,5&systemVoltageV=24', SYSTEM_VOLTAGES)).toEqual({
      currentRaw: '15',
      lengthRaw: '6.5',
      voltage: '24',
    });
    expect(parseCableSizingQuery('?currentA=abc&lengthM=&systemVoltageV=36', SYSTEM_VOLTAGES)).toEqual({
      currentRaw: undefined,
      lengthRaw: undefined,
      voltage: undefined,
    });
    expect(parseCableSizingQuery('', SYSTEM_VOLTAGES)).toEqual({});
  });

  it('parst Spannungsabfall-Parameter inkl. VDE_SIZES-Enum', () => {
    expect(
      parseVoltageDropQuery(
        '?currentA=10&lengthM=5&crossSectionMm2=4&systemVoltageV=12',
        SYSTEM_VOLTAGES,
        VDE_SIZES
      )
    ).toEqual({
      currentRaw: '10',
      lengthRaw: '5',
      crossSection: '4',
      voltage: '12',
    });
    expect(parseVoltageDropQuery('?crossSectionMm2=2,5', SYSTEM_VOLTAGES, VDE_SIZES)).toMatchObject({
      crossSection: '2.5',
    });
    expect(
      parseVoltageDropQuery('?crossSectionMm2=3.7&systemVoltageV=99', SYSTEM_VOLTAGES, VDE_SIZES)
    ).toEqual({
      currentRaw: undefined,
      lengthRaw: undefined,
      crossSection: undefined,
      voltage: undefined,
    });
  });

  it('parst Batteriekapazitäts-Parameter inkl. case-insensitiver Chemie', () => {
    expect(
      parseBatterySizingQuery(
        '?dailyEnergyWh=1200&autonomyDays=2.5&systemVoltageV=24&chemistry=lifepo4&reservePercent=15',
        SYSTEM_VOLTAGES,
        BATTERY_CHEMISTRIES
      )
    ).toEqual({
      energyRaw: '1200',
      daysRaw: '2.5',
      voltage: '24',
      chemistry: 'LiFePO4',
      reserveRaw: '15',
    });
    expect(
      parseBatterySizingQuery('?chemistry=unknown&dailyEnergyWh=NaN', SYSTEM_VOLTAGES, BATTERY_CHEMISTRIES)
    ).toEqual({
      energyRaw: undefined,
      daysRaw: undefined,
      voltage: undefined,
      chemistry: undefined,
      reserveRaw: undefined,
    });
  });

  it('parst Solaranlagen-Parameter inkl. Region, Monat und winter/winterDesign-Fallback', () => {
    expect(
      parseSolarSizingQuery(
        '?dailyEnergyWh=1000&yieldKwhPerKwpDay=3.5&systemVoltageV=48&panelWatts=200&winterDesign=true&deratePercent=10',
        SYSTEM_VOLTAGES
      )
    ).toEqual({
      energyRaw: '1000',
      yieldRaw: '3.5',
      voltage: '48',
      panelRaw: '200',
      winter: true,
      region: 'central_europe',
      month: 12,
      derateRaw: '10',
    });
    expect(parseSolarSizingQuery('?winter=1', SYSTEM_VOLTAGES)).toMatchObject({
      winter: true,
      region: 'central_europe',
      month: 12,
    });
    expect(parseSolarSizingQuery('?winterDesign=1', SYSTEM_VOLTAGES)).toMatchObject({
      winter: true,
      region: 'central_europe',
      month: 12,
    });
    expect(parseSolarSizingQuery('?winterDesign=0', SYSTEM_VOLTAGES)).toMatchObject({ winter: false });
    expect(parseSolarSizingQuery('?winterDesign=maybe', SYSTEM_VOLTAGES)).toMatchObject({
      winter: undefined,
    });
    expect(parseSolarSizingQuery('?region=southern_europe&month=11', SYSTEM_VOLTAGES)).toMatchObject({
      region: 'southern_europe',
      month: 11,
    });
  });

  it('parst Wechselrichter-Verbraucherliste inkl. Kategorien und Anlauffaktor', () => {
    expect(
      parseInverterSizingQuery(
        '?systemVoltageV=24&loads[0].watts=1000&loads[0].loadCategory=resistive&loads[1].watts=120&loads[1].loadCategory=COMPRESSOR&loads[1].surgeMultiplier=4.5&loads[1].name=Kuehlschrank',
        SYSTEM_VOLTAGES,
        INVERTER_LOAD_CATEGORIES
      )
    ).toEqual({
      voltage: '24',
      appliances: [
        { id: 1, name: '', wattsRaw: '1000', loadCategory: 'resistive', customMultiplierRaw: '' },
        {
          id: 2,
          name: 'Kuehlschrank',
          wattsRaw: '120',
          loadCategory: 'compressor',
          customMultiplierRaw: '4.5',
        },
      ],
    });
    expect(
      parseInverterSizingQuery(
        '?loads[0].watts=abc&loads[0].loadCategory=invalid',
        SYSTEM_VOLTAGES,
        INVERTER_LOAD_CATEGORIES
      )
    ).toEqual({
      voltage: undefined,
    });
  });

  it('parst Ladebooster-Parameter inkl. Dezimalkomma und case-insensitiver Chemie', () => {
    expect(
      parseLadeboosterSizingQuery(
        '?batteryAh=200&chemistry=LEAD&driveHours=4,5&alternatorA=150',
        LADEBOOSTER_CHEMISTRIES
      )
    ).toEqual({
      batteryAhRaw: '200',
      chemistry: 'lead',
      driveHoursRaw: '4.5',
      alternatorARaw: '150',
    });
    expect(
      parseLadeboosterSizingQuery(
        '?batteryAh=abc&chemistry=agm&driveHours=&alternatorA=NaN',
        LADEBOOSTER_CHEMISTRIES
      )
    ).toEqual({
      batteryAhRaw: undefined,
      chemistry: undefined,
      driveHoursRaw: undefined,
      alternatorARaw: undefined,
    });
    expect(parseLadeboosterSizingQuery('', LADEBOOSTER_CHEMISTRIES)).toEqual({});
  });

  it('parst und serialisiert Heizlast-Parameter inkl. Dezimalkomma und ungültiger Fallbacks', () => {
    const vehicleIds = vehicleTemplates.map((v) => v.id);
    const heaterIds = HEATER_CATALOG.map((h) => h.id);

    expect(
      parseHeizungQuery(
        '?vehicle=SPRINTER-L3&heater=autoterm-4d&insulationThicknessMm=25&tempInsideC=22,5&tempOutsideC=-12,5&windowAreaM2=1,4&insulationCoveragePercent=90&quickHeat=1',
        vehicleIds,
        heaterIds,
        HEIZUNG_INSULATION_THICKNESS_OPTIONS
      )
    ).toEqual({
      vehicleId: 'sprinter-l3',
      heaterId: 'autoterm-4d',
      insulationThicknessMm: 25,
      tempInsideRaw: '22.5',
      tempOutsideRaw: '-12.5',
      windowAreaRaw: '1.4',
      insulationCoverageRaw: '90',
      quickHeat: true,
    });

    expect(
      parseHeizungQuery(
        '?vehicle=unknown&heater=unknown&insulationThicknessMm=13&tempInsideC=abc&quickHeat=maybe',
        vehicleIds,
        heaterIds,
        HEIZUNG_INSULATION_THICKNESS_OPTIONS
      )
    ).toEqual({
      vehicleId: undefined,
      heaterId: undefined,
      insulationThicknessMm: undefined,
      tempInsideRaw: undefined,
      tempOutsideRaw: undefined,
      windowAreaRaw: undefined,
      insulationCoverageRaw: undefined,
      quickHeat: undefined,
    });

    expect(parseHeizungQuery('', vehicleIds, heaterIds, HEIZUNG_INSULATION_THICKNESS_OPTIONS)).toEqual({});

    const serialized = serializeHeizungQuery({
      vehicleId: 'sprinter-l3',
      heaterId: 'autoterm-4d',
      insulationThicknessMm: 25,
      tempInsideC: 22.5,
      tempOutsideC: -12.5,
      windowAreaM2: 1.4,
      insulationCoveragePercent: 90,
      quickHeat: true,
    });
    expect(
      parseHeizungQuery(serialized, vehicleIds, heaterIds, HEIZUNG_INSULATION_THICKNESS_OPTIONS)
    ).toEqual({
      vehicleId: 'sprinter-l3',
      heaterId: 'autoterm-4d',
      insulationThicknessMm: 25,
      tempInsideRaw: '22.5',
      tempOutsideRaw: '-12.5',
      windowAreaRaw: '1.4',
      insulationCoverageRaw: '90',
      quickHeat: true,
    });
  });
});

describe('Calculator URL query hydration on mount', () => {
  it('hydriert KabelquerschnittRechner aus URL-Parametern und zeigt sofort das Ergebnis', () => {
    setUrlSearch('?currentA=15&lengthM=6&systemVoltageV=12');
    render(<KabelquerschnittRechner />);

    expect((screen.getByLabelText('Betriebsstrom I in Ampere') as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText('Einfache Leitungslänge L in Metern') as HTMLInputElement).value).toBe('6');
    expect(screen.getByRole('status').textContent).toContain('Empfohlener Querschnitt');
    expect(screen.getByRole('status').textContent).toContain('16,0 mm²');
  });

  it('hydriert SpannungsabfallRechner aus URL-Parametern und zeigt Bereichsfehler bei Überschreitung', () => {
    setUrlSearch('?currentA=10&lengthM=5&crossSectionMm2=4&systemVoltageV=12');
    const { unmount } = render(<SpannungsabfallRechner />);
    expect(screen.getByRole('status').textContent).toContain('Spannungsfall der Leitung');
    unmount();

    setUrlSearch('?currentA=999&lengthM=5&crossSectionMm2=4');
    render(<SpannungsabfallRechner />);
    expect(screen.getByRole('status').textContent).toContain(
      'Der Betriebsstrom liegt zwischen 0,1 und 500 A.'
    );
  });

  it('hydriert BatteriekapazitaetRechner aus URL-Parametern', () => {
    setUrlSearch('?dailyEnergyWh=1000&autonomyDays=2&systemVoltageV=12&chemistry=AGM&reservePercent=10');
    render(<BatteriekapazitaetRechner />);

    expect((screen.getByLabelText('Tagesbedarf in Wattstunden') as HTMLInputElement).value).toBe('1000');
    expect((screen.getByLabelText('Chemie') as HTMLSelectElement).value).toBe('AGM');
    expect(screen.getByRole('status').textContent).toContain('Empfohlene Nennkapazität');
  });

  it('hydriert SolaranlageRechner aus URL-Parametern inkl. winter=1 Fallback auf Mitteleuropa Dezember (0,63)', () => {
    setUrlSearch('?dailyEnergyWh=1000&systemVoltageV=24&panelWatts=200&winter=1');
    render(<SolaranlageRechner />);

    expect((screen.getByLabelText('Panel in Wp') as HTMLInputElement).value).toBe('200');
    expect((screen.getByLabelText('Reiseregion (Flachdach)') as HTMLSelectElement).value).toBe(
      'central_europe'
    );
    expect((screen.getByLabelText('Zielmonat') as HTMLSelectElement).value).toBe('12');
    expect(screen.getByRole('status').textContent).toContain('Nötige Modulleistung');
    expect(screen.getByRole('status').textContent).toContain('0,63 kWh/kWp/Tag');
    expect(screen.getByRole('status').textContent).toContain('Mitteleuropa (48°N) · Dezember');
  });

  it('hydriert WechselrichterRechner aus URL-Parametern und fällt bei ungültigen Parametern sicher zurück', () => {
    setUrlSearch('?systemVoltageV=24&loads[0].watts=1000&loads[0].loadCategory=resistive');
    const { unmount } = render(<WechselrichterRechner />);

    expect((screen.getByLabelText('Systemspannung') as HTMLSelectElement).value).toBe('24');
    expect(screen.getByRole('status').textContent).toContain('1.000 W');
    unmount();

    setUrlSearch('?systemVoltageV=999&loads[0].watts=invalid');
    render(<WechselrichterRechner />);
    expect((screen.getByLabelText('Systemspannung') as HTMLSelectElement).value).toBe('12');
    expect(screen.getByRole('status').textContent).toContain('Erforderliche Dauerleistung');
  });
});

describe('queryParams serializers, defaults, presets, URL sync, and copy-link', () => {
  it('serialisiert alle fünf Elektro-Rechner und liest sie verlustfrei wieder ein', () => {
    const cable = serializeCableSizingQuery({ currentA: 15, lengthM: 6.5, systemVoltageV: 24 });
    expect(parseCableSizingQuery(cable, SYSTEM_VOLTAGES)).toEqual({
      currentRaw: '15',
      lengthRaw: '6.5',
      voltage: '24',
    });

    const drop = serializeVoltageDropQuery({
      currentA: 10,
      lengthM: 5,
      crossSectionMm2: 2.5,
      systemVoltageV: 12,
    });
    expect(parseVoltageDropQuery(drop, SYSTEM_VOLTAGES, VDE_SIZES)).toEqual({
      currentRaw: '10',
      lengthRaw: '5',
      crossSection: '2.5',
      voltage: '12',
    });

    const battery = serializeBatterySizingQuery({
      dailyEnergyWh: 1600,
      autonomyDays: 3,
      systemVoltageV: 12,
      chemistry: 'LiFePO4',
      reservePercent: 10,
    });
    expect(parseBatterySizingQuery(battery, SYSTEM_VOLTAGES, BATTERY_CHEMISTRIES)).toEqual({
      energyRaw: '1600',
      daysRaw: '3',
      voltage: '12',
      chemistry: 'LiFePO4',
      reserveRaw: '10',
    });

    const solar = serializeSolarSizingQuery({
      dailyEnergyWh: 1200,
      yieldKwhPerKwpDay: 3,
      systemVoltageV: 24,
      panelWatts: 200,
      deratePercent: 10,
      winterDesign: true,
    });
    expect(parseSolarSizingQuery(solar, SYSTEM_VOLTAGES)).toEqual({
      energyRaw: '1200',
      yieldRaw: '3',
      voltage: '24',
      panelRaw: '200',
      derateRaw: '10',
      winter: true,
      region: 'central_europe',
      month: 12,
    });

    const inverter = serializeInverterSizingQuery({
      systemVoltageV: 24,
      loads: [
        { name: 'Kühlschrank', watts: 120, loadCategory: 'compressor' },
        { name: 'Pumpe', watts: 250, loadCategory: 'pump', surgeMultiplier: 4.5 },
      ],
    });
    expect(parseInverterSizingQuery(inverter, SYSTEM_VOLTAGES, INVERTER_LOAD_CATEGORIES)).toEqual({
      voltage: '24',
      appliances: [
        { id: 1, name: 'Kühlschrank', wattsRaw: '120', loadCategory: 'compressor', customMultiplierRaw: '' },
        { id: 2, name: 'Pumpe', wattsRaw: '250', loadCategory: 'pump', customMultiplierRaw: '4.5' },
      ],
    });
  });

  it('zeigt beim Erstaufruf ohne Query sofort ein Ergebnis und überschreibt die URL erst nach Bearbeitung', () => {
    vi.useFakeTimers();

    const { unmount: unmountBattery } = render(<BatteriekapazitaetRechner />);
    expect(screen.getByRole('status').textContent).toContain('Empfohlene Nennkapazität');
    expect(window.location.search).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Autark \(1\.600 Wh · 3 Tage\)/ }));
    expect((screen.getByLabelText('Tagesbedarf in Wattstunden') as HTMLInputElement).value).toBe('1600');
    expect(window.location.search).toBe('');
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(window.location.search).toContain('dailyEnergyWh=1600');
    expect(window.location.search).toContain('autonomyDays=3');
    unmountBattery();

    setUrlSearch('');
    const { unmount: unmountSolar } = render(<SolaranlageRechner />);
    expect(screen.getByRole('status').textContent).toContain('Nötige Modulleistung');
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Ganzjahres-Camper/ }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(window.location.search).toContain('winterDesign=true');
    unmountSolar();

    setUrlSearch('');
    const { unmount: unmountDrop } = render(<SpannungsabfallRechner />);
    expect(screen.getByRole('status').textContent).toContain('Spannungsfall der Leitung');
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Ladebooster \(30 A/ }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(window.location.search).toContain('currentA=30');
    expect(window.location.search).toContain('crossSectionMm2=10');
    unmountDrop();

    setUrlSearch('');
    const { unmount: unmountCable } = render(<KabelquerschnittRechner />);
    expect(screen.getByRole('status').textContent).toContain('Empfohlener Querschnitt');
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Kühlbox \(5 A · 4 m\)/ }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(window.location.search).toContain('currentA=5');
    expect(window.location.search).toContain('lengthM=4');
    unmountCable();

    setUrlSearch('');
    render(<WechselrichterRechner />);
    expect(window.location.search).toBe('');
    fireEvent.change(screen.getByLabelText('Systemspannung'), { target: { value: '24' } });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(window.location.search).toContain('systemVoltageV=24');
  });

  it('kopiert über Link kopieren eine vollständige URL mit allen Eingaben und zeigt Inline-Feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<BatteriekapazitaetRechner />);
    fireEvent.click(screen.getByRole('button', { name: /Link kopieren/i }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /Link kopiert/i })).toBeInTheDocument();
    });

    const copiedUrl = writeText.mock.calls[0]?.[0] as string;
    expect(copiedUrl).toContain('dailyEnergyWh=1000');
    expect(copiedUrl).toContain('autonomyDays=2');
    expect(copiedUrl).toContain('chemistry=LiFePO4');
  });
});

function SyncHarness({ queryString, shouldSync }: { queryString: string | null; shouldSync: boolean }) {
  useSyncCalculatorQuery(queryString, shouldSync);
  return null;
}

describe('useSyncCalculatorQuery debounce, error guard, and parameter merge', () => {
  it('bündelt schnelle Slider-Updates zu einem einzigen replaceState-Aufruf nach 250 ms', () => {
    vi.useFakeTimers();
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

    const { rerender } = render(<SyncHarness queryString="?tempOutsideC=-10" shouldSync={false} />);
    vi.advanceTimersByTime(500);
    expect(replaceStateSpy).not.toHaveBeenCalled();

    for (let step = 1; step <= 60; step += 1) {
      rerender(<SyncHarness queryString={`?tempOutsideC=${-30 + step * 0.5}`} shouldSync={true} />);
      vi.advanceTimersByTime(10);
    }

    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');

    vi.advanceTimersByTime(240);
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?tempOutsideC=0');
  });

  it('flusht ausstehende URL-Änderungen beim Unmount ohne doppelten Timer-Aufruf', () => {
    vi.useFakeTimers();
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

    const { unmount } = render(<SyncHarness queryString="?currentA=25&lengthM=4" shouldSync={true} />);
    vi.advanceTimersByTime(100);
    expect(replaceStateSpy).not.toHaveBeenCalled();

    unmount();
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?currentA=25&lengthM=4');

    vi.advanceTimersByTime(500);
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
  });

  it('bricht ausstehende Writes bei ungültiger Zwischeneingabe (null) ab und behält die letzte gültige URL', () => {
    vi.useFakeTimers();
    setUrlSearch('?currentA=15&lengthM=6');
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');

    const { rerender, unmount } = render(
      <SyncHarness queryString="?currentA=20&lengthM=6" shouldSync={true} />
    );
    vi.advanceTimersByTime(100);
    rerender(<SyncHarness queryString={null} shouldSync={true} />);

    vi.advanceTimersByTime(500);
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?currentA=15&lengthM=6');

    unmount();
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?currentA=15&lengthM=6');
  });

  it('fängt SecurityError aus window.history.replaceState ab, ohne den Rechner abstürzen zu lassen', () => {
    vi.useFakeTimers();
    const securityError = new DOMException(
      'Attempt to use history.replaceState() more than 100 times per 30 seconds',
      'SecurityError'
    );
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw securityError;
    });

    const { rerender, unmount } = render(<SyncHarness queryString="?currentA=12" shouldSync={true} />);
    expect(() => {
      vi.advanceTimersByTime(250);
    }).not.toThrow();
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);

    rerender(<SyncHarness queryString="?currentA=18" shouldSync={true} />);
    expect(() => {
      unmount();
    }).not.toThrow();
    expect(replaceStateSpy).toHaveBeenCalledTimes(2);
  });

  it('erhält fremde Query-Parameter (utm_*, fbclid, gclid) sowie den Hash und entfernt veraltete optionale Rechner-Keys', () => {
    vi.useFakeTimers();
    setUrlSearch(
      '?utm_source=google&utm_medium=cpc&fbclid=fb123&gclid=gc456&winter=1&winterDesign=true&yieldKwhPerKwpDay=0.63&dailyEnergyWh=1000',
      '#ergebnis'
    );

    const { rerender } = render(
      <SyncHarness queryString="?dailyEnergyWh=1200&region=central_europe&month=6" shouldSync={true} />
    );
    vi.advanceTimersByTime(250);

    const paramsAfterSolar = new URLSearchParams(window.location.search);
    expect(paramsAfterSolar.get('utm_source')).toBe('google');
    expect(paramsAfterSolar.get('utm_medium')).toBe('cpc');
    expect(paramsAfterSolar.get('fbclid')).toBe('fb123');
    expect(paramsAfterSolar.get('gclid')).toBe('gc456');
    expect(paramsAfterSolar.get('dailyEnergyWh')).toBe('1200');
    expect(paramsAfterSolar.get('region')).toBe('central_europe');
    expect(paramsAfterSolar.get('month')).toBe('6');
    expect(paramsAfterSolar.has('winter')).toBe(false);
    expect(paramsAfterSolar.has('winterDesign')).toBe(false);
    expect(paramsAfterSolar.has('yieldKwhPerKwpDay')).toBe(false);
    expect(window.location.hash).toBe('#ergebnis');

    setUrlSearch(
      '?utm_source=newsletter&systemVoltageV=12&loads[0].watts=500&loads[0].loadCategory=resistive&loads[1].watts=120&loads[1].loadCategory=compressor&loads[1].surgeMultiplier=4&loads[1].name=Kuehlschrank',
      '#inverter'
    );
    rerender(
      <SyncHarness
        queryString="?systemVoltageV=24&loads[0].watts=800&loads[0].loadCategory=resistive"
        shouldSync={true}
      />
    );
    vi.advanceTimersByTime(250);

    const paramsAfterInverter = new URLSearchParams(window.location.search);
    expect(paramsAfterInverter.get('utm_source')).toBe('newsletter');
    expect(paramsAfterInverter.get('systemVoltageV')).toBe('24');
    expect(paramsAfterInverter.get('loads[0].watts')).toBe('800');
    expect(paramsAfterInverter.get('loads[0].loadCategory')).toBe('resistive');
    expect(paramsAfterInverter.has('loads[1].watts')).toBe(false);
    expect(paramsAfterInverter.has('loads[1].loadCategory')).toBe(false);
    expect(paramsAfterInverter.has('loads[1].surgeMultiplier')).toBe(false);
    expect(paramsAfterInverter.has('loads[1].name')).toBe(false);
    expect(window.location.hash).toBe('#inverter');
  });
});
