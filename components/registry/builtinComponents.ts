import {
  Gauge,
  Droplets,
  Waves,
  Filter,
  ShowerHead,
  CircleGauge,
  Flame,
  SlidersHorizontal,
  ShieldCheck,
  Snowflake,
} from 'lucide-react';
import {
  IecAcBatteryChargerIcon,
  IecBatteryIcon,
  IecBusbarIcon,
  IecChargerIcon,
  IecConduitIcon,
  IecConsumerAcIcon,
  IecConsumerIcon,
  IecDcdcChargerIcon,
  IecElectroblockIcon,
  IecFuseIcon,
  IecFusedBusbarIcon,
  IecGroundIcon,
  IecInverterIcon,
  IecMainSwitchIcon,
  IecMpptControllerIcon,
  IecPowerstationIcon,
  IecShoreIcon,
  IecShuntIcon,
  IecSolarIcon,
  IecTransferSwitchIcon,
} from '../nodes/iecSymbols';

import BatteryNode from '../nodes/BatteryNode';
import PowerstationNode from '../nodes/PowerstationNode';
import ConsumerNode from '../nodes/ConsumerNode';
import ChargerNode from '../nodes/ChargerNode';
import MpptControllerNode from '../nodes/MpptControllerNode';
import DcdcChargerNode from '../nodes/DcdcChargerNode';
import AcBatteryChargerNode from '../nodes/AcBatteryChargerNode';
import FuseNode from '../nodes/FuseNode';
import MainSwitchNode from '../nodes/MainSwitchNode';
import ShorePowerNode from '../nodes/ShorePowerNode';
import TransferSwitchNode from '../nodes/TransferSwitchNode';
import ElectroblockNode from '../nodes/ElectroblockNode';
import Consumer230VNode from '../nodes/Consumer230VNode';
import InverterNode from '../nodes/InverterNode';
import SolarNode from '../nodes/SolarNode';
import GroundNode from '../nodes/GroundNode';
import ConduitNode from '../nodes/ConduitNode';
import BusbarNode from '../nodes/BusbarNode';
import FusedBusbarNode from '../nodes/FusedBusbarNode';
import ShuntNode from '../nodes/ShuntNode';
import WaterNode from '../nodes/WaterNode';

import { BUILTIN_COMPONENT_DEFAULTS } from '../../lib/domain/componentDefaults';
import { FUSED_BUSBAR_SLOTS, fusedBusbarSlotHandleId } from '../../lib/domain/fusedBusbar';
import type { ComponentSpec, HandleSpec } from './componentRegistry';

/**
 * components/registry/builtinComponents.ts
 *
 * Die eingebauten Bauteile. Eine Zeile pro Bauteil statt sechs verstreuter
 * Einträge (Sidebar, NODE_TYPES, Stückliste, Domänen-Filter, Minimap).
 *
 * Die Anschluss-Listen spiegeln exakt das Markup der Node-Komponenten
 * (`components/nodes/*.tsx`; Seiten- und Reihenfolge-Konvention in
 * `lib/planner/layout-engine/ports.ts`). Sie sind Dokumentation **und**
 * Prüfgrundlage: `builtinComponents.test.ts` vergleicht sie mit den
 * tatsächlich gerenderten Handles.
 */

/** DC-Anschlusspaar links (Eingang) und rechts (Ausgang). */
const dcPassThrough: HandleSpec[] = [
  { id: 'plus', type: 'target', domain: 'DC_12V' },
  { id: 'minus', type: 'target', domain: 'DC_12V' },
  { id: 'plus', type: 'source', domain: 'DC_12V' },
  { id: 'minus', type: 'source', domain: 'DC_12V' },
];

/**
 * Solar-Anschlusspaar: dieselben Handle-Ids wie DC (das Node-Markup ist
 * identisch), aber Domäne 'Solar' — AUDIT N2. Beim Ziehen und beim Speichern
 * muss dieselbe Grundlage gelten; die Panel-Zuleitung wird gegen die
 * MPP-Bemessungsspannung gerechnet (`solarDropBasisVoltageOf`), nicht gegen
 * 12,8 V.
 */
const solarPassThrough: HandleSpec[] = [
  { id: 'plus', type: 'target', domain: 'Solar' },
  { id: 'minus', type: 'target', domain: 'Solar' },
  { id: 'plus', type: 'source', domain: 'Solar' },
  { id: 'minus', type: 'source', domain: 'Solar' },
];

const waterPassThrough: HandleSpec[] = [
  { id: 'in', type: 'target', domain: 'WATER' },
  { id: 'out', type: 'source', domain: 'WATER' },
];

/** Hilfsfunktion für die immer gleichen Wasser-Bauteile. */
const waterSpec = (
  id: string,
  label: string,
  category: string,
  description: string,
  purpose: string,
  icon: ComponentSpec['icon']
): ComponentSpec => ({
  id,
  label,
  category,
  description,
  purpose,
  mode: 'water',
  domains: ['WATER'],
  icon,
  node: WaterNode,
  handles: waterPassThrough,
});

export const BUILTIN_COMPONENT_SPECS: readonly ComponentSpec[] = [
  // ── Strom speichern ───────────────────────────────────────────────────────
  {
    id: 'battery',
    label: 'Batterie',
    category: 'Strom speichern',
    description: 'Speichert Energie für alle Geräte.',
    purpose: 'Speichert Energie für die Bordelektrik.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecBatteryIcon,
    node: BatteryNode,
    handles: dcPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.battery,
  },
  {
    id: 'powerstation',
    label: 'Powerstation',
    category: 'Strom speichern',
    description: 'All-in-One-Speicher mit Solar-MPPT, DC-Ladeeingang, 12-V- und 230-V-Ausgang.',
    purpose: 'Tragbare Powerstation (z. B. EcoFlow, Bluetti, Jackery) für hybride Camper-Setups.',
    mode: 'electric',
    domains: ['DC_12V', 'AC_230V', 'Solar'],
    icon: IecPowerstationIcon,
    node: PowerstationNode,
    handles: [
      { id: 'pv_plus', type: 'target', domain: 'Solar' },
      { id: 'pv_minus', type: 'target', domain: 'Solar' },
      { id: 'dc_in_plus', type: 'target', domain: 'DC_12V' },
      { id: 'dc_in_minus', type: 'target', domain: 'DC_12V' },
      { id: 'ac_in', type: 'target', domain: 'AC_230V' },
      { id: 'dc_out_plus', type: 'source', domain: 'DC_12V' },
      { id: 'dc_out_minus', type: 'source', domain: 'DC_12V' },
      { id: 'ac_out', type: 'source', domain: 'AC_230V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.powerstation,
  },

  // ── Strom verteilen ───────────────────────────────────────────────────────
  {
    id: 'shunt',
    label: 'Batteriemonitor (Shunt)',
    category: 'Strom verteilen',
    description: 'Misst zuverlässig, wie voll die Batterie ist.',
    purpose: 'Misst ein- und ausgehende Batterieströme.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecShuntIcon,
    node: ShuntNode,
    handles: [
      { id: 'minus', type: 'target', domain: 'DC_12V' },
      { id: 'minus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.shunt,
  },
  {
    id: 'busbar',
    label: 'Sammelschiene',
    category: 'Strom verteilen',
    description: 'Bündelt Plus- oder Minusleitungen zentral an einem Punkt.',
    purpose: 'Verteilt Plus oder Minus auf mehrere Leitungen.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecBusbarIcon,
    node: BusbarNode,
    handles: dcPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.busbar,
  },
  {
    id: 'electroblock',
    label: 'Elektroblock (EBL)',
    category: 'Strom verteilen',
    description: 'Werks-Elektroblock (Schaudt, CBE, Nordelettronica) mit 230-V-Lader und 12-V-Verteilung.',
    purpose: 'Zentrale Werks-Verteilung mit internem 230-V-Ladegerät, Trennrelais und optionalem Shunt.',
    mode: 'electric',
    domains: ['DC_12V', 'AC_230V'],
    icon: IecElectroblockIcon,
    node: ElectroblockNode,
    handles: [
      { id: 'ac_in', type: 'target', domain: 'AC_230V' },
      { id: 'plus', type: 'target', domain: 'DC_12V' },
      { id: 'minus', type: 'target', domain: 'DC_12V' },
      { id: 'plus', type: 'source', domain: 'DC_12V' },
      { id: 'minus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.electroblock,
  },
  {
    id: 'fusedBusbar',
    label: 'Sicherungsverteiler',
    category: 'Strom verteilen',
    description: 'Zweipoliger DC-Verteiler mit Plus-/Minusschiene und 4 integrierten Abgangssicherungen.',
    purpose: 'Verteilt Plus und Minus zentral mit 4 abgesicherten Abgängen (z. B. Lynx Distributor).',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecFusedBusbarIcon,
    node: FusedBusbarNode,
    handles: [
      ...dcPassThrough,
      ...FUSED_BUSBAR_SLOTS.flatMap<HandleSpec>((slot) => [
        { id: fusedBusbarSlotHandleId(slot, 'plus'), type: 'target', domain: 'DC_12V' },
        { id: fusedBusbarSlotHandleId(slot, 'minus'), type: 'target', domain: 'DC_12V' },
        { id: fusedBusbarSlotHandleId(slot, 'plus'), type: 'source', domain: 'DC_12V' },
        { id: fusedBusbarSlotHandleId(slot, 'minus'), type: 'source', domain: 'DC_12V' },
      ]),
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar,
  },

  // ── Strom laden ───────────────────────────────────────────────────────────
  {
    id: 'mpptController',
    label: 'Solar-Laderegler (MPPT)',
    category: 'Strom laden',
    description: 'Passt Solarstrom sicher an die Batterie an.',
    purpose: 'Regelt die Ladung der Batterie durch Solarmodule.',
    mode: 'electric',
    domains: ['DC_12V', 'Solar'],
    icon: IecMpptControllerIcon,
    node: MpptControllerNode,
    handles: [
      { id: 'plus', type: 'target', domain: 'Solar' },
      { id: 'minus', type: 'target', domain: 'Solar' },
      { id: 'plus', type: 'source', domain: 'DC_12V' },
      { id: 'minus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.mpptController,
  },
  {
    id: 'dcdcCharger',
    label: 'Ladebooster (DC-DC)',
    category: 'Strom laden',
    description: 'Lädt während der Fahrt über die Lichtmaschine.',
    purpose: 'Lädt die Aufbaubatterie während der Fahrt.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecDcdcChargerIcon,
    node: DcdcChargerNode,
    handles: dcPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.dcdcCharger,
  },
  {
    id: 'acBatteryCharger',
    label: '230-V-Ladegerät',
    category: 'Strom laden',
    description: 'Lädt die Aufbaubatterie am Campingplatz über 230 V.',
    purpose: 'Lädt die Batterie über Landstrom.',
    mode: 'electric',
    domains: ['DC_12V', 'AC_230V'],
    icon: IecAcBatteryChargerIcon,
    node: AcBatteryChargerNode,
    // Mischdomäne: genau ein zentrierter 230-V-AC-Eingang (`ac_in`) links,
    // zwei 12-V-DC-Ausgänge (`plus`/`minus`) rechts. Deckungsgleich mit
    // `handleDomain` in `lib/domain/handleDomains.ts` und `ports.ts`.
    handles: [
      { id: 'ac_in', type: 'target', domain: 'AC_230V' },
      { id: 'plus', type: 'source', domain: 'DC_12V' },
      { id: 'minus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.acBatteryCharger,
  },
  {
    id: 'solar',
    label: 'Solarmodul',
    category: 'Strom laden',
    description: 'Erzeugt unterwegs Energie aus Sonnenlicht.',
    purpose: 'Erzeugt Energie aus Sonnenlicht.',
    mode: 'electric',
    domains: ['Solar'],
    icon: IecSolarIcon,
    node: SolarNode,
    handles: solarPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.solar,
  },
  {
    id: 'charger',
    // Alt-Typ aus früheren Plänen: wird weiterhin gerendert und in der
    // Stückliste benannt, aber nicht mehr zum Einfügen angeboten.
    label: 'Ladegerät',
    category: 'Strom laden',
    description: 'Älterer Sammeltyp für Ladegeräte.',
    purpose: 'Lädt die Aufbaubatterie.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecChargerIcon,
    node: ChargerNode,
    handles: dcPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.charger,
    selectable: false,
  },

  // ── 230 Volt ──────────────────────────────────────────────────────────────
  {
    id: 'inverter',
    label: 'Wechselrichter',
    category: '230 Volt',
    description: 'Wandelt Batteriespannung in 230 V um.',
    purpose: 'Erzeugt 230 V aus der Batteriespannung.',
    mode: 'electric',
    domains: ['DC_12V', 'AC_230V'],
    icon: IecInverterIcon,
    node: InverterNode,
    handles: [
      { id: 'ac_in', type: 'target', domain: 'AC_230V' },
      { id: 'plus', type: 'target', domain: 'DC_12V' },
      { id: 'minus', type: 'target', domain: 'DC_12V' },
      { id: 'plus', type: 'source', domain: 'AC_230V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.inverter,
  },
  {
    id: 'shorePower',
    label: 'Landstromanschluss',
    category: '230 Volt',
    description: 'Verbindet den Camper mit dem Campingplatznetz.',
    purpose: 'Verbindet den Camper mit dem 230-V-Netz.',
    mode: 'electric',
    domains: ['AC_230V'],
    icon: IecShoreIcon,
    node: ShorePowerNode,
    handles: [{ id: 'plus', type: 'source', domain: 'AC_230V' }],
    defaults: BUILTIN_COMPONENT_DEFAULTS.shorePower,
  },
  {
    id: 'transferSwitch',
    label: 'Netzvorrangschaltung',
    category: '230 Volt',
    description: 'Schaltet automatisch zwischen Landstrom und Wechselrichter um (ATS).',
    purpose: 'Verriegelte Umschaltung zwischen Landstrom und Wechselrichter für gemeinsame 230-V-Steckdosen.',
    mode: 'electric',
    domains: ['AC_230V'],
    icon: IecTransferSwitchIcon,
    node: TransferSwitchNode,
    handles: [
      { id: 'ac_shore_in', type: 'target', domain: 'AC_230V' },
      { id: 'ac_inv_in', type: 'target', domain: 'AC_230V' },
      { id: 'ac_out', type: 'source', domain: 'AC_230V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.transferSwitch,
  },

  // ── Geräte ────────────────────────────────────────────────────────────────
  {
    id: 'consumer',
    label: 'DC-Gerät',
    category: 'Geräte',
    description: 'Allgemeines Gerät für das Gleichstrom-Bordnetz (12/24/48 V).',
    purpose: 'Verbraucher im Gleichstromnetz.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecConsumerIcon,
    node: ConsumerNode,
    handles: dcPassThrough,
    defaults: BUILTIN_COMPONENT_DEFAULTS.consumer,
  },
  {
    id: 'consumer230v',
    label: '230-V-Gerät',
    category: 'Geräte',
    description: 'Gerät, das 230 V Wechselspannung benötigt.',
    purpose: 'Verbraucher im Wechselstromnetz.',
    mode: 'electric',
    domains: ['AC_230V'],
    icon: IecConsumerAcIcon,
    node: Consumer230VNode,
    handles: [{ id: 'plus', type: 'target', domain: 'AC_230V' }],
    defaults: BUILTIN_COMPONENT_DEFAULTS.consumer230v,
  },

  // ── Schutz & Einbau ───────────────────────────────────────────────────────
  {
    id: 'fuse',
    label: 'Sicherungskasten',
    category: 'Schutz & Einbau',
    description: 'Schützt Leitungen und verteilt abgesicherte Stromkreise.',
    purpose: 'Schützt und verteilt elektrische Stromkreise.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecFuseIcon,
    node: FuseNode,
    handles: [
      { id: 'plus', type: 'target', domain: 'DC_12V' },
      { id: 'plus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.fuse,
  },
  {
    id: 'mainSwitch',
    label: 'Batterie-Hauptschalter',
    category: 'Schutz & Einbau',
    description: 'Trennt die Aufbaubatterie sicher für Wartung, Not-Aus und Winterpause.',
    purpose: 'Trennt das Bordnetz zentral hinter der Hauptsicherung von der Batterie.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecMainSwitchIcon,
    node: MainSwitchNode,
    handles: [
      { id: 'plus', type: 'target', domain: 'DC_12V' },
      { id: 'plus', type: 'source', domain: 'DC_12V' },
    ],
    defaults: BUILTIN_COMPONENT_DEFAULTS.mainSwitch,
  },
  {
    id: 'ground',
    label: 'Massepunkt',
    category: 'Schutz & Einbau',
    description: 'Gemeinsamer Minus- oder Karosserieanschluss.',
    purpose: 'Stellt einen gemeinsamen Minusanschluss bereit.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecGroundIcon,
    node: GroundNode,
    handles: [
      { id: 'minus', type: 'target', domain: 'DC_12V' },
      { id: 'minus', type: 'source', domain: 'DC_12V' },
    ],
  },
  {
    id: 'conduit',
    label: 'Leerrohr',
    category: 'Schutz & Einbau',
    description: 'Schützt Kabel vor Scheuern und Hitze.',
    purpose: 'Schützt Leitungen vor Scheuern und Hitze.',
    mode: 'electric',
    domains: ['DC_12V'],
    icon: IecConduitIcon,
    node: ConduitNode,
    handles: [],
    defaults: BUILTIN_COMPONENT_DEFAULTS.conduit,
  },

  // ── Wasser ────────────────────────────────────────────────────────────────
  waterSpec(
    'freshWaterTank',
    'Frischwassertank',
    'Speichern',
    'Vorratstank für Trink- und Brauchwasser im Fahrzeug.',
    'Speichert sauberes Wasser.',
    Droplets
  ),
  waterSpec(
    'grayWaterTank',
    'Abwassertank',
    'Speichern',
    'Auffangtank für Grauwasser aus Spüle und Dusche.',
    'Sammelt gebrauchtes Wasser.',
    Waves
  ),
  waterSpec(
    'pump',
    'Wasserpumpe',
    'Fördern & filtern',
    'Baut Druck auf und fördert Frischwasser.',
    'Fördert Wasser und erzeugt Leitungsdruck.',
    CircleGauge
  ),
  waterSpec(
    'accumulator',
    'Druckausgleichsgefäß',
    'Fördern & filtern',
    'Dämpft Druckstöße hinter der Wasserpumpe.',
    'Beruhigt den Wasserfluss und schont die Pumpe.',
    Gauge
  ),
  waterSpec(
    'preFilter',
    'Vorfilter',
    'Fördern & filtern',
    'Hält Schmutz vor der Pumpe zurück.',
    'Schützt die Pumpe vor Schmutz.',
    Filter
  ),
  waterSpec(
    'boiler',
    'Boiler',
    'Fördern & filtern',
    'Erwärmt Frischwasser per Strom, Gas, Diesel oder Motorwärme.',
    'Bereitet Warmwasser mit definierter Druckgrenze auf.',
    Flame
  ),
  waterSpec(
    'mixingValve',
    'Mischventil',
    'Fördern & filtern',
    'Mischt heißes Boiler-Wasser mit Kaltwasser als Verbrühschutz.',
    'Begrenzt die Warmwasser-Auslauftemperatur sicher.',
    SlidersHorizontal
  ),
  waterSpec(
    'frostDrain',
    'Frostschutzventil',
    'Schutz',
    'Entleert Boiler und Leitungen bei Frostgefahr automatisch oder manuell.',
    'Schützt den Wasserkreislauf vor Frostschäden.',
    Snowflake
  ),
  waterSpec(
    'drinkingFilter',
    'Trinkwasserfilter',
    'Schutz',
    'Aktivkohle- oder Membranfilter vor der Trinkwasser-Entnahme.',
    'Filtert Geschmack, Schwebstoffe und Keime.',
    ShieldCheck
  ),
  waterSpec(
    'sink',
    'Spüle',
    'Entnahmestellen',
    'Entnahmestelle mit Frisch- und Abwasser.',
    'Entnahmestelle für Frischwasser.',
    Droplets
  ),
  waterSpec(
    'shower',
    'Dusche',
    'Entnahmestellen',
    'Wasserentnahme mit Abwasserleitung.',
    'Entnahmestelle für Frischwasser.',
    ShowerHead
  ),
];
