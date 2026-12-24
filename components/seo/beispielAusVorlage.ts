import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import type { ContentTable, SeoPageContent } from '@/lib/seo/types';

import { TEMPLATES_DICT } from '../planner/templates';

/**
 * Tabellen der Beispielseiten aus den Planer-Vorlagen.
 *
 * Beschriftungen sind Redaktion, Zahlen kommen aus dem Graphen. Fehlt eine
 * Kante oder ein Bauteil in der Zuordnung, wirft die Funktion — still eine
 * Zeile wegzulassen würde einen geänderten Plan als vollständig ausgeben.
 */

export type BeispielVorlageId = 'minimalist' | 'kastenwagen' | 'autark';

const NODE_ORDER = [
  'battery-1',
  'ground-1',
  'starter-1',
  'shore-1',
  'solar-1',
  'charger-1',
  'charger-2',
  'busbar-plus',
  'busbar-minus',
  'shunt-1',
  'fusebox-1',
  'inverter-1',
  'cons-light',
  'cons-usb',
  'cons-cool',
  'cons-fridge',
  'cons-pump',
  'cons-heat',
  'cons-fan',
  'cons-230v',
  'cons-induct',
] as const;

const NODE_LABEL: Record<string, string> = {
  'battery-1': 'Bordbatterie',
  'ground-1': 'Massepunkt',
  'starter-1': 'Starterbatterie',
  'shore-1': 'Landstrom',
  'solar-1': 'Solarmodul',
  'charger-1': 'MPPT-Solarregler',
  'charger-2': 'DC-DC-Ladebooster',
  'busbar-plus': 'Plus-Sammelschiene',
  'busbar-minus': 'Minus-Sammelschiene',
  'shunt-1': 'Batteriecomputer (Shunt)',
  'fusebox-1': 'Sicherungskasten',
  'inverter-1': 'Wechselrichter',
  'cons-light': 'LED-Beleuchtung',
  'cons-usb': 'USB-Steckdosen',
  'cons-cool': 'Kühlbox',
  'cons-fridge': 'Kompressorkühlschrank',
  'cons-pump': 'Wasserpumpe',
  'cons-heat': 'Standheizung',
  'cons-fan': 'MaxxFan (Dachlüfter)',
  'cons-230v': '230-V-Steckdose',
  'cons-induct': 'E-Bike-Lader / Reisekocher (230 V)',
};

const EDGE_LABEL: Record<string, string> = {
  'e-batt-fuse': 'Batterie + → Sicherungskasten',
  'e-batt-gnd': 'Batterie − → Massepunkt',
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
};

const FUSE_TYPE_LABEL: Record<string, string> = {
  classT: 'Class T',
  ato: 'ATO',
  midi: 'MIDI',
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
    case 'fuse':
      return `${de(reqNum(data, 'rating', where))} A ${fuseTypeLabel(reqStr(data, 'fuseType', where))}`;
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
    case 'busbar':
      return 'Sammelschiene';
    case 'shunt':
      return 'Messshunt (Batteriemonitor)';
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
    if (
      !protection ||
      protection.kind !== 'rcbo' ||
      fuseSize === undefined ||
      !protection.characteristic ||
      !protection.residualType ||
      breaking === undefined
    ) {
      throw new Error(`Beispieltabelle: AC-Kante ${edge.id} ohne FI/LS-Beschreibung`);
    }
    return `FI/LS (RCBO) ${protection.characteristic}${de(fuseSize)}, Typ ${protection.residualType}, ${de(breaking)} kA`;
  }
  if (data.fuseSize === undefined) return '–';
  if (!data.fuseType) throw new Error(`Beispieltabelle: Kante ${edge.id} hat eine Sicherung ohne Bauform`);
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
    const label = EDGE_LABEL[edge.id];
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
