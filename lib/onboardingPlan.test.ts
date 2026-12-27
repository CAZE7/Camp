import { describe, expect, it, beforeEach } from 'vitest';
import { performAutoWiring } from './autoWire';
import { PLANNER_STORAGE_KEY } from './storageKeys';
import { verifyPlan } from './verify';
import { vehicleTemplates } from './vehicleTemplates';
import {
  buildVehicleOnboardingPlan,
  DEFAULT_CABLE_RUNS,
  estimateVehicleCableRuns,
  findVehicleTemplate,
  getVoltageOption,
  readSavedVehicleTemplateId,
  STROMQUELLEN,
  VERBRAUCHER,
  writeSavedVehicleTemplateId,
  type SystemVoltage,
} from './onboardingPlan';

describe('lib/onboardingPlan — Fahrzeugprofil & Leitungslängen', () => {
  it('liefert ohne Fahrzeugprofil die konservativen Standardlängen', () => {
    expect(estimateVehicleCableRuns(null)).toEqual(DEFAULT_CABLE_RUNS);
    expect(estimateVehicleCableRuns(undefined)).toEqual(DEFAULT_CABLE_RUNS);
    expect(findVehicleTemplate(null)).toBeNull();
    expect(findVehicleTemplate('unbekanntes-fahrzeug')).toBeNull();
  });

  it('berechnet für alle zehn Fahrzeugprofile monotone, positive Leitungslängen', () => {
    for (const template of vehicleTemplates) {
      expect(findVehicleTemplate(template.id)?.id).toBe(template.id);
      const runs = estimateVehicleCableRuns(template);
      expect(runs.starterToHouseM).toBeGreaterThanOrEqual(2.5);
      expect(runs.roofToMpptM).toBeGreaterThanOrEqual(2.5);
      expect(runs.consumerBranchM).toBeGreaterThanOrEqual(1.5);
      expect(runs.chargerToBusbarM).toBeGreaterThanOrEqual(1);
      expect(runs.inverterToBusbarM).toBe(1);
      expect(runs.backboneM).toBe(0.5);
    }

    const compact = estimateVehicleCableRuns(findVehicleTemplate('sprinter-l1'));
    const extraLong = estimateVehicleCableRuns(findVehicleTemplate('sprinter-l4'));
    expect(extraLong.starterToHouseM).toBeGreaterThan(compact.starterToHouseM);
    expect(extraLong.roofToMpptM).toBeGreaterThan(compact.roofToMpptM);
    expect(extraLong.consumerBranchM).toBeGreaterThan(compact.consumerBranchM);
  });

  it('gibt für jede Systemspannung die passende Nennspannung und Wechselrichter-Empfehlung zurück', () => {
    expect(getVoltageOption(12).nominalBatteryVoltage).toBe(12.8);
    expect(getVoltageOption(24).nominalBatteryVoltage).toBe(25.6);
    expect(getVoltageOption(48).nominalBatteryVoltage).toBe(51.2);
    expect(getVoltageOption(12).defaultInverterW).toBe(600);
    expect(getVoltageOption(24).defaultInverterW).toBe(1200);
    expect(getVoltageOption(48).defaultInverterW).toBe(2400);
  });
});

describe('lib/onboardingPlan — Mehrspannungs-Pläne & VDE-Verifikation', () => {
  const voltages: readonly SystemVoltage[] = [12, 24, 48];

  for (const voltage of voltages) {
    it(`erzeugt einen ${voltage}-V-Plan inkl. Fahrzeugprofil und Wechselrichter ohne kritische VDE-Verstöße`, () => {
      const built = buildVehicleOnboardingPlan({
        systemVoltage: voltage,
        vehicleTemplateId: 'sprinter-l3',
        sources: { solar: true, booster: true },
        consumers: { kuehlschrank: true, licht: true, heizung: true },
        inverter: true,
      });

      expect(built.summary.systemVoltage).toBe(voltage);
      expect(built.summary.vehicleTemplate?.id).toBe('sprinter-l3');
      expect(built.summary.inverterWatts).toBe(getVoltageOption(voltage).defaultInverterW);
      expect(built.summary.batteryEnergyWh).toBeGreaterThan(0);

      const battery = built.nodes.find((node) => node.id === 'battery-1');
      expect(battery?.data.nominalVoltage).toBe(getVoltageOption(voltage).nominalBatteryVoltage);

      const wired = performAutoWiring(built.nodes, [], { vehicleTemplateId: 'sprinter-l3' });
      expect(wired).not.toBeNull();

      // Prüfe, dass Auto-Wire die Fahrzeug-Leitungslängen übernommen hat.
      const consumerEdge = wired!.edges.find((edge) => edge.target === 'cons-kuehlschrank');
      expect(consumerEdge?.data?.length).toBe(built.cableRuns.consumerBranchM);

      const solarEdge = wired!.edges.find((edge) => edge.source === 'solar-1' && edge.target === 'mppt-1');
      expect(solarEdge?.data?.length).toBe(built.cableRuns.roofToMpptM);

      const starterEdge = wired!.edges.find(
        (edge) => edge.source === 'starter-1' && edge.target === 'dcdc-1'
      );
      expect(starterEdge?.data?.length).toBe(built.cableRuns.starterToHouseM);

      // Jede erzeugte Planung muss die VDE-Verifikation ohne kritische Verstöße bestehen.
      const report = verifyPlan({
        nodes: wired!.nodes,
        edges: wired!.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const criticalViolations = report.events.filter(
        (event) => event.kind === 'VIOLATION' && event.severity === 'CRITICAL_SAFETY'
      );
      expect(criticalViolations, `${voltage}V Plan kritische Sicherheitsverstöße`).toEqual([]);
    });
  }

  it('unterstützt benutzerdefinierte Wechselrichter-Leistung und Landstrom bei 24 V und 48 V', () => {
    const allSources = Object.fromEntries(STROMQUELLEN.map((item) => [item.id, true]));
    const allConsumers = Object.fromEntries(VERBRAUCHER.map((item) => [item.id, true]));

    const plan24 = buildVehicleOnboardingPlan({
      systemVoltage: 24,
      vehicleTemplateId: 'ducato-l3h2',
      sources: allSources,
      consumers: allConsumers,
      inverter: 1200,
    });
    expect(plan24.summary.inverterWatts).toBe(1200);
    expect(plan24.summary.batteryCapacityAh).toBe(200);

    const plan48 = buildVehicleOnboardingPlan({
      systemVoltage: 48,
      vehicleTemplateId: null,
      sources: { landstrom: true },
      consumers: { kuehlschrank: true },
      inverter: 0,
    });
    expect(plan48.summary.inverterWatts).toBe(0);
    expect(plan48.summary.batteryCapacityAh).toBe(100);
    expect(plan48.cableRuns).toEqual(DEFAULT_CABLE_RUNS);
    expect(plan48.nodes.some((n) => n.type === 'inverter')).toBe(false);
  });

  it('dimensioniert 12-V-Pläne mit Landstrom, ohne Wechselrichter und bei hohem Verbrauch korrekt', () => {
    const minimal12 = buildVehicleOnboardingPlan({
      sources: { landstrom: true, booster: true },
      consumers: { licht: true },
    });
    expect(minimal12.summary.systemVoltage).toBe(12);
    expect(minimal12.summary.batteryCapacityAh).toBe(100);
    expect(minimal12.summary.inverterWatts).toBe(0);
    expect(minimal12.nodes.some((n) => n.id === 'ac-charger-1')).toBe(true);
    expect(minimal12.nodes.some((n) => n.id === 'dcdc-1')).toBe(true);

    const allConsumers = Object.fromEntries(VERBRAUCHER.map((item) => [item.id, true]));
    const heavy12 = buildVehicleOnboardingPlan({
      systemVoltage: 12,
      sources: { solar: true },
      consumers: allConsumers,
      inverter: 1200,
    });
    expect(heavy12.summary.batteryCapacityAh).toBe(200);
    expect(heavy12.summary.inverterWatts).toBe(1200);
  });
});

describe('lib/onboardingPlan — readSavedVehicleTemplateId', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('liest eine gültige vehicleTemplateId aus localStorage und verwirft ungültige Einträge', () => {
    expect(readSavedVehicleTemplateId()).toBeNull();

    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({ state: { vehicleTemplateId: 'sprinter-l3' }, version: 2 })
    );
    expect(readSavedVehicleTemplateId()).toBe('sprinter-l3');

    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({ state: { vehicleTemplateId: 'unbekannt' }, version: 2 })
    );
    expect(readSavedVehicleTemplateId()).toBeNull();

    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{defektes-json');
    expect(readSavedVehicleTemplateId()).toBeNull();
  });

  it('schreibt eine gültige vehicleTemplateId und bewahrt bestehende Schaltplan-Daten', () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({
        state: {
          nodes: [{ id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
          edges: [{ id: 'e1', source: 'battery-1', target: 'shunt-1' }],
          season: 'winter',
          vehicleTemplateId: 'ducato-l1h1',
        },
        version: 2,
      })
    );

    writeSavedVehicleTemplateId('sprinter-l2');

    const stored = JSON.parse(window.localStorage.getItem(PLANNER_STORAGE_KEY) ?? '{}') as {
      state?: { nodes?: unknown[]; edges?: unknown[]; season?: string; vehicleTemplateId?: string };
      version?: number;
    };
    expect(stored.version).toBe(2);
    expect(stored.state?.vehicleTemplateId).toBe('sprinter-l2');
    expect(stored.state?.season).toBe('winter');
    expect(stored.state?.nodes).toHaveLength(1);
    expect(stored.state?.edges).toHaveLength(1);
  });

  it('legt PLANNER_STORAGE_KEY bei leerem Speicher an und ignoriert unbekannte IDs', () => {
    writeSavedVehicleTemplateId('unbekanntes-fahrzeug');
    expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toBeNull();

    writeSavedVehicleTemplateId('transit-l2h2');
    expect(readSavedVehicleTemplateId()).toBe('transit-l2h2');
  });
});
