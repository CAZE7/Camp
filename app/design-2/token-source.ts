/**
 * DS 2.0 · Tokenquelle der Systemtafel.
 *
 * Die Tafel darf keine Zahlen abschreiben. Deshalb liest dieses Modul die
 * `--d2-*`-Definitionen aus `app/design-2/ds2.css` und berechnet Wertelabel
 * und Kontrastketten genau dort. Vorher standen die Label als
 * `--d2-hex` im Stylesheet und die Kontraste als Text in `page.tsx` — beide
 * liefen nach der Umstellung der Palette auf die Bestandswerte ab und druckten
 * gealterte Flächen und Verhältnisse. Seither rechnet die Tafel aus dem
 * Stylesheet; Wächter: `app/design-2/ds2.test.ts` (Farbliterale bleiben dort
 * verbotene Zeichen, auch in Kommentaren).
 *
 * Nur Serverbaustein: er wird von der Systemtafel (RSC) beim Build gelesen,
 * nicht vom Browser.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

const SHEET = 'app/design-2/ds2.css';

/** Erste Definition gewinnt: `:root` steht vor den kontextuellen Nachbindungen. */
function definitions(): Map<string, string> {
  const css = readFileSync(path.join(process.cwd(), SHEET), 'utf8');
  const found = new Map<string, string>();
  for (const match of css.matchAll(/(--d2-[a-z0-9-]+)\s*:\s*([^;{}]+)[;}]/g)) {
    const name = match[1];
    const value = match[2];
    if (name && value && !found.has(name)) found.set(name, value.trim());
  }
  return found;
}

const VALUES = definitions();

function fullName(tok: string): string {
  return tok.startsWith('--') ? tok : `--d2-${tok}`;
}

/** Löst `var(…)`-Ketten bis zur Inkanne auf (max. vier Schritte, keine Zyklen). */
function resolve(tok: string, seen: Set<string> = new Set()): string | null {
  const name = fullName(tok);
  if (seen.has(name)) return null;
  seen.add(name);
  const raw = VALUES.get(name);
  if (!raw) return null;
  const literal = raw.match(/#[0-9a-fA-F]{3,8}/);
  if (literal) return literal[0].toLowerCase();
  const ref = raw.match(/var\((--d2-[a-z0-9-]+)/);
  return ref?.[1] ? resolve(ref[1], seen) : null;
}

/** Der gedruckte Wert eines Tokens, z. B. der Seitengund als Hextripel. */
export function hexFor(tok: string): string {
  return resolve(tok) ?? '—';
}

function channel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? [...c].map((ch) => ch + ch).join('') : c.slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Verhältnis zweier Tokens; `null`, wenn eines nicht auflösbar ist. */
export function contrast(fg: string, bg: string): number | null {
  const a = resolve(fg);
  const b = resolve(bg);
  if (!a || !b) return null;
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const decimal = (value: number): string => value.toFixed(1).replace('.', ',');

/** Eine Messkette, z. B. `17,8 · 15,3 · 17,0` — Reihenfolge wie `bgs`. */
export function contrastChain(fg: string, bgs: readonly string[]): string {
  return bgs
    .map((bg) => contrast(fg, bg))
    .map((v) => (v === null ? '—' : decimal(v)))
    .join(' · ');
}

/** Spaltenkopf der Messkette, damit die Tafel die Flächen benennt. */
export function chainHeader(bgs: readonly string[]): string {
  return bgs.map((bg) => bg.replace('-', ' ')).join(' · ');
}

/** Einzelwert mit Anspruch, z. B. `6,0:1 (≥ 3:1)`. */
export function contrastVersus(fg: string, bg: string, need: string): string {
  const value = contrast(fg, bg);
  return value === null ? '—' : `${decimal(value)}:1 (${need})`;
}

/** Prüfspiegel: alle Tokens, die die Tafel zeigt, müssen auflösbar sein. */
export function unresolvedTokens(toks: readonly string[]): string[] {
  return toks.filter((tok) => resolve(tok) === null);
}
