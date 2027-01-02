import { type ResizeDragEvent, type Node, type NodeProps } from '@xyflow/react';
import type { DcdcControlSignal } from '../../lib/alternator';
import type { ElectroblockShuntRouting, ElectroblockTrennrelaisMode } from '../../lib/domain/electroblock';
import type { InverterLoadCategory } from '../../lib/inverterSizing';
import type { FuseType } from '../../lib/shortCircuit';
import type { LoadClass } from '../../lib/verify/types';
import type { BoilerHeatSource, WaterPipeType } from '../../lib/water';

/**
 * Typmodell der Planer-Nodes (AGENTS.md M6-3).
 *
 * Drei Schichten:
 *  1. `CommonNodeData` — Felder, die jedes Bauteil haben darf; bewusst OHNE
 *     `any`-Index-Signatur. Unbekannte Felder sind `unknown` und müssen erst
 *     deklariert oder explizit gecastet werden (kein stilles any-Durchsickern).
 *  2. Pro Bauteil-Typ eine präzise Schnittstelle (BatteryNodeData, …).
 *  3. `NodeDataRegistry` + `PlannerNode` als diskriminierte Union: Das
 *     Node-Feld `type` wählt die Datenform — `TypedNode<'battery'>.data`
 *     ist `BatteryNodeData`, nicht `any`.
 *
 * Warum das `data`-Objekt selbst keinen `type`-Tag trägt: React Flow hält den
 * Typ auf dem Node (`node.type`), nicht in `node.data`; ein Duplikat in der
 * Datenform würde die Persistenz (localStorage) aufblähen und driften können.
 */

/** JSON-sicherer Feldwert, wie er in Persistenz und Auto-Wire-Patches vorkommt. */
export type NodeDataValue = string | number | boolean | string[] | undefined | null;

/** Partieller Schreibsatz für `updateNodeData` / Inspector-Updates. */
export type NodeDataPatch = Record<string, NodeDataValue>;

/**
 * Basis aller Node-Daten. Der Index auf `unknown` ist die Persistenzgrenze:
 * importierte/ältere Pläne können beliebigere Keys enthalten; Zugriff auf ein
 * nicht deklariertes Feld liefert `unknown` und zwingt zur bewussten Engstelle.
 */
export interface CommonNodeData {
  /** Anzeigename auf der Karte. */
  label?: string;
  /** Leistung in Watt (Verbraucher, Solarmodul, Wechselrichter…). */
  watts?: number;
  /** 230-V-Verbraucher, die dauerhaft gleichzeitig laufen (Inverter-Auslastung). */
  concurrentDevices?: string[];
  /** Dauerleistung des Wechselrichters in W. */
  continuousPower?: number;
  /**
   * Eindeutige Anlagenkennung im Plan (G1, G1.2, …). Anzeige, keine Normvorgabe.
   * Vorlagen und die Migration setzen sie, damit ein Plan auch ohne Canvas-Kontext
   * keine doppelten Kürzel trägt.
   */
  designator?: string;
  /**
   * Kontrollierter Anker der automatisch berechneten Starter-Position.
   * Gesetzt ausschließlich durch den initialen Vorlagen-Strukturlauf, damit
   * jede spätere manuelle Positionsänderung deterministisch vom Auto-Layout
   * unterschieden wird.
   */
  starterAutoLayoutX?: number;
  starterAutoLayoutY?: number;
  /** Optionale Kennung eines Hardware-Presets aus dem Bauteilkatalog. */
  presetId?: string;
  /** Herstellername bei vorbelegten Hardware-Modellen (z. B. Victron Energy). */
  manufacturer?: string;
  /** Modellbezeichnung bei vorbelegten Hardware-Modellen (z. B. SmartSolar MPPT 100/30). */
  model?: string;
  [key: string]: unknown;
}

export interface BatteryNodeData extends CommonNodeData {
  capacity?: number;
  chemistry?: string;
  /**
   * Explizite Rolle im Verbund (AUDIT AUTO-003): gewinnt über die
   * Label-Heuristik („start…" = Starterbatterie). 'house' verhindert,
   * dass ein umbenannter Akku still zur Starterbatterie wird.
   */
  role?: 'starter' | 'house';
  nominalVoltage?: number;
  hasInternalBms?: boolean;
  hasExternalBms?: boolean;
  bmsContinuousDischarge?: number;
  bmsPeakDischarge?: number;
  bmsContinuousCharge?: number;
  /** AUDIT DOM-002: Batterie-Innenwiderstand (mΩ, Datenblatt) — treibt die Kurzschluss-Schätzung. */
  internalResistance?: number;
  /** DOM-002-Nachpflege: Peukert-Exponent (k ≥ 1, Datenblatt) — schlägt den Chemie-Faustwert. */
  peukertExponent?: number;
  /**
   * V2-Bankmodell (`lib/electricalGraph/batteryBank.ts`): Zugehörigkeit zu
   * einer Batteriebank. Ohne Angabe ist jede Batterie ihre eigene Gruppe —
   * zwei Akkus gleicher Spannung sind AUSDRÜCKLICH nicht automatisch parallel.
   */
  bankId?: string;
  /** Verschaltung der Bank. Fehlt sie bei mehreren Akkus: Rückfrage statt Annahme. */
  bankTopology?: 'single' | 'series' | 'parallel' | 'series-parallel';
  /** Stränge in Reihe (nur `series-parallel`). */
  bankSeries?: number;
  /** Parallele Stränge (nur `series-parallel`). */
  bankParallel?: number;
  /** Nennstrom der Lichtmaschine in A (nur bei Starterbatterie relevant). */
  alternatorAmps?: number;
  /** Fahrzeug-Grundlast in A (Default 20 A, falls nicht eingetragen). */
  vehicleBaseLoadAmps?: number;
  /** Intelligente Euro-6-Lichtmaschine (erfordert D+ oder IGN am Ladebooster). */
  smartAlternator?: boolean;
}

export interface PowerstationNodeData extends CommonNodeData {
  /** Speicherkapazität in Wh laut Datenblatt (z. B. 2048 Wh). */
  capacityWh?: number;
  /** Zellchemie (LiFePO4, AGM, Gel, Blei). */
  chemistry?: string;
  /** Interne bzw. 12-V-Ausgangs-Nennspannung in V (Standard: 12,8 V). */
  nominalVoltage?: number;
  /** Maximal zulässige PV-Eingangsspannung (Voc,max) in V. */
  maxPvVoltage?: number;
  /** Maximal zulässiger PV-Kurzschlussstrom (Isc,max) in A. */
  maxPvIsc?: number;
  /** Maximaler DC-Ladeeingangsstrom in A (z. B. 50 A über Alternator Charger). */
  maxDcInAmps?: number;
  /** Maximal zulässiger Dauerstrom am geregelten 12-V-DC-Ausgang in A (z. B. 30 A). */
  maxDcOutAmps?: number;
  /** Kurzzeitige AC-Spitzenleistung (Surge) in W. */
  surgePower?: number;
  /** Leerlaufverbrauch (AC-Wechselrichter aktiv) in W. */
  idleWatts?: number;
  /** Wechselrichter-Wirkungsgrad in Prozent (Standard: 85 %). */
  efficiency?: number;
  /** N-PE-Erdungsbezug im Inselbetrieb ('never' = portables IT-Netz ohne PE). */
  neutralEarthBond?: 'always' | 'dynamic' | 'never';
  /** Integrierter Fehlerstrom-Schutzschalter (FI/RCD). */
  hasRcd?: boolean;
  /** Typ eines integrierten FI/RCD. */
  rcdType?: 'AC' | 'A' | 'F' | 'B';
  /** Herstellerbeleg für fehlende glatte Gleichfehlerströme. */
  rcdProofNoSmoothDc?: boolean;
  /** Integrierte Netzvorrangschaltung / EPS-Bypass. */
  hasTransferSwitch?: boolean;
  /** Zulässiger Schaltstrom des integrierten Transferschalters in A. */
  transferSwitchAmps?: number;
  /** Maximaler AC-Landstrom-Eingangsstrom in A. */
  acInputLimitAmps?: number;
  /** Interner AC-Ladestrom auf Batteriespannung in A. */
  chargerAmps?: number;
  /** Wirkungsgrad des internen AC-Ladegeräts in Prozent (Standard: 90 %). */
  chargerEfficiency?: number;
  /** Tägliche AC-Leerlauf-/Betriebsstunden. */
  hours?: number;
  /** Tägliche Landstrom-Ladedauer in h/Tag. */
  shoreHours?: number;
  /** Speisende 230-V-Landstromquelle am AC-Eingang. */
  acSourceId?: string;
}

export interface ConsumerNodeData extends CommonNodeData {
  /** Nutzung in Stunden pro Tag. */
  hours?: number;
  /** Lastklasse für das Spannungsfall-Budget (`lib/verify/physics.ts`). */
  loadClass?: LoadClass;
  /** Dauerplus vor Hauptschalter: bleibt bei geöffnetem Batterie-Hauptschalter versorgt. */
  unswitched?: boolean;
}

export interface Consumer230VNodeData extends CommonNodeData {
  hours?: number;
  /** Lastklasse für das Spannungsfall-Budget (`lib/verify/physics.ts`). */
  loadClass?: LoadClass;
  /** Optionale Lastkategorie für die Wechselrichter-Anlaufstrom-Prüfung (1× bis 5×). */
  loadCategory?: InverterLoadCategory;
  /** Optionale benutzerdefinierte Überschreibung des Anlauffaktors (1…10). */
  surgeMultiplier?: number;
  /**
   * V2-AC-Modell (`lib/electricalGraph/acSystem.ts`): ID der speisenden
   * 230-V-Quelle. Pflicht, sobald der Plan mehrere Quellen hat — vorher
   * entschied `inverters.at(0)`, also die Reihenfolge im Knoten-Array.
   */
  acSourceId?: string;
}

export interface SolarNodeData extends CommonNodeData {
  /**
   * @deprecated Legacy-Feld für gespeicherte Altpläne. Kanonisch ist `vmp`;
   * neue Edits schreiben `vmp` und löschen `voltage`.
   */
  voltage?: number;
  /**
   * Kanonische MPP-Betriebsspannung Vmp bei STC (25 °C) laut Datenblatt.
   * Fehlt der Wert, fällt `solarVmpOf` auf Legacy `voltage` und anschließend
   * auf `VDE_SOLAR_VMP_VOLTAGE` (18 V) zurück.
   */
  vmp?: number;
  amps?: number;
  /**
   * Leerlaufspannung Voc bei STC (25 °C) laut Datenblatt — Basis der
   * Kalt-Voc-Berechnung (ELE-007). Ohne Wert wird das MPPT-Voc-Fenster
   * nicht geprüft, sondern der Datenblattwert angefordert.
   */
  voc?: number;
  /** Kurzschlussstrom Isc laut Datenblatt (ELE-007). Fehlt: Schätzung 1,25 × Imp. */
  isc?: number;
  /**
   * Temperaturkoeffizient der Voc als **Bruch pro Kelvin** (negativ,
   * z. B. −0.0035 = −0,35 %/K). Default ohne Datenblatt:
   * `SOLAR_VOC_TEMP_COEFF_PER_KELVIN` = −0,0035 (schlechtester typischer
   * c-Si-Wert).
   *
   * AUDIT S1: Die Einheit war doppeldeutig — dieses Feld war als „%/K"
   * dokumentiert, `lib/solar.ts` rechnete aber mit einem Bruch, und der
   * Inspektor schrieb den Prozentwert unverändert hinein. Ein 22-V-Panel
   * ergab damit 368,5 V Kalt-Voc statt 25,5 V (Faktor 14,5 auf eine
   * Sicherheitsprüfung). Kanonisch ist jetzt der Bruch; der Inspektor
   * rechnet %/K ↔ Bruch an seiner Grenze um, und
   * `solarTempCoefficientPerKelvin` normalisiert Altdaten beim Lesen.
   */
  tempCoefficient?: number;
}

export interface ChargerNodeData extends CommonNodeData {
  amps?: number;
  /** Wirkungsgrad in Prozent. */
  efficiency?: number;
}

export type MpptControllerNodeData = ChargerNodeData & {
  /**
   * Maximal zulässige PV-Eingangsspannung (Voc,max) des MPPT — Basis der
   * Kalt-Voc-Fensterprüfung (ELE-007). Ohne Wert keine Prüfung.
   */
  maxPvVoltage?: number;
  /**
   * Maximal zulässiger PV-Kurzschlussstrom (Isc,max) am MPPT-Eingang in A.
   * Ohne Wert bleibt die PV-Isc-Prüfung unbewertet (Regel M).
   */
  maxPvIsc?: number;
  /**
   * Mindest-Spannungsabstand über der Batteriespannung zum Ladestart in V
   * (Standard: 5 V, z. B. Victron MPPT: Vpv ≥ Vbat + 5 V).
   */
  startupVoltageOffset?: number;
};
export type DcdcChargerNodeData = ChargerNodeData & {
  /** Nenn-Ausgangsspannung des DC-DC-Wandlers in V (z. B. 12, 24 oder 48 V) für batterielose Ausgangsinseln. */
  outputVoltageV?: number;
  /** Tägliche Fahr-/Betriebsdauer des Ladeboosters in h/Tag (Standard: 0). */
  hours?: number;
  /** Steuersignal zur Motorlauferkennung ('dplus' | 'ign' | 'voltage' | 'none'). */
  controlSignal?: DcdcControlSignal;
  /** Hersteller-/Preset-Hinweis zur D+- bzw. IGN-Anforderung. */
  dplusRequirement?: string;
};
export type AcBatteryChargerNodeData = ChargerNodeData & {
  /** Speisende 230-V-Quelle (s. `Consumer230VNodeData.acSourceId`). */
  acSourceId?: string;
  /** Tägliche Landstrom-Ladedauer in h/Tag (Standard: 0). */
  hours?: number;
};

export interface BusbarNodeData extends CommonNodeData {
  role?: 'positive' | 'negative' | 'dual';
  /** Nennstrom der Schiene in A. */
  rating?: number;
  /** Integrierte Abgangssicherungen (z. B. Lynx Distributor / Sicherungsverteiler). */
  fused?: boolean;
  /** Anzahl der integrierten Sicherungsplätze (z. B. 4 beim Lynx Distributor). */
  fuseSlots?: number;
  /** Standard-Nennstrom der integrierten Abgangssicherungen in A. */
  branchFuseRating?: number;
  /** Bauform der integrierten Abgangssicherungen (z. B. mega, midi, ato). */
  fuseType?: FuseType;
  /** Abschaltvermögen (AIC) in A laut Produktdatenblatt — überschreibt den Bauform-Anker. */
  fuseBreakingCapacity?: number;
  /** Maximale DC-Nennspannung (V) laut Produktdatenblatt — überschreibt die Bauform-Spannungsgrenze. */
  fuseMaxVoltageV?: number;
}

export interface FusedBusbarNodeData extends CommonNodeData {
  /** Dauerstrom-Belastbarkeit der integrierten Sammelschiene in A (z. B. 1000 A beim Lynx Distributor). */
  rating?: number;
  slot1Rating?: number;
  slot1FuseType?: FuseType;
  slot1Label?: string;
  slot1MaxVoltageV?: number;
  slot1BreakingCapacityA?: number;
  slot2Rating?: number;
  slot2FuseType?: FuseType;
  slot2Label?: string;
  slot2MaxVoltageV?: number;
  slot2BreakingCapacityA?: number;
  slot3Rating?: number;
  slot3FuseType?: FuseType;
  slot3Label?: string;
  slot3MaxVoltageV?: number;
  slot3BreakingCapacityA?: number;
  slot4Rating?: number;
  slot4FuseType?: FuseType;
  slot4Label?: string;
  slot4MaxVoltageV?: number;
  slot4BreakingCapacityA?: number;
}

export interface FuseNodeData extends CommonNodeData {
  /** Auslösestrom der Sicherung in A. */
  rating?: number;
  /** Sicherungs-Bauform für die Abschaltvermögens-Prüfung (`lib/shortCircuit.ts`). */
  fuseType?: FuseType;
  /** Konventioneller Auslösestrom I₂ in A laut Produktdatenblatt (IEC 60364-4-43). */
  i2A?: number;
  /** Abschaltvermögen (AIC) in A laut Produktdatenblatt — überschreibt den Bauform-Anker. */
  fuseBreakingCapacity?: number;
  /** Maximale DC-Nennspannung (V) laut Produktdatenblatt — überschreibt die Bauform-Spannungsgrenze. */
  fuseMaxVoltageV?: number;
}

export interface MainSwitchNodeData extends CommonNodeData {
  /** Zulässiger Dauerstrom des Batterie-Hauptschalters in A. */
  rating?: number;
}

export interface ShuntNodeData extends CommonNodeData {
  /** Zulässiger Dauerstrom des Batteriemonitors / Shunts in A (z. B. 300 A oder 500 A). */
  rating?: number;
}
// Massepunkt führt keine über die Basis hinaus deklarierten Felder; eigener Alias hält die Registry explizit.
export type GroundNodeData = CommonNodeData;

/** AUDIT AC-001: Wechselrichter-Daten — FI am AC-Ausgang ist pflegbar. */
export interface InverterNodeData extends CommonNodeData {
  /** Dauerleistung in W (Basis der DC-Eingangsstrom-Berechnung, ELE-006). */
  continuousPower?: number;
  /** Ausgelegte DC-Eingangsspannung des Wechselrichters in V (z. B. 12, 24, 48). */
  systemVoltageV?: number;
  /** Nennspannung für die Bordnetzebenen-Prüfung (`resolveComponentConstraints`). */
  nominalVoltage?: number;
  /** Optionaler Wechselrichter-Wirkungsgrad in Prozent (wenn konfiguriert). */
  efficiency?: number;
  /** Kurzzeitige Spitzenleistung (Anlaufstrom/Surge) des Wechselrichters in W. */
  surgePower?: number;
  /** Eigenverbrauch / Leerlaufaufnahme des Wechselrichters im Betrieb in W (M3). */
  idleWatts?: number;
  /** Tägliche Einschaltdauer des Wechselrichters in h/Tag (Standard: aktive 230-V-Zeit bzw. 24 h). */
  hours?: number;
  /** Vorhandensein eines FI/LS (RCD ≤ 30 mA) im AC-Ausgangskreis. */
  hasRcd?: boolean;
  /**
   * Fehlerstromtyp des integrierten FI/LS. Fehlt der Wert, bleibt der Typ
   * unbekannt (RCD-002 meldet UNPROVABLE, statt Typ A zu unterstellen).
   */
  rcdType?: 'AC' | 'A' | 'F' | 'B';
  /**
   * Herstellernachweis: Der Wechselrichter erzeugt keine glatten
   * Gleichfehlerströme. Damit ist Typ A/F für den integrierten FI belegt;
   * ohne Nachweis bleibt Typ A/F eine offene Lücke.
   */
  rcdProofNoSmoothDc?: boolean;
  /**
   * Interner N-PE-Erdungsschlüssel des Wechselrichters im Inselbetrieb laut
   * Datenblatt (`lib/verify/protection.ts`, NET-002). Ohne Angabe bleibt der
   * Fehlerschutz bei ≥ 2 Verbrauchern UNVERIFIABLE.
   */
  neutralEarthBond?: 'always' | 'dynamic' | 'never';
  /** Speisende 230-V-Quelle am Landstrom-EINGANG (s. `Consumer230VNodeData.acSourceId`). */
  acSourceId?: string;
  /** Integrierter AC-Ladestrom in A bei Wechselrichter-Ladegerät-Kombi (z. B. MultiPlus 70 A). */
  chargerAmps?: number;
  /** Tägliche Landstrom-Ladezeit des integrierten Ladegeräts in h/Tag (für die Energiebilanz). */
  shoreHours?: number;
  /** Wirkungsgrad des integrierten AC-Ladegeräts in Prozent (z. B. 90). */
  chargerEfficiency?: number;
  /** Integrierte Netzvorrangschaltung / automatischer Transferschalter (ATS). */
  hasTransferSwitch?: boolean;
  /** Belastbarkeit des integrierten Transferschalters in A (z. B. 16 A, 32 A, 50 A). */
  transferSwitchAmps?: number;
  /** Maximaler Landstrom-Eingangsstrom / PowerControl-Limit in A. */
  acInputLimitAmps?: number;
}

/** Eigenständige Netzvorrangschaltung / automatischer Transferschalter (ATS). */
export interface TransferSwitchNodeData extends CommonNodeData {
  /** Nennstrom / Belastbarkeit der Netzvorrangschaltung in A (z. B. 16 A oder 32 A). */
  transferSwitchAmps?: number;
  /** Mechanisch/elektrisch gegeneinander verriegelte Umschaltung (Standard: true). */
  interlocked?: boolean;
}

/** Werks-Elektroblock (EBL, z. B. Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355). */
export interface ElectroblockNodeData extends CommonNodeData {
  /** OEM-Modellbezeichnung (z. B. Schaudt EBL 227). */
  eblModel?: string;
  /** Nenn-Ladestrom des internen 230-V-Ladegeräts in A (z. B. 18 A). */
  amps?: number;
  /** Wirkungsgrad des internen Ladegeräts in Prozent (z. B. 88). */
  efficiency?: number;
  /** Besitzt das EBL ein internes Trennrelais zwischen Starter- und Aufbaubatterie? */
  hasInternalTrennrelais?: boolean;
  /** Ist das interne Trennrelais stillgelegt / gebrückt? */
  trennrelaisDisabled?: boolean;
  /** Betriebsart des internen Trennrelais bei Ladebooster-Umrüstung. */
  trennrelaisMode?: ElectroblockTrennrelaisMode;
  /** Besitzt das EBL einen internen Messshunt? */
  hasInternalShunt?: boolean;
  /** Messgrenze: externer Batteriemonitor oder interner EBL-Shunt. */
  shuntRouting?: ElectroblockShuntRouting;
  /** Speisende 230-V-Quelle am Landstrom-Eingang. */
  acSourceId?: string;
  /** Tägliche Landstrom-Ladedauer in h/Tag. */
  hours?: number;
  /** Dedizierte tägliche Landstrom-Ladezeit des EBL-Laders in h/Tag (für die Energiebilanz). */
  shoreHours?: number;
}

export interface ShorePowerNodeData extends CommonNodeData {
  /** Vorhandensein eines 30-mA-RCD (DIN VDE 0100-721). */
  hasRcd?: boolean;
  /** Fehlerstromtyp des 30-mA-RCD am Landstromanschluss (AC, A, F oder B). */
  rcdType?: 'AC' | 'A' | 'F' | 'B';
  /** Absicherung/Anschlusswert der Landstromdose in A (ELEC-003). */
  rating?: number;
  /** Netzform der Einspeisung; TN-S ist die PEN-freie Fahrzeuganforderung. */
  systemForm?: 'TN-S' | 'TN-C' | 'TT' | 'IT';
  /** Modellierter AC-Verbrauch in A; sonst aus der Last abgeleitet. */
  acCurrentA?: number;
  /**
   * Prospektiver Kurzschlussstrom I_k an der Einspeisestelle in Ampere —
   * angegeben (Verteilungsplan des Stellplatzes/Hafens) oder gemessen
   * (AUDIT N1). Eine Eigenschaft der EINSPEISUNG, nicht der einzelnen
   * Leitung: ohne diesen Wert rechnet `evaluateAcEdgeProtection` den I_k aus
   * der Netzimpedanz-Annahme, und das Abschaltvermögen kann dann nur gegen
   * diese Annahme geprüft werden — die Reichweite dieser Annahme wird am
   * Verdikt ausgewiesen (`breaking-capacity-reach`).
   */
  prospectiveIkA?: number;
}

export interface ConduitNodeData extends CommonNodeData {
  conduitType?: string;
  assignedEdges?: string[];
}

/** Wasser-Bauteile (Frisch-/Abwassertank, Pumpe, Boiler, Mischventil, Entnahmestellen …). */
export interface WaterNodeData extends CommonNodeData {
  /** Farbkodierung: Frisch-, Warm- oder Grauwasser. */
  kind?: WaterPipeType;
  /** Tankvolumen in Litern (Frisch- / Abwassertank). */
  capacityLiters?: number;
  /** Fördermenge der Wasserpumpe in L/min. */
  flowRateLpm?: number;
  /** Abschaltdruck der Wasserpumpe in bar. */
  cutoffPressureBar?: number;
  /** Tägliche Laufzeit in Minuten/Tag (Pumpe oder elektrischer Boiler). */
  dailyDutyMinutes?: number;
  /** Opt-in: Last in die elektrische Energiebilanz übernehmen. */
  syncToEnergyBalance?: boolean;
  /** Boiler-Volumen in Litern. */
  boilerVolumeLiters?: number;
  /** Wärmequelle des Boilers. */
  boilerHeatSource?: BoilerHeatSource;
  /** Maximal zulässiger Betriebsdruck in bar (z. B. Boiler, Druckausgleichsgefäß). */
  maxPressureBar?: number;
  /** Frostschutz-Status (automatisches/manuelles Ablassventil aktiv). */
  frostDrainProtected?: boolean;
}

/** Resize-Callback der Dachplanung. */
export type OnNodeResize = (
  event: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent | ResizeDragEvent,
  params: {
    id: string;
    width: number;
    height: number;
    x?: number;
    y?: number;
    direction?: number[];
  }
) => void;

export interface RoofNodeData extends CommonNodeData {
  width?: number;
  height?: number;
  onNodeResize?: OnNodeResize;
  isInvalid?: boolean;
  isOverlapping?: boolean;
  /** Anzahl der Module in der Reihen (Serienschaltung, strings). */
  rows?: number;
  safeMargins?: {
    front?: number;
    rear?: number;
    left?: number;
    right?: number;
  };
}

export interface RoofSolarNodeData extends RoofNodeData {
  /** Kanonische MPP-Betriebsspannung Vmp bei STC (25 °C) laut Datenblatt (ELE-007). */
  vmp?: number;
  /** Leerlaufspannung Voc bei STC (25 °C) laut Datenblatt (ELE-007). */
  voc?: number;
  /** Kurzschlussstrom Isc laut Datenblatt (ELE-007). */
  isc?: number;
  /** Temperaturkoeffizient der Voc als Bruch pro Kelvin (z. B. −0.0035 = −0,35 %/K). */
  tempCoefficient?: number;
}

/**
 * Registry: Node-Typ → Datenform. Sie ist die einzige Stelle, an der
 * `node.type`-Strings und Daten-Schnittstellen verknüpft werden. Neue
 * Bauteile (components/registry) tragen hier ihren Shape ein.
 */
export interface NodeDataRegistry {
  battery: BatteryNodeData;
  powerstation: PowerstationNodeData;
  busbar: BusbarNodeData;
  fusedBusbar: FusedBusbarNodeData;
  charger: ChargerNodeData;
  conduit: ConduitNodeData;
  consumer: ConsumerNodeData;
  consumer230v: Consumer230VNodeData;
  dcdcCharger: DcdcChargerNodeData;
  acBatteryCharger: AcBatteryChargerNodeData;
  mpptController: MpptControllerNodeData;
  fuse: FuseNodeData;
  mainSwitch: MainSwitchNodeData;
  ground: GroundNodeData;
  inverter: InverterNodeData;
  shorePower: ShorePowerNodeData;
  transferSwitch: TransferSwitchNodeData;
  electroblock: ElectroblockNodeData;
  shunt: ShuntNodeData;
  solar: SolarNodeData;
  roofSolar: RoofSolarNodeData;
  roofWindow: RoofNodeData;
  roofBackground: RoofNodeData;
  freshWaterTank: WaterNodeData;
  grayWaterTank: WaterNodeData;
  pump: WaterNodeData;
  accumulator: WaterNodeData;
  preFilter: WaterNodeData;
  boiler: WaterNodeData;
  mixingValve: WaterNodeData;
  drinkingFilter: WaterNodeData;
  frostDrain: WaterNodeData;
  sink: WaterNodeData;
  shower: WaterNodeData;
}

export type PlannerNodeType = keyof NodeDataRegistry;

/** Datenunion aller registrierten Bauteile. */
export type PlannerNodeData = NodeDataRegistry[PlannerNodeType];

/**
 * Diskriminierte Union: `type` wählt die Datenform.
 * `Omit<Node, 'data'>` hält die React-Flow-Standardfelder bereit.
 */
export type PlannerNode = {
  [K in PlannerNodeType]: Omit<Node, 'data'> & { type: K; data: NodeDataRegistry[K] };
}[PlannerNodeType];

/** Aus der Union auf einen (oder mehrere) Typen herausgeschnittener Node. */
export type TypedNode<K extends PlannerNodeType> = Extract<PlannerNode, { type: K }>;

/**
 * Node, wie ihn Store und UI führen: React-Flow-Node mit Planer-Datenform.
 *
 * React Flow 12 typisiert `Node['data']` als `Record<string, unknown>`
 * (v11: `any`). Ohne diesen Alias wäre jeder Lesezugriff `unknown` und die
 * Inspektoren müssten casten — die Datenform ist aber bekannt.
 */
export type PlannerFlowNode = Node<CommonNodeData>;

/**
 * Props einer Planer-Node-Komponente.
 *
 * React Flow reicht `NodeProps` vollständig durch, unsere Komponenten nutzen
 * davon aber nur `id`, `data` und gelegentlich `selected`/`isConnectable`.
 * Dieser Typ sagt genau das: Pflicht ist, was gebraucht wird, der Rest ist
 * optional. Zwei Vorteile:
 *
 *   1. Die Signatur beschreibt die tatsächliche Abhängigkeit.
 *   2. Tests können eine Node mit `id` und `data` rendern, ohne acht
 *      irrelevante React-Flow-Felder zu erfinden — und werden dadurch
 *      überhaupt erst typprüfbar (siehe tsconfig.tests.json).
 */
export type PlannerNodeProps<TData = CommonNodeData> = Pick<NodeProps, 'id' | 'data'> &
  Partial<Omit<NodeProps, 'id' | 'data'>> & {
    /** Präzise Datenform des registrierten Bauteils statt reactflow-Default. */
    data: TData;
  };
