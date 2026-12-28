/**
 * lib/solarIrradiance.ts — Statische europäische Monats-Ertragskurven (Jan–Dez)
 * für flach montierte Camper-Solaranlagen (0° Dachneigung).
 *
 * Reines Domänenmodul (ADR-0008 / ARCHITECTURE-RULES Regel A & B):
 * - Keine React-, React-Flow- oder Netzwerk-Abhängigkeiten.
 * - Einheitliche Quelle für `/planer/` (`lib/energyBalance.ts`, `useDashboardMetrics.ts`)
 *   und `/rechner/solaranlage/` (`lib/solarSizing.ts`).
 * - Referenzanker Mitteleuropa (48°N, Flachdach):
 *   - Sommer-Spitze (Juni): 4,20 kWh/kWp/Tag
 *   - November: 0,95 kWh/kWp/Tag
 *   - Winter-Tief (Dezember): 0,63 kWh/kWp/Tag (15 % des Sommerwerts)
 */

export type SolarRegionId =
  'scandinavia' | 'northern_germany' | 'central_europe' | 'alpine' | 'southern_europe';

export type SolarMonth = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export type TwelveMonthNumbers = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface SolarRegionProfile {
  readonly id: SolarRegionId;
  /** Vollständiger deutscher Regionsname (z. B. „Mitteleuropa“). */
  readonly label: string;
  /** Kurze Beschriftung für kompakte Pills/Badges. */
  readonly shortLabel: string;
  /** Repräsentativer Breitengrad in Grad Nord. */
  readonly latitudeDeg: number;
  /** Formatierte Breitengrad-Angabe (z. B. „48°N“). */
  readonly latitudeLabel: string;
  /**
   * Spezifischer Tagesertrag in kWh/kWp/Tag für horizontale Flachdach-Montage
   * von Januar (Index 0) bis Dezember (Index 11).
   */
  readonly monthlyYieldKwhPerKwpDay: TwelveMonthNumbers;
}

export const SOLAR_MONTHS: readonly SolarMonth[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const MONTH_LABELS_DE: Readonly<Record<SolarMonth, string>> = {
  1: 'Januar',
  2: 'Februar',
  3: 'März',
  4: 'April',
  5: 'Mai',
  6: 'Juni',
  7: 'Juli',
  8: 'August',
  9: 'September',
  10: 'Oktober',
  11: 'November',
  12: 'Dezember',
};

export const MONTH_SHORT_LABELS_DE: Readonly<Record<SolarMonth, string>> = {
  1: 'Jan',
  2: 'Feb',
  3: 'Mär',
  4: 'Apr',
  5: 'Mai',
  6: 'Jun',
  7: 'Jul',
  8: 'Aug',
  9: 'Sep',
  10: 'Okt',
  11: 'Nov',
  12: 'Dez',
};

export const MONTH_INITIALS_DE: Readonly<Record<SolarMonth, string>> = {
  1: 'J',
  2: 'F',
  3: 'M',
  4: 'A',
  5: 'M',
  6: 'J',
  7: 'J',
  8: 'A',
  9: 'S',
  10: 'O',
  11: 'N',
  12: 'D',
};

/**
 * Fünf europäische Reiseregionen mit statischen 12-Monats-Flachdachwerten
 * (kWh/kWp/Tag, horizontal montiert, inkl. typischer Systemverluste).
 *
 * Alle Kurven steigen streng monoton von Januar bis Juni und fallen streng
 * monoton von Juni bis Dezember.
 */
export const SOLAR_REGIONS: readonly SolarRegionProfile[] = [
  {
    id: 'scandinavia',
    label: 'Skandinavien',
    shortLabel: 'Skandinavien',
    latitudeDeg: 60,
    latitudeLabel: '60°N',
    monthlyYieldKwhPerKwpDay: [0.25, 0.65, 1.55, 2.75, 3.65, 4.05, 3.85, 3.05, 1.95, 0.95, 0.38, 0.2],
  },
  {
    id: 'northern_germany',
    label: 'Norddeutschland',
    shortLabel: 'Norddeutschland',
    latitudeDeg: 53,
    latitudeLabel: '53°N',
    monthlyYieldKwhPerKwpDay: [0.52, 1.05, 1.9, 2.95, 3.7, 4.0, 3.85, 3.3, 2.35, 1.35, 0.7, 0.44],
  },
  {
    id: 'central_europe',
    label: 'Mitteleuropa',
    shortLabel: 'Mitteleuropa',
    latitudeDeg: 48,
    latitudeLabel: '48°N',
    monthlyYieldKwhPerKwpDay: [0.78, 1.32, 2.1, 3.15, 3.85, 4.2, 4.1, 3.55, 2.6, 1.6, 0.95, 0.63],
  },
  {
    id: 'alpine',
    label: 'Alpenraum',
    shortLabel: 'Alpenraum',
    latitudeDeg: 47,
    latitudeLabel: '47°N',
    monthlyYieldKwhPerKwpDay: [0.95, 1.55, 2.45, 3.35, 4.05, 4.4, 4.3, 3.75, 2.85, 1.85, 1.12, 0.8],
  },
  {
    id: 'southern_europe',
    label: 'Südeuropa',
    shortLabel: 'Südeuropa',
    latitudeDeg: 40,
    latitudeLabel: '40°N',
    monthlyYieldKwhPerKwpDay: [1.95, 2.55, 3.55, 4.45, 5.15, 5.55, 5.45, 4.9, 3.95, 2.9, 2.15, 1.8],
  },
] as const;

export const SOLAR_REGION_IDS: readonly SolarRegionId[] = SOLAR_REGIONS.map((r) => r.id);

export const DEFAULT_SOLAR_REGION_ID: SolarRegionId = 'central_europe';
export const DEFAULT_SUMMER_MONTH: SolarMonth = 6;
export const DEFAULT_WINTER_MONTH: SolarMonth = 12;

/**
 * Sommer-Referenzertrag (Mitteleuropa, Juni, Flachdach) in kWh/kWp/Tag.
 * Normierungsbasis für den relativen Solarfaktor (Mitteleuropa Juni = 1,0;
 * Mitteleuropa Dezember = 0,63 / 4,20 = 0,15).
 */
export const REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY = 4.2;

export function isSolarRegionId(value: unknown): value is SolarRegionId {
  return typeof value === 'string' && SOLAR_REGION_IDS.includes(value as SolarRegionId);
}

export function isSolarMonth(value: unknown): value is SolarMonth {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12;
}

export function getSolarRegion(regionId: SolarRegionId): SolarRegionProfile {
  const found = SOLAR_REGIONS.find((region) => region.id === regionId);
  return found ?? SOLAR_REGIONS[2]!;
}

/**
 * Liefert den statischen Flachdach-Tagesertrag (kWh/kWp/Tag) für Region und Monat.
 */
export function getMonthlyFlatRoofYield(regionId: SolarRegionId, month: SolarMonth): number {
  const region = getSolarRegion(regionId);
  return region.monthlyYieldKwhPerKwpDay[month - 1]!;
}

/**
 * Relativer Solar-Ertragsfaktor bezogen auf den Mitteleuropa-Sommerreferenzwert (4,20 kWh/kWp/Tag).
 * Auf [0, 1] begrenzt, damit Ladeströme in südlichen Sommermonaten nicht über die Nenn-STC-Leistung skalieren.
 */
export function getMonthlySolarFactor(regionId: SolarRegionId, month: SolarMonth): number {
  const yieldVal = getMonthlyFlatRoofYield(regionId, month);
  if (!(REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY > 0) || !(yieldVal >= 0)) return 1;
  return Math.min(1, yieldVal / REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY);
}

export function defaultMonthForSeason(season: 'summer' | 'winter'): SolarMonth {
  return season === 'winter' ? DEFAULT_WINTER_MONTH : DEFAULT_SUMMER_MONTH;
}

/**
 * Heizrelevante Kernwintermonate (Nov–Feb) für den 2×-Heizfaktor in der Energiebilanz.
 */
export function isWinterMonth(month: SolarMonth): boolean {
  return month === 11 || month === 12 || month === 1 || month === 2;
}

/**
 * Formatiert eine kompakte deutschsprachige Zusammenfassung selbsttragender Monate
 * (z. B. „Apr–Sep autark“, „Ganzjährig autark“ oder „Kein Monat autark“).
 */
export function formatAutarkMonthRange(
  months: readonly { readonly month: SolarMonth; readonly isSelfSustaining: boolean }[]
): string {
  const autark = months
    .filter((entry) => entry.isSelfSustaining)
    .map((entry) => entry.month)
    .sort((a, b) => a - b);

  if (autark.length === 0) return 'Kein Monat autark';
  if (autark.length === 12) return 'Ganzjährig autark';

  const runs: Array<{ start: SolarMonth; end: SolarMonth }> = [];
  for (const m of autark) {
    const last = runs[runs.length - 1];
    if (last && m === last.end + 1) {
      last.end = m;
    } else {
      runs.push({ start: m, end: m });
    }
  }

  const label = runs
    .map((run) =>
      run.start === run.end
        ? MONTH_SHORT_LABELS_DE[run.start]
        : `${MONTH_SHORT_LABELS_DE[run.start]}–${MONTH_SHORT_LABELS_DE[run.end]}`
    )
    .join(', ');

  return `${label} autark`;
}
