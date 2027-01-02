import { LOAD_CLASS_LABELS } from '../../../lib/verify/types';
import { getComponentSpec } from '../../registry';

/**
 * Klartext für die primäre Oberfläche (Warnung, Abhilfe, Modellgrenzen).
 *
 * Formelzeichen und Regel-Codes bleiben in den technischen Details und in
 * der Engine. Hier werden nur Texte umgeschrieben, die ein Erstnutzer liest.
 */

const PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /\(I_n\s*≤\s*I_z,\s*AMP-001\)/g,
    '(der Nennstrom darf die zulässige Strombelastbarkeit nicht übersteigen)',
  ],
  [/\(I_b beachten\)/g, '(den Betriebsstrom dabei nicht unterschreiten)'],
  [
    /\(In\s*≥\s*I_b,\s*In\s*≤\s*I_z\)/g,
    '(Nennstrom mindestens so hoch wie der Betriebsstrom und höchstens so hoch wie die zulässige Strombelastbarkeit)',
  ],
  [
    /I_b\s*≤\s*I_n\s*≤\s*I_z/g,
    'Betriebsstrom nicht über dem Nennstrom und Nennstrom nicht über der zulässigen Strombelastbarkeit',
  ],
  [/I_b\s*≤\s*I_z/g, 'Betriebsstrom nicht über der zulässigen Strombelastbarkeit'],
  [/I_n\s*≤\s*I_z/g, 'Nennstrom höchstens so hoch wie die zulässige Strombelastbarkeit'],
  [/I_n\s*≥/g, 'Nennstrom mindestens'],
  [/In\s*≥/g, 'Nennstrom mindestens'],
  [/In\s*≤/g, 'Nennstrom höchstens'],
];

const RULE_ID = /\b(?:AMP|RCD|VDR|POL|GND|BAT|SOL|STR|DOM|FUSE|NET|ELE|TOPO|AUD|PWR)-\d{3}[A-Za-z0-9-]*/g;
const AUTO_RULE_ID = /\bAUTO-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g;
const AUDIT_MARKER = /\bAUDIT\s+[A-Z]{2,6}-\d{3}[A-Za-z0-9-]*\b/g;
const NOTE_MARKER = /\(\s*Hinweis\s+[A-Z]\d+[A-Za-z0-9-]*\s*\)/g;

const SCHEMA_FIELD_LABELS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:`maxPvVoltage`|\bmaxPvVoltage\b)/g, 'max. PV-Eingangsspannung'],
  [/(?:`maxPvIsc`|\bmaxPvIsc\b)/g, 'max. PV-Kurzschlussstrom'],
  [/(?:`maxDcOutAmps`|\bmaxDcOutAmps\b)/g, 'max. 12-V-Ausgangsstrom'],
  [/(?:`fuseOffset`|\bfuseOffset\b)/g, 'Sicherungsabstand zum Pol'],
  [/(?:`fuseSize`|\bfuseSize\b)/g, 'Sicherungsgröße'],
  [/(?:`acProtection`|\bacProtection\b)/g, '230-V-Schutzorgan'],
  [/(?:`systemForm`|\bsystemForm\b)/g, 'Netzform'],
  [/(?:`neutralEarthBond`|\bneutralEarthBond\b)/g, 'N-PE-Bezug'],
  [/(?:`hasRcd`|\bhasRcd\b)/g, 'integrierter FI'],
  [/(?:`interlocked`|\binterlocked\b)/g, 'Verriegelung'],
  [/(?:`hasTransferSwitch`|\bhasTransferSwitch\b)/g, 'integrierte Netzvorrangschaltung'],
  [/(?:`manufacturerIzA`|\bmanufacturerIzA\b)/g, 'Datenblatt-Strombelastbarkeit'],
  [/(?:`fuseType`|\bfuseType\b)/g, 'Sicherungsbauform'],
  [/(?:`fuseMaxVoltageV`|\bfuseMaxVoltageV\b)/g, 'max. Sicherungsspannung'],
  [/(?:`fuseBreakingCapacity`|\bfuseBreakingCapacity\b)/g, 'Abschaltvermögen'],
  [/(?:`preArcingI2tA2s`|\bpreArcingI2tA2s\b)/g, 'Schmelzintegral'],
  [/(?:`clearingI2tA2s`|\bclearingI2tA2s\b)/g, 'Ausschaltintegral'],
  [/(?:`assignedEdges`|\bassignedEdges\b)/g, 'zugeordnete Leitungen'],
];

const LOAD_CLASS_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcharging\b/g, LOAD_CLASS_LABELS.charging],
  [/\bsensitive\b/g, LOAD_CLASS_LABELS.sensitive],
  [/\bstandard\b/g, LOAD_CLASS_LABELS.standard],
  [/\bsafety\b/g, LOAD_CLASS_LABELS.safety],
];

const AUTO_NODE_TYPE: Readonly<Record<string, string>> = {
  shunt: 'Batteriecomputer',
  fuse: 'Sicherung',
  busbar: 'Sammelschiene',
  battery: 'Batterie',
};

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Technische Knoten-Ids (`auto-node:…`, URL-Kodierung, Schienenkürzel) als Bauteilnamen. */
function humanizeIds(text: string): string {
  return text
    .replace(/auto-node:([^\s→,.;)]+)/g, (_match, rest: string) => {
      const decoded = safeDecode(rest);
      const [type, ...labelParts] = decoded.split(':');
      const label = labelParts.join(':').replace(/:\d+$/, '');
      const named = type ? AUTO_NODE_TYPE[type] : undefined;
      if (named && label) return `${named} „${label}“`;
      return label || decoded;
    })
    .replace(/(?:%[0-9A-Fa-f]{2})+/g, (encoded) => safeDecode(encoded))
    .replace(/\bbusbar-minus\b/g, 'Minus-Sammelschiene')
    .replace(/\bbusbar-plus\b/g, 'Plus-Sammelschiene')
    .replace(/\b([A-Za-z][A-Za-z0-9]*)-\d+\b/g, (match, type: string) => {
      return getComponentSpec(type)?.label ?? match;
    });
}

/** Primärtext ohne Formelzeichen, Regel-Codes und technische Ids. Technische Details nicht hier durchreichen. */
export function toPlainGerman(text: string): string {
  let result = humanizeIds(text);
  for (const [pattern, replacement] of PHRASES) result = result.replace(pattern, replacement);
  result = result
    .replace(
      /konventioneller Auslösestrom I_2 von Sicherung ([^()]+) \(([^()]+)\) ist nicht belegt \([^.]*\)\. Eine Annahme wäre eine erfundene Schutzwirkung\./g,
      'Für die Sicherung $1 ($2) nennt keine allgemeine Norm einen festen Auslöse-Prüfstrom — der genaue Wert steht nur im Hersteller-Datenblatt.'
    )
    .replace(/\bbolt-down\s+midi\b/gi, 'MIDI-Sicherung')
    .replace(/\bbolt-down\s+mega\b/gi, 'MEGA-Sicherung')
    .replace(/\bbolt-down\s+mrbf\b/gi, 'MRBF-Polsicherung')
    .replace(/\bbolt-down\s+anl\b/gi, 'ANL-Sicherung')
    .replace(/\bbolt-down\b/gi, 'Bolzensicherung')
    .replace(/I²t/g, 'Durchlassenergie')
    .replace(/I_2/g, 'Prüfstrom')
    .replace(/I_z/g, 'zulässige Strombelastbarkeit')
    .replace(/I_n/g, 'Nennstrom')
    .replace(/I_b/g, 'Betriebsstrom')
    .replace(/f₁\/f₂/g, 'Temperatur- und Häufungsfaktor')
    .replace(/\bf₁(?![A-Za-z0-9_])/g, 'Temperaturfaktor')
    .replace(/\bf₂(?![A-Za-z0-9_])/g, 'Häufungsfaktor')
    .replace(/ul248-classT(?:\s+classT)?/g, 'Class T')
    .replace(/\bclassT\b/g, 'Class T')
    .replace(/iec60269-gpv(?:\s+gpv)?/g, 'gPV-PV-Sicherung')
    .replace(/im Feld `i2A`/g, 'als Prüfstrom laut Datenblatt')
    .replace(/Feld `i2A`/g, 'Prüfstrom laut Datenblatt')
    .replace(/`i2A`/g, 'Prüfstrom laut Datenblatt')
    .replace(/\bi2A\b/g, 'Prüfstrom laut Datenblatt');
  for (const [pattern, replacement] of SCHEMA_FIELD_LABELS) result = result.replace(pattern, replacement);
  for (const [pattern, replacement] of LOAD_CLASS_PATTERNS) result = result.replace(pattern, replacement);
  result = result
    .replace(/\(\s*Regel\s+[^)]*\)/g, '')
    .replace(/\bRegel\s+[A-Z]\d*\s*:\s*/g, '')
    .replace(NOTE_MARKER, '')
    .replace(/\(\s*VDE_AMPACITY\s*\)/g, '')
    .replace(/\bVDE_AMPACITY\b/g, 'Belastbarkeitstabelle')
    .replace(/\(\s*DERATE_FACTOR(?:\s*,\s*AUDIT\s+[A-Z]{2,6}-\d{3}[A-Za-z0-9-]*)?\s*\)/g, '')
    .replace(/\bDERATE_FACTOR\b/g, '')
    .replace(/\bUNKNOWN\b/g, 'unbekannt')
    .replace(AUDIT_MARKER, '')
    .replace(RULE_ID, '')
    .replace(AUTO_RULE_ID, '')
    .replace(/\(\s*,?\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/(\()\s+/g, '$1')
    .replace(/\s+→/g, ' →')
    .trim();
  return result;
}
