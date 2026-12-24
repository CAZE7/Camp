#!/usr/bin/env node
/**
 * scripts/design/audit-tokens.mjs — Bestandsaufnahme der Design-Tokens.
 *
 * Liest die Custom Properties aus den Stylesheets und zählt ihre Verwendung im
 * Quellbaum. Ausgabe: docs/design-2/evidence/token-inventory.json
 *
 * Grund: Der Bericht (§1.2, O1) behauptet eine Spaltung der Farbsysteme. Diese
 * Behauptung soll messbar sein — gleiche Werte unter verschiedenen Namen,
 * ungenutzte Tokens, dieselbe Bedeutung in zwei Namespaces. Ein Migrationsschritt
 * ohne diese Zahlen wäre Raten.
 *
 * Aufruf:
 *   node scripts/design/audit-tokens.mjs [--json out.json] [--top 25]
 *
 * Exit 0 immer (Inventar, keine Torprüfung); Exit 1 bei fehlender Datei.
 */

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const ROOT = process.cwd();
const OUT = path.resolve(ROOT, argValue('--json') ?? 'docs/design-2/evidence/token-inventory.json');
const TOP = Number(argValue('--top') ?? 20);

const SHEETS = [
  ['app/globals.css', 'bestand-hell'],
  ['app/dark-engineering.css', 'bestand-dunkel'],
  ['app/design-2/ds2.css', 'vorschlag-ds2'],
];
const SOURCE_DIRS = ['app', 'components', 'lib', 'store'];
const SOURCE_EXT = /\.(tsx?|jsx?|css)$/;
const SKIP_DIRS = new Set(['node_modules', '.next', 'out', 'coverage', 'test', 'tests']);

function walk(dir, files = []) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return files;
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || entry.includes('.test.')) continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, files);
    else if (SOURCE_EXT.test(entry)) files.push(full);
  }
  return files;
}

function tokensFrom(css) {
  const found = new Map();
  const re = /(--[a-z][a-z0-9-]*)\s*:\s*([^;{}]+)[;}]/g;
  let m;
  while ((m = re.exec(css))) {
    const name = m[1];
    if (!found.has(name)) found.set(name, m[2].trim());
  }
  return found;
}

/** Tailwind-Klassen im Markup, die das Tokensystem umgehen. */
function classCensus(texts) {
  const patterns = {
    'text-[…] freie Größe': /text-\[[^\]]+\]/g,
    'rounded-lg|xl|2xl|3xl': /\brounded-(?:lg|xl|2xl|3xl)\b/g,
    'shadow-lg|xl|2xl|md|sm': /\bshadow-(?:lg|xl|2xl|md|sm)\b/g,
    'z-… über 40': /\bz-(?:[5-9]\d|\d{3,})\b/g,
    'backdrop-blur': /\bbackdrop-blur[-\w]*/g,
    'bg-gradient-to-…': /\bbg-gradient-to-\w+/g,
    'animate-… (ohne spin)': /\banimate-(?!spin)\w+/g,
  };
  const out = {};
  for (const [label, re] of Object.entries(patterns)) {
    let n = 0;
    const hits = new Map();
    for (const [, text] of texts) {
      for (const m of text.matchAll(re)) {
        n += 1;
        hits.set(m[0], (hits.get(m[0]) ?? 0) + 1);
      }
    }
    out[label] = { nennungen: n, häufigste: [...hits].sort((a, b) => b[1] - a[1]).slice(0, 5) };
  }
  return out;
}

const sheets = [];
for (const [rel, serie] of SHEETS) {
  const file = path.join(ROOT, rel);
  if (!statSync(file, { throwIfNoEntry: false })) {
    console.error(`fehlende Datei: ${rel}`);
    process.exit(1);
  }
  sheets.push({ datei: rel, serie, tokens: tokensFrom(readFileSync(file, 'utf8')) });
}

const files = SOURCE_DIRS.flatMap((d) => walk(path.join(ROOT, d)));
const texts = files.map((f) => [path.relative(ROOT, f), readFileSync(f, 'utf8')]);
const allSource = texts.map(([, t]) => t).join('\n');
const cssSource = texts
  .filter(([f]) => f.endsWith('.css'))
  .map(([, t]) => t)
  .join('\n');

const rows = [];
for (const sheet of sheets) {
  for (const [name, value] of sheet.tokens) {
    const total = (allSource.match(new RegExp(`var\\(${name}[,)]`, 'g')) ?? []).length;
    const inCss = (cssSource.match(new RegExp(`var\\(${name}[,)]`, 'g')) ?? []).length;
    rows.push({
      name,
      wert: value,
      datei: sheet.datei,
      serie: sheet.serie,
      nutzung_markup: total - inCss,
      nutzung_css: inCss,
      farbliteral: /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ? 1 : 0,
    });
  }
}

// Wertdrift: derselbe Farbwert unter mehreren Namen in verschiedenen Systemen.
const byValue = new Map();
for (const r of rows) {
  if (!r.farbliteral) continue;
  const key = r.wert.toLowerCase();
  if (!byValue.has(key)) byValue.set(key, []);
  byValue.get(key).push(r);
}
const drift = [...byValue]
  .filter(([, list]) => new Set(list.map((t) => t.serie)).size > 1)
  .map(([wert, list]) => ({ wert, tokens: list.map((t) => `${t.name}@${t.serie}`) }))
  .sort((a, b) => b.tokens.length - a.tokens.length);

const ungenutzt = rows.filter((r) => r.nutzung_markup + r.nutzung_css === 0 && r.serie !== 'vorschlag-ds2');
const meistnutzung = [...rows]
  .sort((a, b) => b.nutzung_markup + b.nutzung_css - (a.nutzung_markup + a.nutzung_css))
  .slice(0, TOP);

const bestand = rows.filter((r) => r.serie !== 'vorschlag-ds2');
const report = {
  erzeugt: new Date().toISOString(),
  quelldateien: files.length,
  bestand: {
    tokens_gesamt: bestand.length,
    tokens_mit_farbliteral: bestand.filter((r) => r.farbliteral).length,
    tokens_ungenutzt: ungenutzt.length,
    vorschlag_tokens: rows.filter((r) => r.serie === 'vorschlag-ds2').length,
  },
  umgehungen: classCensus(texts),
  drift_gleicher_wert: drift,
  ungenutzt: ungenutzt.map((r) => `${r.name} (${r.datei})`),
  meistnutzung: meistnutzung.map((r) => `${r.name} ${r.nutzung_markup + r.nutzung_css}× (${r.datei})`),
  tokens: rows,
};

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');

console.log(`Quelldateien geprüft: ${report.quelldateien}`);
console.log(
  `Tokens Bestand: ${report.bestand.tokens_gesamt} (${report.bestand.tokens_mit_farbliteral} mit Farbliteral, ${report.bestand.tokens_ungenutzt} ungenutzt) · Vorschlag DS 2.0: ${report.bestand.vorschlag_tokens}`
);
console.log(`Wertdrift über Systeme: ${drift.length}`);
for (const d of drift.slice(0, 10)) console.log(`  ${d.wert} → ${d.tokens.join(', ')}`);
console.log('Umgehungen im Markup:');
for (const [label, v] of Object.entries(report.umgehungen)) console.log(`  ${label}: ${v.nennungen}`);
console.log(`\nGeschrieben: ${path.relative(ROOT, OUT)}`);
