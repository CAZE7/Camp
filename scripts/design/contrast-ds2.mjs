#!/usr/bin/env node
/**
 * DS 2.0 · Kontrastnachweis — misst die TONPAARE, nicht die Absicht.
 *
 * Die Werte kommen aus `app/design-2/ds2.css`: Das Skript liest die `--d2-*`-
 * Definitionen aus dem Stylesheet und prüft jede Paarung gegen WCAG 2.2
 * (4,5:1 für Text, 3:1 für grafische Elemente wie Leitungen, Ränder und
 * Icon-Linien). Damit ist die in `docs/design-2/` behauptete Kontrastleistung
 * wiederholbar, ohne dass Zahlen im Bericht abgeschrieben werden.
 *
 * Nutzung:
 *   node scripts/design/contrast-ds2.mjs            // Tabelle + Exit-Code
 *   node scripts/design/contrast-ds2.mjs --json     // für den Bericht
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SHEET = path.join(process.cwd(), 'app/design-2/ds2.css');
const AS_JSON = process.argv.includes('--json');

/** Textpaare: Anspruch 4,5:1. */
const TEXT_PAIRS = [
  ['--d2-ink', '--d2-raised', 'Wert und Überschrift auf Bedienfläche'],
  ['--d2-ink', '--d2-canvas', 'Wert und Überschrift auf Seitengrund'],
  ['--d2-ink', '--d2-panel', 'Wert und Überschrift auf Leiste'],
  ['--d2-ink-2', '--d2-raised', 'UI-Text auf Bedienfläche'],
  ['--d2-ink-2', '--d2-canvas', 'UI-Text auf Seitengrund'],
  ['--d2-ink-2', '--d2-panel', 'UI-Text auf Leiste'],
  ['--d2-ink-3', '--d2-raised', 'Meta und Label auf Bedienfläche'],
  ['--d2-ink-3', '--d2-canvas', 'Meta und Label auf Seitengrund'],
  ['--d2-ink-3', '--d2-panel', 'Meta und Label auf Leiste'],
  ['--d2-oxide', '--d2-raised', 'Akzenttext (Link) auf Bedienfläche'],
  ['--d2-oxide', '--d2-canvas', 'Akzenttext (Link) auf Seitengrund'],
  ['--d2-oxide', '--d2-panel', 'Akzenttext (Link) auf Leiste'],
  ['--d2-oxide-ink', '--d2-oxide', 'Text auf dem Primärknopf'],
  ['--d2-ok', '--d2-raised', 'Status „in Ordnung“'],
  ['--d2-ok', '--d2-ok-tint', 'Status auf eigener Tonung'],
  ['--d2-caution', '--d2-raised', 'Status „Achtung“'],
  ['--d2-caution', '--d2-caution-tint', 'Status auf eigener Tonung'],
  ['--d2-fault', '--d2-raised', 'Status „Fehler“'],
  ['--d2-fault', '--d2-fault-tint', 'Status auf eigener Tonung'],
  ['--d2-ink', '--d2-selected', 'Ausgewählte Zeile'],
  ['--d2-ink', '--d2-hover', 'Überflossene Zeile'],
  ['--d2-ink', '--d2-recess', 'Tabellenkopf'],
  ['--d2-ink-3', '--d2-recess', 'Deaktivierter Knopf: Beschriftung auf Rinne'],
  ['--d2-dc-ink', '--d2-dc-bg', 'Dunkelblatt: Wert auf Blatt'],
  ['--d2-dc-ink', '--d2-dc-panel', 'Dunkelblatt: Wert auf Bauteilkarte'],
  ['--d2-dc-ink-2', '--d2-dc-panel', 'Dunkelblatt: UI-Text auf Bauteilkarte'],
  ['--d2-dc-ink-3', '--d2-dc-panel', 'Dunkelblatt: Meta auf Bauteilkarte'],
  ['--d2-dc-ink-2', '--d2-dc-bg', 'Dunkelblatt: UI-Text'],
  ['--d2-dc-ink-3', '--d2-dc-bg', 'Dunkelblatt: Meta'],
  ['--d2-dc-oxide', '--d2-dc-bg', 'Dunkelblatt: Akzent'],
  ['--d2-dc-ink', '--d2-dc-raised', 'Dunkelblatt: Wert auf Eingabefeld'],
  ['--d2-dc-ink-2', '--d2-dc-raised', 'Dunkelblatt: UI-Text auf Eingabefeld'],
  ['--d2-dc-ink-3', '--d2-dc-raised', 'Dunkelblatt: Meta auf Eingabefeld'],
  ['--d2-dc-oxide', '--d2-dc-panel', 'Dunkelblatt: Kennung auf Bauteilkarte'],
  ['--d2-study-ink', '--d2-study-bg', 'Studienrahmen: Beschriftung'],
  ['--d2-study-mute', '--d2-study-bg', 'Studienrahmen: Navigation'],
  ['--d2-study-faint', '--d2-study-bg', 'Studienrahmen: Meta'],
  ['--d2-study-signal', '--d2-study-bg', 'Studienrahmen: Akzent'],
  ['--d2-study-caution', '--d2-study-bg', 'Studienrahmen: Freigabeflagge'],
];

/** Grafische Paare: Anspruch 3:1 (Leitungen, Bedienkanten, Statusformen). */
const GRAPHIC_PAIRS = [
  ['--d2-edge', '--d2-raised', 'Bedienkante Feld/Knopf'],
  ['--d2-edge', '--d2-canvas', 'Bedienkante auf Seitengrund'],
  ['--d2-edge', '--d2-panel', 'Bedienkante auf Leiste'],
  ['--d2-edge-2', '--d2-raised', 'Kante mit Nachdruck'],
  ['--d2-oxide', '--d2-raised', 'Fokuskante, aktive Werkzeugkante'],
  ['--d2-wire-plus', '--d2-raised', 'Plusleitung auf Blatt'],
  ['--d2-wire-minus', '--d2-raised', 'Rückleiter auf Blatt'],
  ['--d2-wire-ac', '--d2-raised', 'Wechselstromleitung auf Blatt'],
  ['--d2-wire-solar', '--d2-raised', 'Solarleitung auf Blatt'],
  ['--d2-wire-can', '--d2-raised', 'Bussignal auf Blatt'],
  ['--d2-dc-wire-plus', '--d2-dc-bg', 'Dunkelblatt: Plusleitung'],
  ['--d2-dc-wire-minus', '--d2-dc-bg', 'Dunkelblatt: Rückleiter'],
  ['--d2-dc-wire-ac', '--d2-dc-bg', 'Dunkelblatt: Wechselstromleitung'],
  ['--d2-dc-wire-solar', '--d2-dc-bg', 'Dunkelblatt: Solarleitung'],
  ['--d2-dc-edge', '--d2-dc-bg', 'Dunkelblatt: Bedienkante'],
  ['--d2-dc-edge', '--d2-dc-panel', 'Dunkelblatt: Rand der Bauteilkarte'],
  ['--d2-dc-edge', '--d2-dc-raised', 'Dunkelblatt: Rand des Eingabefelds'],
  ['--d2-ok', '--d2-raised', 'Statusform „in Ordnung“'],
  ['--d2-caution', '--d2-raised', 'Statusform „Achtung“'],
  ['--d2-fault', '--d2-raised', 'Statusform „Fehler“'],
];

/** Nur inkanne: diese Linien sind dekorativ und dürfen nicht bestehen müssen. */
const DECORATIVE = [['--d2-hair', '--d2-raised', 'Haarlinie (dekorativ, kein Status)']];

async function tokens() {
  const css = await readFile(SHEET, 'utf8');
  const map = new Map();
  for (const match of css.matchAll(/--d2-([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    if (!map.has(`--d2-${match[1]}`)) map.set(`--d2-${match[1]}`, match[2]);
  }
  return map;
}

function channel(value) {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? [...c].map((ch) => ch + ch).join('') : c.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (hi + 0.05) / (lo + 0.05);
}

const de = (n) => n.toFixed(2).replace('.', ',');

async function main() {
  const map = await tokens();
  const rows = [];
  const check = (pairs, kind, minimum) => {
    for (const [fg, bg, label] of pairs) {
      const a = map.get(fg);
      const b = map.get(bg);
      if (!a || !b) {
        rows.push({ label, kind, fg, bg, value: null, minimum, ok: false, missing: !a ? fg : bg });
        continue;
      }
      const value = ratio(a, b);
      rows.push({ label, kind, fg, bg, value, minimum, ok: value >= minimum });
    }
  };

  check(TEXT_PAIRS, 'text', 4.5);
  check(GRAPHIC_PAIRS, 'grafik', 3);
  check(DECORATIVE, 'dekorativ', 0);

  const fails = rows.filter((row) => !row.ok);

  if (AS_JSON) {
    console.log(
      JSON.stringify({ generated: new Date().toISOString(), sheet: 'app/design-2/ds2.css', rows }, null, 2)
    );
  } else {
    console.log('DS 2.0 · Kontrastnachweis (app/design-2/ds2.css)\n');
    for (const row of rows) {
      const status = row.missing ? 'FEHLT' : row.ok ? '✓' : '✗';
      const value = row.value === null ? '   —  ' : `    ${de(row.value)}:1`;
      console.log(
        `${status} ${value.padEnd(9)} ${String(row.kind).padEnd(10)} ${row.label.padEnd(42)} ${row.fg} auf ${row.bg}`
      );
    }
    console.log(`\n${rows.length} Paarungen geprüft, ${fails.length} Verstoß.`);
  }

  if (fails.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
