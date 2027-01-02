import { describe, expect, it } from 'vitest';

import { sizeBattery } from '../../lib/batterySizing';
import {
  MAX_STANDARD_CROSS_SECTION_MM2,
  MIN_STANDARD_CROSS_SECTION_MM2,
  allowedVoltageDropFor,
} from '../../lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '../../lib/electrical';
import {
  LOAD_CATEGORY_LABELS,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
  sizeInverter,
} from '../../lib/inverterSizing';
import manifest from '../../lib/seo/pins.manifest.json';
import {
  VDE_BATTERY_DOD,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
  VDE_INVERTER_EFFICIENCY,
} from '../../lib/vde-standards';

type CalculatorManifestEntry = {
  readonly id: string;
  readonly filename: string;
  readonly layout: 'calculator';
  readonly route: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badge?: string;
  readonly metrics: ReadonlyArray<readonly string[]>;
  readonly exampleTitle?: string;
  readonly exampleLines?: readonly string[];
  readonly bullets?: readonly string[];
  readonly alt: string;
  readonly caption: string;
  readonly pinDescription: string;
};

const RESISTIVE_ONLY_LOAD_TERMS = [
  'kaffeemaschine',
  'föhn',
  'wasserkocher',
  'toaster',
  'heizlüfter',
] as const;

const INDUCTIVE_LOAD_TERMS = ['kompressor', 'pumpe', 'motor', 'klima', 'kühlschrank', 'werkzeug'] as const;

function isCalculatorEntry(entry: unknown): entry is CalculatorManifestEntry {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as Record<string, unknown>;
  return candidate.layout === 'calculator' && Array.isArray(candidate.metrics);
}

function normalizeGermanNumber(raw: string): number {
  return Number(raw.replace(/\./g, '').replace(',', '.'));
}

function normalizeGermanDecimal(raw: string): number {
  return Number(raw.replace(',', '.'));
}

function findMetricValue(pin: CalculatorManifestEntry, key: string): string | undefined {
  const entry = pin.metrics.find(([metricKey]) => metricKey === key);
  return entry?.[1];
}

function parseFirstPercent(text: string): number | null {
  const match = /(\d+(?:[.,]\d+)?)\s*%/.exec(text);
  return match?.[1] ? normalizeGermanDecimal(match[1]) : null;
}

function findBatteryCalculatorViolations(pin: CalculatorManifestEntry): string[] {
  const violations: string[] = [];
  const expectedLfpPct = Math.round((VDE_BATTERY_DOD.LiFePO4 ?? 0) * 100);
  const expectedAgmPct = Math.round((VDE_BATTERY_DOD.AGM ?? 0) * 100);

  const lfpMetric = findMetricValue(pin, 'LiFePO4 DoD');
  if (!lfpMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "LiFePO4 DoD" fehlt`);
  } else {
    const claimed = parseFirstPercent(lfpMetric);
    if (claimed !== expectedLfpPct) {
      violations.push(
        `${pin.id}.metrics (LiFePO4 DoD): "${lfpMetric}" weicht von VDE_BATTERY_DOD.LiFePO4 (${expectedLfpPct} %) ab`
      );
    }
  }

  const agmMetric = findMetricValue(pin, 'AGM / Gel DoD');
  if (!agmMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "AGM / Gel DoD" fehlt`);
  } else {
    const claimed = parseFirstPercent(agmMetric);
    if (claimed !== expectedAgmPct) {
      violations.push(
        `${pin.id}.metrics (AGM / Gel DoD): "${agmMetric}" weicht von VDE_BATTERY_DOD.AGM (${expectedAgmPct} %) ab`
      );
    }
  }

  const altLfpMatch = /LiFePO4\s*\(\s*(\d+)\s*%\s*DoD\s*\)/i.exec(pin.alt);
  if (!altLfpMatch?.[1]) {
    violations.push(`${pin.id}.alt: Erwartete LiFePO4-DoD-Angabe in alt fehlt`);
  } else if (Number(altLfpMatch[1]) !== expectedLfpPct) {
    violations.push(
      `${pin.id}.alt: LiFePO4 DoD ${altLfpMatch[1]} % weicht von VDE_BATTERY_DOD.LiFePO4 (${expectedLfpPct} %) ab`
    );
  }

  const altAgmMatch = /AGM\/Gel\s*\(\s*(\d+)\s*%\s*DoD\s*\)/i.exec(pin.alt);
  if (!altAgmMatch?.[1]) {
    violations.push(`${pin.id}.alt: Erwartete AGM/Gel-DoD-Angabe in alt fehlt`);
  } else if (Number(altAgmMatch[1]) !== expectedAgmPct) {
    violations.push(
      `${pin.id}.alt: AGM/Gel DoD ${altAgmMatch[1]} % weicht von VDE_BATTERY_DOD.AGM (${expectedAgmPct} %) ab`
    );
  }

  const titleMatch = /(\d+(?:\.\d+)?)\s*WH\/TAG\s*·\s*(\d+)\s*TAGE/i.exec(pin.exampleTitle ?? '');
  const exampleText = (pin.exampleLines ?? []).join(' | ');
  const voltageMatch = /bei\s*(\d+)\s*V\b/i.exec(exampleText);
  if (titleMatch?.[1] && titleMatch[2] && voltageMatch?.[1]) {
    const dailyEnergyWh = normalizeGermanNumber(titleMatch[1]);
    const autonomyDays = Number(titleMatch[2]);
    const systemVoltageV = Number(voltageMatch[1]);

    const expectedLfp = sizeBattery({
      dailyEnergyWh,
      autonomyDays,
      systemVoltageV,
      chemistry: 'LiFePO4',
    });
    const expectedAgm = sizeBattery({
      dailyEnergyWh,
      autonomyDays,
      systemVoltageV,
      chemistry: 'AGM',
    });

    const lfpExampleMatch = /(\d+)\s*Ah\s*LiFePO4\s*\(\s*(\d+)\s*%\s*\)/i.exec(exampleText);
    if (!lfpExampleMatch?.[1] || !lfpExampleMatch[2]) {
      violations.push(`${pin.id}.exampleLines: LiFePO4-Beispielwert fehlt`);
    } else {
      const claimedAh = Number(lfpExampleMatch[1]);
      const claimedPct = Number(lfpExampleMatch[2]);
      if (claimedAh !== expectedLfp.recommendedNominalAh) {
        violations.push(
          `${pin.id}.exampleLines: LiFePO4 Nennkapazität ${claimedAh} Ah weicht von sizeBattery (${expectedLfp.recommendedNominalAh} Ah) ab`
        );
      }
      if (claimedPct !== expectedLfpPct) {
        violations.push(
          `${pin.id}.exampleLines: LiFePO4 DoD ${claimedPct} % weicht von VDE_BATTERY_DOD.LiFePO4 (${expectedLfpPct} %) ab`
        );
      }
    }

    const agmExampleMatch = /(\d+)\s*Ah\s*AGM\s*\(\s*(\d+)\s*%\s*\)/i.exec(exampleText);
    if (!agmExampleMatch?.[1] || !agmExampleMatch[2]) {
      violations.push(`${pin.id}.exampleLines: AGM-Beispielwert fehlt`);
    } else {
      const claimedAh = Number(agmExampleMatch[1]);
      const claimedPct = Number(agmExampleMatch[2]);
      if (claimedAh !== expectedAgm.recommendedNominalAh) {
        violations.push(
          `${pin.id}.exampleLines: AGM Nennkapazität ${claimedAh} Ah weicht von sizeBattery (${expectedAgm.recommendedNominalAh} Ah) ab`
        );
      }
      if (claimedPct !== expectedAgmPct) {
        violations.push(
          `${pin.id}.exampleLines: AGM DoD ${claimedPct} % weicht von VDE_BATTERY_DOD.AGM (${expectedAgmPct} %) ab`
        );
      }
    }
  } else {
    violations.push(`${pin.id}: Rechenbeispiel konnte nicht aus exampleTitle/exampleLines gelesen werden`);
  }

  return violations;
}

function findInverterCalculatorViolations(pin: CalculatorManifestEntry): string[] {
  const violations: string[] = [];
  const expectedEtaPct = Math.round(VDE_INVERTER_EFFICIENCY * 100);

  const etaMetric = findMetricValue(pin, 'Wirkungsgrad');
  if (!etaMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "Wirkungsgrad" fehlt`);
  } else {
    const claimedEta = parseFirstPercent(etaMetric);
    if (claimedEta !== expectedEtaPct) {
      violations.push(
        `${pin.id}.metrics (Wirkungsgrad): "${etaMetric}" weicht von VDE_INVERTER_EFFICIENCY (${expectedEtaPct} %) ab`
      );
    }
  }

  const surgeMetric = findMetricValue(pin, 'Anlaufstrom');
  if (!surgeMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "Anlaufstrom" fehlt`);
  } else {
    const lowerSurge = surgeMetric.toLowerCase();
    for (const resistiveTerm of RESISTIVE_ONLY_LOAD_TERMS) {
      if (lowerSurge.includes(resistiveTerm)) {
        violations.push(
          `${pin.id}.metrics (Anlaufstrom): Ohmscher Verbraucher "${resistiveTerm}" (${LOAD_CATEGORY_SURGE_MULTIPLIERS.resistive}×) darf nicht als Anlaufstrom-Beispiel genannt werden`
        );
      }
    }

    const hasInductiveTerm = INDUCTIVE_LOAD_TERMS.some((term) => lowerSurge.includes(term));
    if (!hasInductiveTerm) {
      violations.push(
        `${pin.id}.metrics (Anlaufstrom): "${surgeMetric}" enthält kein induktives Lastbeispiel aus LOAD_CATEGORY_LABELS (${LOAD_CATEGORY_LABELS.compressor} / ${LOAD_CATEGORY_LABELS.pump})`
      );
    }
  }

  const titleMatch = /(\d+(?:\.\d+)?)\s*W\s*AC\s*BEI\s*(\d+)\s*V\s*\(([^)]+)\)/i.exec(pin.exampleTitle ?? '');
  if (!titleMatch?.[1] || !titleMatch[2] || !titleMatch[3]) {
    violations.push(`${pin.id}.exampleTitle: Erwartetes Rechenbeispiel-Format fehlt`);
    return violations;
  }

  const exampleWatts = normalizeGermanNumber(titleMatch[1]);
  const systemVoltageV = Number(titleMatch[2]);
  const detailText = titleMatch[3];

  const claimedTitleEta = parseFirstPercent(detailText);
  if (claimedTitleEta !== expectedEtaPct) {
    violations.push(
      `${pin.id}.exampleTitle: Wirkungsgrad ${claimedTitleEta ?? '?'} % weicht von VDE_INVERTER_EFFICIENCY (${expectedEtaPct} %) ab`
    );
  }

  const expectedFloorV = Number((systemVoltageV * VDE_DISCHARGE_VOLTAGE_FACTOR).toFixed(2));
  const floorMatch = /(\d+(?:[.,]\d+)?)\s*V\b/i.exec(detailText);
  if (!floorMatch?.[1]) {
    violations.push(
      `${pin.id}.exampleTitle: Entladeschlussspannung (${expectedFloorV.toLocaleString('de-DE')} V) fehlt im Rechenbeispiel`
    );
  } else {
    const claimedFloorV = normalizeGermanDecimal(floorMatch[1]);
    if (Math.abs(claimedFloorV - expectedFloorV) > 0.01) {
      violations.push(
        `${pin.id}.exampleTitle: Entladeschlussspannung ${claimedFloorV} V weicht von ${expectedFloorV} V (VDE_DISCHARGE_VOLTAGE_FACTOR) ab`
      );
    }
  }

  const expectedInverter = sizeInverter({
    loads: [{ watts: exampleWatts, loadCategory: 'resistive' }],
    systemVoltageV,
  });

  const exampleText = (pin.exampleLines ?? []).join(' | ');
  const currentMatch = /(\d+(?:[.,]\d+)?)\s*A\b/.exec(exampleText);
  if (!currentMatch?.[1]) {
    violations.push(`${pin.id}.exampleLines: DC-Eingangsstrom in Ampere fehlt`);
  } else {
    const claimedAmps = normalizeGermanDecimal(currentMatch[1]);
    if (Math.abs(claimedAmps - expectedInverter.dcInputAmps) > 0.6) {
      violations.push(
        `${pin.id}.exampleLines: DC-Eingangsstrom ${claimedAmps} A weicht von sizeInverter (${expectedInverter.dcInputAmps.toFixed(1)} A) ab`
      );
    }
  }

  return violations;
}

function findCableCalculatorViolations(pin: CalculatorManifestEntry): string[] {
  const violations: string[] = [];

  const rangeMetric = findMetricValue(pin, 'Normreihe');
  if (!rangeMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "Normreihe" fehlt`);
  } else {
    const rangeMatch = /(\d+(?:[.,]\d+)?)\s*bis\s*(\d+(?:[.,]\d+)?)\s*mm²/i.exec(rangeMetric);
    if (!rangeMatch?.[1] || !rangeMatch[2]) {
      violations.push(`${pin.id}.metrics (Normreihe): Bereich "${rangeMetric}" nicht lesbar`);
    } else {
      const claimedMin = normalizeGermanDecimal(rangeMatch[1]);
      const claimedMax = normalizeGermanDecimal(rangeMatch[2]);
      if (claimedMin !== MIN_STANDARD_CROSS_SECTION_MM2 || claimedMin !== VDE_SIZES[0]) {
        violations.push(
          `${pin.id}.metrics (Normreihe): Minimum ${claimedMin} mm² weicht von MIN_STANDARD_CROSS_SECTION_MM2 (${MIN_STANDARD_CROSS_SECTION_MM2} mm²) ab`
        );
      }
      if (claimedMax !== MAX_STANDARD_CROSS_SECTION_MM2 || claimedMax !== VDE_SIZES[VDE_SIZES.length - 1]) {
        violations.push(
          `${pin.id}.metrics (Normreihe): Maximum ${claimedMax} mm² weicht von MAX_STANDARD_CROSS_SECTION_MM2 (${MAX_STANDARD_CROSS_SECTION_MM2} mm²) ab`
        );
      }
    }
  }

  const dropMetric = findMetricValue(pin, 'Spannungsfall');
  if (dropMetric) {
    const claimedPct = parseFirstPercent(dropMetric);
    if (claimedPct !== VOLTAGE_DROP_PCT_PLAN_LIMIT) {
      violations.push(
        `${pin.id}.metrics (Spannungsfall): ${claimedPct ?? '?'} % weicht von VOLTAGE_DROP_PCT_PLAN_LIMIT (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %) ab`
      );
    }
  }

  return violations;
}

function findVoltageDropCalculatorViolations(pin: CalculatorManifestEntry): string[] {
  const violations: string[] = [];
  const limitMetric = findMetricValue(pin, 'Planungsgrenze');
  if (!limitMetric) {
    violations.push(`${pin.id}.metrics: Eintrag "Planungsgrenze" fehlt`);
    return violations;
  }

  const claimedPct = parseFirstPercent(limitMetric);
  if (claimedPct !== VOLTAGE_DROP_PCT_PLAN_LIMIT) {
    violations.push(
      `${pin.id}.metrics (Planungsgrenze): ${claimedPct ?? '?'} % weicht von VOLTAGE_DROP_PCT_PLAN_LIMIT (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %) ab`
    );
  }

  const voltMatch = /(\d+(?:[.,]\d+)?)\s*V\b/.exec(limitMetric);
  if (voltMatch?.[1]) {
    const claimedV = normalizeGermanDecimal(voltMatch[1]);
    const expectedV = Number(allowedVoltageDropFor(12).toFixed(2));
    if (Math.abs(claimedV - expectedV) > 0.001) {
      violations.push(
        `${pin.id}.metrics (Planungsgrenze): ${claimedV} V weicht von allowedVoltageDropFor(12) (${expectedV} V) ab`
      );
    }
  }

  return violations;
}

function findCalculatorParityViolations(pin: CalculatorManifestEntry): string[] {
  switch (pin.id) {
    case 'rechner-batteriekapazitaet':
      return findBatteryCalculatorViolations(pin);
    case 'rechner-wechselrichter':
      return findInverterCalculatorViolations(pin);
    case 'rechner-elektrik-planung':
      return findCableCalculatorViolations(pin);
    case 'rechner-spannungsabfall':
      return findVoltageDropCalculatorViolations(pin);
    default:
      return [];
  }
}

const CALCULATOR_PINS: readonly CalculatorManifestEntry[] = (manifest.pins as readonly unknown[]).filter(
  isCalculatorEntry
);

describe('calculatorPinParity — Rechner-Pins vs. VDE- & Dimensionierungsmodule', () => {
  it('deckt alle 8 Calculator-Einträge im Pin-Manifest vollständig ab', () => {
    expect(CALCULATOR_PINS).toHaveLength(8);
    const ids = CALCULATOR_PINS.map((pin) => pin.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'rechner-spannungsabfall',
        'rechner-batteriekapazitaet',
        'rechner-solaranlage',
        'rechner-wechselrichter',
        'rechner-elektrik-planung',
        'rechner-dach-planer',
        'rechner-heizlast',
        'rechner-ladebooster',
      ])
    );
  });

  it('enthält keine Abweichung zu VDE_BATTERY_DOD, sizeBattery, VDE_INVERTER_EFFICIENCY, sizeInverter und VDE_SIZES', () => {
    const allViolations = CALCULATOR_PINS.flatMap((pin) => findCalculatorParityViolations(pin));
    expect(allViolations, allViolations.join('\n')).toEqual([]);
  });

  it('meldet veraltete LiFePO4-DoD- (80 %) und Kapazitätsangaben (160 Ah) in rechner-batteriekapazitaet', () => {
    const batteryPin = CALCULATOR_PINS.find((pin) => pin.id === 'rechner-batteriekapazitaet');
    expect(batteryPin).toBeDefined();
    if (!batteryPin) return;

    const drifted: CalculatorManifestEntry = {
      ...batteryPin,
      metrics: batteryPin.metrics.map((entry) =>
        entry[0] === 'LiFePO4 DoD' ? ['LiFePO4 DoD', 'ca. 80 % nutzbar'] : entry
      ),
      exampleLines: [
        'Energiebedarf: 1.500 Wh -> ca. 125 Ah nutzbar bei 12 V',
        'Nennkapazität: ca. 160 Ah LiFePO4 (80 %) oder 250 Ah AGM (50 %)',
      ],
      alt: batteryPin.alt.replace('90 % DoD', '80 % DoD'),
    };

    const violations = findCalculatorParityViolations(drifted);
    expect(violations.some((msg) => msg.includes('LiFePO4 DoD') && msg.includes('90 %'))).toBe(true);
    expect(violations.some((msg) => msg.includes('160 Ah') && msg.includes('140 Ah'))).toBe(true);
    expect(violations.some((msg) => msg.includes('.alt') && msg.includes('80 %'))).toBe(true);
  });

  it('meldet ohmsche Verbraucher unter Anlaufstrom sowie falschen Wirkungsgrad und DC-Strom in rechner-wechselrichter', () => {
    const inverterPin = CALCULATOR_PINS.find((pin) => pin.id === 'rechner-wechselrichter');
    expect(inverterPin).toBeDefined();
    if (!inverterPin) return;

    const drifted: CalculatorManifestEntry = {
      ...inverterPin,
      metrics: inverterPin.metrics.map((entry) => {
        if (entry[0] === 'Wirkungsgrad') return ['Wirkungsgrad', 'typ. 88 % einrechnen'];
        if (entry[0] === 'Anlaufstrom') return ['Anlaufstrom', 'Kaffeemaschine · Föhn'];
        return entry;
      }),
      exampleTitle: 'RECHENBEISPIEL: 1000 W AC BEI 12 V (88 % ETA)',
      exampleLines: [
        'DC-Eingangsstrom: rund 95 A auf der Batteriezuleitung',
        'Konsequenz: kurze Leitung, hoher Querschnitt, hohe Class-T-Sicherung',
      ],
    };

    const violations = findCalculatorParityViolations(drifted);
    expect(violations.some((msg) => msg.includes('Anlaufstrom') && msg.includes('kaffeemaschine'))).toBe(
      true
    );
    expect(violations.some((msg) => msg.includes('Anlaufstrom') && msg.includes('föhn'))).toBe(true);
    expect(violations.some((msg) => msg.includes('Wirkungsgrad') && msg.includes('85 %'))).toBe(true);
    expect(violations.some((msg) => msg.includes('Entladeschlussspannung'))).toBe(true);
    expect(violations.some((msg) => msg.includes('95 A') && msg.includes('104.6 A'))).toBe(true);
  });

  it('meldet abgeschnittene Normreihe (1,5 bis 120 mm²) in rechner-elektrik-planung', () => {
    const cablePin = CALCULATOR_PINS.find((pin) => pin.id === 'rechner-elektrik-planung');
    expect(cablePin).toBeDefined();
    if (!cablePin) return;

    const drifted: CalculatorManifestEntry = {
      ...cablePin,
      metrics: cablePin.metrics.map((entry) =>
        entry[0] === 'Normreihe' ? ['Normreihe', '1,5 bis 120 mm²'] : entry
      ),
    };

    const violations = findCalculatorParityViolations(drifted);
    expect(violations.some((msg) => msg.includes('Normreihe') && msg.includes('185 mm²'))).toBe(true);
  });
});
