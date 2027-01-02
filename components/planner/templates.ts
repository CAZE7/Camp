import { type Node, type Edge } from '@xyflow/react';
import { type CableEdgeData } from '../edges/CableEdge';
import { nodesWithUniqueDesignators } from '../nodes/designatorModel';
import { getNodeLayoutSize } from './utils/layout';
import { performAutoWiring, resizeAutoWiredEdgesForRoutedLengths } from '../../lib/autoWire';
import { ELECTROBLOCK_DEFAULTS } from '../../lib/domain/electroblock';
import { DEFAULT_EBL_RETROFIT_CONFIG, EBL_MODELS } from '../../lib/eblRetrofit';
import { PLANNER_TEMPLATES } from '../../lib/planner/templateCatalog';

const DEFAULT_EBL_MODEL =
  EBL_MODELS.find((m) => m.id === DEFAULT_EBL_RETROFIT_CONFIG.eblModelId) ?? EBL_MODELS[0]!;

/**
 * Konventioneller Auslösestrom der in den Vorlagen verwendeten 40-A-MIDI-
 * Sicherung. Quelle: Littelfuse „MIDI ISO Series“ (ISO 20934, 70 V DC),
 * Zeit-Strom-Kennlinie 135 % → Öffnung 300–3600 s; 1,35 × 40 A = 54 A.
 * Die Bauform „midi“ allein hat keine belegte Produktnorm (MIDI/MEGA/ANL/
 * MRBF teilen sich „bolt-down“) — deshalb steht der Datenblattwert am
 * konkreten Produkt der Vorlage. Ohne ihn meldet die Engine AMP-002
 * „nicht entscheidbar“ statt einen Wert zu erfinden.
 */
const MIDI_ISO_40A_I2 = 54;

/**
 * Vorlagen-Pläne (Wizard + Vorlagen-Seiten).
 *
 * Nachtest 2026-10-16: Die Vorlagen starteten mit 0 h/Tag an allen
 * Verbrauchern und 0 V / 0 A am Solarmodul — der Plan galt damit als
 * „nicht bestanden“, die Autarkie zeigte „Unendlich“. Deshalb trägt jede
 * Komponente hier vollständige, plausible Startwerte (Nutzungsdauer,
 * Panel-Arbeitspunkt, Nennspannung, MPPT-Grenze). Es sind Annahmen für
 * einen sinnvollen Erststart, keine Produktdaten — der Nutzer passt sie
 * im Inspektor an sein Gerät an.
 */

export const TEMPLATE_MINIMALIST = {
  nodes: [
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 160 },
      data: {
        label: '12V Batterie',
        role: 'house',
        capacity: 100,
        chemistry: 'AGM',
        nominalVoltage: 12,
        internalResistance: 15,
      },
    },
    { id: 'ground-1', type: 'ground', position: { x: 80, y: 360 }, data: { label: 'Massepunkt' } },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 380, y: 160 },
      data: { label: 'Sicherungskasten', rating: 25, fuseType: 'ato' },
    },
    {
      id: 'cons-light',
      type: 'consumer',
      position: { x: 680, y: 60 },
      data: { label: 'LED-Beleuchtung', watts: 20, hours: 4 },
    },
    {
      id: 'cons-usb',
      type: 'consumer',
      position: { x: 680, y: 220 },
      data: { label: 'USB Steckdosen', watts: 36, hours: 2 },
    },
    {
      id: 'cons-cool',
      type: 'consumer',
      position: { x: 680, y: 380 },
      data: { label: 'Kühlbox', watts: 45, hours: 8 },
    },
  ] as Node[],
  edges: [
    // Hauptsicherung sitzt direkt am Batteriepol (≤ 20 cm) mit Datenblatt-AIC
    // (25 A, 10 kA) und ist selektiv zu den nachgelagerten 5-/10-A-ATO-Zweigsicherungen
    // (25 : 10 = 2,5 ≥ 1,6). Masseanbindung 16 mm² erfüllt GND-001 (H6).
    {
      id: 'e-batt-fuse',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 0.2,
        crossSection: 16,
        fuseSize: 25,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-batt-gnd',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
    {
      id: 'e-fuse-light',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-light',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 5, crossSection: 2.5, fuseSize: 5, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-usb',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-usb',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-cool',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-cool',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 2, crossSection: 4, fuseSize: 10, fuseType: 'ato' },
    },
  ] as Edge<CableEdgeData>[],
};

export const TEMPLATE_ALLROUNDER = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: { label: '150W Solar', watts: 150, voltage: 18, amps: 8.3, voc: 22.5, isc: 8.8 },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
      },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 440 },
      data: {
        label: '100Ah Lithium',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        hasInternalBms: true,
        bmsContinuousDischarge: 100,
        internalResistance: 15,
      },
    },
    {
      id: 'charger-1',
      type: 'mpptController',
      position: { x: 380, y: 60 },
      data: { label: 'MPPT Solarregler', amps: 30, maxPvVoltage: 75, maxPvIsc: 35 },
    },
    {
      id: 'charger-2',
      type: 'dcdcCharger',
      position: { x: 380, y: 240 },
      data: { label: 'DC-DC Ladebooster', amps: 30 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 380, y: 440 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 380, y: 620 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 680, y: 200 },
      data: { label: 'Sicherungskasten', rating: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 680, y: 440 },
      data: { label: '500W Inverter', watts: 500, continuousPower: 500, idleWatts: 6, hasRcd: false },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 980, y: 60 },
      data: { label: 'Kompressorkühlschrank', watts: 60, hours: 8 },
    },
    {
      id: 'cons-pump',
      type: 'consumer',
      position: { x: 980, y: 220 },
      data: { label: 'Wasserpumpe', watts: 40, hours: 0.5 },
    },
    {
      id: 'cons-light',
      type: 'consumer',
      position: { x: 980, y: 380 },
      data: { label: 'LED-Beleuchtung', watts: 20, hours: 4 },
    },
    {
      id: 'cons-230v',
      type: 'consumer230v',
      position: { x: 980, y: 540 },
      data: { label: '230V Steckdose', watts: 300, hours: 1 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 380, y: 816 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-minus',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70 },
    },
    {
      id: 'e-solar-charger',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'charger-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 6, fuseSize: 20, fuseType: 'ato', edgeDomain: 'Solar' },
    },
    {
      id: 'e-charger-busbar',
      source: 'charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 30, fuseType: 'ato' },
    },
    {
      id: 'e-starter-dcdc',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'charger-2',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 5, crossSection: 25, fuseSize: 40, fuseType: 'mrbf', i2A: 54 },
    },
    {
      id: 'e-dcdc-busbar',
      source: 'charger-2',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'e-busbar-fuse',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'e-fuse-fridge',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 4, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-pump',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-pump',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-light',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-light',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 5, crossSection: 1.5, fuseSize: 5, fuseType: 'ato' },
    },
    {
      id: 'e-busbar-inv-plus',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25, fuseSize: 60, fuseType: 'mrbf', i2A: 81 },
    },
    {
      id: 'e-busbar-inv-minus',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'inverter-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25 },
    },
    {
      id: 'e-inv-230',
      source: 'inverter-1',
      sourceHandle: 'plus',
      target: 'cons-230v',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

export const TEMPLATE_AUTARK = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: { label: '400W Solar', watts: 400, voltage: 31, amps: 12.9, voc: 37, isc: 13.7 },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        alternatorAmps: 150,
      },
    },
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 420 },
      data: { label: 'Landstrom', hasRcd: true, rating: 16, systemForm: 'TN-S', prospectiveIkA: 1500 },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 600 },
      data: {
        label: '200Ah Lithium',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        hasInternalBms: true,
        internalResistance: 15,
      },
    },
    {
      id: 'charger-1',
      type: 'mpptController',
      position: { x: 380, y: 60 },
      data: { label: 'MPPT Solarregler', amps: 35, maxPvVoltage: 75, maxPvIsc: 40 },
    },
    {
      id: 'charger-2',
      type: 'dcdcCharger',
      position: { x: 380, y: 240 },
      data: { label: 'DC-DC Ladebooster', amps: 20 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 380, y: 496 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 380, y: 688 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 680, y: 200 },
      data: { label: 'Sicherungskasten', rating: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    // AUDIT ELE-001 (2026-10 korrigiert): Die absicherbare Grenze des
    // Modells ist 70 mm² mit max. 100 A (FUSE_MAP). Der Batterie-Hauptstrang
    // trägt im worst case EINGANGSSTROM DES WECHSELRICHTERS + DC-LASTEN +
    // BOOSTER-EINGANG (alles gleichzeitig am Bus). Damit der Template-Plan
    // ohne Sicherheitsbefund startet, muss die Summe ≤ 100 A bleiben:
    // 600 W WR ⇒ 58,8 A + DC-Lasten 11,7 A + 20-A-Booster-Eingang 22,2 A
    // = 92,7 A.
    {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 680, y: 480 },
      data: { label: '600W Inverter', watts: 600, continuousPower: 600, idleWatts: 10, hasRcd: false },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 980, y: 60 },
      data: { label: 'Kompressorkühlschrank', watts: 60, hours: 8 },
    },
    {
      id: 'cons-heat',
      type: 'consumer',
      position: { x: 980, y: 220 },
      data: { label: 'Standheizung', watts: 40, hours: 3 },
    },
    {
      id: 'cons-fan',
      type: 'consumer',
      position: { x: 980, y: 380 },
      data: { label: 'MaxxFan', watts: 40, hours: 4 },
    },
    {
      id: 'cons-induct',
      type: 'consumer230v',
      position: { x: 980, y: 540 },
      data: { label: 'E-Bike-Lader / Reisekocher (230 V)', watts: 500, hours: 0.5 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 380, y: 880 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-minus',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70 },
    },
    {
      id: 'e-solar-charger',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'charger-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 10,
        fuseSize: 25,
        fuseType: 'gpv',
        edgeDomain: 'Solar',
      },
    },
    {
      id: 'e-charger-busbar',
      source: 'charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'e-starter-dcdc',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'charger-2',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 5, crossSection: 16, fuseSize: 40, fuseType: 'mrbf', i2A: 54 },
    },
    {
      id: 'e-dcdc-busbar',
      source: 'charger-2',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 25, fuseType: 'ato' },
    },
    {
      id: 'e-busbar-fuse',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'e-fuse-fridge',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 4, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-heat',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-heat',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 4, fuseSize: 15, fuseType: 'ato' },
    },
    {
      id: 'e-fuse-fan',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fan',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-busbar-inv-plus',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 35, fuseSize: 60, fuseType: 'mrbf', i2A: 81 },
    },
    {
      id: 'e-busbar-inv-minus',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'inverter-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 35 },
    },
    {
      id: 'e-inv-induct',
      source: 'inverter-1',
      sourceHandle: 'plus',
      target: 'cons-induct',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-shore-inv',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

/**
 * Klassisches Kastenwagen-Setup — der Plan, den ein Erstbesucher statt einer
 * leeren Zeichenfläche sieht (siehe `STARTER_TEMPLATE_ID` unten).
 *
 * Topologie wie der Allrounder, aber eigene Knoten- und Kantenkopie: Der
 * Erstplan muss seinen eigenen Prüfbericht bestehen. Dafür reichen die
 * 35-mm²-/63-A-Werte des Allrounders nicht — die Selektivität (Verhältnis
 * mindestens 1,6:1) und das Abschaltvermögen gegen den geschätzten
 * Kurzschlussstrom beider Batterien scheitern daran. Die Stufen hier sind
 * die Tabellenwerte des Modells (50 mm² trägt 80 A, Class T schaltet 20 kA
 * ab), keine erfundenen Datenblattzahlen. Ein I₂ für Class T ist nicht
 * belegt und wird nicht erfunden.
 *
 * Das 200-W-Modul übernimmt den Arbeitspunkt des 150-W-Moduls (18 V) und
 * skaliert Strom und Kurzschlussstrom mit 200/150, damit Leistung und Strom
 * zusammenpassen.
 */
function cloneTemplateNodes(nodes: readonly Node[]): Node[] {
  return nodes.map((node) => ({
    ...node,
    position: { ...node.position },
    data: { ...(node.data as Record<string, unknown>) },
  }));
}

const KASTENWAGEN_EDGE_DATA: Record<string, CableEdgeData> = {
  'e-batt-plus': { crossSection: 70, fuseSize: 100, fuseType: 'classT' },
  'e-batt-minus': { crossSection: 70 },
  'e-solar-charger': { fuseSize: 20, fuseType: 'ato' },
  'e-charger-busbar': { fuseSize: 30, fuseType: 'ato' },
  'e-starter-dcdc': { fuseSize: 40, fuseType: 'mrbf', i2A: 54 },
  'e-dcdc-busbar': { fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
  'e-busbar-fuse': { fuseSize: 40, fuseType: 'ato' },
  'e-fuse-fridge': { fuseSize: 10, fuseType: 'ato' },
  'e-fuse-pump': { fuseSize: 10, fuseType: 'ato' },
  'e-fuse-light': { fuseSize: 5, fuseType: 'ato' },
  'e-busbar-inv-plus': { fuseSize: 60, fuseType: 'mrbf', i2A: 81 },
  'e-inv-230': {
    fuseSize: 10,
    acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
  },
};

export const TEMPLATE_KASTENWAGEN = {
  nodes: [
    ...cloneTemplateNodes(TEMPLATE_ALLROUNDER.nodes).map((node) => {
      if (node.id === 'solar-1') {
        return {
          ...node,
          data: { ...node.data, label: '200W Solar', watts: 200, amps: 11.1, isc: 11.7 },
        };
      }
      if (node.id === 'fusebox-1') {
        return { ...node, data: { ...node.data, rating: 40, fuseType: 'mrbf' } };
      }
      return node;
    }),
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 230, y: 620 },
      data: { label: 'Smart Shunt', rating: 500 },
    },
  ] as Node[],
  edges: [
    ...TEMPLATE_ALLROUNDER.edges.map((edge) => {
      const extra = KASTENWAGEN_EDGE_DATA[edge.id];
      const base = extra
        ? { ...edge, data: { ...edge.data, ...extra } }
        : { ...edge, data: { ...edge.data } };
      if (edge.id === 'e-batt-minus') {
        return { ...base, source: 'shunt-1', sourceHandle: 'minus' };
      }
      return base;
    }),
    {
      id: 'e-batt-shunt',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'shunt-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70 },
    },
  ] as Edge<CableEdgeData>[],
};

// AUDIT ELE-001 / VDE-Selektivität (24 V):
// 1. Der 20-A-Ladebooster (12 V → 25,6 V) zieht auf der 12-V-Eingangsseite
//    I_b = (20 × 25,6 / 12,0) / 0,9 = 47,41 A. Die Zuleitung `e-starter-dcdc`
//    ist deshalb mit 35 mm² (I_z = 77,7 A) und 63 A Class-T (I_n = 63 A ≥ I_b,
//    ≤ I_z, 4 m ΔU ≤ 1,96 % bei 70 °C) ausgelegt.
// 2. Die Modellgrenze liegt bei 70 mm² / max. 100 A am Batterie-Hauptstrang.
//    Mit Selektivitätsverhältnis ≥ 1,6:1 (AMP-005) bleibt die größte zulässige
//    Busbar-Abgangssicherung 60 A (100 / 60 = 1,67 ≥ 1,6). Ein 1200-W-WR
//    zieht bei 24,0 V Entladeschlussspannung I_b = 58,82 A ≤ 60 A; der
//    Gesamtentladestrom (WR + DC-Lasten = 64,65 A) bleibt innerhalb des
//    100-A-BMS.
export const TEMPLATE_AUTARK_24V = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: { label: '400W Solar', watts: 400, voltage: 36, amps: 11.1, voc: 44, isc: 11.8 },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        alternatorAmps: 150,
      },
    },
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 420 },
      data: { label: 'Landstrom', hasRcd: true, rating: 16, systemForm: 'TN-S', prospectiveIkA: 1500 },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 600 },
      data: {
        label: '200Ah LiFePO4 (24V)',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        hasInternalBms: true,
        bmsContinuousDischarge: 100,
        internalResistance: 20,
      },
    },
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 230, y: 688 },
      data: { label: 'Smart Shunt', rating: 500 },
    },
    {
      id: 'charger-1',
      type: 'mpptController',
      position: { x: 380, y: 60 },
      data: { label: 'MPPT Solarregler', amps: 30, maxPvVoltage: 100, maxPvIsc: 35 },
    },
    {
      id: 'charger-2',
      type: 'dcdcCharger',
      position: { x: 380, y: 240 },
      data: { label: 'DC-DC Ladebooster 24V', amps: 20 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 380, y: 496 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 380, y: 688 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 680, y: 200 },
      data: { label: 'Sicherungskasten', rating: 40, fuseType: 'mrbf' },
    },
    {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 680, y: 480 },
      data: { label: '1200W Inverter', watts: 1200, continuousPower: 1200, idleWatts: 15, hasRcd: false },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 980, y: 60 },
      data: { label: 'Kompressorkühlschrank', watts: 60, hours: 8 },
    },
    {
      id: 'cons-heat',
      type: 'consumer',
      position: { x: 980, y: 220 },
      data: { label: 'Standheizung', watts: 40, hours: 3 },
    },
    {
      id: 'cons-fan',
      type: 'consumer',
      position: { x: 980, y: 380 },
      data: { label: 'MaxxFan', watts: 40, hours: 4 },
    },
    {
      id: 'cons-induct',
      type: 'consumer230v',
      position: { x: 980, y: 540 },
      data: { label: 'Induktionskochfeld / 230 V', watts: 1000, hours: 0.5 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 380, y: 880 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-shunt',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'shunt-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70 },
    },
    {
      id: 'e-batt-minus',
      source: 'shunt-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70 },
    },
    {
      id: 'e-solar-charger',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'charger-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 10,
        fuseSize: 25,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
        edgeDomain: 'Solar',
      },
    },
    {
      id: 'e-charger-busbar',
      source: 'charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 10,
        fuseSize: 30,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-starter-dcdc',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'charger-2',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 35, fuseSize: 63, fuseType: 'mrbf' },
    },
    {
      id: 'e-dcdc-busbar',
      source: 'charger-2',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 10,
        fuseSize: 25,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-busbar-fuse',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 16,
        fuseSize: 40,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-fuse-fridge',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 3,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-fuse-heat',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-heat',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-fuse-fan',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fan',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 3,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
      },
    },
    {
      id: 'e-busbar-inv-plus',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25, fuseSize: 60, fuseType: 'mrbf' },
    },
    {
      id: 'e-busbar-inv-minus',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'inverter-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25 },
    },
    {
      id: 'e-inv-induct',
      source: 'inverter-1',
      sourceHandle: 'plus',
      target: 'cons-induct',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-shore-inv',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

// AUDIT ELE-001 / VDE-Selektivität (48 V):
// 1. Der 15-A-Ladebooster (12 V → 51,2 V) zieht auf der 12-V-Eingangsseite
//    I_b = (15 × 51,2 / 12,0) / 0,9 = 71,11 A. Die Zuleitung `e-starter-dcdc`
//    ist deshalb mit 50 mm² (I_z = 95,2 A) und 80 A Class-T (I_n = 80 A ≥ I_b,
//    ≤ I_z, 4 m ΔU ≤ 2,06 % bei 70 °C) ausgelegt.
// 2. Die Modellgrenze liegt bei 70 mm² / max. 100 A am Batterie-Hauptstrang.
//    Mit Selektivitätsverhältnis ≥ 1,6:1 (AMP-005) bleibt die größte zulässige
//    Busbar-Abgangssicherung 60 A (100 / 60 = 1,67 ≥ 1,6; nach AutoWire
//    80 A / 50 A = 1,60). Ein 2000-W-WR zieht bei 48,0 V Entladeschlussspannung
//    I_b = 49,02 A ≤ 60 A; der Gesamtentladestrom (WR + DC-Lasten = 51,94 A)
//    bleibt innerhalb des 100-A-BMS.
export const TEMPLATE_AUTARK_48V = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: { label: '800W Solar', watts: 800, voltage: 72, amps: 11.1, voc: 88, isc: 11.8 },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        alternatorAmps: 150,
      },
    },
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 420 },
      data: { label: 'Landstrom', hasRcd: true, rating: 16, systemForm: 'TN-S', prospectiveIkA: 1500 },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 600 },
      data: {
        label: '100Ah LiFePO4 (48V)',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        hasInternalBms: true,
        bmsContinuousDischarge: 100,
        internalResistance: 30,
      },
    },
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 230, y: 688 },
      data: { label: 'Smart Shunt', rating: 500 },
    },
    {
      id: 'charger-1',
      type: 'mpptController',
      position: { x: 380, y: 60 },
      data: { label: 'MPPT Solarregler', amps: 30, maxPvVoltage: 150, maxPvIsc: 35 },
    },
    {
      id: 'charger-2',
      type: 'dcdcCharger',
      position: { x: 380, y: 240 },
      data: { label: 'DC-DC Ladebooster 48V', amps: 15 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 380, y: 496 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 380, y: 688 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 680, y: 200 },
      data: {
        label: 'Sicherungskasten',
        rating: 40,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 680, y: 480 },
      data: { label: '2000W Inverter', watts: 2000, continuousPower: 2000, idleWatts: 20, hasRcd: false },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 980, y: 60 },
      data: { label: 'Kompressorkühlschrank', watts: 60, hours: 8 },
    },
    {
      id: 'cons-heat',
      type: 'consumer',
      position: { x: 980, y: 220 },
      data: { label: 'Standheizung', watts: 40, hours: 3 },
    },
    {
      id: 'cons-fan',
      type: 'consumer',
      position: { x: 980, y: 380 },
      data: { label: 'MaxxFan', watts: 40, hours: 4 },
    },
    {
      id: 'cons-induct',
      type: 'consumer230v',
      position: { x: 980, y: 540 },
      data: { label: 'Induktionskochfeld / 230 V', watts: 1800, hours: 0.5 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 380, y: 880 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-shunt',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'shunt-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70 },
    },
    {
      id: 'e-batt-minus',
      source: 'shunt-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70 },
    },
    {
      id: 'e-solar-charger',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'charger-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 25,
        fuseSize: 50,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 160,
        edgeDomain: 'Solar',
      },
    },
    {
      id: 'e-charger-busbar',
      source: 'charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 10,
        fuseSize: 30,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-starter-dcdc',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'charger-2',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 50, fuseSize: 80, fuseType: 'mrbf' },
    },
    {
      id: 'e-dcdc-busbar',
      source: 'charger-2',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 6,
        fuseSize: 20,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-busbar-fuse',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 16,
        fuseSize: 40,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-fuse-fridge',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 3,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-fuse-heat',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-heat',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-fuse-fan',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fan',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 3,
        crossSection: 2.5,
        fuseSize: 10,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-busbar-inv-plus',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 25,
        fuseSize: 60,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    },
    {
      id: 'e-busbar-inv-minus',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'inverter-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25 },
    },
    {
      id: 'e-inv-induct',
      source: 'inverter-1',
      sourceHandle: 'plus',
      target: 'cons-induct',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-shore-inv',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

/**
 * 230-V-Vorlage mit verriegelter Netzvorrangschaltung (NVS / ATS):
 * Landstrom (TN-S, 30-mA-FI) speist ein 230-V-Ladegerät VOR der Umschaltung
 * (kein Eigenladekreis im Wechselrichterbetrieb) und den Landstrom-Eingang der
 * verriegelten 16-A-NVS. Der 600-W-Wechselrichter speist den zweiten Eingang;
 * dahinter hängt der gemeinsame 230-V-Steckdosenkreis.
 */
export const TEMPLATE_NVS_230V = {
  nodes: [
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 120 },
      data: {
        label: 'Landstrom (CEE 16 A)',
        hasRcd: true,
        rating: 16,
        systemForm: 'TN-S',
        prospectiveIkA: 1500,
      },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 420 },
      data: {
        label: '200Ah Lithium',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        hasInternalBms: true,
        bmsContinuousDischarge: 150,
        internalResistance: 15,
      },
    },
    {
      id: 'ac-charger-1',
      type: 'acBatteryCharger',
      position: { x: 380, y: 160 },
      data: { label: '230-V-Ladegerät 20 A', amps: 20 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 380, y: 340 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 380, y: 520 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 680, y: 380 },
      data: { label: '600W Wechselrichter', watts: 600, continuousPower: 600, idleWatts: 10, hasRcd: false },
    },
    {
      id: 'ats-1',
      type: 'transferSwitch',
      position: { x: 680, y: 120 },
      data: { label: 'Netzvorrangschaltung 16 A', transferSwitchAmps: 16, interlocked: true },
    },
    {
      id: 'cons-230v',
      type: 'consumer230v',
      position: { x: 980, y: 120 },
      data: { label: '230-V-Steckdosenkreis', watts: 500, hours: 1 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 380, y: 720 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-minus',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70 },
    },
    {
      id: 'e-charger-busbar-plus',
      source: 'ac-charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 25, fuseType: 'ato' },
    },
    {
      id: 'e-charger-busbar-minus',
      source: 'ac-charger-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10 },
    },
    {
      id: 'e-busbar-inv-plus',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'inverter-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 35, fuseSize: 60, fuseType: 'mrbf' },
    },
    {
      id: 'e-busbar-inv-minus',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'inverter-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 35 },
    },
    {
      id: 'e-shore-charger',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'ac-charger-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-shore-ats',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'ats-1',
      targetHandle: 'ac_shore_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-inv-ats',
      source: 'inverter-1',
      sourceHandle: 'plus',
      target: 'ats-1',
      targetHandle: 'ac_inv_in',
      type: 'cableEdge',
      data: {
        length: 1.5,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-ats-load',
      source: 'ats-1',
      sourceHandle: 'ac_out',
      target: 'cons-230v',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

export const TEMPLATE_EBL_RETROFIT = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: { label: '200W Solar', watts: 200, voltage: 18, amps: 11.1, voc: 22, isc: 11.7 },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        alternatorAmps: 150,
      },
    },
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 420 },
      data: {
        label: 'Landstrom (CEE 230V)',
        hasRcd: true,
        rating: 16,
        systemForm: 'TN-S',
        prospectiveIkA: 1500,
      },
    },
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 600 },
      data: {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        hasInternalBms: true,
        bmsContinuousDischarge: 150,
        internalResistance: 15,
      },
    },
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 230, y: 688 },
      data: { label: 'Smart Shunt', rating: 500 },
    },
    {
      id: 'charger-1',
      type: 'mpptController',
      position: { x: 380, y: 60 },
      data: { label: 'MPPT Solarregler', amps: 20, maxPvVoltage: 75, maxPvIsc: 30 },
    },
    {
      id: 'charger-2',
      type: 'dcdcCharger',
      position: { x: 380, y: 240 },
      data: { label: 'DC-DC Ladebooster (30A)', amps: 30 },
    },
    {
      id: 'charger-ac-1',
      type: 'acBatteryCharger',
      position: { x: 380, y: 420 },
      data: { label: '230V LiFePO4-Ladegerät (20A)', amps: 20 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 640, y: 496 },
      data: { label: 'Plus Busbar', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 640, y: 688 },
      data: { label: 'Minus Busbar', rating: 250 },
    },
    {
      id: 'ebl-block',
      type: 'electroblock',
      position: { x: 900, y: 240 },
      data: {
        label: DEFAULT_EBL_MODEL.label,
        presetId: DEFAULT_EBL_MODEL.id,
        manufacturer: DEFAULT_EBL_MODEL.manufacturer,
        model: DEFAULT_EBL_MODEL.shortName,
        eblModel: DEFAULT_EBL_MODEL.id,
        amps: DEFAULT_EBL_MODEL.chargerAmps,
        efficiency: ELECTROBLOCK_DEFAULTS.efficiency,
        hasInternalTrennrelais: DEFAULT_EBL_MODEL.hasInternalTrennrelais,
        trennrelaisMode: DEFAULT_EBL_RETROFIT_CONFIG.trennrelaisMode,
        trennrelaisDisabled: DEFAULT_EBL_RETROFIT_CONFIG.trennrelaisMode !== 'active',
        hasInternalShunt: DEFAULT_EBL_MODEL.hasInternalShunt,
        shuntRouting: DEFAULT_EBL_RETROFIT_CONFIG.shuntMode,
      },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 1180, y: 80 },
      data: { label: 'Kompressorkühlschrank', watts: 60, hours: 8 },
    },
    {
      id: 'cons-heat',
      type: 'consumer',
      position: { x: 1180, y: 240 },
      data: { label: 'Standheizung', watts: 40, hours: 4 },
    },
    {
      id: 'cons-light',
      type: 'consumer',
      position: { x: 1180, y: 400 },
      data: { label: 'LED-Licht & Wasserpumpe', watts: 35, hours: 4 },
    },
    { id: 'ground-1', type: 'ground', position: { x: 640, y: 880 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-batt-plus',
      source: 'battery-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70, fuseSize: 100, fuseType: 'classT' },
    },
    {
      id: 'e-batt-shunt',
      source: 'battery-1',
      sourceHandle: 'minus',
      target: 'shunt-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.2, crossSection: 70 },
    },
    {
      id: 'e-batt-minus',
      source: 'shunt-1',
      sourceHandle: 'minus',
      target: 'busbar-minus',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 0.5, crossSection: 70 },
    },
    {
      id: 'e-solar-charger',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'charger-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 6, fuseSize: 20, fuseType: 'ato', edgeDomain: 'Solar' },
    },
    {
      id: 'e-charger-busbar',
      source: 'charger-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 30, fuseType: 'ato' },
    },
    {
      id: 'e-starter-dcdc',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'charger-2',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 25, fuseSize: 50, fuseType: 'mrbf', i2A: 67.5 },
    },
    {
      id: 'e-dcdc-busbar',
      source: 'charger-2',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, fuseSize: 40, fuseType: 'midi', i2A: MIDI_ISO_40A_I2 },
    },
    {
      id: 'e-shore-ac',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'charger-ac-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-ac-busbar',
      source: 'charger-ac-1',
      sourceHandle: 'plus',
      target: 'busbar-plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 25, fuseType: 'ato' },
    },
    {
      id: 'e-busbar-ebl',
      source: 'busbar-plus',
      sourceHandle: 'plus',
      target: 'ebl-block',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1,
        crossSection: 16,
        fuseSize: 40,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 32,
        i2A: MIDI_ISO_40A_I2,
      },
    },
    {
      id: 'e-ebl-fridge',
      source: 'ebl-block',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 4, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-ebl-heat',
      source: 'ebl-block',
      sourceHandle: 'plus',
      target: 'cons-heat',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 4, fuseSize: 15, fuseType: 'ato' },
    },
    {
      id: 'e-ebl-light',
      source: 'ebl-block',
      sourceHandle: 'plus',
      target: 'cons-light',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-gnd',
      source: 'busbar-minus',
      sourceHandle: 'minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16 },
    },
  ] as Edge<CableEdgeData>[],
};

export const TEMPLATE_POWERSTATION_HYBRID = {
  nodes: [
    {
      id: 'solar-1',
      type: 'solar',
      position: { x: 80, y: 60 },
      data: {
        label: '200 W Solarmodul',
        watts: 200,
        voltage: 31.5,
        vmp: 31.5,
        amps: 6.35,
        voc: 38,
        isc: 6.8,
      },
    },
    {
      id: 'starter-1',
      type: 'battery',
      position: { x: 80, y: 240 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        alternatorAmps: 150,
      },
    },
    {
      id: 'dcdc-1',
      type: 'dcdcCharger',
      position: { x: 320, y: 240 },
      data: {
        label: 'EcoFlow 800W Alternator Charger',
        presetId: 'ecoflow-alternator-charger-800w',
        manufacturer: 'EcoFlow',
        model: 'Alternator Charger 800W',
        amps: 50,
        efficiency: 93,
        controlSignal: 'voltage',
      },
    },
    {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 80, y: 420 },
      data: {
        label: 'Landstrom (CEE 16 A)',
        hasRcd: true,
        rcdType: 'A',
        rating: 16,
        systemForm: 'TN-S',
        prospectiveIkA: 1500,
      },
    },
    {
      id: 'ps-1',
      type: 'powerstation',
      position: { x: 600, y: 180 },
      data: {
        label: 'EcoFlow DELTA 2 Max',
        presetId: 'ecoflow-delta-2-max',
        manufacturer: 'EcoFlow',
        model: 'DELTA 2 Max (2048 Wh · 2400 W)',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        continuousPower: 2400,
        surgePower: 4800,
        idleWatts: 25,
        efficiency: 88,
        maxPvVoltage: 60,
        maxPvIsc: 15,
        maxDcInAmps: 60,
        maxDcOutAmps: 30,
        neutralEarthBond: 'never',
        hasRcd: false,
        hasTransferSwitch: true,
        transferSwitchAmps: 10,
        acInputLimitAmps: 10,
        chargerAmps: 100,
      },
    },
    {
      id: 'fusebox-1',
      type: 'busbar',
      position: { x: 960, y: 140 },
      data: {
        label: '12 V Sicherungskasten',
        rating: 30,
        fused: true,
        fuseSlots: 6,
        branchFuseRating: 15,
        fuseType: 'ato',
      },
    },
    {
      id: 'cons-fridge',
      type: 'consumer',
      position: { x: 1220, y: 140 },
      data: { label: 'Kompressor-Kühlbox', watts: 45, hours: 10 },
    },
    {
      id: 'cons-coffee',
      type: 'consumer230v',
      position: { x: 960, y: 340 },
      data: { label: 'Kaffeemaschine 230 V', watts: 800, hours: 0.45, loadClass: 'II', acSourceId: 'ps-1' },
    },
    { id: 'ground-1', type: 'ground', position: { x: 600, y: 460 }, data: { label: 'Massepunkt' } },
  ] as Node[],
  edges: [
    {
      id: 'e-solar-ps-plus',
      source: 'solar-1',
      sourceHandle: 'plus',
      target: 'ps-1',
      targetHandle: 'pv_plus',
      type: 'cableEdge',
      data: {
        length: 4,
        crossSection: 6,
        fuseSize: 15,
        fuseType: 'gpv',
        edgeDomain: 'Solar',
      },
    },
    {
      id: 'e-solar-ps-minus',
      source: 'solar-1',
      sourceHandle: 'minus',
      target: 'ps-1',
      targetHandle: 'pv_minus',
      type: 'cableEdge',
      data: { length: 4, crossSection: 6, edgeDomain: 'Solar' },
    },
    {
      id: 'e-starter-dcdc-plus',
      source: 'starter-1',
      sourceHandle: 'plus',
      target: 'dcdc-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 35, fuseSize: 60, fuseType: 'mrbf' },
    },
    {
      id: 'e-starter-dcdc-minus',
      source: 'starter-1',
      sourceHandle: 'minus',
      target: 'dcdc-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 35 },
    },
    {
      id: 'e-dcdc-ps-plus',
      source: 'dcdc-1',
      sourceHandle: 'plus',
      target: 'ps-1',
      targetHandle: 'dc_in_plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25, fuseSize: 60, fuseType: 'midi' },
    },
    {
      id: 'e-dcdc-ps-minus',
      source: 'dcdc-1',
      sourceHandle: 'minus',
      target: 'ps-1',
      targetHandle: 'dc_in_minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 25 },
    },
    {
      id: 'e-shore-ps',
      source: 'shore-1',
      sourceHandle: 'plus',
      target: 'ps-1',
      targetHandle: 'ac_in',
      type: 'cableEdge',
      data: {
        length: 2,
        crossSection: 2.5,
        fuseSize: 16,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      },
    },
    {
      id: 'e-ps-fusebox-plus',
      source: 'ps-1',
      sourceHandle: 'dc_out_plus',
      target: 'fusebox-1',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10, fuseSize: 30, fuseType: 'ato' },
    },
    {
      id: 'e-ps-fusebox-minus',
      source: 'ps-1',
      sourceHandle: 'dc_out_minus',
      target: 'fusebox-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 10 },
    },
    {
      id: 'e-fusebox-fridge-plus',
      source: 'fusebox-1',
      sourceHandle: 'plus',
      target: 'cons-fridge',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 2.5, crossSection: 2.5, fuseSize: 10, fuseType: 'ato' },
    },
    {
      id: 'e-fusebox-fridge-minus',
      source: 'fusebox-1',
      sourceHandle: 'minus',
      target: 'cons-fridge',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 2.5, crossSection: 2.5 },
    },
    {
      id: 'e-ps-coffee',
      source: 'ps-1',
      sourceHandle: 'ac_out',
      target: 'cons-coffee',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {
        length: 1.5,
        crossSection: 2.5,
        fuseSize: 10,
        edgeDomain: 'AC_230V',
        acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
      },
    },
    {
      id: 'e-gnd',
      source: 'ps-1',
      sourceHandle: 'dc_out_minus',
      target: 'ground-1',
      targetHandle: 'minus',
      type: 'cableEdge',
      data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
    },
  ] as Edge<CableEdgeData>[],
};

for (const template of [
  TEMPLATE_MINIMALIST,
  TEMPLATE_ALLROUNDER,
  TEMPLATE_AUTARK,
  TEMPLATE_KASTENWAGEN,
  TEMPLATE_AUTARK_24V,
  TEMPLATE_AUTARK_48V,
  TEMPLATE_NVS_230V,
  TEMPLATE_EBL_RETROFIT,
  TEMPLATE_POWERSTATION_HYBRID,
]) {
  template.nodes = nodesWithUniqueDesignators(template.nodes);
}

export const TEMPLATES_DICT: Record<string, { nodes: Node[]; edges: Edge<CableEdgeData>[] }> = {
  minimalist: TEMPLATE_MINIMALIST,
  allrounder: TEMPLATE_ALLROUNDER,
  autark: TEMPLATE_AUTARK,
  kastenwagen: TEMPLATE_KASTENWAGEN,
  'autark-24v': TEMPLATE_AUTARK_24V,
  'autark-48v': TEMPLATE_AUTARK_48V,
  'nvs-230v': TEMPLATE_NVS_230V,
  'ebl-retrofit': TEMPLATE_EBL_RETROFIT,
  'powerstation-hybrid': TEMPLATE_POWERSTATION_HYBRID,
  // Deep-Link-Aliasse (Ratgeber, SEO-Text unter dem Planer, Foren-Links):
  // Dieselben Pläne unter den Namen, unter denen sie verlinkt werden.
  wochenende: TEMPLATE_MINIMALIST,
  'wochenend-camper': TEMPLATE_MINIMALIST,
  'ladebooster-solar': TEMPLATE_KASTENWAGEN,
  'autarker-kastenwagen': TEMPLATE_KASTENWAGEN,
  'winter-autark': TEMPLATE_AUTARK,
  'grosses-autark-setup': TEMPLATE_AUTARK,
  '24v': TEMPLATE_AUTARK_24V,
  '24v-autark': TEMPLATE_AUTARK_24V,
  '48v': TEMPLATE_AUTARK_48V,
  'expedition-48v': TEMPLATE_AUTARK_48V,
  '48v-autark': TEMPLATE_AUTARK_48V,
  nvs: TEMPLATE_NVS_230V,
  netzvorrangschaltung: TEMPLATE_NVS_230V,
  ebl: TEMPLATE_EBL_RETROFIT,
  'schaudt-ebl': TEMPLATE_EBL_RETROFIT,
  powerstation: TEMPLATE_POWERSTATION_HYBRID,
  ecoflow: TEMPLATE_POWERSTATION_HYBRID,
};

export { PLANNER_TEMPLATES };

/**
 * Vorlage des ersten Starts. Wer noch keinen eigenen Plan gespeichert hat,
 * sieht dieses komplett verkabelte Setup statt einer leeren Fläche — Kabel,
 * Querschnitte und Bauteile sind sofort anklick- und änderbar.
 */
export const STARTER_TEMPLATE_ID = 'kastenwagen';

/** Löst einen `?template=`-Wert (Kennung oder Alias, beliebige Schreibung) auf. */
export function resolvePlannerTemplateId(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return null;
  for (const template of PLANNER_TEMPLATES) {
    if (template.id === normalized || template.aliases.includes(normalized)) return template.id;
  }
  // Kanonische Kennungen der älteren Vorlagen bleiben gültig (Bestandslinks).
  return normalized in TEMPLATES_DICT ? normalized : null;
}

/** Liest die gewünschte Vorlage aus einem Query-String (`?template=…`). */
export function templateIdFromSearch(search: string): string | null {
  return resolvePlannerTemplateId(new URLSearchParams(search).get('template'));
}

/**
 * Darf die leere Fläche durch das Beispiel-Setup ersetzt werden? Nur, wenn
 * weder ein persistierter Plan existiert noch ein Deep-Link einen anderen
 * Plan bringt — ein gespeicherter (auch bewusst geleerter) Plan ist eine
 * Nutzerentscheidung und wird nie überschrieben.
 */
export function shouldLoadStarterPlan(input: {
  hasPersistedPlan: boolean;
  nodeCount: number;
  waterNodeCount: number;
  hasEntryPlan: boolean;
}): boolean {
  return (
    !input.hasPersistedPlan && !input.hasEntryPlan && input.nodeCount === 0 && input.waterNodeCount === 0
  );
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry === undefined) continue;
      out[key] = canonicalizeValue(entry);
    }
    return out;
  }
  return value;
}

/**
 * Kontrollierte Positionsanker des automatischen Starter-Layouts.
 *
 * Nur die eigenen Layout-Läufe eines unveränderten Starters setzen diese
 * Koordinaten (`stampStarterAutoLayoutAnchor`). Jede manuelle Bewegung eines
 * Bauteils ändert `node.position`, ohne den Anker zu aktualisieren — dadurch
 * weicht `position` deterministisch vom Anker ab und der Plan gilt ab dem
 * ersten bewegten Knoten als eigener Nutzerplan (ohne Knoten-Zählheuristik).
 */
const STARTER_ANCHOR_X_KEY = 'starterAutoLayoutX';
const STARTER_ANCHOR_Y_KEY = 'starterAutoLayoutY';

const roundPositionCoord = (value: number | undefined): number => Math.round((value ?? 0) * 100) / 100;

function stripStarterAutoLayoutFields(raw: Record<string, unknown>): Record<string, unknown> {
  const out = { ...raw };
  delete out.designator;
  delete out[STARTER_ANCHOR_X_KEY];
  delete out[STARTER_ANCHOR_Y_KEY];
  return out;
}

/**
 * Stempelt die vom automatischen Layout vergebenen Koordinaten als
 * kontrollierten Starter-Anker in `node.data`. Darf ausschließlich aufgerufen
 * werden, wenn der Plan VOR dem Layout-Lauf nachweislich ein unveränderter
 * Starter war.
 */
export function stampStarterAutoLayoutAnchor<
  T extends { position: { x: number; y: number }; data?: unknown },
>(nodes: readonly T[]): T[] {
  return nodes.map((node) => {
    const baseData = node.data && typeof node.data === 'object' ? (node.data as Record<string, unknown>) : {};
    return {
      ...node,
      data: {
        ...baseData,
        [STARTER_ANCHOR_X_KEY]: roundPositionCoord(node.position.x),
        [STARTER_ANCHOR_Y_KEY]: roundPositionCoord(node.position.y),
      },
    };
  });
}

/**
 * Entfernt eventuell vorhandene Starter-Layout-Anker aus `node.data` (z. B.
 * wenn ein Layout auf einem bereits manuell bearbeiteten Plan läuft).
 */
export function clearStarterAutoLayoutAnchor<T extends { data?: unknown }>(nodes: readonly T[]): T[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (!node.data || typeof node.data !== 'object') return node;
    const record = node.data as Record<string, unknown>;
    if (!(STARTER_ANCHOR_X_KEY in record) && !(STARTER_ANCHOR_Y_KEY in record)) return node;
    changed = true;
    const copy = { ...record };
    delete copy[STARTER_ANCHOR_X_KEY];
    delete copy[STARTER_ANCHOR_Y_KEY];
    return { ...node, data: copy };
  });
  return changed ? next : [...nodes];
}

/**
 * Inhalts-Fingerprint eines Plans (H5): vergleicht nicht nur IDs, sondern
 * Bauteil-Typen, Positionen und fachliche Datenwerte — ignoriert aber reine
 * Laufzeit-/Messfelder von React Flow (`measured`, `selected`, `internals`, …)
 * sowie darstellungsinterne Kennungen (`designator`, Layout-Anker).
 */
export function planFingerprint(
  nodes: readonly {
    id: string;
    type?: string;
    position?: { x: number; y: number };
    data?: unknown;
  }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[]
): string {
  const normNodes = [...nodes]
    .map((node) => {
      const rawData =
        node.data && typeof node.data === 'object'
          ? stripStarterAutoLayoutFields(node.data as Record<string, unknown>)
          : {};
      return {
        id: node.id,
        type: node.type ?? null,
        x: roundPositionCoord(node.position?.x),
        y: roundPositionCoord(node.position?.y),
        data: canonicalizeValue(rawData),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const normEdges = [...edges]
    .map((edge) => ({
      id: edge.id,
      source: edge.source ?? '',
      target: edge.target ?? '',
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      data: canonicalizeValue(
        edge.data && typeof edge.data === 'object' ? (edge.data as Record<string, unknown>) : {}
      ),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({ nodes: normNodes, edges: normEdges });
}

let cachedStarterFingerprint: string | null = null;
function starterPlanFingerprint(): string {
  if (cachedStarterFingerprint === null) {
    cachedStarterFingerprint = planFingerprint(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges);
  }
  return cachedStarterFingerprint;
}

/**
 * Der Starter sieht seit dem Auftrag „Vorlagen wie nach Automatisch verbinden“
 * nicht mehr wie `TEMPLATE_KASTENWAGEN` aus, sondern wie dessen Rohgraph nach
 * AutoWire **und** ELK-Struktur. Diese Karte wird nicht von Hand gepflegt: Das
 * Layout rechnet mit gemessenen Kartenmaßen (`nodeHeight`/`nodeWidth` aus der
 * Render-Geometrie) und genau den Maßen, die `applyAdvancedLayout` im Browser
 * bekommt, wenn der Plan zum ersten Mal sichtbar wird. Die Berechnung ist
 * deterministisch (kein Zufall, keine Zeit), deshalb ist der Fingerprint-Text
 * über Aufrufe hinweg stabil.
 *
 * Erst nach dieser Struktur gilt ein Plan als „unveränderter Starter“; ein
 * Zwischenstand während der Messung darf nicht als Starter zählen (sonst
 * würde ein Benutzerplan ohne Rückfrage ersetzt).
 */
function topologyAndDataFingerprint(
  nodes: readonly {
    id: string;
    type?: string;
    data?: unknown;
  }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[]
): string {
  const normNodes = [...nodes]
    .map((node) => {
      const rawData =
        node.data && typeof node.data === 'object'
          ? stripStarterAutoLayoutFields(node.data as Record<string, unknown>)
          : {};
      return {
        id: node.id,
        type: node.type ?? null,
        data: canonicalizeValue(rawData),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const normEdges = [...edges]
    .map((edge) => ({
      id: edge.id,
      source: edge.source ?? '',
      target: edge.target ?? '',
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      data: canonicalizeValue(
        edge.data && typeof edge.data === 'object' ? (edge.data as Record<string, unknown>) : {}
      ),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({ nodes: normNodes, edges: normEdges });
}

type StarterStructuredPlan = { nodes: Node[]; edges: Edge<CableEdgeData>[] };
let cachedStarterWired: StarterStructuredPlan | null = null;
let cachedStarterStructured: StarterStructuredPlan | null = null;
const rememberedStarterEdgeFingerprints = new Set<string>();
type StarterRouteLengthProvider = (
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[]
) => ReadonlyMap<string, number>;
let starterRouteLengthProvider: StarterRouteLengthProvider | null = null;

export function registerStarterRouteLengthProvider(provider: StarterRouteLengthProvider): void {
  starterRouteLengthProvider = provider;
}

export function computeStarterRouteLengthsPx(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[]
): ReadonlyMap<string, number> {
  return starterRouteLengthProvider ? starterRouteLengthProvider(nodes, edges) : new Map();
}

export function rememberStarterAutoLayoutEdges(
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[]
): void {
  const wired = getStarterWiredPlan();
  rememberedStarterEdgeFingerprints.add(topologyAndDataFingerprint(wired.nodes, edges));
}

function getStarterWiredPlan(): StarterStructuredPlan {
  if (!cachedStarterWired) {
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges);
    cachedStarterWired = wired ? { nodes: wired.nodes, edges: wired.edges } : TEMPLATE_KASTENWAGEN;
  }
  return cachedStarterWired;
}

/**
 * Erzeugt den strukturierten Starter-Graphen: derselbe Pfad wie
 * `applyTemplate` im Store (performAutoWiring) plus ELK/Dagre-Layout mit den
 * gemessenen Ersatzmaßen. Exportiert, damit Tests und der E2E-Vertrag dieselbe
 * Funktion benutzen statt einer zweiten Kopie der Logik.
 */
export async function buildStructuredStarterPlan(): Promise<StarterStructuredPlan> {
  if (cachedStarterStructured) return cachedStarterStructured;
  const { applyAdvancedLayout } = await import('../../lib/planner/routingV2Adapter');
  const source = getStarterWiredPlan();
  const sized = source.nodes.map((node) => {
    const size = getNodeLayoutSize(node);
    return { ...node, measured: { width: size.width, height: size.height } };
  });
  const layout = await applyAdvancedLayout(sized, source.edges, 'LR');
  const anchoredNodes = stampStarterAutoLayoutAnchor(layout.nodes);
  const routeLengthsPx = computeStarterRouteLengthsPx(anchoredNodes, layout.edges);
  const sizedEdges = resizeAutoWiredEdgesForRoutedLengths(anchoredNodes, layout.edges, routeLengthsPx);
  cachedStarterStructured = { nodes: anchoredNodes, edges: sizedEdges };
  return cachedStarterStructured;
}

/**
 * Ist der aktuelle Plan noch das unveränderte Beispiel-Setup? Dann ist er
 * kein eigener Plan: Ersetzen oder Leeren braucht keine Rückfrage. Sobald ein
 * Wert, eine Position oder eine Leitung geändert wurde (z. B. Batterie auf
 * 300 Ah oder ein einzelnes Bauteil verschoben, H5), gilt er als eigener Plan
 * und wird geschützt.
 */
export function isStarterPlan(
  nodes: readonly {
    id: string;
    type?: string;
    position?: { x: number; y: number };
    data?: unknown;
  }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[],
  options?: { layoutPending?: boolean }
): boolean {
  // Drei deterministische Stände desselben unveränderten Beispiels:
  // 1) Rohvorlage (vor AutoWire, z. B. `restoreFirstVisit` oder Unit-Tests),
  // 2) AutoWire-Zwischenstand direkt aus `applyTemplate` vor Abschluss des
  //    initialen ELK-Laufs (`options.layoutPending === true` oder Testumgebung
  //    ohne explizites `layoutPending: false`), exakt an den Rohpositionen,
  // 3) Automatisch gelayouteter Starter (ELK/Dagre): Topologie und alle
  //    fachlichen Daten stimmen exakt mit dem verdrahteten Starter überein UND
  //    jeder einzelne Knoten steht exakt auf seinem vom automatischen Layout
  //    gestempelten Positionsanker (bzw. dem kanonischen Struktur-Fingerprint).
  //    Jede manuelle Verschiebung — egal ob 1 Knoten, die Hälfte oder alle —
  //    verändert `node.position` gegenüber dem Anker und invalidiert sofort.
  if (isRawStarterPlan(nodes, edges)) return true;
  const wired = getStarterWiredPlan();
  if (nodes.length !== wired.nodes.length || edges.length !== wired.edges.length) return false;
  if (planFingerprint(nodes, edges) === wiredFingerprint(wired)) {
    return options?.layoutPending !== false;
  }
  const structured = cachedStarterStructured;
  if (structured && planFingerprint(nodes, edges) === structuredFingerprint(structured)) {
    return true;
  }
  return hasAnchoredStarterAutoLayout(nodes, edges, wired);
}

function hasAnchoredStarterAutoLayout(
  nodes: readonly { id: string; type?: string; position?: { x: number; y: number }; data?: unknown }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[],
  wired: StarterStructuredPlan
): boolean {
  for (const node of nodes) {
    if (!node.position || !node.data || typeof node.data !== 'object') return false;
    const record = node.data as Record<string, unknown>;
    const anchorX = record[STARTER_ANCHOR_X_KEY];
    const anchorY = record[STARTER_ANCHOR_Y_KEY];
    if (typeof anchorX !== 'number' || !Number.isFinite(anchorX)) return false;
    if (typeof anchorY !== 'number' || !Number.isFinite(anchorY)) return false;
    if (
      roundPositionCoord(node.position.x) !== roundPositionCoord(anchorX) ||
      roundPositionCoord(node.position.y) !== roundPositionCoord(anchorY)
    ) {
      return false;
    }
  }
  const actualFingerprint = topologyAndDataFingerprint(nodes, edges);
  if (actualFingerprint === wiredTopologyFingerprint(wired)) return true;
  if (rememberedStarterEdgeFingerprints.has(actualFingerprint)) return true;
  if (
    cachedStarterStructured &&
    actualFingerprint === topologyAndDataFingerprint(wired.nodes, cachedStarterStructured.edges)
  ) {
    return true;
  }
  if (!starterRouteLengthProvider) return false;
  const routedNodes = nodes.map((node) => {
    const existing = node as Node;
    const size = getNodeLayoutSize(existing);
    return {
      ...existing,
      measured: existing.measured ?? { width: size.width, height: size.height },
    };
  });
  const routeLengthsPx = starterRouteLengthProvider(routedNodes, wired.edges);
  const resizedWiredEdges = resizeAutoWiredEdgesForRoutedLengths(routedNodes, wired.edges, routeLengthsPx);
  return actualFingerprint === topologyAndDataFingerprint(wired.nodes, resizedWiredEdges);
}

/**
 * Prüft synchron (ohne ELK-Import), ob der Plan exakt die Topologie und Daten
 * des verdrahteten Starters trägt, aber keine Positionsanker
 * (`starterAutoLayoutX`/`Y`) besitzt — also ein älterer, vor Einführung der
 * Anker gespeicherter Starter-Plan sein könnte.
 */
export function isUnanchoredStarterTopology(
  nodes: readonly { id: string; type?: string; position?: { x: number; y: number }; data?: unknown }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[]
): boolean {
  const wired = getStarterWiredPlan();
  if (nodes.length !== wired.nodes.length || edges.length !== wired.edges.length) return false;
  if (topologyAndDataFingerprint(nodes, edges) !== wiredTopologyFingerprint(wired)) return false;
  return nodes.every((node) => {
    if (!node.data || typeof node.data !== 'object') return true;
    const record = node.data as Record<string, unknown>;
    return !(STARTER_ANCHOR_X_KEY in record) && !(STARTER_ANCHOR_Y_KEY in record);
  });
}

function isRawStarterPlan(
  nodes: readonly { id: string; type?: string; position?: { x: number; y: number }; data?: unknown }[],
  edges: readonly {
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }[]
): boolean {
  const starter = TEMPLATE_KASTENWAGEN;
  if (nodes.length !== starter.nodes.length || edges.length !== starter.edges.length) return false;
  return planFingerprint(nodes, edges) === starterPlanFingerprint();
}

let cachedWiredFingerprint: string | null = null;
function wiredFingerprint(plan: StarterStructuredPlan): string {
  if (cachedWiredFingerprint === null) {
    cachedWiredFingerprint = planFingerprint(plan.nodes, plan.edges);
  }
  return cachedWiredFingerprint;
}

let cachedWiredTopologyFingerprint: string | null = null;
function wiredTopologyFingerprint(plan: StarterStructuredPlan): string {
  if (cachedWiredTopologyFingerprint === null) {
    cachedWiredTopologyFingerprint = topologyAndDataFingerprint(plan.nodes, plan.edges);
  }
  return cachedWiredTopologyFingerprint;
}

let cachedStructuredFingerprint: string | null = null;
function structuredFingerprint(plan: StarterStructuredPlan): string {
  if (cachedStructuredFingerprint === null) {
    cachedStructuredFingerprint = planFingerprint(plan.nodes, plan.edges);
  }
  return cachedStructuredFingerprint;
}

/**
 * Wärmt den strukturierten Starter-Fingerprint vor, sobald der Planer läuft.
 * `isStarterPlan` bleibt synchron (viele Aufrufer lesen es im Render); dieser
 * Aufruf füllt den Cache im Hintergrund, damit die erste Prüfung im
 * Einstiegs-Hook bereits den strukturierten Stand kennt.
 */
export async function primeStarterPlanFingerprint(): Promise<void> {
  try {
    const plan = await buildStructuredStarterPlan();
    structuredFingerprint(plan);
  } catch {
    // Kein Layout möglich (z. B. Testumgebung ohne ELK-CJS): Der Rohstand
    // bleibt die gültige Referenz — kein stiller Fehler im Renderpfad.
  }
}
