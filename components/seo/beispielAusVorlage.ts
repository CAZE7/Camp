import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import { isBusbarFused } from '@/lib/domain/connectionPolicy';
import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';
import type { ContentTable, SeoPageContent } from '@/lib/seo/types';

import { TEMPLATES_DICT } from '../planner/templates';

/**
 * Tabellen der Beispielseiten aus den Planer-Vorlagen.
 *
 * Beschriftungen sind Redaktion, Zahlen kommen aus dem Graphen. Fehlt eine
 * Kante oder ein Bauteil in der Zuordnung, wirft die Funktion — still eine
 * Zeile wegzulassen würde einen geänderten Plan als vollständig ausgeben.
 */

export type BeispielVorlageId =
  | 'minimalist'
  | 'kastenwagen'
  | 'autark'
  | 'autark-24v'
  | 'autark-48v'
  | 'nvs-230v'
  | 'ebl-retrofit'
  | 'powerstation-hybrid';

const NODE_ORDER = [
  'battery-1',
  'ps-1',
  'ground-1',
  'starter-1',
  'shore-1',
  'solar-1',
  'charger-1',
  'charger-2',
  'dcdc-1',
  'ac-charger-1',
  'charger-ac-1',
  'busbar-plus',
  'busbar-minus',
  'shunt-1',
  'fusebox-1',
  'ebl-block',
  'inverter-1',
  'ats-1',
  'cons-light',
  'cons-usb',
  'cons-cool',
  'cons-fridge',
  'cons-pump',
  'cons-heat',
  'cons-fan',
  'cons-230v',
  'cons-induct',
  'cons-coffee',
] as const;

const NODE_LABEL: Record<string, string> = {
  'battery-1': 'Bordbatterie',
  'ps-1': 'Powerstation',
  'ground-1': 'Massepunkt',
  'starter-1': 'Starterbatterie',
  'shore-1': 'Landstrom',
  'solar-1': 'Solarmodul',
  'charger-1': 'MPPT-Solarregler',
  'charger-2': 'DC-DC-Ladebooster',
  'dcdc-1': 'Alternator Charger (DC-DC)',
  'ac-charger-1': '230-V-Ladegerät',
  'charger-ac-1': '230-V-LiFePO4-Ladegerät',
  'busbar-plus': 'Plus-Sammelschiene',
  'busbar-minus': 'Minus-Sammelschiene',
  'shunt-1': 'Batteriecomputer (Shunt)',
  'fusebox-1': 'Sicherungskasten',
  'ebl-block': 'Elektroblock (EBL)',
  'inverter-1': 'Wechselrichter',
  'ats-1': 'Netzvorrangschaltung (NVS)',
  'cons-light': 'LED-Beleuchtung',
  'cons-usb': 'USB-Steckdosen',
  'cons-cool': 'Kühlbox',
  'cons-fridge': 'Kompressorkühlschrank',
  'cons-pump': 'Wasserpumpe',
  'cons-heat': 'Standheizung',
  'cons-fan': 'MaxxFan (Dachlüfter)',
  'cons-230v': '230-V-Steckdose',
  'cons-induct': 'E-Bike-Lader / Reisekocher (230 V)',
  'cons-coffee': 'Kaffeemaschine (230 V)',
};

const EDGE_LABEL: Record<string, string> = {
  'e-batt-fuse': 'Batterie + → Sicherungskasten',
  'e-batt-gnd': 'Batterie − → Massepunkt',
  'e-gnd': 'Minus-Sammelschiene → Massepunkt',
  'e-fuse-light': 'Sicherungskasten → LED-Beleuchtung',
  'e-fuse-usb': 'Sicherungskasten → USB-Steckdosen',
  'e-fuse-cool': 'Sicherungskasten → Kühlbox',
  'e-batt-plus': 'Bordbatterie + → Plus-Sammelschiene',
  'e-batt-shunt': 'Bordbatterie − → Batteriecomputer (Shunt)',
  'e-batt-minus': 'Batteriecomputer (Shunt) → Minus-Sammelschiene',
  'e-solar-charger': 'Solarmodul → MPPT',
  'e-charger-busbar': 'MPPT → Plus-Sammelschiene',
  'e-starter-dcdc': 'Starterbatterie → Ladebooster',
  'e-dcdc-busbar': 'Ladebooster → Plus-Sammelschiene',
  'e-charger-busbar-plus': '230-V-Ladegerät + → Plus-Sammelschiene',
  'e-charger-busbar-minus': '230-V-Ladegerät − → Minus-Sammelschiene',
  'e-shore-charger': 'Landstrom → 230-V-Ladegerät',
  'e-shore-ats': 'Landstrom → Netzvorrangschaltung (NVS)',
  'e-inv-ats': 'Wechselrichter → Netzvorrangschaltung (NVS)',
  'e-ats-load': 'Netzvorrangschaltung (NVS) → 230-V-Steckdosenkreis',
  'e-shore-ac': 'Landstrom → 230-V-Ladegerät',
  'e-ac-busbar': '230-V-Ladegerät → Plus-Sammelschiene',
  'e-busbar-ebl': 'Plus-Sammelschiene → Elektroblock (EBL)',
  'e-ebl-fridge': 'Elektroblock (EBL) → Kühlschrank',
  'e-ebl-heat': 'Elektroblock (EBL) → Standheizung',
  'e-ebl-light': 'Elektroblock (EBL) → LED-Licht & Wasserpumpe',
  'e-busbar-fuse': 'Plus-Sammelschiene → Sicherungskasten',
  'e-fuse-fridge': 'Sicherungskasten → Kühlschrank',
  'e-fuse-pump': 'Sicherungskasten → Wasserpumpe',
  'e-fuse-heat': 'Sicherungskasten → Standheizung',
  'e-fuse-fan': 'Sicherungskasten → MaxxFan',
  'e-busbar-inv-plus': 'Plus-Sammelschiene → Wechselrichter +',
  'e-busbar-inv-minus': 'Minus-Sammelschiene → Wechselrichter −',
  'e-inv-230': 'Wechselrichter → 230-V-Steckdose',
  'e-inv-induct': 'Wechselrichter → 230-V-Verbraucher',
  'e-shore-inv': 'Landstrom → Wechselrichter',
  'e-solar-ps-plus': 'Solarmodul + → Powerstation PV +',
  'e-solar-ps-minus': 'Solarmodul − → Powerstation PV −',
  'e-starter-dcdc-plus': 'Starterbatterie + → Alternator Charger +',
  'e-starter-dcdc-minus': 'Starterbatterie − → Alternator Charger −',
  'e-dcdc-ps-plus': 'Alternator Charger + → Powerstation DC-In +',
  'e-dcdc-ps-minus': 'Alternator Charger − → Powerstation DC-In −',
  'e-shore-ps': 'Landstrom → Powerstation AC-In',
  'e-ps-fusebox-plus': 'Powerstation 12 V Out + → Sicherungskasten',
  'e-ps-fusebox-minus': 'Powerstation 12 V Out − → Sicherungskasten',
  'e-fusebox-fridge-plus': 'Sicherungskasten + → Kompressor-Kühlbox',
  'e-fusebox-fridge-minus': 'Sicherungskasten − → Kompressor-Kühlbox',
  'e-ps-coffee': 'Powerstation 230 V Out → Kaffeemaschine (230 V)',
};

const FUSE_TYPE_LABEL: Record<string, string> = {
  classT: 'Class T',
  ato: 'ATO',
  midi: 'MIDI',
  mega: 'MEGA',
  anl: 'ANL',
  mrbf: 'MRBF',
  gpv: 'gPV',
};

function de(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}

function dataOf(node: Node): Record<string, unknown> {
  return (node.data ?? {}) as Record<string, unknown>;
}

function reqNum(data: Record<string, unknown>, key: string, where: string): number {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Beispieltabelle: ${where} hat kein Zahlenfeld ${key}`);
  }
  return value;
}

function reqStr(data: Record<string, unknown>, key: string, where: string): string {
  const value = data[key];
  if (typeof value !== 'string' || value === '') {
    throw new Error(`Beispieltabelle: ${where} hat kein Textfeld ${key}`);
  }
  return value;
}

function fuseTypeLabel(type: string): string {
  const label = FUSE_TYPE_LABEL[type];
  if (!label) throw new Error(`Beispieltabelle: unbekannte Sicherungsbauform ${type}`);
  return label;
}

function bauteilWert(node: Node): string {
  const data = dataOf(node);
  const where = node.id;
  switch (node.type) {
    case 'battery': {
      const chemistry = reqStr(data, 'chemistry', where);
      const capacity = de(reqNum(data, 'capacity', where));
      const voltage = de(reqNum(data, 'nominalVoltage', where));
      const bms = data.hasInternalBms === true ? ', internes BMS' : '';
      if (chemistry === 'AGM') return `${capacity} Ah, AGM, ${voltage} V Nennspannung`;
      if (chemistry === 'LiFePO4') return `${capacity} Ah LiFePO4, ${voltage} V${bms}`;
      throw new Error(`Beispieltabelle: unbekannte Batteriechemie ${chemistry}`);
    }
    case 'ground':
      return 'eigener Massepunkt';
    case 'solar':
      return `${de(reqNum(data, 'watts', where))} W (Arbeitspunkt ${de(reqNum(data, 'voltage', where))} V / ${de(reqNum(data, 'amps', where))} A, Voc ${de(reqNum(data, 'voc', where))} V, Isc ${de(reqNum(data, 'isc', where))} A)`;
    case 'mpptController':
      return `${de(reqNum(data, 'amps', where))} A, max. ${de(reqNum(data, 'maxPvVoltage', where))} V PV-Eingang`;
    case 'dcdcCharger':
      return `${de(reqNum(data, 'amps', where))} A`;
    case 'fuse': {
      const rating = de(reqNum(data, 'rating', where));
      if (typeof data.fuseType === 'string' && data.fuseType !== '') {
        return `${rating} A ${fuseTypeLabel(data.fuseType)}`;
      }
      if (typeof data.fuseBreakingCapacity === 'number' && data.fuseBreakingCapacity > 0) {
        return `${rating} A (Datenblatt, ${de(data.fuseBreakingCapacity / 1000)} kA)`;
      }
      return `${rating} A ${fuseTypeLabel(reqStr(data, 'fuseType', where))}`;
    }
    case 'inverter': {
      const rcd = data.hasRcd === true ? ', mit FI/RCD' : '';
      return `${de(reqNum(data, 'continuousPower', where))} W Dauerleistung, ${de(reqNum(data, 'idleWatts', where))} W Leerlauf${rcd}`;
    }
    case 'consumer':
    case 'consumer230v':
      return `${de(reqNum(data, 'watts', where))} W, ${de(reqNum(data, 'hours', where))} h/Tag`;
    case 'shorePower': {
      const rcd = data.hasRcd === true ? ', mit FI/RCD' : '';
      const form = typeof data.systemForm === 'string' ? `, Netzform ${data.systemForm}` : '';
      return `${de(reqNum(data, 'rating', where))} A${rcd}${form}`;
    }
    case 'busbar': {
      if (isBusbarFused(data) && typeof data.rating === 'number' && typeof data.fuseType === 'string') {
        return `${de(data.rating)} A ${fuseTypeLabel(data.fuseType)}`;
      }
      return 'Sammelschiene';
    }
    case 'powerstation': {
      const capacityWh = de(reqNum(data, 'capacityWh', where));
      const chemistry = reqStr(data, 'chemistry', where);
      const power = de(reqNum(data, 'continuousPower', where));
      const maxPv = de(reqNum(data, 'maxPvVoltage', where));
      const maxDcOut = de(reqNum(data, 'maxDcOutAmps', where));
      return `${capacityWh} Wh ${chemistry}, ${power} W AC, max. ${maxPv} V PV, ${maxDcOut} A 12-V-Ausgang`;
    }
    case 'shunt':
      return 'Messshunt (Batteriemonitor)';
    case 'acBatteryCharger':
      return `${de(reqNum(data, 'amps', where))} A Ladestrom (230 V AC → DC)`;
    case 'transferSwitch': {
      const interlocked = data.interlocked === true ? ', gegenseitig verriegelt' : '';
      return `${de(reqNum(data, 'transferSwitchAmps', where))} A${interlocked}`;
    }
    case 'electroblock': {
      const modelLabel = typeof data.label === 'string' && data.label !== '' ? data.label : 'Elektroblock';
      const trenn = data.trennrelaisDisabled === true ? ', Trennrelais deaktiviert' : '';
      return `${modelLabel}, ${de(reqNum(data, 'amps', where))} A interner Lader${trenn}`;
    }
    default:
      throw new Error(`Beispieltabelle: Bauteiltyp ${String(node.type)} ohne Text`);
  }
}

function schutz(edge: Edge<CableEdgeData>): string {
  const data = edge.data;
  if (!data) throw new Error(`Beispieltabelle: Kante ${edge.id} ohne Daten`);
  if (data.edgeDomain === 'AC_230V') {
    const protection = data.acProtection;
    const fuseSize = data.fuseSize;
    const breaking = protection?.breakingCapacityKA;
    if (!protection || fuseSize === undefined || !protection.characteristic || breaking === undefined) {
      throw new Error(`Beispieltabelle: AC-Kante ${edge.id} ohne Schutzbeschreibung`);
    }
    if (protection.kind === 'rcbo') {
      if (!protection.residualType) {
        throw new Error(`Beispieltabelle: AC-Kante ${edge.id} ohne FI/LS-Beschreibung`);
      }
      return `FI/LS (RCBO) ${protection.characteristic}${de(fuseSize)}, Typ ${protection.residualType}, ${de(breaking)} kA`;
    }
    if (protection.kind === 'mcb') {
      const poles = typeof protection.poles === 'number' ? `, ${de(protection.poles)}-polig` : '';
      return `LS-Schalter (MCB) ${protection.characteristic}${de(fuseSize)}${poles}, ${de(breaking)} kA`;
    }
    throw new Error(
      `Beispieltabelle: AC-Kante ${edge.id} hat unbekannten Schutztyp ${String(protection.kind)}`
    );
  }
  if (data.fuseSize === undefined) return '–';
  if (!data.fuseType) {
    if (typeof data.fuseBreakingCapacity === 'number' && data.fuseBreakingCapacity > 0) {
      return `${de(data.fuseSize)} A (Datenblatt, ${de(data.fuseBreakingCapacity / 1000)} kA)`;
    }
    throw new Error(`Beispieltabelle: Kante ${edge.id} hat eine Sicherung ohne Bauform`);
  }
  return `${de(data.fuseSize)} A ${fuseTypeLabel(data.fuseType)}`;
}

export function tagesenergieWh(templateId: BeispielVorlageId): number {
  const template = TEMPLATES_DICT[templateId];
  if (!template) throw new Error(`Beispieltabelle: Vorlage ${templateId} fehlt`);
  let sum = 0;
  for (const node of template.nodes) {
    if (node.type !== 'consumer' && node.type !== 'consumer230v') continue;
    const data = dataOf(node);
    sum += reqNum(data, 'watts', node.id) * reqNum(data, 'hours', node.id);
  }
  return sum;
}

export function bauteilTabelle(templateId: BeispielVorlageId): ContentTable {
  const template = TEMPLATES_DICT[templateId];
  if (!template) throw new Error(`Beispieltabelle: Vorlage ${templateId} fehlt`);
  const byId = new Map(template.nodes.map((node) => [node.id, node]));
  for (const node of template.nodes) {
    if (!NODE_ORDER.includes(node.id as (typeof NODE_ORDER)[number]) || !NODE_LABEL[node.id]) {
      throw new Error(`Beispieltabelle: Bauteil ${node.id} ohne Zuordnung`);
    }
  }

  const rows: string[][] = [];
  const combineBusbars = byId.has('busbar-plus') && byId.has('busbar-minus');

  for (const id of NODE_ORDER) {
    if (!byId.has(id)) continue;
    if (combineBusbars && (id === 'busbar-plus' || id === 'busbar-minus')) {
      if (id === 'busbar-plus') rows.push(['Plus- und Minus-Sammelschiene', 'je eine']);
      continue;
    }
    const node = byId.get(id)!;
    rows.push([NODE_LABEL[id]!, bauteilWert(node)]);
  }

  return {
    caption: 'Bauteile in der Vorlage',
    head: ['Bauteil', 'Wert in der Vorlage'],
    rows,
  };
}

export function leitungsTabelle(templateId: BeispielVorlageId): ContentTable {
  const template = TEMPLATES_DICT[templateId];
  if (!template) throw new Error(`Beispieltabelle: Vorlage ${templateId} fehlt`);
  const rows = template.edges.map((edge) => {
    const label =
      edge.id === 'e-batt-minus' && edge.source === 'battery-1'
        ? 'Bordbatterie − → Minus-Sammelschiene'
        : edge.id === 'e-gnd' && edge.source === 'ps-1'
          ? 'Powerstation 12 V Out − → Massepunkt'
          : EDGE_LABEL[edge.id];
    if (!label) throw new Error(`Beispieltabelle: Kante ${edge.id} ohne Beschriftung`);
    const data = edge.data;
    if (!data || data.length === undefined || data.crossSection === undefined) {
      throw new Error(`Beispieltabelle: Kante ${edge.id} ohne Länge oder Querschnitt`);
    }
    return [label, `${de(data.length)} m`, `${de(data.crossSection)} mm²`, schutz(edge)];
  });
  return {
    caption: 'Leitungen in der Vorlage',
    head: ['Leitung', 'Länge', 'Querschnitt', 'Sicherung / Schutz'],
    rows,
  };
}

export type VorlagenKennwerte = {
  systemVoltage: 12 | 24 | 48;
  batterySummary: string;
  solarWatts: number | null;
  inverterWatts: number | null;
  dailyEnergyWh: number;
  has230v: boolean;
  isEbl: boolean;
  isPowerstation: boolean;
  componentCount: number;
  cableCount: number;
};

/** Leitet kompakte Karten-Kennwerte direkt aus dem Vorlagen-Graphen ab (Server-Komponente). */
export function vorlagenKennwerte(templateId: BeispielVorlageId): VorlagenKennwerte {
  const template = TEMPLATES_DICT[templateId];
  if (!template) throw new Error(`Beispieltabelle: Vorlage ${templateId} fehlt`);

  const houseBattery = template.nodes.find((node) => node.id === 'battery-1');
  const powerstation = template.nodes.find((node) => node.type === 'powerstation');
  let systemVoltage: 12 | 24 | 48;
  let batterySummary: string;
  if (houseBattery) {
    const battData = dataOf(houseBattery);
    const nominalVoltage = reqNum(battData, 'nominalVoltage', houseBattery.id);
    systemVoltage = nominalVoltage >= 40 ? 48 : nominalVoltage >= 20 ? 24 : 12;
    const capacity = de(reqNum(battData, 'capacity', houseBattery.id));
    const chemistry = reqStr(battData, 'chemistry', houseBattery.id);
    batterySummary = `${capacity} Ah ${chemistry}`;
  } else if (powerstation) {
    const psData = dataOf(powerstation);
    const nominalVoltage = reqNum(psData, 'nominalVoltage', powerstation.id);
    systemVoltage = nominalVoltage >= 40 ? 48 : nominalVoltage >= 20 ? 24 : 12;
    const capacityWh = de(reqNum(psData, 'capacityWh', powerstation.id));
    const chemistry = reqStr(psData, 'chemistry', powerstation.id);
    batterySummary = `${capacityWh} Wh ${chemistry}`;
  } else {
    throw new Error(`Beispieltabelle: Bordbatterie fehlt in ${templateId}`);
  }

  const solarNode = template.nodes.find((node) => node.type === 'solar');
  const solarWatts = solarNode ? reqNum(dataOf(solarNode), 'watts', solarNode.id) : null;

  const inverterNode = template.nodes.find((node) => node.type === 'inverter');
  const inverterWatts = inverterNode
    ? reqNum(dataOf(inverterNode), 'continuousPower', inverterNode.id)
    : powerstation
      ? reqNum(dataOf(powerstation), 'continuousPower', powerstation.id)
      : null;

  const has230v =
    inverterWatts !== null ||
    template.nodes.some(
      (node) =>
        node.type === 'shorePower' ||
        node.type === 'consumer230v' ||
        node.type === 'transferSwitch' ||
        node.type === 'acBatteryCharger'
    ) ||
    template.edges.some((edge) => edge.data?.edgeDomain === 'AC_230V');

  const isEbl = template.nodes.some((node) => node.type === 'electroblock');
  const isPowerstation = Boolean(powerstation);

  return {
    systemVoltage,
    batterySummary,
    solarWatts,
    inverterWatts,
    dailyEnergyWh: tagesenergieWh(templateId),
    has230v,
    isEbl,
    isPowerstation,
    componentCount: template.nodes.length,
    cableCount: template.edges.length,
  };
}

/** Setzt die aus der Vorlage gelesenen Tabellen und die Tagesenergie in den Seitentext. */
export function mitVorlagenTabellen(page: SeoPageContent, templateId: BeispielVorlageId): SeoPageContent {
  const wh = de(tagesenergieWh(templateId));
  const bauteile = bauteilTabelle(templateId);
  const leitungen = leitungsTabelle(templateId);
  return {
    ...page,
    lead: page.lead.replaceAll('{{tagesWh}}', wh),
    sections: page.sections.map((section) => {
      const body = section.body?.map((paragraph) => paragraph.replaceAll('{{tagesWh}}', wh));
      if (section.id === 'bauteile' && section.table) {
        return { ...section, body, table: { ...section.table, rows: bauteile.rows } };
      }
      if (section.id === 'verkabelung' && section.table) {
        const note = body?.find((paragraph) => paragraph.includes(`${wh} Wh`));
        return {
          ...section,
          body,
          table: { ...section.table, rows: leitungen.rows, ...(note ? { note } : {}) },
        };
      }
      return { ...section, body };
    }),
    faq: page.faq?.map((entry) => ({
      ...entry,
      answer: entry.answer.replaceAll('{{tagesWh}}', wh),
    })),
  };
}

const BEISPIEL_TEMPLATE_IDS = new Set<string>(Object.keys(TEMPLATES_DICT));

function isBeispielVorlageId(id: string): id is BeispielVorlageId {
  return BEISPIEL_TEMPLATE_IDS.has(id);
}

const BEISPIEL_TEMPLATE_BY_PATH: ReadonlyMap<string, BeispielVorlageId> = new Map(
  PLANNER_TEMPLATES.flatMap((template) => {
    if (!template.detailPath) return [];
    if (!isBeispielVorlageId(template.id)) {
      throw new Error(`Planer-Vorlage "${template.id}" für ${template.detailPath} fehlt in TEMPLATES_DICT.`);
    }
    return [[template.detailPath, template.id] as const];
  })
);

/** Löst den kanonischen Pfad einer Beispielseite in ihre Planer-Vorlagen-ID auf. */
export function beispielVorlageIdForPath(path: string): BeispielVorlageId | undefined {
  return BEISPIEL_TEMPLATE_BY_PATH.get(path);
}

function formatSolarKennwert(solarWatts: number | null): string {
  return solarWatts !== null ? `${de(solarWatts)} W` : 'Ohne Solar';
}

function formatAcInverterKennwert(
  kennwerte: Pick<VorlagenKennwerte, 'inverterWatts' | 'has230v' | 'isEbl'>
): string {
  if (kennwerte.inverterWatts !== null) return `${de(kennwerte.inverterWatts)} W WR`;
  if (kennwerte.isEbl) return 'Landstrom (EBL)';
  if (kennwerte.has230v) return 'Landstrom';
  return 'Ohne 230 V';
}

/** Erzeugt die Direktvergleichs-Tabelle aller Vorlagen für `/beispiele/` aus dem Graphen. */
export function vorlagenVergleichsTabelle(): ContentTable {
  const rows: string[][] = PLANNER_TEMPLATES.map((template) => {
    if (!template.detailPath) {
      throw new Error(`Planer-Vorlage "${template.id}" hat keinen detailPath.`);
    }
    if (!isBeispielVorlageId(template.id)) {
      throw new Error(`Planer-Vorlage "${template.id}" für ${template.detailPath} fehlt in TEMPLATES_DICT.`);
    }
    const k = vorlagenKennwerte(template.id);
    return [
      `[${template.label}](${template.detailPath})`,
      `${k.systemVoltage} V`,
      k.batterySummary,
      formatSolarKennwert(k.solarWatts),
      formatAcInverterKennwert(k),
      `${de(k.dailyEnergyWh)} Wh/Tag`,
      `${k.componentCount} Bauteile / ${k.cableCount} Leitungen`,
      `[Öffnen](${template.href})`,
    ];
  });

  return {
    caption: 'Vorlagen im Direktvergleich',
    head: [
      'Vorlage',
      'Spannung',
      'Batterie',
      'Solar',
      '230 V / WR',
      'Tagesbedarf',
      'Bauteile / Leitungen',
      'Planer',
    ],
    rows,
  };
}

/**
 * Hydriert die Beispiel-Übersicht `/beispiele/` (Vergleichstabelle aller Vorlagen)
 * sowie Beispiel-Detailseiten anhand ihres `page.path` über `PLANNER_TEMPLATES.detailPath`.
 * Alle anderen Seiten werden unverändert zurückgegeben.
 */
export function hydrateBeispielPage(page: SeoPageContent): SeoPageContent {
  if (page.path === '/beispiele/') {
    const vergleich = vorlagenVergleichsTabelle();
    return {
      ...page,
      sections: page.sections.map((section) =>
        section.id === 'karten' && section.table
          ? { ...section, table: { ...section.table, rows: vergleich.rows } }
          : section
      ),
    };
  }
  const templateId = beispielVorlageIdForPath(page.path);
  return templateId ? mitVorlagenTabellen(page, templateId) : page;
}
