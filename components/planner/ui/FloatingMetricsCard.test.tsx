import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { create } from 'zustand';
import { FloatingMetricsCard } from './FloatingMetricsCard';
import { AUTARKY_NOT_CALCULATED } from '../utils/autarky';
import type { SolarYieldPresetId } from '../../../lib/energyBalance';
import type { SolarMonth, SolarRegionId } from '../../../lib/solarIrradiance';

interface OverrideStoreState {
  energyBalancePresetId: SolarYieldPresetId | null;
  setEnergyBalancePresetId: (presetId: SolarYieldPresetId | null) => void;
  energyBalanceRegionId: SolarRegionId;
  setEnergyBalanceRegionId: (regionId: SolarRegionId) => void;
  energyBalanceMonth: SolarMonth | null;
  setEnergyBalanceMonth: (month: SolarMonth | null) => void;
  energyBalanceManualYieldOpen: boolean;
  setEnergyBalanceManualYieldOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  energyBalanceManualYieldInput: string;
  setEnergyBalanceManualYieldInput: (value: string) => void;
  energyBalanceDrivingHoursOverride: number | undefined;
  setEnergyBalanceDrivingHoursOverride: (hours: number | undefined) => void;
  energyBalanceShoreEnabled: boolean;
  setEnergyBalanceShoreEnabled: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  energyBalanceShoreHoursOverride: number | undefined;
  setEnergyBalanceShoreHoursOverride: (hours: number | undefined) => void;
}

const useOverrideStore = create<OverrideStoreState>((set) => ({
  energyBalancePresetId: null,
  setEnergyBalancePresetId: (presetId) => set({ energyBalancePresetId: presetId }),
  energyBalanceRegionId: 'central_europe',
  setEnergyBalanceRegionId: (regionId) => set({ energyBalanceRegionId: regionId }),
  energyBalanceMonth: null,
  setEnergyBalanceMonth: (month) => set({ energyBalanceMonth: month }),
  energyBalanceManualYieldOpen: false,
  setEnergyBalanceManualYieldOpen: (open) =>
    set((state) => ({
      energyBalanceManualYieldOpen:
        typeof open === 'function' ? open(state.energyBalanceManualYieldOpen) : open,
    })),
  energyBalanceManualYieldInput: '',
  setEnergyBalanceManualYieldInput: (value) => set({ energyBalanceManualYieldInput: value }),
  energyBalanceDrivingHoursOverride: undefined,
  setEnergyBalanceDrivingHoursOverride: (hours) => set({ energyBalanceDrivingHoursOverride: hours }),
  energyBalanceShoreEnabled: false,
  setEnergyBalanceShoreEnabled: (enabled) =>
    set((state) => ({
      energyBalanceShoreEnabled:
        typeof enabled === 'function' ? enabled(state.energyBalanceShoreEnabled) : enabled,
    })),
  energyBalanceShoreHoursOverride: undefined,
  setEnergyBalanceShoreHoursOverride: (hours) => set({ energyBalanceShoreHoursOverride: hours }),
}));

function resetOverrideStore() {
  useOverrideStore.setState({
    energyBalancePresetId: null,
    energyBalanceRegionId: 'central_europe',
    energyBalanceMonth: null,
    energyBalanceManualYieldOpen: false,
    energyBalanceManualYieldInput: '',
    energyBalanceDrivingHoursOverride: undefined,
    energyBalanceShoreEnabled: false,
    energyBalanceShoreHoursOverride: undefined,
  });
}

// Mock the stores and hooks
const mockPlannerStore = vi.fn();
vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: (selector: (state: Record<string, unknown>) => unknown) =>
    useOverrideStore((overrideState) =>
      selector({
        ...overrideState,
        ...(mockPlannerStore() as Record<string, unknown>),
      })
    ),
}));

const mockAppStore = vi.fn();
vi.mock('../../../lib/store', () => ({
  useAppStore: (selector: (state: ReturnType<typeof mockAppStore>) => unknown) => selector(mockAppStore()),
}));

const mockDashboardMetrics = vi.fn((): unknown => ({})); // AUDIT T1: Rückgabe war `any`
vi.mock('../hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: () => mockDashboardMetrics(),
}));

describe('FloatingMetricsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOverrideStore();

    // Default planner store state
    mockPlannerStore.mockReturnValue({
      nodes: [{ id: 'battery', type: 'battery', data: {} }],
      edges: [],
      season: 'summer',
      viewMode: 'electric',
    });

    // Default app store state
    mockAppStore.mockReturnValue({
      calculatedSolarWatts: 0,
    });

    // Default dashboard metrics
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '1 Tag',
      dailyConsumptionAh: 10,
      chargingTimeStr: '2h',
      solarNodesCount: 0,
      totalSolarVoltage: 0,
      totalSolarAmps: 0,
      hasDirectBatteryToConsumer: false,
    });
  });

  /**
   * UX-Reset 2026-09: Kennzahlen sind tertiär — eingeklappt ist der Default,
   * die Zahlen kosten einen bewussten Klick und keine Canvas-Fläche.
   */
  it('zeigt die Kennzahlen erst nach dem Aufklappen und nennt Energiebilanz im Auslöser', () => {
    render(<FloatingMetricsCard />);

    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Energiebilanz');
    expect(toggle).toHaveTextContent('Jun · Mitteleuropa');
    expect(screen.queryByText('Autarkie')).not.toBeInTheDocument();
    expect(screen.queryByText('Tagesverbrauch')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Autarkie')).toBeInTheDocument();
    expect(screen.getByText('Tagesverbrauch')).toBeInTheDocument();
    expect(screen.getByTestId('eb-yield-caption')).not.toHaveClass('truncate');
  });

  it('renders correct solar output when canvas solar nodes exist', () => {
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '1 Tag',
      dailyConsumptionAh: 10,
      chargingTimeStr: '2h',
      solarNodesCount: 2, // Solar nodes exist
      totalSolarVoltage: 24,
      totalSolarAmps: 15.5,
      hasDirectBatteryToConsumer: false,
    });

    render(<FloatingMetricsCard />);

    // Expand the card
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    expect(screen.getByText('Solarleistung')).toBeInTheDocument();
    // It should render German decimal comma "24 V / 15,5 A" (N1)
    expect(screen.getByText('24 V / 15,5 A')).toBeInTheDocument();
  });

  it('renders correct solar output when only roof planner solar wattage exists', () => {
    mockAppStore.mockReturnValue({
      calculatedSolarWatts: 450, // Roof planner wattage exists
    });

    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '1 Tag',
      dailyConsumptionAh: 10,
      chargingTimeStr: '2h',
      solarNodesCount: 0, // No solar nodes
      totalSolarVoltage: 0,
      totalSolarAmps: 0,
      hasDirectBatteryToConsumer: false,
    });

    render(<FloatingMetricsCard />);

    // Expand the card
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    expect(screen.getByText('Solarleistung')).toBeInTheDocument();
    // It should render "450W" and NOT literal "${calculatedSolarWatts}W"
    expect(screen.getByText('450 W')).toBeInTheDocument();
  });
});

/** QA B-02 (Regression): Ohne Verbrauch steht nicht „Unendlich“, sondern der Grund dazu. */
describe('FloatingMetricsCard · Autonomie ohne Verbrauch (B-02)', () => {
  beforeEach(() => {
    resetOverrideStore();
  });

  it('erklärt, was fehlt, statt Unendlich anzuzeigen', () => {
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: AUTARKY_NOT_CALCULATED,
      dailyConsumptionAh: 0,
      chargingTimeStr: 'Kein Ladegerät',
      solarNodesCount: 0,
      totalSolarVoltage: 0,
      totalSolarAmps: 0,
      hasDirectBatteryToConsumer: false,
    });
    render(<FloatingMetricsCard />);
    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveTextContent('Ohne Verbrauch');
    fireEvent.click(toggle);
    expect(screen.getByText(/Bei Verbrauchern die Nutzung in h\/Tag eintragen/)).toBeInTheDocument();
    expect(screen.queryByText('Unendlich')).not.toBeInTheDocument();
  });
});

describe('FloatingMetricsCard · Energiebilanz-Drawer', () => {
  const fullPlanNodes = [
    { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100, chemistry: 'LiFePO4' } },
    { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, voltage: 20, amps: 10 } },
    { id: 'mppt', type: 'mpptController', position: { x: 0, y: 0 }, data: { amps: 20, efficiency: 98 } },
    { id: 'b2b', type: 'dcdcCharger', position: { x: 0, y: 0 }, data: { amps: 30 } },
    { id: 'ac', type: 'acBatteryCharger', position: { x: 0, y: 0 }, data: { amps: 20 } },
    {
      id: 'c1',
      type: 'consumer',
      position: { x: 0, y: 0 },
      data: { label: 'Kühlbox', watts: 45, hours: 10 },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    resetOverrideStore();
    mockPlannerStore.mockReturnValue({
      nodes: fullPlanNodes,
      edges: [],
      season: 'summer',
      viewMode: 'electric',
    });
    mockAppStore.mockReturnValue({
      calculatedSolarWatts: 0,
    });
    // Fallback in FloatingMetricsCard nutzt calculateEnergyBalance direkt mit den aktuellen Szenario-Controls
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '2 Tage / 13 Stunden',
      dailyConsumptionAh: 35.15,
      chargingTimeStr: '4,2 Stunden',
      solarNodesCount: 1,
      totalSolarVoltage: 20,
      totalSolarAmps: 10,
      hasDirectBatteryToConsumer: false,
      systemVoltage: 12.8,
    });
  });

  it('zeigt im Juni Selbsttragend + 12 Monatsbalken und markiert im Dezember den ersten Entladegrenze-Tag', () => {
    render(<FloatingMetricsCard />);
    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveTextContent('Selbsttragend');
    fireEvent.click(toggle);

    expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
    expect(screen.getByText('Autarkie: Selbsttragend')).toBeInTheDocument();
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('4,20 kWh/kWp/Tag');

    // 12 Monatsbalken (Jan–Dez) im Jahresverlauf
    const chart = screen.getByTestId('eb-monthly-chart');
    const monthButtons = chart.querySelectorAll('button[data-month]');
    expect(monthButtons).toHaveLength(12);

    // Klick auf Dezember → 0,63 kWh/kWp/Tag, Defizit, Pille & 5-Tage-SoC aktualisiert
    const decButton = chart.querySelector('button[data-month="12"]') as HTMLButtonElement;
    fireEvent.click(decButton);
    expect(toggle).toHaveTextContent('Dez · Mitteleuropa');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('0,63 kWh/kWp/Tag');
    expect(screen.getByTestId('eb-dod-breach-note')).toHaveTextContent(
      /Entladegrenze \(10 % Ladezustand\) erreicht an Tag/
    );

    // Fahrzeit-Slider erhöht die Tagesladung sofort
    fireEvent.change(screen.getByLabelText('Fahrzeit (Ladebooster)'), { target: { value: '2' } });
    expect(screen.getByText('Autarkie: Selbsttragend')).toBeInTheDocument();
  });

  it('synchronisiert das Pillen-Label mit Region/Monat und zeigt Manuell nur bei gültiger Eingabe', () => {
    render(<FloatingMetricsCard />);
    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveTextContent('Jun · Mitteleuropa');
    fireEvent.click(toggle);

    const chart = screen.getByTestId('eb-monthly-chart');
    fireEvent.click(chart.querySelector('button[data-month="11"]') as HTMLButtonElement);
    expect(toggle).toHaveTextContent('Nov · Mitteleuropa');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('0,95 kWh/kWp/Tag');

    fireEvent.click(chart.querySelector('button[data-month="12"]') as HTMLButtonElement);
    expect(toggle).toHaveTextContent('Dez · Mitteleuropa');

    // Manuell öffnen mit leerer Eingabe → Pille bleibt bei Region/Monat
    fireEvent.click(screen.getByRole('button', { name: 'Manuell' }));
    expect(toggle).toHaveTextContent('Dez · Mitteleuropa');

    // Ungültige (negative) Eingabe → Pille bleibt bei Region/Monat
    const manualInput = screen.getByLabelText('Ertrag (kWh/kWp/Tag)');
    fireEvent.change(manualInput, { target: { value: '-2' } });
    expect(toggle).toHaveTextContent('Dez · Mitteleuropa');

    // Gültige manuelle Eingabe → Pille zeigt „Manuell“
    fireEvent.change(manualInput, { target: { value: '1.5' } });
    expect(toggle).toHaveTextContent('Manuell');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('1,50 kWh/kWp/Tag · Manuell');

    // Wechsel der Reiseregion → Pille folgt wieder Region/Monat
    fireEvent.change(screen.getByLabelText('Reiseregion'), { target: { value: 'southern_europe' } });
    expect(toggle).toHaveTextContent('Dez · Südeuropa');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('1,80 kWh/kWp/Tag');
  });

  it('rendert das manuelle Ertragsfeld als DecimalInput, akzeptiert deutsche Kommazahlen und begrenzt auf 0–10', () => {
    render(<FloatingMetricsCard />);
    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    fireEvent.click(toggle);

    const manualToggle = screen.getByRole('button', { name: 'Manuell' });
    const manualPanelId = manualToggle.getAttribute('aria-controls');
    expect(manualPanelId).toBeTruthy();
    fireEvent.click(manualToggle);
    const manualInput = screen.getByLabelText('Ertrag (kWh/kWp/Tag)');
    expect(manualInput.closest(`#${CSS.escape(manualPanelId!)}`)).not.toBeNull();

    expect(manualInput).toHaveAttribute('id', 'eb-manual-yield');
    expect(manualInput).toHaveAttribute('type', 'text');
    expect(manualInput).toHaveAttribute('inputmode', 'decimal');
    expect(manualInput).not.toHaveAttribute('min');
    expect(manualInput).not.toHaveAttribute('max');
    expect(manualInput).not.toHaveAttribute('step');
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(manualInput).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Deutsches Dezimalkomma wird akzeptiert
    fireEvent.change(manualInput, { target: { value: '3,5' } });
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(manualInput).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('Manuell');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('3,50 kWh/kWp/Tag · Manuell');

    // Zwischeneingabe mit abschließendem Komma bleibt gültig (3)
    fireEvent.change(manualInput, { target: { value: '3,' } });
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('Manuell');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('3,00 kWh/kWp/Tag · Manuell');

    // Grenzwerte 0 und 10 sind gültig
    fireEvent.change(manualInput, { target: { value: '0' } });
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('Manuell');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('0,00 kWh/kWp/Tag · Manuell');

    fireEvent.change(manualInput, { target: { value: '10' } });
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('Manuell');
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('10,00 kWh/kWp/Tag · Manuell');

    // Werte oberhalb von 10, negative Werte und nicht-numerische Eingaben setzen aria-invalid,
    // rendern eine verknüpfte role="alert"-Fehlermeldung mit gültigem Bereich und fallen auf Region/Monat zurück
    for (const invalidValue of ['10,1', '15', '-2', 'abc']) {
      fireEvent.change(manualInput, { target: { value: invalidValue } });
      expect(manualInput).toHaveAttribute('aria-invalid', 'true');
      const alert = screen.getByRole('alert');
      expect(alert).toHaveClass('text-signal');
      expect(alert).toHaveTextContent(/0.*10.*kWh\/kWp\/Tag/);
      expect(alert.id).toBeTruthy();
      expect(manualInput).toHaveAttribute('aria-describedby', alert.id);
      expect(toggle).toHaveTextContent('Jun · Mitteleuropa');
      expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('4,20 kWh/kWp/Tag · Juni · Flachdach');
    }

    // Leeren entfernt aria-invalid, aria-describedby sowie role="alert" und behält den Regions-Fallback
    fireEvent.change(manualInput, { target: { value: '' } });
    expect(manualInput).not.toHaveAttribute('aria-invalid');
    expect(manualInput).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toggle).toHaveTextContent('Jun · Mitteleuropa');
  });

  it('behält Szenario-Overrides über Unmount und Remount (z. B. mobiler Tab-Wechsel) bei', () => {
    const { unmount } = render(<FloatingMetricsCard mobile />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    const chart = screen.getByTestId('eb-monthly-chart');
    fireEvent.click(chart.querySelector('button[data-month="12"]') as HTMLButtonElement);
    fireEvent.change(screen.getByLabelText('Reiseregion'), { target: { value: 'northern_germany' } });
    fireEvent.change(screen.getByLabelText('Fahrzeit (Ladebooster)'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Landstrom Aus' }));

    unmount();

    render(<FloatingMetricsCard mobile />);
    const toggleAfterRemount = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggleAfterRemount).toHaveTextContent('Dez · Norddeutschland');

    fireEvent.click(toggleAfterRemount);
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('0,44 kWh/kWp/Tag');
    expect((screen.getByLabelText('Fahrzeit (Ladebooster)') as HTMLInputElement).value).toBe('2.5');
    const restoredSwitch = screen.getByRole('switch', { name: 'Landstrom Aktiv' });
    expect(restoredSwitch).toHaveAttribute('aria-checked', 'true');
    expect(restoredSwitch).toHaveTextContent('Aktiv');
  });

  it('klappt Rechenannahmen standardmäßig ein und erklärt Modellannahmen in Klartext ohne Roh-Akronyme', () => {
    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    // Klartext-Labels direkt sichtbar
    expect(screen.getByText('230V Wechselrichter')).toBeInTheDocument();
    expect(screen.getByText('Ladebooster')).toBeInTheDocument();
    expect(screen.getByText('5-Tage-Verlauf (Ladezustand)')).toBeInTheDocument();

    // Rechenannahmen-Disclosure ist standardmäßig eingeklappt und mit aria-controls verknüpft
    const disclosure = screen.getByRole('button', { name: 'Rechenannahmen' });
    const assumptionsPanelId = disclosure.getAttribute('aria-controls');
    expect(assumptionsPanelId).toBeTruthy();
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('eb-assumptions')).not.toBeInTheDocument();

    // Nach Klick erscheinen die ausgeschriebenen Modellannahmen ohne Eingabewiederholung
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    const assumptions = screen.getByTestId('eb-assumptions');
    expect(assumptions).toHaveAttribute('id', assumptionsPanelId!);
    expect(assumptions).toHaveTextContent('Entladegrenze');
    expect(assumptions).toHaveTextContent('Ladefaktor');
    expect(assumptions).toHaveTextContent('1,15');
    expect(assumptions).toHaveTextContent('Solarregler-Wirkungsgrad');
    expect(assumptions).toHaveTextContent('Wechselrichter-Wirkungsgrad');

    // Keine wiederholten Szenario-Eingaben und keine unerklärten Roh-Akronyme
    expect(assumptions).not.toHaveTextContent('kWh/kWp/Tag');
    expect(assumptions).not.toHaveTextContent('Fahrt');
    expect(assumptions).not.toHaveTextContent('Landstrom');
    expect(assumptions).not.toHaveTextContent(/\b(DoD|SoC|Derating|MPPT|WR)\b/);
  });

  it('unterstützt manuellen kWh/kWp/Tag-Ertrag und Landstrom-Toggle', () => {
    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    // Selbsttragend-Badge nutzt kontraststarke surface-panel-Fläche statt bg-moss/15
    const selfSustainingBadge = screen.getByText('Autarkie: Selbsttragend');
    expect(selfSustainingBadge).toHaveClass('bg-surface-panel', 'border-moss/40', 'text-moss');
    expect(selfSustainingBadge).not.toHaveClass('bg-moss/15');

    // Manuellen Ertrag aktivieren (aria-expanded für Disclosure)
    const manualToggle = screen.getByRole('button', { name: 'Manuell' });
    expect(manualToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(manualToggle);
    expect(screen.getByRole('button', { name: 'Region' })).toHaveAttribute('aria-expanded', 'true');
    const manualInput = screen.getByLabelText('Ertrag (kWh/kWp/Tag)');
    fireEvent.change(manualInput, { target: { value: '0.5' } });
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent('0,50 kWh/kWp/Tag');

    // Defizit-Badge nutzt kontraststarke surface-panel-Fläche statt bg-signal/15
    const deficitBadge = screen.getByText(/Autarkie: .* Tage/);
    expect(deficitBadge).toHaveClass('bg-surface-panel', 'border-signal/40', 'text-signal');
    expect(deficitBadge).not.toHaveClass('bg-signal/15');

    // Landstrom aktivieren: sichtbarer Name inkl. Zustand via aria-labelledby (WCAG 2.5.3 / 4.1.2)
    const shoreSwitch = screen.getByRole('switch', { name: 'Landstrom Aus' });
    expect(shoreSwitch).toHaveAttribute('aria-labelledby', 'eb-shore-label eb-shore-switch-state');
    expect(shoreSwitch).not.toHaveAttribute('aria-label');
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'false');
    expect(shoreSwitch).toHaveTextContent('Aus');
    const shoreSlider = screen.getByRole('slider', { name: 'Landstrom (h/Tag)' });
    expect(shoreSlider).toBeDisabled();

    // Klick auf das Landstrom-Label schaltet den Switch auch bei deaktiviertem Slider um
    const shoreLabel = screen.getByText('Landstrom', { selector: 'label#eb-shore-label' });
    fireEvent.click(shoreLabel);
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Landstrom Aktiv' })).toBe(shoreSwitch);
    expect(shoreSwitch).toHaveTextContent('Aktiv');
    expect(shoreSlider).not.toBeDisabled();
    fireEvent.click(shoreLabel);
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Landstrom Aus' })).toBe(shoreSwitch);

    fireEvent.click(shoreSwitch);
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Landstrom Aktiv' })).toBe(shoreSwitch);
    expect(shoreSwitch).toHaveTextContent('Aktiv');
    expect(shoreSlider).not.toBeDisabled();
    fireEvent.change(shoreSlider, { target: { value: '4' } });
    expect(screen.getByText('Autarkie: Selbsttragend')).toBeInTheDocument();
  });

  it('zeigt 24V Verbraucher bzw. 48V Verbraucher entsprechend der Systemspannung an', () => {
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '2 Tage',
      dailyConsumptionAh: 18,
      chargingTimeStr: '4 h',
      solarNodesCount: 1,
      totalSolarVoltage: 40,
      totalSolarAmps: 5,
      hasDirectBatteryToConsumer: false,
      systemVoltage: 25.6,
    });
    const { rerender } = render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));
    expect(screen.getByText('25,6 V System')).toBeInTheDocument();
    expect(screen.getByText('24V Verbraucher')).toBeInTheDocument();
    expect(screen.queryByText('12V Verbraucher')).not.toBeInTheDocument();

    mockDashboardMetrics.mockReturnValue({
      autarkyStr: '2 Tage',
      dailyConsumptionAh: 9,
      chargingTimeStr: '4 h',
      solarNodesCount: 1,
      totalSolarVoltage: 80,
      totalSolarAmps: 5,
      hasDirectBatteryToConsumer: false,
      systemVoltage: 51.2,
    });
    rerender(<FloatingMetricsCard />);
    expect(screen.getByText('51,2 V System')).toBeInTheDocument();
    expect(screen.getByText('48V Verbraucher')).toBeInTheDocument();
    expect(screen.queryByText('12V Verbraucher')).not.toBeInTheDocument();
  });

  it('entfernt das hidden sm:block-Gate im mobilen Modus und klappt die Energiebilanz inline auf', () => {
    render(<FloatingMetricsCard mobile />);
    const card = screen.getByTestId('phone-floating-metrics-card');
    expect(card).toHaveClass('block');
    expect(card).not.toHaveClass('hidden');

    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
  });

  it('nutzt beim Aktivieren von Landstrom zuerst die Gerätewerte (shoreHours), erlaubt Slider-Override und Zurücksetzen', () => {
    mockPlannerStore.mockReturnValue({
      nodes: [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 200, chemistry: 'LiFePO4' },
        },
        { id: 'sp1', type: 'shorePower', position: { x: 0, y: 0 }, data: { rating: 16 } },
        {
          id: 'inv1',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { continuousPower: 2400, chargerAmps: 120, shoreHours: 3.5 },
        },
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { label: 'Kühlbox', watts: 60, hours: 10 },
        },
      ],
      edges: [],
      season: 'winter',
      viewMode: 'electric',
    });

    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    // Landstrom aktivieren ohne Slider-Änderung → Gerätewert 3,5 h/Tag aktiv, kein Reset-Button
    const shoreSwitch = screen.getByRole('switch', { name: 'Landstrom Aus' });
    fireEvent.click(shoreSwitch);

    expect(screen.getByText(/3,5 h\/Tag/)).toBeInTheDocument();
    expect(screen.getByText(/\(Gerätewert\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Zurücksetzen/i })).not.toBeInTheDocument();
    const shoreSlider = screen.getByRole('slider', { name: 'Landstrom (h/Tag)' }) as HTMLInputElement;
    expect(shoreSlider.value).toBe('3.5');
    expect(shoreSlider).toHaveAttribute('aria-valuetext', '3,5 Stunden pro Tag, Gerätewert');

    // Slider bewegen → manueller Szenario-Override aktiv, Reset-Button erscheint
    fireEvent.change(shoreSlider, { target: { value: '6' } });
    expect(screen.getByText('6,0 h/Tag')).toBeInTheDocument();
    expect(shoreSlider).toHaveAttribute('aria-valuetext', '6,0 Stunden pro Tag');
    expect(screen.queryByText(/\(Gerätewert\)/)).not.toBeInTheDocument();
    const resetButton = screen.getByRole('button', { name: /Zurücksetzen/i });
    expect(resetButton).toBeInTheDocument();

    // Reset fokussiert klicken → zurück zum Gerätewert (3,5 h/Tag) und Fokus landet auf dem Landstrom-Slider
    resetButton.focus();
    expect(document.activeElement).toBe(resetButton);
    fireEvent.click(resetButton);
    expect(screen.getByText(/3,5 h\/Tag/)).toBeInTheDocument();
    expect(screen.getByText(/\(Gerätewert\)/)).toBeInTheDocument();
    expect(shoreSlider).toHaveAttribute('aria-valuetext', '3,5 Stunden pro Tag, Gerätewert');
    expect(screen.queryByRole('button', { name: /Zurücksetzen/i })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(shoreSlider);
  });

  it('schließt das Desktop-Popover per Escape mit Fokusrückgabe und per Außenklick, bleibt aber bei offenem Modal und im Mobile-Modus offen', () => {
    const { unmount } = render(
      <div>
        <button type="button">Außerhalb</button>
        <FloatingMetricsCard />
      </div>
    );

    const toggle = screen.getByRole('button', { name: /Energiebilanz/ });
    const panelId = toggle.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();

    fireEvent.click(toggle);
    const region = screen.getByRole('region', { name: 'Energiebilanz' });
    expect(region).toHaveAttribute('id', panelId!);
    expect(region).toHaveAttribute('tabindex', '0');

    // Fokus in das Popover setzen → Escape schließt und gibt Fokus an den Auslöser zurück
    region.focus();
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Energiebilanz' })).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(toggle);

    // Wieder öffnen → bei offenem Modal-Dialog bleibt das Popover bei Escape offen
    fireEvent.click(toggle);
    expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    try {
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
    } finally {
      modal.remove();
    }

    // Außenklick schließt das Desktop-Popover
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Außerhalb' }));
    expect(screen.queryByRole('region', { name: 'Energiebilanz' })).not.toBeInTheDocument();

    unmount();

    // Mobile Inline-Modus: weder Escape noch Außenklick schließen das Panel, kein tabIndex am Inline-Container
    render(
      <div>
        <button type="button">Außerhalb</button>
        <FloatingMetricsCard mobile />
      </div>
    );
    const mobileToggle = screen.getByRole('button', { name: /Energiebilanz/ });
    fireEvent.click(mobileToggle);
    const mobileRegion = screen.getByRole('region', { name: 'Energiebilanz' });
    expect(mobileRegion).not.toHaveAttribute('tabindex');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Außerhalb' }));
    expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
  });

  it('bietet Slider-aria-valuetext, höfliche Live-Statusmeldungen, 5-Tage-Chart-Textalternative und text-ink-soft-Hinweise', () => {
    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    // Slider aria-valuetext
    const drivingSlider = screen.getByLabelText('Fahrzeit (Ladebooster)');
    expect(drivingSlider).toHaveAttribute('aria-valuetext', '0,0 Stunden pro Tag');
    const shoreSlider = screen.getByRole('slider', { name: 'Landstrom (h/Tag)' });
    expect(shoreSlider).toHaveAttribute('aria-valuetext', '0,0 Stunden pro Tag');

    // Live-Region ist beim ersten Mount leer (kein Mount-Rauschen)
    const liveStatus = screen.getByRole('status');
    expect(liveStatus).toHaveAttribute('aria-live', 'polite');
    expect(liveStatus).toHaveAttribute('aria-atomic', 'true');
    expect(liveStatus).toHaveTextContent('');

    // 5-Tage-Chart trägt role="img", aussagekräftiges aria-label und blendet Balken-Fragmente für Screenreader aus
    const chart = screen.getByTestId('eb-five-day-soc');
    expect(chart).toHaveAttribute('role', 'img');
    const summerLabel = chart.getAttribute('aria-label') ?? '';
    expect(summerLabel).toContain('Tag 1:');
    expect(summerLabel).toContain('Tag 5:');
    expect(summerLabel).toContain('Entladegrenze 10 %');
    const barColumns = chart.querySelectorAll('[data-day]');
    expect(barColumns).toHaveLength(5);
    barColumns.forEach((column) => {
      expect(column).toHaveAttribute('aria-hidden', 'true');
      expect(column).toHaveAttribute('data-dod-breach');
    });

    // Szenario-Wechsel auf Dezember (Mitteleuropa) aktualisiert Live-Status und Chart-aria-label inkl. Entladegrenze-Tag
    fireEvent.click(screen.getByTestId('eb-month-12'));
    expect(liveStatus).toHaveTextContent(/Szenario Dezember Mitteleuropa/);
    expect(liveStatus).toHaveTextContent(/Netto-Bilanz/);
    expect(liveStatus).toHaveTextContent(/Autarkie .* Tage/);
    expect(liveStatus).toHaveTextContent(/Entladegrenze \(10 % Ladezustand\) erreicht an Tag/);

    const winterLabel = chart.getAttribute('aria-label') ?? '';
    expect(winterLabel).toMatch(/Entladegrenze erstmals unterschritten an Tag \d/);

    // Fahrzeit-Slider aktualisiert aria-valuetext und Live-Status
    fireEvent.change(drivingSlider, { target: { value: '2' } });
    expect(drivingSlider).toHaveAttribute('aria-valuetext', '2,0 Stunden pro Tag');
    expect(liveStatus).toHaveTextContent(/Autarkie selbsttragend/);
  });

  it('nutzt text-ink-soft statt nicht definiertem text-muted-ink für Hinweistexte', () => {
    mockPlannerStore.mockReturnValue({
      nodes: [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100, chemistry: 'LiFePO4' },
        },
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { label: 'Lampe', watts: 10, hours: 0 },
        },
      ],
      edges: [],
      season: 'summer',
      viewMode: 'electric',
    });
    mockDashboardMetrics.mockReturnValue({
      autarkyStr: AUTARKY_NOT_CALCULATED,
      dailyConsumptionAh: 0,
      chargingTimeStr: 'Kein Ladegerät',
      solarNodesCount: 0,
      totalSolarVoltage: 0,
      totalSolarAmps: 0,
      hasDirectBatteryToConsumer: false,
      systemVoltage: 12.8,
    });

    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    const zeroConsumptionHint = screen.getByText(/Bei Verbrauchern die Nutzung in h\/Tag eintragen/);
    expect(zeroConsumptionHint).toHaveClass('text-ink-soft');
    expect(zeroConsumptionHint).not.toHaveClass('text-muted-ink');

    fireEvent.change(screen.getByLabelText('Fahrzeit (Ladebooster)'), { target: { value: '1' } });
    const noB2bHint = screen.getByText('Kein Ladebooster im Plan');
    expect(noB2bHint).toHaveClass('text-ink-soft');
    expect(noB2bHint).not.toHaveClass('text-muted-ink');

    fireEvent.click(screen.getByRole('switch', { name: 'Landstrom Aus' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Landstrom (h/Tag)' }), { target: { value: '2' } });
    const noAcHint = screen.getByText('Kein AC-Ladegerät im Plan');
    expect(noAcHint).toHaveClass('text-ink-soft');
    expect(noAcHint).not.toHaveClass('text-muted-ink');
  });

  it('zeigt beim Fixieren eines Monats eine Lösen-Pille, hebt sie per Klick oder erneutem Balken-Klick auf', () => {
    render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/ }));

    // Ohne manuelle Auswahl ist keine Fixiert-Pille sichtbar, Sommer-Default ist Juni.
    expect(screen.queryByTestId('eb-unpin-month')).not.toBeInTheDocument();
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent(/Juni/);
    expect(
      screen.getByText('Region und Monat werden mit Plan, Link und Export gespeichert.')
    ).toBeInTheDocument();

    // Klick auf März fixiert März und zeigt „März fixiert ×“.
    fireEvent.click(screen.getByTestId('eb-month-3'));
    expect(useOverrideStore.getState().energyBalanceMonth).toBe(3);
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent(/März/);
    const unpinBtn = screen.getByTestId('eb-unpin-month');
    expect(unpinBtn).toHaveTextContent('März fixiert ×');
    expect(unpinBtn).toHaveAccessibleName(/^März fixiert/);

    // Klick auf die fokussierte Lösen-Pille setzt energyBalanceMonth auf null (zurück zu Juni)
    // und übergibt den Fokus sauber an den aktiven Monatsbalken (nicht an document.body).
    unpinBtn.focus();
    expect(document.activeElement).toBe(unpinBtn);
    fireEvent.click(unpinBtn);
    expect(useOverrideStore.getState().energyBalanceMonth).toBeNull();
    expect(screen.queryByTestId('eb-unpin-month')).not.toBeInTheDocument();
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent(/Juni/);
    expect(document.activeElement).toBe(screen.getByTestId('eb-month-6'));

    // Erneutes Fixieren auf März und zweiter Klick auf denselben Balken hebt die Fixierung wieder auf.
    fireEvent.click(screen.getByTestId('eb-month-3'));
    expect(useOverrideStore.getState().energyBalanceMonth).toBe(3);
    expect(screen.getByTestId('eb-unpin-month')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('eb-month-3'));
    expect(useOverrideStore.getState().energyBalanceMonth).toBeNull();
    expect(screen.queryByTestId('eb-unpin-month')).not.toBeInTheDocument();
    expect(screen.getByTestId('eb-yield-caption')).toHaveTextContent(/Juni/);
  });

  it('fängt Escape in der Capture-Phase vor einem Dokument-Bubble-Handler ab und weicht einem offenen Modal aus', () => {
    const bubbleEscapeSpy = vi.fn();
    const bubbleListener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bubbleEscapeSpy(event.defaultPrevented);
    };
    document.addEventListener('keydown', bubbleListener);

    try {
      render(<FloatingMetricsCard />);
      const toggle = screen.getByRole('button', { name: /Energiebilanz/ });

      fireEvent.click(toggle);
      const region = screen.getByRole('region', { name: 'Energiebilanz' });
      region.focus();

      const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      fireEvent(region, escapeEvent);

      expect(screen.queryByRole('region', { name: 'Energiebilanz' })).not.toBeInTheDocument();
      expect(escapeEvent.defaultPrevented).toBe(true);
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(toggle);

      // Bei offenem Modal lässt das Popover Escape unverändert bis zum Bubble-Handler des Modals durch.
      fireEvent.click(toggle);
      expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        const modalEscapeEvent = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        fireEvent(modal, modalEscapeEvent);

        expect(screen.getByRole('region', { name: 'Energiebilanz' })).toBeInTheDocument();
        expect(modalEscapeEvent.defaultPrevented).toBe(false);
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
      } finally {
        modal.remove();
      }
    } finally {
      document.removeEventListener('keydown', bubbleListener);
    }
  });
});
