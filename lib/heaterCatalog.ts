/**
 * lib/heaterCatalog.ts — Katalog gängiger Camper-Standheizungen.
 *
 * Framework-freies Domänenmodul (ARCHITECTURE-RULES Rule A / B):
 * Gemeinsame Datenquelle für den Heizlast-Rechner (`app/tools/heizung/page.tsx`)
 * und den Build-Zeit-Datensatzgenerator (`scripts/data/generate.ts`).
 */

export interface HeaterModel {
  id: string;
  name: string;
  type: 'Diesel' | 'Gas' | 'Elektro';
  minPower: number; // Watt
  maxPower: number; // Watt
  /** Elektrische Betriebsleistung (Gebläse/Pumpe unter Volllast) in Watt. */
  electricWatts: number;
  /** Unterstützte Bordnetzspannungen in Volt (z. B. [12] oder [12, 24]). */
  supportedVoltages: readonly number[];
  description: string;
}

export const HEATER_CATALOG: readonly [HeaterModel, ...HeaterModel[]] = [
  {
    id: 'autoterm-2d',
    name: 'Autoterm Air 2D (Diesel)',
    type: 'Diesel',
    minPower: 800,
    maxPower: 2000,
    electricWatts: 29,
    supportedVoltages: [12, 24],
    description: 'Der bewährte Klassiker für kompakte bis mittlere Vans. Zuverlässig und sehr sparsam.',
  },
  {
    id: 'autoterm-4d',
    name: 'Autoterm Air 4D (Diesel)',
    type: 'Diesel',
    minPower: 1000,
    maxPower: 4000,
    electricWatts: 65,
    supportedVoltages: [12, 24],
    description:
      'Leistungsstarke Heizung für große Transporter und LKW. Neigt bei Unterforderung zum Verrußen.',
  },
  {
    id: 'truma-combi-4',
    name: 'Truma Combi 4 (Gas)',
    type: 'Gas',
    minPower: 2000,
    maxPower: 4000,
    electricWatts: 55,
    supportedVoltages: [12],
    description: 'Kombinierte Gasheizung mit integriertem Warmwasserboiler.',
  },
  {
    id: 'truma-combi-6',
    name: 'Truma Combi 6 (Gas)',
    type: 'Gas',
    minPower: 2000,
    maxPower: 6000,
    electricWatts: 75,
    supportedVoltages: [12],
    description: 'Maximale Gasleistung für größte Liner und extreme Winterbedingungen.',
  },
  {
    id: 'china-2kw',
    name: 'Standard 2kW Air Heater',
    type: 'Diesel',
    minPower: 900,
    maxPower: 2000,
    electricWatts: 35,
    supportedVoltages: [12, 24],
    description: 'Preisgünstiger 2 kW-Standardheizer.',
  },
  {
    id: 'china-5kw',
    name: 'Standard 5kW Air Heater',
    type: 'Diesel',
    minPower: 1500,
    maxPower: 5000,
    electricWatts: 48,
    supportedVoltages: [12, 24],
    description: 'Sehr hohe Leistung, benötigt viel Raumvolumen, um Tot-Taktung zu vermeiden.',
  },
];

/** Formatiert die unterstützten Spannungen eines Heizgeräts (z. B. `12/24 V` oder `12 V`). */
export function formatHeaterVoltageLabel(supportedVoltages: readonly number[] | undefined): string {
  if (!supportedVoltages || supportedVoltages.length === 0) return '12 V';
  return `${supportedVoltages.join('/')} V`;
}

/** Vorrang-Heizgerät — Listenerstes Element, typseitig garantiert (noUncheckedIndexedAccess). */
export const DEFAULT_HEATER: HeaterModel = HEATER_CATALOG[0];
