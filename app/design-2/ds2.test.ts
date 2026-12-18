import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { TECHNICAL_PAGES } from '@/lib/seo/inventory';
import { DESIGN_2_SCREENS } from './model';
import { contrast as tokenContrast, hexFor } from './token-source';

/**
 * app/design-2/ds2.test.ts — Wächter der Design-2-Studie (Phase 1).
 *
 * Die Studie ist bewusst gekapselt. Dieser Test hält genau diese Kapselung fest,
 * damit ein späterer Umbau nicht stillschweigend Produkt-Tokens, Routing oder
 * elektrische Rechnung berührt:
 *
 *   1. Farbe und Radien liegen ausschließlich in `ds2.css` — kein Farbliteral,
 *      kein Blur, kein Radius über 4 px in der Oberfläche.
 *   2. Jedes `var(--d2-*)` in der Oberfläche ist im Stylesheet definiert.
 *   3. Die Studienrouten stehen im SEO-Inventar als technische Seiten (kein
 *      Index, keine Sitemap, kein Linkgraph-Zwang).
 *   4. Der Planer-Lesestoff importiert keinen Store, kein Routing, keinen
 *      Validator — er ist eine Projektion, keine zweite Anwendung.
 *   5. Der Kontrastnachweis im Evidence-Ordner ist aktuell: jede Paarung stimmt
 *      mit dem überein, was das Stylesheet heute definiert.
 *   6. Die Systemtafel schreibt keine Werte ab: Sie hat keine Label-Literale im
 *      Stylesheet, ihr Token-Leser löst jede Fläche auf, und seine Messung stimmt
 *      mit der Evidence überein (zweite Implementierung, eine Quelle).
 */

const ROOT = path.join(process.cwd(), 'app', 'design-2');
const SHEET = path.join(ROOT, 'ds2.css');
const EVIDENCE = path.join(process.cwd(), 'docs', 'design-2', 'evidence', 'kontraste.json');

type ContrastRow = {
  label: string;
  kind: string;
  fg: string;
  bg: string;
  value: number;
  minimum: number;
  ok: boolean;
};

type ContrastEvidence = { sheet: string; rows: ContrastRow[] };

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, files);
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts')) files.push(full);
  }
  return files;
}

function tokenDefinitions(css: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of css.matchAll(/(--d2-[a-z0-9-]+):\s*([^;]+);/g)) {
    const name = match[1];
    const value = match[2];
    if (name && value && !map.has(name)) map.set(name, value.trim());
  }
  return map;
}

function channel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? [...c].map((ch) => ch + ch).join('') : c.slice(0, 6);
  const rot = Number.parseInt(full.slice(0, 2), 16);
  const gruen = Number.parseInt(full.slice(2, 4), 16);
  const blau = Number.parseInt(full.slice(4, 6), 16);
  return 0.2126 * channel(rot) + 0.7152 * channel(gruen) + 0.0722 * channel(blau);
}

function contrast(a: string, b: string): number {
  const paare = [luminance(a), luminance(b)].sort((m, n) => n - m);
  const hi = paare[0] ?? 0;
  const lo = paare[1] ?? 0;
  return (hi + 0.05) / (lo + 0.05);
}

function blocks(css: string): Array<{ selector: string; body: string }> {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: (match[1] ?? '').replace(/\s+/g, ' ').trim(),
    body: match[2] ?? '',
  }));
}

describe('DS 2.0 · Kapselung der Studie', () => {
  const css = readFileSync(SHEET, 'utf8');
  const tokens = tokenDefinitions(css);
  const sources = sourceFiles(ROOT);

  it('trägt keine Farbe im Markup', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)) {
        offenders.push(`${path.relative(ROOT, file)}: ${match[0]}`);
      }
    }
    expect(offenders, 'Farben gehören in ds2.css').toEqual([]);
  });

  it('kennt kein Blur, keinen Radius über 4 px und keinen freien z-Wert', () => {
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/z-index:\s*\d{3,}/);

    // Statusformen (Kreis, Dreieck, Portpunkt) sind Bildzeichen, keine Eckenradien.
    const FORMZEICHEN = /__glyph|__status|\.d2-port|clip-path/;
    const uebermass: string[] = [];
    for (const block of blocks(css)) {
      if (FORMZEICHEN.test(block.selector) || FORMZEICHEN.test(block.body)) continue;
      for (const radius of block.body.matchAll(/border-radius:\s*([^;]+);/g)) {
        const werte = [...(radius[1] ?? '').matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
        if (werte.some((wert) => wert > 4)) uebermass.push(`${block.selector}: ${radius[1]}`);
      }
    }
    expect(uebermass, 'Radien kennen nur 0, 2 und 4 px').toEqual([]);
  });

  it('definiert jedes Token, das die Oberfläche verwendet', () => {
    const used = new Set<string>();
    for (const file of [...sources, SHEET]) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/var\((--d2-[a-z0-9-]+)/g)) {
        if (match[1]) used.add(match[1]);
      }
    }
    const missing = [...used].filter((token) => !tokens.has(token));
    expect(missing.sort(), 'ohne Definition unsichtbare Tokens').toEqual([]);
  });

  it('führt seine fünf Routen im SEO-Inventar als technische Seiten', () => {
    const routes = ['/design-2/', ...DESIGN_2_SCREENS.map((screen) => screen.route)];
    for (const route of routes) {
      expect(TECHNICAL_PAGES, `${route} fehlt in TECHNICAL_PAGES`).toContain(route);
    }
  });

  it('liest den Planer-Stoff ohne Store, Router oder Validator', () => {
    const text = readFileSync(path.join(ROOT, 'planner-data.ts'), 'utf8');
    expect(text).not.toMatch(/@\/store/);
    expect(text).not.toMatch(/@\/lib\/(validation|routing)/);
    expect(text).not.toMatch(/@xyflow|reactflow/);
    expect(text).toContain('knownPlans/solar.json');
  });
});

describe('DS 2.0 · Kontrastnachweis bleibt frisch', () => {
  const css = readFileSync(SHEET, 'utf8');
  const tokens = tokenDefinitions(css);
  const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8')) as ContrastEvidence;

  it('hat mindestens 45 gemessene Paarungen', () => {
    expect(evidence.rows.length).toBeGreaterThanOrEqual(45);
  });

  it('stimmt für jede Paarung mit dem aktuellen Stylesheet überein', () => {
    const veraltet: string[] = [];
    const verletzend: string[] = [];
    for (const row of evidence.rows) {
      const fg = tokens.get(row.fg);
      const bg = tokens.get(row.bg);
      if (!fg || !bg || !fg.startsWith('#') || !bg.startsWith('#')) {
        veraltet.push(`${row.label}: ${row.fg} oder ${row.bg} nicht als Hex definiert`);
        continue;
      }
      const gemessen = contrast(fg, bg);
      if (Math.abs(gemessen - row.value) > 0.02) {
        veraltet.push(`${row.label}: gemessen ${gemessen.toFixed(2)} statt ${row.value.toFixed(2)}`);
      }
      if (gemessen + 0.005 < row.minimum)
        verletzend.push(`${row.label}: ${gemessen.toFixed(2)} < ${row.minimum}`);
    }
    expect(veraltet, 'Evidence ist nicht mehr aktuell — Kontrastskript erneut ausführen').toEqual([]);
    expect(verletzend, 'WCAG-Verstoß in der Vorschlagspalette').toEqual([]);
  });
  it('hält die Typo-Rampe auch im eigenen Stylesheet ein', () => {
    const css = readFileSync(SHEET, 'utf8');
    // Rampe der Oberfläche — E11: 12 · 13 · 14 · 16 · 18 · 20 · 24 · 28 · 32
    const rampe = new Set([12, 13, 14, 16, 18, 20, 24, 28, 32]);
    // Eine einzige Ausnahme: die Typografie auf dem Blatt folgt dem Blattmaßstab.
    const blatt = ['.d2-ruler', '.d2-node', '.d2-edgelabel', '.d2-annot', '.d2-hud'];
    const fehler: string[] = [];
    for (const block of css.split('}')) {
      const offen = block.indexOf('{');
      if (offen < 0) continue;
      const selektor = block.slice(0, offen).trim();
      for (const match of block.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        const px = Number(match[1]);
        if (rampe.has(px)) continue;
        const zeile = css.slice(0, block.indexOf(match[0]) + (match.index ?? 0)).split('\n').length;
        if (px === 11 && blatt.some((praefix) => selektor.startsWith(praefix))) continue;
        fehler.push(`${selektor}: ${px} px (Zeile ${zeile})`);
      }
    }
    expect(fehler, 'Größen außerhalb der Rampe — E11 gilt auch für die Studie').toEqual([]);
    // Und die Ausnahme bleibt klein gehalten: 11 px nur auf dem Blatt.
    expect((css.match(/font-size:\s*11px/g) ?? []).length).toBeLessThanOrEqual(8);
  });

  it('lässt die Systemtafel keine Werte abschreiben', () => {
    const css = readFileSync(SHEET, 'utf8');
    // 6a: kein gedrucktes Label mehr im Stylesheet — es würde ablaufen wie einst
    expect(css.includes('--d2-hex:'), 'ds2.css enthält wieder Wert-Label').toBe(false);
    // 6b: jedes Flächenlabel der Tafel löst zu einem echten Hexwert auf
    for (const tok of [
      'canvas',
      'panel',
      'raised',
      'recess',
      'hover',
      'selected',
      'dc-bg',
      'ink',
      'ink-2',
      'ink-3',
      'oxide',
      'ok',
      'caution',
      'fault',
      'info',
    ]) {
      expect(hexFor(tok), `Token ${tok} löst nicht auf`).toMatch(/^#[0-9a-f]{6}$/);
    }
    // 6c: der Token-Leser der Tafel misst wie das Evidence-Skript
    for (const row of evidence.rows) {
      const gemessen = tokenContrast(row.fg, row.bg);
      expect(gemessen, `${row.label}: Wert fehlt`).not.toBeNull();
      expect(Math.abs((gemessen ?? 0) - row.value), `${row.label}: Δ`).toBeLessThanOrEqual(0.02);
    }
  });
});
