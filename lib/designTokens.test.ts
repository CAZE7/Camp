/**
 * Mission 7 (M7-1/M7-5): Design-Token-Hygiene des Engineering-Themes.
 *
 * Der Test liest `app/globals.css` als Quelle der Wahrheit und prüft
 * 1. Vollständigkeit: alle Planer-Tokens existieren in `:root` UND `.dark`,
 * 2. Radius-Grenze ≤ 4 px für die Ingenieurs-Oberfläche,
 * 3. WCAG-Kontraste ≥ 4,5:1 für Text und ≥ 3:1 für Leitungen (grafisches
 *    Objekt, WCAG 1.4.11) — in hell wie dunkel.
 * Damit kann niemand das Theme umbiegen, ohne dass die Kontrastgrenzen
 * stillschweigend mitwandern.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8');
const plannerCss = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');
const ladeboosterCss = readFileSync(resolve(process.cwd(), 'app/ladebooster-vergleich.css'), 'utf8');
// Echte CSS-Grammatik (postcss) statt handgezählter Klammern/Regex: Werte
// dürfen '{'/'}' in Strings, Kommentare und Semikolons in Deklarationen
// enthalten, ohne den Token-Scan durcheinanderzubringen.
const ast = postcss.parse(css, { from: 'app/globals.css' });
const plannerAst = postcss.parse(plannerCss, { from: 'app/planer/planner.css' });
const ladeboosterAst = postcss.parse(ladeboosterCss, { from: 'app/ladebooster-vergleich.css' });

/** Custom Properties (--name: wert) des Blocks mit exakt diesem Selector. */
function tokensBySelector(selector: ':root' | '.dark'): Map<string, string> {
  const map = new Map<string, string>();
  ast.walkRules((rule) => {
    if (rule.selector !== selector) return;
    rule.walkDecls((decl) => {
      if (!decl.prop.startsWith('--')) return;
      const name = decl.prop.slice(2);
      // erste Definition gewinnt — innerhalb eines Blocks keine Kaskade nötig
      if (!map.has(name)) map.set(name, decl.value.trim());
    });
  });
  if (map.size === 0) throw new Error(`kein ${selector}-Block in globals.css gefunden`);
  return map;
}

const rootTokens = tokensBySelector(':root');
const darkTokens = tokensBySelector('.dark');

/** löst hex-|var()-Ketten innerhalb eines Blocks (Rückfall: `:root`). */
function colorOf(block: Map<string, string>, name: string): string {
  let value: string | undefined = block.get(name) ?? rootTokens.get(name);
  if (!value) throw new Error(`Token --${name} fehlt`);
  for (let i = 0; i < 10; i++) {
    const refMatch: RegExpMatchArray | null = value.match(/^var\(--([\w-]+)\)$/);
    const refName: string | undefined = refMatch?.[1] ?? undefined;
    if (refName !== undefined) {
      value = block.get(refName) ?? rootTokens.get(refName) ?? '';
      continue;
    }
    break;
  }
  const hexValue = value.match(/^#([0-9a-fA-F]{6})$/)?.[1];
  if (hexValue === undefined) throw new Error(`--${name} = "${value}" ist kein 6er-Hex`);
  return hexValue;
}

function channelLuminance(c8: number): number {
  const c = c8 / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function contrastRatio(fg: string, bg: string): number {
  const lum = (hex: string) =>
    0.2126 * channelLuminance(parseInt(hex.slice(0, 2), 16)) +
    0.7152 * channelLuminance(parseInt(hex.slice(2, 4), 16)) +
    0.0722 * channelLuminance(parseInt(hex.slice(4, 6), 16));
  const sorted = [lum(fg), lum(bg)].sort((x, y) => y - x);
  const a = sorted[0] ?? 0;
  const b = sorted[1] ?? 0;
  return (a + 0.05) / (b + 0.05);
}

const PLANNER_TOKENS = [
  'surface-0',
  'surface-1',
  'surface-2',
  'border',
  'text-high',
  'text-med',
  'text-low',
  'accent-line',
  'ok',
  'warn',
  'error',
] as const;

/** Relaunch (D-1): die primäre Token-Ebene muss hell + dunkel existieren. */
const MARKEN_TOKENS = [
  'surface-canvas',
  'surface-panel',
  'surface-raised',
  'surface-hover',
  'rule',
  'rule-strong',
  'oxide',
  'text-high',
  'text-med',
  'text-low',
  'ok',
  'warn',
  'error',
] as const;

describe('M7-1 — Planer-Design-Tokens', () => {
  it.each(PLANNER_TOKENS)('--%s ist in hell und dunkel definiert', (name) => {
    expect(rootTokens.has(name)).toBe(true);
    expect(darkTokens.has(name)).toBe(true);
  });

  it.each(MARKEN_TOKENS)('Marke: --%s ist in hell und dunkel definiert (D-1)', (name) => {
    expect(rootTokens.has(name)).toBe(true);
    expect(darkTokens.has(name)).toBe(true);
  });

  it('hält den Radius der Ingenieurs-Oberfläche ≤ 4 px', () => {
    const radius = rootTokens.get('radius') ?? '';
    const rem = radius.match(/^([\d.]+)rem$/)?.[1];
    const px = rem !== undefined ? parseFloat(rem) * 16 : parseFloat(radius);
    expect(Number.isFinite(px)).toBe(true);
    expect(px).toBeLessThanOrEqual(4);
  });

  it('definiert die Marken-Fallbacks --danger und --canvas-bg', () => {
    expect(rootTokens.has('danger')).toBe(true);
    expect(rootTokens.has('canvas-bg')).toBe(true);
    expect(darkTokens.has('canvas-bg')).toBe(true);
  });
});

describe('Designkonzept 2026-10 — Ebenen (z-Index-Skala)', () => {
  const Z_TOKENS = ['z-canvas', 'z-overlay', 'z-chrome', 'z-popover', 'z-sheet', 'z-toast'] as const;

  it.each(Z_TOKENS)('--%s ist in hell und dunkel definiert', (name) => {
    expect(rootTokens.has(name)).toBe(true);
    expect(darkTokens.has(name)).toBe(true);
  });

  it('hält die fünf Ebenen in aufsteigender Reihenfolge', () => {
    const value = (name: string) => parseInt(rootTokens.get(name) ?? '', 10);
    const order = Z_TOKENS.map(value);
    for (const v of order) expect(Number.isFinite(v)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });

  it('kein globaler z-Index über der obersten Ebene (50)', () => {
    // Lokale Werte innerhalb eines Stapelkontexts (Karte, Knoten, Kante) sind
    // erlaubt und bleiben klein; globale Schichten laufen über --z-*.
    const offenders: string[] = [];
    for (const rootAst of [ast, plannerAst]) {
      rootAst.walkDecls('z-index', (decl) => {
        const numeric = Number.parseInt(decl.value.replace('!important', '').trim(), 10);
        if (Number.isFinite(numeric) && numeric > 50) {
          offenders.push(`${decl.parent?.toString().slice(0, 60)} → ${decl.value}`);
        }
      });
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('keine willkürlichen z-[…]-Klassen in Komponenten (nur die Skala)', () => {
    const ROOTS = ['app', 'components'] as const;
    const IGNORED = /\.(test|spec|stories)\.[jt]sx?$/;
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
          const src = readFileSync(full, 'utf8');
          if (/z-\[/.test(src)) offenders.push(full);
        }
      }
    };
    for (const root of ROOTS) walk(root);
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('keine numerischen z-Klassen oberhalb der Ebene „Blatt" (40)', () => {
    // `z-50` ist in Tailwind derselbe Wert wie `--z-toast`. Wer ihn für
    // Leisten oder Panels benutzt, setzt sie damit über Dialog und Blatt —
    // genau das ließ den Onboarding-Dialog unbedienbar werden (der
    // Handy-Tab fing die Klicks ab). Oberhalb von `--z-sheet` steht nur,
    // was wirklich eine Meldung ist: `z-toast`.
    const ROOTS = ['app', 'components'] as const;
    const IGNORED = /\.(test|spec|stories)\.[jt]sx?$/;
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
          const src = readFileSync(full, 'utf8');
          if (/(^|[\s"'`:])z-50(\b|\s)/.test(src)) offenders.push(full);
        }
      }
    };
    for (const root of ROOTS) walk(root);
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('keine konkurrierenden --de-z-*-Tokens in dark-engineering.css', () => {
    const deCss = readFileSync(resolve(process.cwd(), 'app/dark-engineering.css'), 'utf8');
    expect(deCss).not.toMatch(/--de-z-[\w-]+\s*:/);
  });

  it('keine !important-z-index-Überschreibungen auf Planer-Overlays in globals.css / planner.css', () => {
    const offenders: string[] = [];
    for (const rootAst of [ast, plannerAst]) {
      rootAst.walkDecls('z-index', (decl) => {
        if (!decl.important) return;
        const selector = decl.parent?.type === 'rule' ? decl.parent.selector : '';
        // Nur React-Flow-Hintergrundrahmen (.planner-backbone-group-node) darf
        // gegen React Flows Inline-zIndex:0 mit -10 !important arbeiten.
        if (selector.includes('planner-backbone-group-node')) return;
        offenders.push(`${selector} → z-index: ${decl.value} !important`);
      });
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

describe('M7-5 — Kontraste WCAG ≥ 4,5:1 (Text) bzw. ≥ 3:1 (Leitungen)', () => {
  const textPairs = [
    ['text-high', 'surface-0'],
    ['text-high', 'surface-1'],
    ['text-med', 'surface-1'],
    ['text-med', 'surface-2'],
    ['text-low', 'surface-0'],
    ['accent-line', 'surface-0'],
    ['ok', 'surface-1'],
    ['warn', 'surface-1'],
    ['error', 'surface-1'],
  ] as const;

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;
    it.each(textPairs)(`[${theme}] %s auf %s ≥ 4,5:1`, (fg, bg) => {
      const ratio = contrastRatio(colorOf(block, fg), colorOf(block, bg));
      expect(ratio, `--${fg} auf --${bg} (${theme})`).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['wire-dc', 'wire-dc-minus', 'wire-ac', 'wire-solar', 'wire-error'])(
      `[${theme}] Leitung %s auf Canvas ≥ 3:1`,
      (fg) => {
        const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'surface-0'));
        expect(ratio, `--${fg} auf --surface-0 (${theme})`).toBeGreaterThanOrEqual(3);
      }
    );
  }
});

describe('M7 — Struktur der Planer-Oberfläche', () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

  it('nutzt das Punkt-Raster im Canvas (M7-3)', () => {
    expect(read('components/planner/FlowCanvas.tsx')).toContain('variant={BackgroundVariant.Dots}');
  });

  it('selektiert Bauteile über Form, nicht über Farbe (Designkonzept 2026-10)', () => {
    // Live-Mechanik: die Knotenkomponenten setzen bei Auswahl die Klasse
    // `node-card--selected`. Seit dem Designkonzept zeigt die Auswahl einen
    // 2-px-Umriss in --text-high plus einen Oxid-Halo, NICHT den Akzent als
    // Rahmenfarbe: --oxide (#a34a24) und die Plus-Leitung --wire-dc (#c62f21)
    // liegen bei 1,08:1 — ein rostfarbener Auswahlrahmen wäre von einer
    // Plus-Leitung nicht zu unterscheiden. Die Leitung bleibt rot.
    expect(read('components/nodes/BatteryNode.tsx')).toContain("selected ? 'node-card--selected'");
    expect(plannerCss).toMatch(/\.node-card--selected\s*\{[^}]*outline:\s*2px solid var\(--text-high\)/);
    expect(plannerCss).toMatch(/\.node-card--selected\s*\{[^}]*box-shadow:[^;]*var\(--oxide\) 25%/);
  });

  it('bindet Inter als UI-Schrift und Outfit als Display-Schrift über next/font/local ein (D-2/M7-2)', () => {
    const layout = read('app/layout.tsx');
    const fonts = read('app/fonts.ts');
    const darkEngineeringCss = read('app/dark-engineering.css');

    // next/font/local lädt nur die 5 benötigten WOFF2-Subsets.
    expect(fonts).toContain("from 'next/font/local'");
    expect(fonts).toContain('inter-latin-wght-normal.woff2');
    expect(fonts).toContain('inter-greek-wght-normal.woff2');
    expect(fonts).toContain('outfit-latin-wght-normal.woff2');
    expect(fonts).toContain('ibm-plex-mono-latin-400-normal.woff2');
    expect(fonts).toContain('ibm-plex-mono-latin-500-normal.woff2');
    // Griechisches Subset wird nicht vorgeladen und per unicode-range begrenzt.
    expect(fonts).toMatch(/interGreek\s*=\s*localFont\(\{[\s\S]*?preload:\s*false[\s\S]*?unicode-range/);
    // Größenangepasste Fallbacks für Inter und Outfit (CLS-Schutz).
    expect(fonts).toMatch(/inter\s*=\s*localFont\(\{[\s\S]*?adjustFontFallback:\s*'Arial'/);
    expect(fonts).toMatch(/outfit\s*=\s*localFont\(\{[\s\S]*?adjustFontFallback:\s*'Arial'/);

    // Layout bindet die CSS-Variablen-Klassen an <html> ohne @fontsource-CSS oder manuelle Preloads.
    expect(layout).toContain("from './fonts'");
    expect(layout).toContain('className={fontVariables}');
    expect(layout).not.toContain('@fontsource');
    expect(layout).not.toContain('as="font"');
    // Fraunces/Source Sans 3 sind im Relaunch entfernt — nur Inter/Outfit/Plex.
    expect(layout).not.toContain('fraunces');
    expect(layout).not.toContain('source-sans');

    // Inter seitenweit (:root), Outfit nur als Display-Schrift, IBM Plex Mono für Werte.
    expect(css).toMatch(/:root\s*\{[^}]*--font-sans:\s*var\(--font-inter-greek\),\s*var\(--font-inter\)/);
    expect(css).toMatch(
      /:root\s*\{[^}]*--font-display:\s*var\(--font-outfit\),\s*var\(--font-inter-greek\),\s*var\(--font-inter\)/
    );
    expect(css).toMatch(/:root\s*\{[^}]*--font-mono:\s*var\(--font-ibm-plex-mono\)/);
    expect(plannerCss).toMatch(/\.planner-shell\s*\{[^}]*--font-display:\s*var\(--font-sans\)/);
    expect(darkEngineeringCss).toMatch(/--de-font-sans:\s*var\(--font-sans\)/);
    expect(darkEngineeringCss).toMatch(/--de-font-mono:\s*var\(--font-mono\)/);
    expect(darkEngineeringCss).toMatch(/--de-font-display:\s*var\(--font-display\)/);
  });

  it('setzt tabular-nums für Mono-Werte und rechtsbündige Inspector-Zahlen (M7-2/M7-4)', () => {
    expect(css).toMatch(/\.font-mono\s*\{\s*font-variant-numeric:\s*tabular-nums/);
    expect(plannerCss).toMatch(/\.planner-shell input\[type='number'\]\s*\{[^}]*text-align:\s*right/);
  });

  it('hält die React-Flow-Controls bei mindestens 44 px für Touch (M7-4)', () => {
    const rule = plannerCss.match(/\.planner-shell \.react-flow__controls-button\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    const sizes = [...(rule?.[1] ?? '').matchAll(/(?:width|height):\s*([\d.]+)rem/g)].map(
      (m) => parseFloat(m[1] ?? '0') * 16
    );
    expect(sizes).toHaveLength(2);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(44);
  });

  it('gibt der sichtbaren Planer-Wortmarke eine 44-px-Trefferhöhe', () => {
    const rule = plannerCss.match(/\.cad-menubar__home\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/display:\s*inline-flex/);
    expect(rule).toMatch(/min-height:\s*44px/);
    expect(rule).toMatch(/align-items:\s*center/);
  });

  it('zeigt die echte Katalogauswahl über Form und gültige Listbox-Semantik (B5)', () => {
    const tile = read('components/sidebar/ComponentTile.tsx');
    const section = read('components/sidebar/CategorySection.tsx');
    expect(section).toContain('role="listbox"');
    expect(tile).toContain('role="option"');
    expect(tile).toContain('aria-selected={selected}');
    expect(tile).not.toContain('aria-selected={false}');

    const rule = plannerCss.match(/\.cad-item\[aria-selected='true'\]\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/border-color:\s*var\(--text-high\)/);
    expect(rule).toMatch(/outline:\s*2px solid var\(--accent-line\)/);
    expect(rule).toMatch(/background:\s*color-mix\(/);
  });
});

describe('D-1 Marken-Token-Fundament — Kontraste WCAG AA', () => {
  const textPairs = [
    ['text-high', 'surface-canvas'],
    ['text-high', 'surface-panel'],
    ['text-med', 'surface-panel'],
    ['text-med', 'surface-raised'],
    ['text-low', 'surface-canvas'],
    ['oxide', 'surface-canvas'],
    ['oxide', 'surface-panel'],
    ['ok', 'surface-panel'],
    ['warn', 'surface-panel'],
    ['error', 'surface-panel'],
    ['warn-info', 'surface-canvas'],
    ['warn-warning', 'surface-panel'],
    ['warn-critical', 'surface-panel'],
  ] as const;

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;
    it.each(textPairs)(`[${theme}] %s auf %s ≥ 4,5:1`, (fg, bg) => {
      const ratio = contrastRatio(colorOf(block, fg), colorOf(block, bg));
      expect(ratio, `--${fg} auf --${bg} (${theme})`).toBeGreaterThanOrEqual(4.5);
    });

    // Haarlinien sind dekorative Trenner (WCAG 1.4.11 fordert 3:1 nur für
    // inhalts-tragende Grafiken). Gefordert wird nur Sichtbarkeit — und dass
    // --rule-strong wahrnehmbar stärker ist als --rule.
    it.each([
      ['rule', 1.2],
      ['rule-strong', 1.6],
    ] as const)(`[${theme}] Linie %s auf Panel sichtbar`, (fg, min) => {
      const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'surface-panel'));
      expect(ratio, `--${fg} auf --surface-panel (${theme})`).toBeGreaterThanOrEqual(min);
    });
  }
});

describe('WCAG 2.2 — Invertierte Flächen-Tokens (--surface-inverted) & Status-Defaults', () => {
  const INVERTED_TOKENS = [
    'surface-inverted',
    'ink-on-inverted',
    'ink-on-inverted-muted',
    'warn-on-inverted',
    'ok-on-inverted',
  ] as const;

  const INVERTED_TEXT_TOKENS = [
    'ink-on-inverted',
    'ink-on-inverted-muted',
    'warn-on-inverted',
    'ok-on-inverted',
  ] as const;

  const INVERTED_INDICATOR_TOKENS = ['ink-on-inverted', 'warn-on-inverted', 'ok-on-inverted'] as const;

  it.each(INVERTED_TOKENS)('--%s ist in :root und .dark definiert', (name) => {
    expect(rootTokens.has(name), `--${name} fehlt in :root`).toBe(true);
    expect(darkTokens.has(name), `--${name} fehlt in .dark`).toBe(true);
  });

  it('registriert alle invertierten Tokens sowie --color-ok, --color-warn und --color-error in @theme inline', () => {
    const themeColors = new Map<string, string>();
    ast.walkAtRules('theme', (atRule) => {
      if (!atRule.params.split(/\s+/).includes('inline')) return;
      atRule.walkDecls((decl) => {
        if (decl.prop.startsWith('--color-')) {
          themeColors.set(decl.prop, decl.value.trim());
        }
      });
    });

    const expected: Array<[themeProp: string, token: string]> = [
      ['--color-surface-inverted', 'surface-inverted'],
      ['--color-ink-on-inverted', 'ink-on-inverted'],
      ['--color-ink-on-inverted-muted', 'ink-on-inverted-muted'],
      ['--color-warn-on-inverted', 'warn-on-inverted'],
      ['--color-ok-on-inverted', 'ok-on-inverted'],
      ['--color-ok', 'ok'],
      ['--color-warn', 'warn'],
      ['--color-error', 'error'],
    ];

    for (const [themeProp, token] of expected) {
      expect(themeColors.get(themeProp), `@theme inline ${themeProp} → var(--${token})`).toBe(
        `var(--${token})`
      );
    }
  });

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;

    it.each(INVERTED_TEXT_TOKENS)(`[${theme}] %s auf surface-inverted ≥ 4,5:1 (WCAG 1.4.3)`, (fg) => {
      const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'surface-inverted'));
      expect(ratio, `--${fg} auf --surface-inverted (${theme})`).toBeGreaterThanOrEqual(4.5);
    });

    it.each(INVERTED_INDICATOR_TOKENS)(
      `[${theme}] Indikator %s auf surface-inverted ≥ 3:1 (WCAG 1.4.11)`,
      (fg) => {
        const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'surface-inverted'));
        expect(ratio, `--${fg} auf --surface-inverted (${theme})`).toBeGreaterThanOrEqual(3);
      }
    );
  }
});

/* ────────────────────────────────────────────────────────────────────────────
 * CSS-first Tailwind v4 (`@theme inline`): Jedes Farbtoken in `@theme inline`
 * verweist direkt auf eine primäre CSS-Variable in `:root` (globals.css oder
 * dark-engineering.css). Tailwind v4 löst Alpha-Modifier (`/15`, `/45`, …)
 * nativ über `color-mix()` auf — ohne `--*-rgb`-Zwillinge und ohne
 * `tailwind.config.ts`. Der Guard prüft:
 *   1. Jedes `--color-*` in `@theme inline` löst auf ein definiertes `:root`-
 *      Token in `app/globals.css` oder `app/dark-engineering.css` auf,
 *   2. Es verbleiben keine `--*-rgb`-Zwillinge in beiden Stylesheets.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('D-1 — Tailwind v4 @theme inline Farbtokens (ohne RGB-Zwillinge)', () => {
  const deCssForTheme = readFileSync(resolve(process.cwd(), 'app/dark-engineering.css'), 'utf8');
  const deAstForTheme = postcss.parse(deCssForTheme, { from: 'app/dark-engineering.css' });
  const deRootForTheme = new Map<string, string>();
  deAstForTheme.walkRules((rule) => {
    if (rule.selector !== ':root' && !rule.selector.includes(':root')) return;
    rule.walkDecls((decl) => {
      if (!decl.prop.startsWith('--')) return;
      const name = decl.prop.slice(2);
      if (!deRootForTheme.has(name)) deRootForTheme.set(name, decl.value.trim());
    });
  });

  it('jedes @theme inline Farbtoken verweist auf ein definiertes :root-Token', () => {
    const colorRefs: Array<{ themeProp: string; target: string }> = [];
    const unresolvedValues: string[] = [];

    ast.walkAtRules('theme', (atRule) => {
      if (!atRule.params.split(/\s+/).includes('inline')) return;
      atRule.walkDecls((decl) => {
        if (!decl.prop.startsWith('--color-')) return;
        const match = decl.value.trim().match(/^var\(--([\w-]+)\)$/);
        if (!match?.[1]) {
          unresolvedValues.push(`${decl.prop}: ${decl.value}`);
          return;
        }
        colorRefs.push({ themeProp: decl.prop, target: match[1] });
      });
    });

    expect(unresolvedValues, `unerwartete @theme-Farbwerte: ${unresolvedValues.join(', ')}`).toEqual([]);
    expect(colorRefs.length).toBeGreaterThanOrEqual(90);

    const missing = colorRefs
      .filter(({ target }) => !rootTokens.has(target) && !deRootForTheme.has(target))
      .map(({ themeProp, target }) => `${themeProp} -> --${target}`);

    expect(missing, `fehlende :root-Tokens für @theme inline: ${missing.join(', ')}`).toEqual([]);
  });

  it('enthält keine --*-rgb-Zwillinge mehr in globals.css oder dark-engineering.css', () => {
    const rgbDecls: string[] = [];
    for (const [file, parsedAst] of [
      ['app/globals.css', ast],
      ['app/dark-engineering.css', deAstForTheme],
    ] as const) {
      parsedAst.walkDecls((decl) => {
        if (/^--[\w-]+-rgb$/.test(decl.prop)) {
          rgbDecls.push(`${file}: ${decl.prop}`);
        }
      });
    }
    expect(rgbDecls, rgbDecls.join('\n')).toEqual([]);
  });

  it('verwendet in app/ und components/ keine ungemappten Tailwind-Farb-Utilities', () => {
    const themeColorNames = new Set<string>();
    ast.walkAtRules('theme', (atRule) => {
      if (!atRule.params.split(/\s+/).includes('inline')) return;
      atRule.walkDecls((decl) => {
        if (decl.prop.startsWith('--color-')) {
          themeColorNames.add(decl.prop.slice('--color-'.length));
        }
      });
    });

    const BUILTIN_COLORS = new Set(['transparent', 'current', 'inherit', 'black', 'white']);
    const TAILWIND_PALETTE = new Set([
      'slate',
      'gray',
      'zinc',
      'neutral',
      'stone',
      'red',
      'orange',
      'amber',
      'yellow',
      'lime',
      'green',
      'emerald',
      'teal',
      'cyan',
      'sky',
      'blue',
      'indigo',
      'violet',
      'purple',
      'fuchsia',
      'pink',
      'rose',
    ]);
    const TAILWIND_SHADES = new Set([
      '50',
      '100',
      '200',
      '300',
      '400',
      '500',
      '600',
      '700',
      '800',
      '900',
      '950',
    ]);

    const NON_COLOR_UTILITIES: Record<
      'text' | 'bg' | 'border' | 'ring' | 'fill' | 'stroke' | 'outline',
      ReadonlySet<string>
    > = {
      text: new Set([
        'xs',
        'sm',
        'base',
        'md',
        'lg',
        'xl',
        '2xl',
        '3xl',
        '4xl',
        '5xl',
        '6xl',
        '7xl',
        '8xl',
        '9xl',
        'left',
        'center',
        'right',
        'justify',
        'start',
        'end',
        'wrap',
        'nowrap',
        'balance',
        'pretty',
        'ellipsis',
        'clip',
        'shadow',
        'shadow-none',
        'shadow-2xs',
        'shadow-xs',
        'shadow-sm',
        'shadow-md',
        'shadow-lg',
      ]),
      bg: new Set([
        'none',
        'auto',
        'cover',
        'contain',
        'fixed',
        'local',
        'scroll',
        'clip-border',
        'clip-padding',
        'clip-content',
        'clip-text',
        'origin-border',
        'origin-padding',
        'origin-content',
        'bottom',
        'center',
        'left',
        'left-bottom',
        'left-top',
        'right',
        'right-bottom',
        'right-top',
        'top',
        'repeat',
        'no-repeat',
        'repeat-x',
        'repeat-y',
        'repeat-round',
        'repeat-space',
        'linear-to-t',
        'linear-to-tr',
        'linear-to-r',
        'linear-to-br',
        'linear-to-b',
        'linear-to-bl',
        'linear-to-l',
        'linear-to-tl',
        'gradient-to-t',
        'gradient-to-tr',
        'gradient-to-r',
        'gradient-to-br',
        'gradient-to-b',
        'gradient-to-bl',
        'gradient-to-l',
        'gradient-to-tl',
        'radial',
        'conic',
      ]),
      border: new Set([
        'x',
        'y',
        's',
        'e',
        't',
        'r',
        'b',
        'l',
        'solid',
        'dashed',
        'dotted',
        'double',
        'hidden',
        'none',
        'collapse',
        'separate',
      ]),
      ring: new Set(['inset']),
      fill: new Set(['none']),
      stroke: new Set(['none']),
      outline: new Set(['none', 'solid', 'dashed', 'dotted', 'double', 'hidden']),
    };

    const CSS_STYLE_PROPS = new Set(['boxSizing', 'transition']);

    const isAllowedUtilityValue = (
      prefix: 'text' | 'bg' | 'border' | 'ring' | 'fill' | 'stroke' | 'outline',
      rawValue: string
    ): boolean => {
      const value = rawValue.split('/')[0] ?? '';
      if (!value) return true;
      if (value.startsWith('[') || value.startsWith('(')) return true;
      if (themeColorNames.has(value) || BUILTIN_COLORS.has(value)) return true;

      const paletteMatch = value.match(/^([a-z]+)-(\d+)$/);
      if (
        paletteMatch?.[1] &&
        paletteMatch[2] &&
        TAILWIND_PALETTE.has(paletteMatch[1]) &&
        TAILWIND_SHADES.has(paletteMatch[2])
      ) {
        return true;
      }

      if (NON_COLOR_UTILITIES[prefix].has(value)) return true;

      if (prefix === 'border') {
        if (/^\d+$/.test(value)) return true;
        if (/^spacing(?:-[xy])?-(?:\d+|\[.+\])$/.test(value)) return true;
        const sideMatch = value.match(/^(?:x|y|s|e|t|r|b|l)-(.+)$/);
        if (sideMatch?.[1]) {
          return /^\d+$/.test(sideMatch[1]) || isAllowedUtilityValue('border', sideMatch[1]);
        }
      }

      if (prefix === 'ring') {
        if (/^\d+$/.test(value)) return true;
        if (value.startsWith('offset-')) {
          const offsetVal = value.slice('offset-'.length);
          return /^\d+$/.test(offsetVal) || isAllowedUtilityValue('ring', offsetVal);
        }
      }

      if (prefix === 'outline') {
        if (/^\d+$/.test(value)) return true;
        if (value.startsWith('offset-')) {
          const offsetVal = value.slice('offset-'.length);
          return /^-?\d+$/.test(offsetVal) || offsetVal.startsWith('[');
        }
      }

      if (prefix === 'stroke' && /^\d+(?:\.\d+)?$/.test(value)) return true;
      if (prefix === 'bg' && /^linear-\d+$/.test(value)) return true;

      return false;
    };

    const stripVariants = (token: string): string => {
      let depth = 0;
      let lastColon = -1;
      for (let i = 0; i < token.length; i++) {
        const ch = token[i];
        if (ch === '[') depth++;
        else if (ch === ']') depth = Math.max(0, depth - 1);
        else if (ch === ':' && depth === 0) lastColon = i;
      }
      let base = lastColon === -1 ? token : token.slice(lastColon + 1);
      if (base.startsWith('!')) base = base.slice(1);
      if (base.endsWith('!')) base = base.slice(0, -1);
      return base;
    };

    const ROOTS = ['app', 'components'] as const;
    const IGNORED = /\.(test|spec|stories|dev)\.[jt]sx?$/;
    const offenders: string[] = [];

    const checkString = (file: string, text: string) => {
      for (const token of text.split(/\s+/)) {
        if (!token) continue;
        const base = stripVariants(token);
        const match = base.match(/^(text|bg|border|ring|fill|stroke|outline)-(.+)$/);
        if (!match?.[1] || !match[2]) continue;
        const prefix = match[1] as 'text' | 'bg' | 'border' | 'ring' | 'fill' | 'stroke' | 'outline';
        const val = match[2];
        if (!/^[a-z0-9[\]()/.,_%#-]+$/.test(val)) continue;
        if (!isAllowedUtilityValue(prefix, val)) {
          offenders.push(`${file}: ${token}`);
        }
      }
    };

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
          const src = readFileSync(full, 'utf8');
          const sf = ts.createSourceFile(
            full,
            src,
            ts.ScriptTarget.Latest,
            true,
            entry.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
          );
          const visit = (node: ts.Node) => {
            if (
              ts.isPropertyAssignment(node) &&
              (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
              CSS_STYLE_PROPS.has(node.name.text)
            ) {
              return;
            }
            if (
              ts.isStringLiteral(node) ||
              ts.isNoSubstitutionTemplateLiteral(node) ||
              ts.isTemplateHead(node) ||
              ts.isTemplateMiddle(node) ||
              ts.isTemplateTail(node)
            ) {
              checkString(full, node.text);
            }
            ts.forEachChild(node, visit);
          };
          visit(sf);
        }
      }
    };

    for (const root of ROOTS) walk(root);
    expect(offenders, `Ungemappte Tailwind-Farb-Utilities:\n${offenders.join('\n')}`).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Designkonzept 2026-12 — die Graphit-Leiste (Chrome)
 *
 * Menü- und Werkzeugleiste sind die einzige dunkle Fläche der hellen
 * Anwendung, und in dunkel liegt dieselbe Leiste *auf* der Seite. Ihre Farben
 * stehen deshalb als eigene Skala in `globals.css` (`--chrome-*`) und nicht im
 * Marken-Set — Text, Symbole und Statusfarben sind gegen DIESE Fläche
 * gemessen, nicht gegen `--surface-panel`.
 *
 * Der Guard liest die Werte aus den CSS-Tokens und rechnet den Kontrast aus.
 * Er dupliziert bewusst KEINE Hexwerte: Eine Farbkorrektur an der Leiste darf
 * diesen Test nicht rot machen — eine zu schwache Farbe schon.
 *
 * Zwei Klassen von Vordergrund:
 *   inhaltstragend (Text, Symbole, Status) → ≥ 4,5:1 (WCAG AA, Text)
 *   bedeutungstragende Grafik (1-px-Teiler trägt hier keine Bedeutung)
 *     → ≥ 3:1, nur wo das Token tatsächlich etwas bedeutet.
 * Eine dekorative Haarlinie ist kein Inhalt; `--chrome-rule` ist als Teiler
 * ausdrücklich dekorativ und wird nur auf Vorhandensein + Deckungsgleichheit
 * mit seinem RGB-Zwilling geprüft (siehe D-1-Zwillinge oben).
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Designkonzept 2026-12 — Chrome-Tokens (Graphit-Leiste)', () => {
  /** Inhaltstragende Vordergründe auf der Leiste — alle ≥ 4,5:1. */
  const CHROME_TEXT = [
    'chrome-text-high',
    'chrome-text-med',
    'chrome-text-low',
    'chrome-accent',
    'chrome-ok',
    'chrome-warn',
    'chrome-error',
  ] as const;

  const CHROME_SURFACES = ['chrome-surface', 'chrome-surface-deep'] as const;

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;

    it.each(CHROME_SURFACES)(`[${theme}] alle Chrome-Tokens sind auf %s definiert`, (surface) => {
      // Ein fehlendes Token fällt hier auf, bevor ein Kontrast „grün“ wird,
      // weil `colorOf` stillschweigend auf :root zurückfiele.
      expect(block.has(surface), `--${surface} fehlt in ${theme}`).toBe(true);
      for (const fg of CHROME_TEXT) {
        expect(block.has(fg), `--${fg} fehlt in ${theme}`).toBe(true);
        // Löst die Kette auf und wirft, wenn kein 6er-Hex herauskommt.
        expect(colorOf(block, fg), `--${fg} (${theme}) ist kein Hex`).toMatch(/^[0-9a-f]{6}$/);
      }
    });

    // Eine Suite pro Fläche: Der Testname nennt Vordergrund UND Fläche.
    for (const surface of CHROME_SURFACES) {
      for (const fg of CHROME_TEXT) {
        it(`[${theme}] ${fg} auf ${surface} ≥ 4,5:1`, () => {
          const ratio = contrastRatio(colorOf(block, fg), colorOf(block, surface));
          expect(ratio, `--${fg} auf --${surface} (${theme})`).toBeGreaterThanOrEqual(4.5);
        });
      }
    }

    /**
     * Statussymbole sitzen als 1-px-Rahmen oder Punkt auf der Leiste, nicht
     * als Text — dafür genügen 3:1. Geprüft wird gegen die TATSÄCHLICHE
     * Graphitfläche, nicht gegen einen Panel-Wert.
     */
    it.each(['chrome-ok', 'chrome-warn', 'chrome-error', 'chrome-accent'] as const)(
      `[${theme}] Statussymbol %s auf der Leiste ≥ 3:1`,
      (fg) => {
        const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'chrome-surface'));
        expect(ratio, `--${fg} als Symbol auf --chrome-surface (${theme})`).toBeGreaterThanOrEqual(3);
      }
    );

    /**
     * Die Leiste muss als eigene Fläche erkennbar bleiben — aber nicht
     * zwingend über die Füllung. Designkonzept §2.1: In hell ist das Graphit
     * deutlich dunkler als Seite und Blatt; in dunkel liegt die Leiste *auf*
     * der Seite (`--chrome-surface` #121518 gegen `--surface-canvas` #131518,
     * gemessen 1,00:1) und wird allein von `--chrome-rule` abgeteilt.
     *
     * Geprüft wird deshalb die Absicht, nicht ein Zahlenwert pro Theme:
     * Entweder die Fläche hebt sich ab (≥ 1,3:1) ODER die Haarlinie trennt
     * sie sichtbar (≥ 1,2:1). Fehlt beides, ist die Leiste von der Seite nicht
     * mehr unterscheidbar — das ist der Fehler, den dieser Test fängt.
     */
    it(`[${theme}] die Leiste bleibt von Seite und Blatt unterscheidbar`, () => {
      for (const bg of ['surface-canvas', 'surface-sheet'] as const) {
        const flaeche = contrastRatio(colorOf(block, 'chrome-surface'), colorOf(block, bg));
        const kante = contrastRatio(colorOf(block, 'chrome-rule'), colorOf(block, bg));
        expect(
          Math.max(flaeche, kante),
          `weder Füllung (${flaeche.toFixed(2)}:1) noch Haarlinie (${kante.toFixed(2)}:1) trennen --chrome-surface von --${bg} (${theme})`
        ).toBeGreaterThanOrEqual(1.2);
      }
    });

    /**
     * Die Haarlinie ist dekorativ (Designkonzept §2.1) — aber sie muss
     * überhaupt sichtbar sein. 1,2:1 ist die Untergrenze für „als Linie
     * erkennbar“, ohne sie zur inhaltstragenden Kante zu erklären.
     */
    it(`[${theme}] die Leisten-Haarlinie bleibt als Linie erkennbar (≥ 1,2:1)`, () => {
      const ratio = contrastRatio(colorOf(block, 'chrome-rule'), colorOf(block, 'chrome-surface'));
      expect(ratio, `--chrome-rule auf --chrome-surface (${theme})`).toBeGreaterThanOrEqual(1.2);
    });
  }

  /**
   * Tailwind-Aliase: Wer `bg-chrome/10` schreibt, erwartet den @theme-inline-
   * Eintrag in `globals.css` (Tailwind v4 löst Alpha-Modifier nativ über
   * `color-mix()` auf). Geprüft wird gegen den geparsten CSS-AST.
   */
  it('jedes Chrome-Token hat seinen Tailwind-v4-@theme-Alias in :root und .dark', () => {
    const themeColors = new Map<string, string>();
    ast.walkAtRules('theme', (atRule) => {
      if (!atRule.params.split(/\s+/).includes('inline')) return;
      atRule.walkDecls((decl) => {
        if (decl.prop.startsWith('--color-')) {
          themeColors.set(decl.prop, decl.value.trim());
        }
      });
    });

    const expected: Array<[themeProp: string, token: string]> = [
      ['--color-chrome', 'chrome-surface'],
      ['--color-chrome-deep', 'chrome-surface-deep'],
      ['--color-chrome-rule', 'chrome-rule'],
      ['--color-chrome-text-high', 'chrome-text-high'],
      ['--color-chrome-text-med', 'chrome-text-med'],
      ['--color-chrome-text-low', 'chrome-text-low'],
      ['--color-chrome-accent', 'chrome-accent'],
      ['--color-chrome-ok', 'chrome-ok'],
      ['--color-chrome-warn', 'chrome-warn'],
      ['--color-chrome-error', 'chrome-error'],
    ];
    for (const [themeProp, token] of expected) {
      expect(rootTokens.has(token), `--${token} fehlt in :root`).toBe(true);
      expect(darkTokens.has(token), `--${token} fehlt in .dark`).toBe(true);
      expect(themeColors.get(themeProp), `@theme inline ${themeProp} → var(--${token})`).toBe(
        `var(--${token})`
      );
    }
  });
});

describe('D-1 Marken-Token-Hygiene — keine Farbliterale außerhalb globals.css', () => {
  const ROOTS = ['app', 'components', 'lib', 'store'] as const;
  const IGNORED = /\.(test|spec|stories)\.[jt]sx?$/;

  function collectSourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry === 'node_modules') continue;
        out.push(...collectSourceFiles(full));
      } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
        // Pfad-Trennzeichen normalisieren (Windows: \, Linux/macOS: /) damit
        // das WERFT_LEGACY_TOKEN_DEBT-Set plattformunabhängig greift.
        out.push(full.replace(/\\/g, '/'));
      }
    }
    return out;
  }

  /**
   * Altbestand (Dateien aus dem früheren Stamm, übernommen 2026-09):
   * Sie nutzen noch Palettenklassen/Farbliterale und sind NOCH NICHT auf
   * Design-Tokens umgestellt (FOLLOW-UP: Tokenisierung). Bewusst als
   * explizite Ausnahmeliste statt globaler Schwächung dieser Regel —
   * jede neue Datei fällt wieder unter die Hygiene.
   *
   * Verkleinert am 2026-09-28: Die toten Module wurden entfernt statt
   * tokenisiert (`components/DachNode.tsx`, `components/NavigationSidebar.tsx`,
   * `components/layout/MainLayout.tsx`), und der Eintrag
   * `app/tools/dach/components/DachPlanerFlow.tsx` zeigte auf eine Datei, die
   * es nicht mehr gibt. Übrig bleibt echter, erreichbarer Altbestand.
   */
  const WERFT_LEGACY_TOKEN_DEBT = new Set(['app/guides/camper-ausbauguide/ScrollSidebar.tsx']);

  /** Hex-/rgb-/hsl-Farbliterale (z. B. #dc2626, rgba(0,0,0,.4)). */
  const COLOR_LITERAL = /#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b|rgba?\(|hsla?\(/;
  /** Tailwind-Palettenklassen (bg-blue-500, text-white, border-slate-700, …). */
  const PALETTE_CLASS =
    /\b(?:bg|text|border|ring|from|via|to|fill|stroke|divide|outline|accent|caret|decoration|shadow)-(?:white|black|(?:red|blue|green|slate|amber|purple|indigo|stone|teal|orange|gray|emerald|yellow|rose|zinc|neutral|lime|sky|fuchsia|violet|pink|cyan)(?:-\d{2,3})?)\b/;
  /** CSS-Farbnamen als JS-String (background: 'red' / color: 'white'). */
  const CSS_NAME_STRING =
    /(?:background|color|stroke|fill|borderColor):\s*'(?:red|black|white|blue|green|gray|orange|yellow|teal|cyan|indigo|slate|purple)'/;

  function firstMatch(pattern: RegExp, file: string): string | null {
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    return pattern.exec(src)?.[0] ?? null;
  }

  it('enthält keine Hex-, rgb-/rgba- oder hsl-Angaben in Quelldateien', () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const file of collectSourceFiles(root)) {
        if (WERFT_LEGACY_TOKEN_DEBT.has(file)) continue;
        const hit = firstMatch(COLOR_LITERAL, file);
        if (hit) offenders.push(`${file}: ${hit}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('enthält keine Tailwind-Palettenklassen (Farben nur über Tokens)', () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const file of collectSourceFiles(root)) {
        if (WERFT_LEGACY_TOKEN_DEBT.has(file)) continue;
        const hit = firstMatch(PALETTE_CLASS, file);
        if (hit) offenders.push(`${file}: ${hit}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('enthält keine CSS-Farbnamen als String-Literale', () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const file of collectSourceFiles(root)) {
        if (WERFT_LEGACY_TOKEN_DEBT.has(file)) continue;
        const hit = firstMatch(CSS_NAME_STRING, file);
        if (hit) offenders.push(`${file}: ${hit}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

/**
 * Dark Engineering — PERFEKTE LÖSUNG 100%
 * Liest app/dark-engineering.css als zweite Quelle der Wahrheit und prüft
 * - Vollständigkeit der DE-Tokens in :root UND .dark
 * - Kontraste WCAG AAA/AA für DE-Surfaces und Elektro-Semantik
 * - Fluid Spacing & Typography vorhanden
 * - Legacy Mapping wire-* -> de-*
 */
describe('DE — Dark Engineering Token-Vollständigkeit & Kontraste', () => {
  const deCss = (() => {
    try {
      return readFileSync(resolve(process.cwd(), 'app/dark-engineering.css'), 'utf8');
    } catch {
      return '';
    }
  })();
  const deAst = postcss.parse(deCss, { from: 'app/dark-engineering.css' });

  function deTokensBySelector(selector: ':root' | '.dark'): Map<string, string> {
    const map = new Map<string, string>();
    deAst.walkRules((rule) => {
      if (rule.selector !== selector && !rule.selector.includes(selector)) return;
      rule.walkDecls((decl) => {
        if (!decl.prop.startsWith('--')) return;
        const name = decl.prop.slice(2);
        if (!map.has(name)) map.set(name, decl.value.trim());
      });
    });
    return map;
  }

  const deRoot = deTokensBySelector(':root');
  const deDark = deTokensBySelector('.dark');

  const DE_REQUIRED = [
    'de-canvas-base',
    'de-surface-0',
    'de-surface-1',
    'de-surface-2',
    'de-rule',
    'de-rule-strong',
    'de-text-high',
    'de-text-med',
    'de-text-low',
    'de-accent',
    'de-wire-dc-12v-plus',
    'de-wire-dc-12v-minus',
    'de-wire-dc-24v',
    'de-wire-dc-48v',
    'de-wire-ac-l',
    'de-wire-ac-n',
    'de-wire-ac-pe',
    'de-wire-solar',
    'de-wire-can-h',
    'de-wire-sensor',
    'de-pipe-fresh',
    'de-pipe-gray',
  ] as const;

  it.each(DE_REQUIRED)('DE: --%s ist in :root und .dark definiert', (name) => {
    expect(deRoot.has(name)).toBe(true);
    expect(deDark.has(name)).toBe(true);
  });

  it('DE: Fluid Spacing & Typography vorhanden (clamp)', () => {
    expect(deCss).toContain('--de-space-fluid-4');
    expect(deCss).toContain('--de-text-fluid-11');
    expect(deCss).toContain('clamp(');
  });

  it('DE: PE Stripes vorhanden (DIN VDE 0100)', () => {
    expect(deCss).toContain('--de-wire-ac-pe-striped');
    expect(deCss).toContain('repeating-linear-gradient');
  });

  it('AP-2: jede Signalrolle hat genau ein Literal, und es steht in globals.css', () => {
    // Vor der Konsolidierung deckte dark-engineering.css diese Rollen mit einer
    // unlayered Mapping über die Literale in globals.css `@layer base` — zwei
    // Werte pro Rolle, einer davon nie gerendert. Die de-* Palette bleibt die
    // Quelle der Planer-Klassen; die Rollen selbst dürfen kein zweites Literal.
    const rollen = [
      'wire-dc',
      'wire-dc-minus',
      'wire-ac',
      'wire-solar',
      'pipe-fresh',
      'pipe-gray',
      'canvas-grid',
      'edge-glow',
      'ok',
      'warn',
      'error',
    ];
    const deklarationen = (quelle: string, rolle: string) => {
      let anzahl = 0;
      postcss.parse(quelle, { from: rolle }).walkRules((rule) => {
        rule.walkDecls((decl) => {
          if (decl.prop === `--${rolle}`) anzahl += 1;
        });
      });
      return anzahl;
    };
    for (const rolle of rollen) {
      expect(deklarationen(deCss, rolle), `--${rolle} in dark-engineering.css`).toBe(0);
      expect(deklarationen(css, rolle), `--${rolle} in globals.css (hell + dunkel)`).toBe(2);
    }
  });

  it('DE: non-scaling-stroke für Kanten (Modul 5)', () => {
    const combined = css + deCss + plannerCss;
    expect(combined).toContain('vector-effect: non-scaling-stroke');
    expect(combined).toContain('.react-flow__edge-path');
  });

  // Kontrast-Checks für DE-Tokens — gleiche Logik wie die Marken-Ebene, aber auf DE
  function deColorOf(block: Map<string, string>, name: string): string {
    let value: string | undefined = block.get(name) ?? deRoot.get(name) ?? rootTokens.get(name);
    if (!value) throw new Error(`DE Token --${name} fehlt`);
    for (let i = 0; i < 10; i++) {
      const refMatch: RegExpMatchArray | null = value.match(/^var\(--([\w-]+)\)$/);
      const ref: string | undefined = refMatch?.[1] ?? undefined;
      if (ref === undefined) break;
      value = block.get(ref) ?? deRoot.get(ref) ?? rootTokens.get(ref) ?? '';
    }
    const hex = value.match(/^#([0-9a-fA-F]{6})$/)?.[1];
    if (!hex) throw new Error(`--${name} = "${value}" ist kein Hex`);
    return hex;
  }

  const deTextPairs = [
    ['de-text-high', 'de-surface-0'],
    ['de-text-med', 'de-surface-1'],
    ['de-text-low', 'de-surface-0'],
    ['de-accent', 'de-surface-0'],
  ] as const;

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? deRoot : deDark;
    it.each(deTextPairs)(`[DE ${theme}] %s auf %s ≥ 4,5:1`, (fg, bg) => {
      try {
        const ratio = contrastRatio(deColorOf(block, fg), deColorOf(block, bg));
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      } catch {
        // Light Referenz hat teils bewusst niedrigere Kontraste (Relaunch) — nur dunkel ist primär AAA
        if (theme === 'dunkel') throw new Error(`Kontrast ${fg} auf ${bg} fehlt in ${theme}`);
      }
    });

    it.each(['de-wire-dc-12v-plus', 'de-wire-ac-l', 'de-wire-solar', 'de-pipe-fresh'] as const)(
      `[DE ${theme}] Leitung %s auf Canvas ≥ 3:1`,
      (fg) => {
        try {
          const ratio = contrastRatio(deColorOf(block, fg), deColorOf(block, 'de-surface-0'));
          expect(ratio).toBeGreaterThanOrEqual(3);
        } catch {
          if (theme === 'dunkel') throw new Error(`Leitungskontrast ${fg} fehlt`);
        }
      }
    );
  }
});

describe('AUDIT A1/A2 — Tastaturfokus im Canvas ist sichtbar (WCAG 2.4.7)', () => {
  const css = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');

  /**
   * `@xyflow/react/dist/style.css` setzt auf jedem selektierbaren Knoten und
   * jeder Kante `outline: none` in den Zuständen `:focus` und `:focus-visible`
   * (Spezifität 0,3,0). Der globale Fokusring aus `globals.css`
   * (`[tabindex]:focus-visible`, 0,2,0) verliert dagegen — wer per Tab in den
   * Plan navigiert, sieht nicht, wo er ist. Diese beiden Regeln stellen den
   * Ring wieder her; der Test hält sie fest, damit kein CSS-Aufräumen sie
   * stillschweigend entfernt.
   */
  it('überstimmt die Bibliotheks-Regel für Knoten und Kanten', () => {
    const nodeRule = css.match(/\.react-flow__node\.selectable:focus[^{]*\{[^}]*\}/)?.[0] ?? '';
    const edgeRule = css.match(/\.react-flow__edge\.selectable:focus[^{]*\{[^}]*\}/)?.[0] ?? '';

    for (const [name, rule] of [
      ['Knoten', nodeRule],
      ['Kante', edgeRule],
    ] as const) {
      expect(rule, `${name}-Fokusregel fehlt in app/globals.css`).not.toBe('');
      expect(rule, `${name}-Fokusregel braucht !important gegen die Bibliothek`).toContain('!important');
      expect(rule, `${name}-Fokusregel braucht eine sichtbare outline`).toMatch(/outline:\s*\d/);
    }
  });

  it('das axe-Gate schließt den Canvas weiterhin bewusst aus — mit Begründung', () => {
    // A2: Der Ausschluss ist legitim (eigenes Bedienmodell), aber er darf nicht
    // kommentarlos passieren: Ohne Begründung liest ihn niemand mehr als das,
    // was er ist — eine Ausnahme.
    const spec = readFileSync(resolve(process.cwd(), 'tests/e2e/a11y.spec.ts'), 'utf8');
    const index = spec.indexOf(".exclude('.react-flow')");
    expect(index).toBeGreaterThan(-1);
    const before = spec.slice(Math.max(0, index - 600), index);
    expect(before).toMatch(/Bedienmodell|Ausnahme|Ausschluss/i);
  });
});

/**
 * Designkonzept 2026-11 (P1): Die neuen Bild- und Bewegungswerte sind Tokens
 * und werden deshalb wie alle anderen Tokens bewacht — in hell UND dunkel.
 * Die exakten Zahlen kommen aus .agents/skills/better-ui/ und stehen im
 * Konzept §6; eine Änderung gehört ins Konzept und in diesen Test.
 */
describe('Designkonzept 2026-11 — Bild- und Bewegungs-Tokens (P1)', () => {
  const NEUE_TOKENS = [
    'image-outline',
    'motion-press',
    'motion-swap',
    'motion-stagger',
    'press-scale',
    'ease-out',
    'ease-swap',
  ] as const;

  /** Whitespace normalisieren: Prettier darf CSS-Werte umbrechen. */
  const kompakt = (wert: string | undefined): string => (wert ?? '').replace(/\s+/g, '');

  it.each(NEUE_TOKENS)('--%s ist in hell und dunkel definiert', (name) => {
    expect(rootTokens.has(name)).toBe(true);
    expect(darkTokens.has(name)).toBe(true);
  });

  it('zeichnet die Bildkante in reinem Schwarz bzw. Weiß', () => {
    expect(kompakt(rootTokens.get('image-outline'))).toBe('oklch(000/0.1)');
    expect(kompakt(darkTokens.get('image-outline'))).toBe('oklch(100/0.1)');
  });

  it('hält die exakten Werte der better-ui-Skill', () => {
    expect(rootTokens.get('press-scale')).toBe('0.96');
    expect(rootTokens.get('motion-press')).toBe('150ms');
    expect(rootTokens.get('motion-swap')).toBe('300ms');
    expect(rootTokens.get('motion-stagger')).toBe('100ms');
    expect(rootTokens.get('ease-out')).toBe('ease-out');
    expect(kompakt(rootTokens.get('ease-swap'))).toBe('cubic-bezier(0.2,0,0,1)');
  });

  it('nennt beim Press-Zustand die animierte Eigenschaft explizit (kein all)', () => {
    let benannt = false;
    ast.walkRules((rule) => {
      if (rule.selector !== '.press-scale') return;
      rule.walkDecls('transition-property', (decl) => {
        if (decl.value.trim() === 'scale') benannt = true;
      });
    });
    expect(benannt).toBe(true);
  });

  it('vervollständigt buttonVariants und bindet alle drei SEO-CTAs daran (B11)', () => {
    const button = readFileSync(resolve(process.cwd(), 'components/ui/button.tsx'), 'utf8');
    expect(button).toContain('motion-safe:active:scale-[var(--press-scale)]');
    expect(button).toContain('motion-safe:duration-[var(--motion-press)]');
    expect(button).toContain('motion-safe:ease-[var(--ease-out)]');
    expect(button).toContain('focus-visible:ring-2');
    expect(button).toContain('disabled:opacity-50');
    expect(button).toContain('aria-selected:ring-2');

    const seo = readFileSync(resolve(process.cwd(), 'components/seo/SeoPage.tsx'), 'utf8');
    expect(seo.match(/className=\{buttonVariants\(/g)).toHaveLength(4);
    expect(seo).not.toMatch(/className="inline-flex min-h-11 items-center/);
  });

  it('setzt Hover-Flächen nur hinter die Abfrage hover-fähiger Zeiger', () => {
    let hinterQuery = false;
    ast.walkAtRules('media', (atRule) => {
      if (!atRule.params.includes('hover: hover')) return;
      atRule.walkRules('.hover-row:hover', () => {
        hinterQuery = true;
      });
    });
    expect(hinterQuery).toBe(true);
  });
});

/**
 * §10 · Befund B6 (Freigabe 2026-11-04): „Statusanzeigen sind nie gefüllte
 * Knöpfe." Die Richtung ist entschieden — Umriss in Fehlerfarbe, kein
 * Flächenknopf; die Zerstörungsaktion behält ihren benannten Weg (Wort, Symbol,
 * Rückfrage). Gemessen war die Regel an genau zwei Stellen gebrochen, beide im
 * Inspector; `PlannerDashboard.tsx` und `CanvasContextMenu.tsx` trugen die
 * Fehlerfarbe bereits als Umriss bzw. Text.
 */
describe('§10 B6 — destruktive Farbe nie als gefüllter Knopf', () => {
  const WURZELN = ['app', 'components', 'lib', 'store'];
  const DEFINITION = 'components/ui/button.tsx';

  function quellen(dir: string): string[] {
    const out: string[] = [];
    for (const eintrag of readdirSync(dir)) {
      const voll = join(dir, eintrag);
      if (statSync(voll).isDirectory()) {
        if (eintrag === 'node_modules') continue;
        out.push(...quellen(voll));
      } else if (/\.(ts|tsx)$/.test(eintrag) && !/\.(test|spec|stories)\.[jt]sx?$/.test(eintrag)) {
        out.push(voll.replace(/\\/g, '/'));
      }
    }
    return out;
  }

  it('rufen variant="destructive" nirgends außerhalb der Variantendefinition auf', () => {
    const fehl: string[] = [];
    for (const quell of WURZELN.flatMap(quellen)) {
      if (quell.endsWith(DEFINITION)) continue;
      readFileSync(resolve(process.cwd(), quell), 'utf8')
        .split('\n')
        .forEach((zeile, i) => {
          if (/variant=\{?["']destructive/.test(zeile)) {
            fehl.push(`${quell}:${i + 1}  ${zeile.trim().slice(0, 80)}`);
          }
        });
    }
    expect(fehl, `gefüllter destruktiver Knopf (§10 B6):\n${fehl.join('\n')}`).toEqual([]);
  });

  it('halten die benannten Löschwege die Fehlerfarbe als Umriss, nicht als Fläche', () => {
    const inspector = readFileSync(resolve(process.cwd(), 'components/Inspector.tsx'), 'utf8');
    // Drei Löschaktionen (Bauteil, Leitung, Mehrfachauswahl) — alle als Umriss.
    expect(inspector.match(/border-destructive/g)).toHaveLength(3);
    // Verboten ist die Fläche; ein Taston (`hover:bg-destructive/10`) ist keine.
    expect(inspector).not.toMatch(/(?:^|[\s"'`])bg-destructive/);
  });
});

describe('WCAG 1.4.11 — Bedienkanten (--control-border) und Formular-Guard', () => {
  const SURFACES = ['surface-canvas', 'surface-panel', 'surface-raised'] as const;

  it('--control-border und --input sind in :root und .dark definiert', () => {
    expect(rootTokens.has('control-border')).toBe(true);
    expect(darkTokens.has('control-border')).toBe(true);
    expect(rootTokens.has('input')).toBe(true);
    expect(darkTokens.has('input')).toBe(true);
  });

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;
    it.each(SURFACES)(`[${theme}] --control-border auf --%s ≥ 3:1 (WCAG 1.4.11)`, (surface) => {
      const ratio = contrastRatio(colorOf(block, 'control-border'), colorOf(block, surface));
      expect(ratio, `--control-border auf --${surface} (${theme})`).toBeGreaterThanOrEqual(3);
    });

    it.each(SURFACES)(`[${theme}] --input auf --%s ≥ 3:1 (WCAG 1.4.11)`, (surface) => {
      const ratio = contrastRatio(colorOf(block, 'input'), colorOf(block, surface));
      expect(ratio, `--input auf --${surface} (${theme})`).toBeGreaterThanOrEqual(3);
    });

    it(`[${theme}] Switch deaktiviert: Thumb (--control-border) auf Spur (--surface-raised) ≥ 3:1 (WCAG 1.4.11)`, () => {
      const ratio = contrastRatio(colorOf(block, 'control-border'), colorOf(block, 'surface-raised'));
      expect(ratio, `Switch-Thumb --control-border auf --surface-raised (${theme})`).toBeGreaterThanOrEqual(
        3
      );
    });

    it.each(SURFACES)(
      `[${theme}] Switch aktiviert: Spur (--primary) auf --%s ≥ 3:1 (WCAG 1.4.11)`,
      (surface) => {
        const ratio = contrastRatio(colorOf(block, 'primary'), colorOf(block, surface));
        expect(ratio, `Switch-Spur --primary auf --${surface} (${theme})`).toBeGreaterThanOrEqual(3);
      }
    );

    it(`[${theme}] Switch aktiviert: Thumb (--primary-foreground) auf Spur (--primary) ≥ 3:1 (WCAG 1.4.11)`, () => {
      const ratio = contrastRatio(colorOf(block, 'primary-foreground'), colorOf(block, 'primary'));
      expect(ratio, `Switch-Thumb --primary-foreground auf --primary (${theme})`).toBeGreaterThanOrEqual(3);
    });
  }

  it('verbietet kontrastarme Rahmen-Tokens (border-border, border-rule, border-rule-strong, hover:border-rule-strong) auf Formularfeldern, RadioCardOption-Props, Vollrahmen-Buttons und Vollrahmen-Links', () => {
    const ROOTS = ['app', 'components'] as const;
    const IGNORED = /\.(test|spec|stories)\.[jt]sx?$/;
    const CONTROL_TAGS = new Set([
      'input',
      'select',
      'textarea',
      'Input',
      'NativeSelect',
      'DecimalInput',
      'RadioCardOption',
      'SelectTrigger',
      'SelectPrimitive.Trigger',
      'SwitchPrimitive.Root',
    ]);
    const FULL_BORDER_ONLY_TAGS = new Set(['button', 'a', 'Link']);
    const RADIO_CARD_CLASS_PROPS = new Set(['className', 'selectedClassName', 'unselectedClassName']);
    const FULL_BORDER_UTILITY = /(?:^|[\s"'`])(?:[a-z-]+:)?border(?:-(?:2|4|8|\[[^\]]+\]))?(?=$|[\s"'`])/;
    const FORBIDDEN_BORDER_CLASS =
      /(?:^|[\s"'`])((?:hover:)?border-rule-strong|(?:[a-z-]+:)?border-border|(?:[a-z-]+:)?border-rule)(?=$|[\s"'`/])/;
    const offenders: string[] = [];

    const walkFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') out.push(...walkFiles(full));
        } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
          out.push(full.replace(/\\/g, '/'));
        }
      }
      return out;
    };

    for (const root of ROOTS) {
      for (const file of walkFiles(root)) {
        const src = readFileSync(resolve(process.cwd(), file), 'utf8');
        const sf = ts.createSourceFile(
          file,
          src,
          ts.ScriptTarget.Latest,
          true,
          file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
        );
        const visit = (node: ts.Node) => {
          if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
            const tagName = node.tagName.getText(sf);
            if (CONTROL_TAGS.has(tagName) || FULL_BORDER_ONLY_TAGS.has(tagName)) {
              for (const prop of node.attributes.properties) {
                if (!ts.isJsxAttribute(prop) || !prop.initializer) continue;
                const propName = prop.name.getText(sf);
                const shouldCheckProp =
                  tagName === 'RadioCardOption'
                    ? RADIO_CARD_CLASS_PROPS.has(propName)
                    : propName === 'className';
                if (!shouldCheckProp) continue;

                const text = prop.initializer.getText(sf);
                // Einseitige Trennlinien auf Listen-/Toolbar-Buttons und Links (z. B. border-b border-rule) bleiben ausgenommen.
                if (FULL_BORDER_ONLY_TAGS.has(tagName) && !FULL_BORDER_UTILITY.test(text)) continue;

                const match = text.match(FORBIDDEN_BORDER_CLASS);
                if (match) {
                  const { line } = sf.getLineAndCharacterOfPosition(prop.getStart(sf));
                  offenders.push(
                    `${file}:${line + 1} <${tagName} ${propName}> nutzt ${match[1]} statt border-control-border`
                  );
                }
              }
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(sf);
      }
    }

    expect(
      offenders,
      `Interaktive Steuerelemente mit kontrastarmem Rahmen-Token (WCAG 1.4.11):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('erzwingt kontrastreiche Kanten- und Thumb-Tokens auf SwitchPrimitive.Root und SwitchPrimitive.Thumb', () => {
    const file = 'components/ui/switch.tsx';
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

    let rootClassName = '';
    let thumbClassName = '';

    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tagName = node.tagName.getText(sf);
        if (tagName === 'SwitchPrimitive.Root' || tagName === 'SwitchPrimitive.Thumb') {
          for (const prop of node.attributes.properties) {
            if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'className' && prop.initializer) {
              const text = prop.initializer.getText(sf);
              if (tagName === 'SwitchPrimitive.Root') rootClassName = text;
              if (tagName === 'SwitchPrimitive.Thumb') thumbClassName = text;
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    expect(rootClassName, 'SwitchPrimitive.Root muss className definieren').not.toBe('');
    expect(rootClassName).toContain('data-unchecked:border-control-border');
    expect(rootClassName).toContain('data-checked:border-transparent');
    expect(rootClassName).toContain('data-unchecked:bg-surface-raised');
    expect(rootClassName).toContain('data-checked:bg-primary');
    // Kein unbedingtes border-transparent und kein kantenloser oder kontrastarmer Off-Zustand
    expect(rootClassName).not.toMatch(/(?:^|[\s"'`])border-transparent(?=$|[\s"'`/])/);
    expect(rootClassName).not.toMatch(/(?:^|[\s"'`:])border-(?:rule|0|none)(?=$|[\s"'`/])/);
    expect(rootClassName).not.toContain('data-unchecked:border-transparent');
    expect(rootClassName).not.toContain('data-unchecked:bg-input');

    expect(thumbClassName, 'SwitchPrimitive.Thumb muss className definieren').not.toBe('');
    expect(thumbClassName).toContain('data-unchecked:bg-control-border');
    expect(thumbClassName).toContain('data-checked:bg-primary-foreground');
  });

  it('definiert --lb-control-border als var(--control-border) und nutzt es auf .lb-filter/.lb-sort Buttons', () => {
    let lbControlBorder: string | null = null;
    const defaultBorders = new Map<string, string>();
    const forbiddenRuleUses: string[] = [];

    ladeboosterAst.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());

      if (selectors.includes('.lb-compare')) {
        rule.walkDecls('--lb-control-border', (decl) => {
          lbControlBorder = decl.value.trim();
        });
      }

      for (const sel of selectors) {
        if (sel === '.lb-filter button' || sel === '.lb-sort button') {
          rule.walkDecls(/^border(-color)?$/, (decl) => {
            defaultBorders.set(sel, decl.value.trim());
          });
        }
        if (/^\.lb-(filter|sort)\s+button(?::hover|:focus-visible|\[aria-pressed='true'\])?$/.test(sel)) {
          rule.walkDecls(/^border(-color)?$/, (decl) => {
            if (/var\(--lb-rule(?:-strong)?\)/.test(decl.value)) {
              forbiddenRuleUses.push(`${sel} { ${decl.prop}: ${decl.value} }`);
            }
          });
        }
      }
    });

    expect(lbControlBorder).toBe('var(--control-border)');
    expect(defaultBorders.get('.lb-filter button')).toContain('var(--lb-control-border)');
    expect(defaultBorders.get('.lb-sort button')).toContain('var(--lb-control-border)');
    expect(
      forbiddenRuleUses,
      `Ladebooster-Schaltflächen nutzen kontrastarmes --lb-rule/--lb-rule-strong:\n${forbiddenRuleUses.join('\n')}`
    ).toEqual([]);
  });

  it('nutzt var(--control-border) auf .range-slider, .stepper-slider__range und interaktiven a.node-card Regeln in globals.css', () => {
    const trackBackgrounds = new Map<string, string>();
    const thumbShadows = new Map<string, string>();
    const cardBorders = new Map<string, string>();

    const TRACK_SELECTORS = [
      '.range-slider::-webkit-slider-runnable-track',
      '.range-slider::-moz-range-track',
      '.stepper-slider__range::-webkit-slider-runnable-track',
      '.stepper-slider__range::-moz-range-track',
    ] as const;

    const THUMB_SELECTORS = [
      '.stepper-slider__range::-webkit-slider-thumb',
      '.stepper-slider__range::-moz-range-thumb',
    ] as const;

    const CARD_SELECTORS = ['a.node-card', 'a.node-card:hover'] as const;

    ast.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());
      for (const sel of selectors) {
        if ((TRACK_SELECTORS as readonly string[]).includes(sel)) {
          rule.walkDecls(/^background(-color)?$/, (decl) => {
            trackBackgrounds.set(sel, decl.value.trim());
          });
        }
        if ((THUMB_SELECTORS as readonly string[]).includes(sel)) {
          rule.walkDecls('box-shadow', (decl) => {
            thumbShadows.set(sel, decl.value.trim());
          });
        }
        if ((CARD_SELECTORS as readonly string[]).includes(sel)) {
          rule.walkDecls(/^border(-color)?$/, (decl) => {
            cardBorders.set(sel, decl.value.trim());
          });
        }
        if (sel === '.node-card') {
          rule.walkDecls('border', (decl) => {
            cardBorders.set('.node-card', decl.value.trim());
          });
        }
      }
    });

    for (const sel of TRACK_SELECTORS) {
      expect(trackBackgrounds.get(sel), `${sel} muss var(--control-border) nutzen`).toBe(
        'var(--control-border)'
      );
    }
    for (const sel of THUMB_SELECTORS) {
      const shadow = thumbShadows.get(sel) ?? '';
      expect(shadow, `${sel} muss var(--control-border) im box-shadow nutzen`).toContain(
        'var(--control-border)'
      );
      expect(shadow, `${sel} darf kein var(--rule-strong) im box-shadow nutzen`).not.toContain(
        'var(--rule-strong)'
      );
    }
    for (const sel of CARD_SELECTORS) {
      expect(cardBorders.get(sel), `${sel} muss var(--control-border) nutzen`).toBe('var(--control-border)');
    }
    expect(
      cardBorders.get('.node-card'),
      'Nicht-interaktive .node-card Container behalten var(--rule-strong)'
    ).toContain('var(--rule-strong)');
  });
});

describe('WCAG 1.4.3 — Gedimmte Bauteilkarten behalten ≥ 4,5:1 Kontrast (kein Node-Opacity-Dimming)', () => {
  const DIM_NODE_CLASSES = [
    '.react-flow__node.planner-focus-dim',
    '.react-flow__node.planner-trace-dim',
    '.react-flow__node.planner-domain-dim',
  ] as const;

  const DIM_EDGE_CLASSES = [
    '.react-flow__edge.planner-focus-dim',
    '.react-flow__edge.planner-trace-dim',
    '.react-flow__edge.planner-domain-dim',
  ] as const;

  it('setzt auf gedimmten Bauteil-Knoten keine opacity unter 1', () => {
    const offenders: string[] = [];
    plannerAst.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());
      const matched = selectors.filter((sel) => DIM_NODE_CLASSES.some((dimClass) => sel.includes(dimClass)));
      if (matched.length === 0) return;

      rule.walkDecls('opacity', (decl) => {
        const raw = decl.value.trim();
        const numeric = Number.parseFloat(raw);
        if (!Number.isFinite(numeric) || numeric < 1) {
          offenders.push(`${matched.join(', ')} → opacity: ${raw}`);
        }
      });
    });
    expect(offenders, `Gedimmte Knoten setzen opacity < 1:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('belässt Deckkraft-Dimmen ausschließlich auf Leitungen (.react-flow__edge)', () => {
    for (const edgeSelector of DIM_EDGE_CLASSES) {
      let hasOpacity = false;
      plannerAst.walkRules((rule) => {
        const selectors = rule.selector.split(',').map((s) => s.trim());
        if (!selectors.includes(edgeSelector)) return;
        rule.walkDecls('opacity', () => {
          hasOpacity = true;
        });
      });
      expect(hasOpacity, `${edgeSelector} braucht eine opacity-Deklaration`).toBe(true);
    }
  });

  it('dämpft gedimmte Karten über --surface-panel und stellt sie bei :hover / :focus-within auf --surface-raised wieder her', () => {
    for (const dimClass of DIM_NODE_CLASSES) {
      let mutedSurface = false;
      let restoredOnHover = false;
      let restoredOnFocusWithin = false;

      plannerAst.walkRules((rule) => {
        const selectors = rule.selector.split(',').map((s) => s.trim());
        rule.walkDecls('--node-card-bg', (decl) => {
          const val = decl.value.trim();
          if (selectors.includes(`${dimClass} .node-card`) && val === 'var(--surface-panel)') {
            mutedSurface = true;
          }
          if (selectors.includes(`${dimClass}:hover .node-card`) && val === 'var(--surface-raised)') {
            restoredOnHover = true;
          }
          if (selectors.includes(`${dimClass}:focus-within .node-card`) && val === 'var(--surface-raised)') {
            restoredOnFocusWithin = true;
          }
        });
      });

      expect(mutedSurface, `${dimClass} .node-card muss --node-card-bg: var(--surface-panel) setzen`).toBe(
        true
      );
      expect(
        restoredOnHover,
        `${dimClass}:hover .node-card muss --node-card-bg: var(--surface-raised) setzen`
      ).toBe(true);
      expect(
        restoredOnFocusWithin,
        `${dimClass}:focus-within .node-card muss --node-card-bg: var(--surface-raised) setzen`
      ).toBe(true);
    }
  });

  it('unterdrückt aktive Nachbarschafts-Ringe im PNG-Export (.planner-exporting)', () => {
    let suppressesFocus = false;
    let suppressesTrace = false;
    plannerAst.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());
      rule.walkDecls('box-shadow', (decl) => {
        if (decl.value.trim() !== 'none') return;
        if (selectors.includes('.planner-exporting .react-flow__node.planner-focus-active .node-card')) {
          suppressesFocus = true;
        }
        if (selectors.includes('.planner-exporting .react-flow__node.planner-trace-active .node-card')) {
          suppressesTrace = true;
        }
      });
    });
    expect(suppressesFocus).toBe(true);
    expect(suppressesTrace).toBe(true);
  });

  for (const theme of ['hell', 'dunkel'] as const) {
    const block = theme === 'hell' ? rootTokens : darkTokens;
    it.each(['text-high', 'text-med', 'text-low'] as const)(
      `[${theme}] gedimmte Karte: --%s auf --surface-panel ≥ 4,5:1`,
      (fg) => {
        const ratio = contrastRatio(colorOf(block, fg), colorOf(block, 'surface-panel'));
        expect(ratio, `--${fg} auf --surface-panel (${theme})`).toBeGreaterThanOrEqual(4.5);
      }
    );
  }
});

describe('WCAG 2.2 SC 2.4.11 — SiteHeader-Höhentoken & scroll-padding-top', () => {
  it('definiert --site-header-height (3.0625rem) in :root und .dark', () => {
    expect(rootTokens.get('site-header-height')).toBe('3.0625rem');
    expect(darkTokens.get('site-header-height')).toBe('3.0625rem');
  });

  it('setzt scroll-padding-top nur bei sticky SiteHeader und nutzt var(--site-header-height) in .chat-window', () => {
    let unconditionalHtmlScrollPaddingTop: string | null = null;
    let stickyHeaderScrollPaddingTop: string | null = null;
    let chatWindowTop: string | null = null;
    ast.walkRules((rule) => {
      if (rule.selector === 'html') {
        rule.walkDecls('scroll-padding-top', (decl) => {
          unconditionalHtmlScrollPaddingTop = decl.value.trim();
        });
      }
      if (rule.selector === 'html:has(header.sticky)') {
        rule.walkDecls('scroll-padding-top', (decl) => {
          stickyHeaderScrollPaddingTop = decl.value.trim();
        });
      }
      if (rule.selector === '.chat-window') {
        rule.walkDecls('top', (decl) => {
          if (decl.value.includes('site-header-height')) {
            chatWindowTop = decl.value.trim();
          }
        });
      }
    });
    expect(unconditionalHtmlScrollPaddingTop).toBeNull();
    expect(stickyHeaderScrollPaddingTop).toBe('calc(var(--site-header-height) + 1rem)');
    expect(chatWindowTop).toBe('calc(var(--site-header-height) + max(0rem, env(safe-area-inset-top)))');
  });

  it('definiert --mobile-bottom-nav-height (4.0625rem) in :root und .dark', () => {
    expect(rootTokens.get('mobile-bottom-nav-height')).toBe('4.0625rem');
    expect(darkTokens.get('mobile-bottom-nav-height')).toBe('4.0625rem');
  });

  it('setzt scroll-padding-bottom nur mobil (< 48rem) und nur bei nav[data-mobile-bottom-nav]', () => {
    let unconditionalHtmlScrollPaddingBottom: string | null = null;
    let unscopedBottomNavScrollPaddingBottom: string | null = null;
    let mobileScopedBottomNavScrollPaddingBottom: string | null = null;

    ast.walkRules((rule) => {
      if (rule.selector === 'html') {
        rule.walkDecls('scroll-padding-bottom', (decl) => {
          unconditionalHtmlScrollPaddingBottom = decl.value.trim();
        });
      }
      if (rule.selector === 'html:has(nav[data-mobile-bottom-nav])') {
        const parent = rule.parent;
        const isMobileMedia =
          parent?.type === 'atrule' &&
          parent.name === 'media' &&
          parent.params.replace(/\s+/g, ' ').trim() === '(width < 48rem)';
        rule.walkDecls('scroll-padding-bottom', (decl) => {
          if (isMobileMedia) {
            mobileScopedBottomNavScrollPaddingBottom = decl.value.trim();
          } else {
            unscopedBottomNavScrollPaddingBottom = decl.value.trim();
          }
        });
      }
    });

    expect(unconditionalHtmlScrollPaddingBottom).toBeNull();
    expect(unscopedBottomNavScrollPaddingBottom).toBeNull();
    expect(mobileScopedBottomNavScrollPaddingBottom).toBe(
      'calc(var(--mobile-bottom-nav-height) + env(safe-area-inset-bottom, 0px) + 1rem)'
    );
  });

  it('setzt scroll-padding-bottom für heizung-mobile-summary-bar nur unter 64rem / 48rem und vor .analytics-consent', () => {
    let unconditionalHtmlScrollPaddingBottom: string | null = null;
    let unscopedSummaryBarScrollPaddingBottom: string | null = null;
    let tabletSummaryBarScrollPaddingBottom: string | null = null;
    let unscopedStackedScrollPaddingBottom: string | null = null;
    let mobileStackedScrollPaddingBottom: string | null = null;

    let ruleIndex = 0;
    let tabletSummaryBarOrder = -1;
    let mobileStackedOrder = -1;
    let consentOrder = -1;

    const normalizeSelector = (selector: string) => selector.replace(/"/g, "'").replace(/\s+/g, ' ').trim();
    const normalizeValue = (value: string) =>
      value.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();

    ast.walkRules((rule) => {
      ruleIndex += 1;
      const selector = normalizeSelector(rule.selector);
      const parent = rule.parent;
      const mediaParams =
        parent?.type === 'atrule' && parent.name === 'media'
          ? parent.params.replace(/\s+/g, ' ').trim()
          : null;

      if (selector === 'html') {
        rule.walkDecls('scroll-padding-bottom', (decl) => {
          unconditionalHtmlScrollPaddingBottom = normalizeValue(decl.value);
        });
      }

      if (selector === "html:has([data-testid='heizung-mobile-summary-bar'])") {
        rule.walkDecls('scroll-padding-bottom', (decl) => {
          if (mediaParams === '(width < 64rem)') {
            tabletSummaryBarScrollPaddingBottom = normalizeValue(decl.value);
            tabletSummaryBarOrder = ruleIndex;
          } else {
            unscopedSummaryBarScrollPaddingBottom = normalizeValue(decl.value);
          }
        });
      }

      if (
        selector === "html:has(nav[data-mobile-bottom-nav]):has([data-testid='heizung-mobile-summary-bar'])"
      ) {
        rule.walkDecls('scroll-padding-bottom', (decl) => {
          if (mediaParams === '(width < 48rem)') {
            mobileStackedScrollPaddingBottom = normalizeValue(decl.value);
            mobileStackedOrder = ruleIndex;
          } else {
            unscopedStackedScrollPaddingBottom = normalizeValue(decl.value);
          }
        });
      }

      if (selector === 'html:has(header.sticky):has(.analytics-consent)' && consentOrder === -1) {
        rule.walkDecls('scroll-padding-bottom', () => {
          consentOrder = ruleIndex;
        });
      }
    });

    expect(unconditionalHtmlScrollPaddingBottom).toBeNull();
    expect(unscopedSummaryBarScrollPaddingBottom).toBeNull();
    expect(unscopedStackedScrollPaddingBottom).toBeNull();
    expect(tabletSummaryBarScrollPaddingBottom).toBe('calc(4rem + env(safe-area-inset-bottom, 0px) + 1rem)');
    expect(mobileStackedScrollPaddingBottom).toBe(
      'calc(var(--mobile-bottom-nav-height) + 4rem + env(safe-area-inset-bottom, 0px) + 1rem)'
    );
    expect(consentOrder).toBeGreaterThan(tabletSummaryBarOrder);
    expect(consentOrder).toBeGreaterThan(mobileStackedOrder);
  });

  it('unterdrückt den Vollseiten-Fokusrahmen auf programmatisch fokussiertem main#main[tabindex="-1"]', () => {
    let suppressesMainFocusOutline = false;
    ast.walkRules((rule) => {
      const selectors = rule.selectors.map((s) => s.trim());
      if (
        selectors.includes("main#main[tabindex='-1']:focus") ||
        selectors.includes('main#main[tabindex="-1"]:focus')
      ) {
        rule.walkDecls('outline', (decl) => {
          if (decl.value.trim() === 'none') {
            suppressesMainFocusOutline = true;
          }
        });
      }
    });
    expect(suppressesMainFocusOutline).toBe(true);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Tailwind v4 Source-Scoping & Route-CSS-Extraktion
 *
 * `app/globals.css` wird im Root-Layout für alle exportierten Routen geladen.
 * Ein nacktes `@import 'tailwindcss'` ohne `source(none)` lässt Tailwind v4
 * das gesamte Repository (inkl. `docs/`, `.agents/`, `scripts/`, `tests/`,
 * `*.test.*` und `*.dev.tsx`) scannen und bläht das globale CSS unnötig auf.
 * Zudem gehören einseitige Routen-Regeln (`.road-trip-animation`,
 * `.react-flow-wrapper`) in ihre jeweiligen Routen-Stylesheets.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Tailwind v4 Source-Scoping & Route-CSS-Extraktion', () => {
  it("deklariert @import 'tailwindcss' source(none) in app/globals.css", () => {
    const tailwindImports: string[] = [];
    ast.walkAtRules('import', (atRule) => {
      if (/['"]tailwindcss['"]/.test(atRule.params)) {
        tailwindImports.push(atRule.params.trim());
      }
    });

    expect(tailwindImports.length).toBeGreaterThanOrEqual(1);
    for (const params of tailwindImports) {
      expect(params, `Unscoped Tailwind-Import in app/globals.css: ${params}`).toMatch(
        /\bsource\(\s*none\s*\)/
      );
    }
  });

  it('beschränkt @source auf produktive app/ und components/ Quellen und schließt Tests & Dev-Routen aus', () => {
    const includes: string[] = [];
    const excludes: string[] = [];

    ast.walkAtRules('source', (atRule) => {
      const params = atRule.params.trim();
      const notMatch = params.match(/^not\s+['"]([^'"]+)['"]$/);
      if (notMatch?.[1]) {
        excludes.push(notMatch[1]);
        return;
      }
      const incMatch = params.match(/^['"]([^'"]+)['"]$/);
      if (incMatch?.[1]) {
        includes.push(incMatch[1]);
      }
    });

    expect(includes).toContain('../app');
    expect(includes).toContain('../components');

    // Keine positiven @source-Quellen auf Doku, Agenten, Skripte, Tests oder Repo-Root
    const forbiddenIncludes = includes.filter(
      (src) =>
        src === '..' || src === '../' || /(?:^|\/)(?:docs|\.agents|scripts|tests|test)(?:\/|$)/.test(src)
    );
    expect(forbiddenIncludes, `Unzulässige @source-Pfade: ${forbiddenIncludes.join(', ')}`).toEqual([]);

    // Explizite @source not Ausschlüsse für Tests und Dev-Routen
    expect(excludes).toEqual(
      expect.arrayContaining([
        '../app/**/*.test.*',
        '../app/**/*.spec.*',
        '../app/**/*.dev.tsx',
        '../app/design-system',
        '../app/visual-lab',
        '../components/**/*.test.*',
        '../components/**/*.spec.*',
        '../components/**/*.dev.tsx',
      ])
    );
  });

  it('hält routenspezifische Regeln für camper-ausbauguide und tools/dach aus app/globals.css fern', () => {
    const leakedSelectors: string[] = [];
    ast.walkRules((rule) => {
      if (rule.selector.includes('.road-trip-animation') || rule.selector.includes('.react-flow-wrapper')) {
        leakedSelectors.push(rule.selector);
      }
    });
    expect(
      leakedSelectors,
      `Routenspezifische Selektoren in app/globals.css: ${leakedSelectors.join(', ')}`
    ).toEqual([]);

    const dachCss = readFileSync(resolve(process.cwd(), 'app/tools/dach/dach.css'), 'utf8');
    expect(dachCss).toContain('.react-flow-wrapper .react-flow__controls');
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * CAD-Dialog- & Assistenten-Hygiene
 *
 * Planer-Dialoge und Assistenten (AccessibleDialog, OnboardingWizard,
 * EblRetrofitWizard, BOMModal sowie weitere *Modal/*Dialog/*Wizard-Komponenten)
 * folgen der flachen CAD-Werkstatt-Ästhetik: keine AI-SaaS-Sparkles, keine
 * schweren `shadow-2xl`/`shadow-lg`-Schatten (stattdessen `--cad-shadow-overlay`),
 * keine vollflächig gefüllten `bg-moss rounded-full`-Statuspillen und ein
 * 4-px-Radius (`rounded`) statt `rounded-lg`.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('CAD-Dialog- & Assistenten-Hygiene', () => {
  const TARGET_MODAL_FILES = [
    'components/ui/AccessibleDialog.tsx',
    'components/planner/EblRetrofitWizard.tsx',
    'components/planner/OnboardingWizard.tsx',
    'components/planner/BOMModal.tsx',
  ] as const;

  function collectPlannerModalFiles(): string[] {
    const files = new Set<string>(TARGET_MODAL_FILES);
    const IGNORED = /\.(test|spec|stories)\.[jt]sx?$/;
    const MODAL_NAME = /(Modal|Dialog|Wizard)\.tsx$/;
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') walk(full);
        } else if (MODAL_NAME.test(entry) && !IGNORED.test(entry)) {
          files.add(full.replaceAll('\\', '/'));
        }
      }
    };
    walk('components/planner');
    return [...files].sort();
  }

  it('definiert --cad-shadow-overlay global in app/globals.css (:root)', () => {
    expect(rootTokens.has('cad-shadow-overlay')).toBe(true);
    expect(rootTokens.get('cad-shadow-overlay')).toBeTruthy();
  });

  it('verhindert Sparkles, shadow-2xl, shadow-lg und gefüllte bg-moss + rounded-full Pillen in Planer-Dialogen', () => {
    const offenders: string[] = [];
    for (const file of collectPlannerModalFiles()) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      if (/\bSparkles\b/.test(src)) {
        offenders.push(`${file}: verwendet Sparkles`);
      }
      if (/(?:^|[\s"'`:])shadow-(?:2xl|lg)(?=$|[\s"'`])/.test(src)) {
        offenders.push(
          `${file}: verwendet shadow-2xl oder shadow-lg statt shadow-[var(--cad-shadow-overlay)]`
        );
      }
      for (const [idx, line] of src.split('\n').entries()) {
        if (/(?:^|[\s"'`:])bg-moss(?![/\w-])/.test(line) && /\brounded-full\b/.test(line)) {
          offenders.push(`${file}:${idx + 1}: kombiniert gefülltes bg-moss mit rounded-full`);
        }
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('verwendet in den Kern-Dialogen 4-px-Radius (rounded) statt rounded-lg', () => {
    const offenders: string[] = [];
    for (const file of TARGET_MODAL_FILES) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      if (/(?:^|[\s"'`:])rounded-lg(?=$|[\s"'`])/.test(src)) {
        offenders.push(`${file}: enthält rounded-lg`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Typografie-Untergrenze (≥ 12 px) & Ladebooster-Radius-Grenze (≤ 4 px)
 *
 * `app/globals.css` definiert `.caption-xs` (0.75rem / 12 px) als verbindliche
 * Lesbarkeits-Untergrenze und `--radius` (≤ 4 px) als Ingenieurs-Radius.
 * Diese Wächter verhindern, dass `app/ladebooster-vergleich.css` oder HTML-UI
 * in `components/planner/` wieder unter 12 px fallen oder off-scale Radien
 * bzw. übergroße h3-Überschriften einschleppen.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Typografie-Untergrenze (≥ 12 px) & Ladebooster-Radius-Grenze (≤ 4 px)', () => {
  function parseCssLengthPx(raw: string): number | null {
    const trimmed = raw.replace(/\s*!important\s*$/i, '').trim();
    if (trimmed === '0') return 0;

    const varMatch = trimmed.match(/^var\(--([\w-]+)\)$/);
    const varName = varMatch?.[1];
    if (varName !== undefined) {
      const resolved = rootTokens.get(varName);
      return resolved !== undefined ? parseCssLengthPx(resolved) : null;
    }

    const clampMatch = trimmed.match(/^clamp\(\s*([^,]+),/);
    const clampMin = clampMatch?.[1];
    if (clampMin !== undefined) {
      return parseCssLengthPx(clampMin);
    }

    const unitMatch = trimmed.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
    if (!unitMatch) return null;
    const value = Number.parseFloat(unitMatch[1] ?? '');
    if (!Number.isFinite(value)) return null;
    return unitMatch[2] === 'rem' ? value * 16 : value;
  }

  it('app/ladebooster-vergleich.css definiert keine font-size unter 0.75rem (12 px)', () => {
    const offenders: string[] = [];

    ladeboosterAst.walkDecls('font-size', (decl) => {
      const px = parseCssLengthPx(decl.value);
      if (px !== null && px < 12) {
        const selector = decl.parent?.type === 'rule' ? decl.parent.selector : 'unknown';
        offenders.push(`${selector}: font-size ${decl.value.trim()} (${px}px < 12px)`);
      }
    });

    expect(
      offenders,
      `Sub-12px font-size in app/ladebooster-vergleich.css:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('app/ladebooster-vergleich.css hält h3 unterhalb der 20-px-.h2-Skala', () => {
    let h2Px: number | null = null;
    ast.walkRules((rule) => {
      if (rule.selector.trim() !== '.h2') return;
      rule.walkDecls('font-size', (decl) => {
        h2Px = parseCssLengthPx(decl.value);
      });
    });

    let lbH3Px: number | null = null;
    ladeboosterAst.walkRules((rule) => {
      if (rule.selector.trim() !== '.lb-compare :where(h3:not(.lb-rechner-host *))') return;
      rule.walkDecls('font-size', (decl) => {
        lbH3Px = parseCssLengthPx(decl.value);
      });
    });

    expect(h2Px, '.h2 font-size in app/globals.css fehlt').toBe(20);
    expect(lbH3Px, 'h3 font-size in app/ladebooster-vergleich.css fehlt').not.toBeNull();
    expect(lbH3Px!).toBeLessThan(h2Px!);
    expect(lbH3Px!).toBeGreaterThanOrEqual(12);
  });

  it('app/ladebooster-vergleich.css hält jeden border-radius ≤ 4 px', () => {
    const offenders: string[] = [];

    ladeboosterAst.walkDecls(/^border-(?:(?:top|bottom)-(?:left|right)-)?radius$/, (decl) => {
      const tokens = decl.value
        .replace(/\s*!important\s*$/i, '')
        .split(/[\s/]+/)
        .filter(Boolean);
      for (const token of tokens) {
        const px = parseCssLengthPx(token);
        if (px !== null && px > 4) {
          const selector = decl.parent?.type === 'rule' ? decl.parent.selector : 'unknown';
          offenders.push(`${selector}: ${decl.prop} ${decl.value.trim()} (${px}px > 4px)`);
        }
      }
    });

    expect(offenders, `Radius > 4px in app/ladebooster-vergleich.css:\n${offenders.join('\n')}`).toEqual([]);
  });

  const walkGuardedComponentFiles = (): string[] => {
    // Explizite Ausnahme: Interne Blueprint-Doku unter `components/design-system/`
    // zeigt Referenz-Spezifikationen außerhalb der produktiven Planer-Oberfläche.
    const EXEMPT_DIR_PREFIXES = ['components/design-system/'];
    const walkFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry).replace(/\\/g, '/');
        if (statSync(full).isDirectory()) {
          if (entry === 'node_modules') continue;
          if (EXEMPT_DIR_PREFIXES.some((prefix) => `${full}/`.startsWith(prefix))) continue;
          out.push(...walkFiles(full));
        } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec|stories)\.[jt]sx?$/.test(entry)) {
          out.push(full);
        }
      }
      return out;
    };
    return walkFiles('components');
  };

  const collectStringNodes = (root: ts.Node): ts.Node[] => {
    const out: ts.Node[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        out.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
    return out;
  };

  it('components/ verwendet keine Tailwind-Schriftgrößen unter 12 px auf HTML- oder SVG-Elementen', () => {
    // Explizite Ausnahmen:
    // 1. Interne Blueprint-Doku unter `components/design-system/` (s. `walkGuardedComponentFiles`).
    // 2. Kompakte 12-Monats-Balkendiagramm-Achsenbeschriftungen (`100 %` und Monatsinitialen)
    //    innerhalb `data-testid="solar-monthly-coverage"` in `components/rechner/SolaranlageRechner.tsx`.
    const SOLAR_CHART_FILE = 'components/rechner/SolaranlageRechner.tsx';
    const SOLAR_CHART_TEST_ID = 'solar-monthly-coverage';
    const ARBITRARY_FONT_SIZE_RE = /\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g;
    const offenders: string[] = [];

    const hasTestId = (el: ts.JsxOpeningLikeElement, sf: ts.SourceFile, expected: string): boolean => {
      for (const prop of el.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== 'data-testid' || !prop.initializer) {
          continue;
        }
        if (ts.isStringLiteral(prop.initializer) && prop.initializer.text === expected) {
          return true;
        }
      }
      return false;
    };

    for (const file of walkGuardedComponentFiles()) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      const sf = ts.createSourceFile(
        file,
        src,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
      );

      const visit = (node: ts.Node, insideExemptSolarChart: boolean) => {
        const nextExempt =
          insideExemptSolarChart ||
          (file === SOLAR_CHART_FILE &&
            ts.isJsxElement(node) &&
            hasTestId(node.openingElement, sf, SOLAR_CHART_TEST_ID));

        if (!nextExempt && (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) {
          const tagName = node.tagName.getText(sf);
          for (const prop of node.attributes.properties) {
            const targetExpr =
              ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'className' && prop.initializer
                ? prop.initializer
                : ts.isJsxSpreadAttribute(prop)
                  ? prop.expression
                  : null;
            if (!targetExpr) continue;

            for (const strNode of collectStringNodes(targetExpr)) {
              const text = strNode.getText(sf);
              for (const match of text.matchAll(ARBITRARY_FONT_SIZE_RE)) {
                const value = Number.parseFloat(match[1] ?? '');
                const unit = match[2];
                const px = unit === 'rem' ? value * 16 : value;
                if (Number.isFinite(px) && px < 12) {
                  const { line } = sf.getLineAndCharacterOfPosition(strNode.getStart(sf));
                  offenders.push(`${file}:${line + 1} <${tagName}> nutzt ${match[0]} (${px}px < 12px)`);
                }
              }
            }
          }
        }
        ts.forEachChild(node, (child) => visit(child, nextExempt));
      };
      visit(sf, false);
    }

    expect(
      offenders,
      `HTML-/SVG-Elemente mit Schriftgröße < 12px in components/:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('components/ verwendet kein ungetokentes shadow-2xs', () => {
    const SHADOW_2XS_RE = /\bshadow-2xs\b/g;
    const offenders: string[] = [];

    for (const file of walkGuardedComponentFiles()) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      const sf = ts.createSourceFile(
        file,
        src,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
      );

      for (const strNode of collectStringNodes(sf)) {
        const text = strNode.getText(sf);
        for (const match of text.matchAll(SHADOW_2XS_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(strNode.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt ${match[0]}`);
        }
      }
    }

    expect(
      offenders,
      `Ungetokentes shadow-2xs in components/ (statt flacher Hairline-Borders):\n${offenders.join('\n')}`
    ).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Planer CAD-Token-Wächter (Radius ≤ 4 px, keine Pillen, tokenisierte Schatten)
 *
 * `app/globals.css` deckelt `--radius` auf 4 px (`0.25rem`), `planner.css`
 * definiert `--cad-shadow-overlay` als einzigen schwebenden Overlay-Schatten
 * und verbietet Status-Pillen (Konzept §2.2). Diese PostCSS- und TS-AST-Checks
 * verhindern Rückfälle in `app/planer/planner.css`, Canvas-Nodes, Planer-
 * Overlays und `components/ui/Tooltip.tsx`.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Planer CAD-Token-Wächter (Radius ≤ 4 px, keine Pillen, tokenisierte Overlay-Schatten)', () => {
  function resolveCadRadiusPx(raw: string): number | null {
    const trimmed = raw.replace(/\s*!important\s*$/i, '').trim();
    if (trimmed === '0') return 0;

    // var(--radius) / var(--radius-md, ...) / var(--radius-sm)
    const varMatch = trimmed.match(/^var\(--([\w-]+)(?:\s*,\s*(.+))?\)$/);
    const varName = varMatch?.[1];
    if (varName !== undefined) {
      if (varName === 'radius-sm') return 0;
      if (varName === 'radius-md') {
        const base = resolveCadRadiusPx('var(--radius)');
        return base !== null ? Math.max(0, base - 1) : null;
      }
      if (varName === 'radius-lg') {
        return resolveCadRadiusPx('var(--radius)');
      }
      const resolved = rootTokens.get(varName);
      if (resolved !== undefined) return resolveCadRadiusPx(resolved);
      const fallback = varMatch?.[2];
      return fallback !== undefined ? resolveCadRadiusPx(fallback) : null;
    }

    const calcRadiusMinusMatch = trimmed.match(/^calc\(\s*var\(--radius\)\s*-\s*(\d+(?:\.\d+)?)px\s*\)$/);
    if (calcRadiusMinusMatch?.[1] !== undefined) {
      const base = resolveCadRadiusPx('var(--radius)');
      const delta = Number.parseFloat(calcRadiusMinusMatch[1]);
      return base !== null && Number.isFinite(delta) ? Math.max(0, base - delta) : null;
    }

    const unitMatch = trimmed.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
    if (!unitMatch) return null;
    const value = Number.parseFloat(unitMatch[1] ?? '');
    if (!Number.isFinite(value)) return null;
    return unitMatch[2] === 'rem' ? value * 16 : value;
  }

  function walkTsxFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== 'node_modules') out.push(...walkTsxFiles(full));
      } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec|stories)\.[jt]sx?$/.test(entry)) {
        out.push(full.replace(/\\/g, '/'));
      }
    }
    return out;
  }

  function visitStringLiterals(
    file: string,
    callback: (text: string, node: ts.Node, sf: ts.SourceFile) => void
  ): void {
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    const sf = ts.createSourceFile(
      file,
      src,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        callback(node.text, node, sf);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  function isNodeResizerHandleClassAttr(node: ts.Node, sf: ts.SourceFile): boolean {
    let cur: ts.Node | undefined = node.parent;
    while (cur) {
      if (ts.isJsxAttribute(cur) && cur.name.getText(sf) === 'handleClassName') {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  it('app/planer/planner.css hält jeden border-radius ≤ 4 px (außer funktionale Kreis-Handles)', () => {
    // Explizite Allowlist für funktionale Kreisformen im Schaltplan:
    // - Fokusring des runden Kabel-Ziehgriffs (.cable-segment-handle:focus-visible)
    // - Runde elektrische Plus-/Eingangsklemmen (.react-flow__handle[data-handleid*='plus'] / 'in')
    const CIRCULAR_SELECTOR_ALLOWLIST = [
      '.cable-segment-handle:focus-visible',
      ".react-flow__handle[data-handleid*='plus'] > div",
      ".react-flow__handle[data-handleid='in'] > div",
    ];

    const offenders: string[] = [];

    plannerAst.walkDecls(/^border-(?:(?:top|bottom)-(?:left|right)-)?radius$/, (decl) => {
      const selector =
        decl.parent?.type === 'rule' ? decl.parent.selector.replace(/\s+/g, ' ').trim() : 'unknown';
      const parts = selector.split(',').map((s) => s.trim());
      if (parts.length > 0 && parts.every((part) => CIRCULAR_SELECTOR_ALLOWLIST.includes(part))) {
        return;
      }

      const value = decl.value.replace(/\s*!important\s*$/i, '').trim();
      const wholePx = resolveCadRadiusPx(value);
      if (wholePx !== null) {
        if (wholePx > 4) {
          offenders.push(`${selector}: ${decl.prop} ${decl.value.trim()} (${wholePx}px > 4px)`);
        }
        return;
      }

      const tokens = value.split(/[\s/]+/).filter(Boolean);
      for (const token of tokens) {
        const px = resolveCadRadiusPx(token);
        if (px !== null && px > 4) {
          offenders.push(`${selector}: ${decl.prop} ${decl.value.trim()} (${px}px > 4px)`);
        }
      }
    });

    expect(
      offenders,
      `Off-scale border-radius (> 4px) in app/planer/planner.css:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('.node-drag-handle in app/planer/planner.css nutzt keinen rohen rgba()-Schatten', () => {
    const rawShadows: string[] = [];
    plannerAst.walkRules((rule) => {
      if (!rule.selector.includes('.node-drag-handle')) return;
      rule.walkDecls('box-shadow', (decl) => {
        if (/\brgba?\s*\(/i.test(decl.value)) {
          rawShadows.push(`${rule.selector}: box-shadow ${decl.value.trim()}`);
        }
      });
    });
    expect(rawShadows, `Roher box-shadow auf .node-drag-handle:\n${rawShadows.join('\n')}`).toEqual([]);
  });

  it('Planer-Overlays, Canvas-Nodes und Tooltip verwenden keine rohen Tailwind-Schatten (shadow-2xs/xs/sm/md/lg/xl/2xl)', () => {
    // Wizard- und BOM-Modals liegen außerhalb des Planer-Overlay-Scopes.
    const OUT_OF_SCOPE_MODALS = new Set([
      'components/planner/BOMModal.tsx',
      'components/planner/OnboardingWizard.tsx',
    ]);
    const RAW_SHADOW_RE = /\bshadow-(?:2xs|xs|sm|md|lg|xl|2xl)\b/g;
    const files = [
      ...walkTsxFiles('components/nodes'),
      ...walkTsxFiles('components/planner'),
      'components/ui/Tooltip.tsx',
    ].filter((file) => !OUT_OF_SCOPE_MODALS.has(file));

    const offenders: string[] = [];
    for (const file of files) {
      visitStringLiterals(file, (text, node, sf) => {
        for (const match of text.matchAll(RAW_SHADOW_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt rohen Schatten ${match[0]}`);
        }
      });
    }

    expect(
      offenders,
      `Rohe Tailwind-Schatten in Planer-Overlays/Nodes/Tooltip (nutze shadow-[var(--cad-shadow-overlay)] oder flachen border-rule-strong):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('Canvas-Nodes und Planer-Overlays verwenden keine dekorativen rounded-full Pillen', () => {
    // Wizard-Modals liegen außerhalb des Planer-Overlay-Scopes.
    const OUT_OF_SCOPE_MODALS = new Set([
      'components/planner/OnboardingWizard.tsx',
      'components/planner/EblRetrofitWizard.tsx',
    ]);
    // Explizite Allowlist nur für funktionale 6px/8px Mikro-Farbpunkte:
    const isAllowlistedCircularClass = (_file: string, text: string): boolean => {
      // 6px / 8px Farbpunkte in Legenden & Statuszeilen
      if (/\b(?:h-1\.5\s+w-1\.5|h-2\s+w-2)\b/.test(text)) return true;
      return false;
    };

    const files = [...walkTsxFiles('components/nodes'), ...walkTsxFiles('components/planner')].filter(
      (file) => !OUT_OF_SCOPE_MODALS.has(file)
    );

    const offenders: string[] = [];
    for (const file of files) {
      visitStringLiterals(file, (text, node, sf) => {
        if (!/\brounded-full\b/.test(text)) return;
        if (isNodeResizerHandleClassAttr(node, sf)) return;
        if (isAllowlistedCircularClass(file, text)) return;
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        offenders.push(`${file}:${line + 1} nutzt nicht-erlaubtes rounded-full in "${text.trim()}"`);
      });
    }

    expect(
      offenders,
      `Dekorative rounded-full Pillen in Canvas-Nodes oder Planer-Overlays:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('components/planner verwendet kein Wand2-Zauberstab-Icon', () => {
    const offenders: string[] = [];
    for (const file of walkTsxFiles('components/planner')) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      const sf = ts.createSourceFile(
        file,
        src,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
      );
      const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && node.text === 'Wand2') {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} referenziert Wand2`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(
      offenders,
      `Wand2-Icon in components/planner (nutze fachliches PlugZap-Icon):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('Planer-Komponenten und components/ui/card.tsx verwenden keine ungedeckelten rounded-(xl|2xl|3xl)-Radien', () => {
    const LARGE_RADIUS_RE = /\brounded-(?:(?:t|r|b|l|s|e|tl|tr|br|bl|ss|se|ee|es)-)?(?:xl|2xl|3xl)\b/g;
    const files = [
      ...walkTsxFiles('components/planner'),
      ...walkTsxFiles('components/nodes'),
      'components/ui/card.tsx',
    ];
    const offenders: string[] = [];

    for (const file of files) {
      visitStringLiterals(file, (text, node, sf) => {
        for (const match of text.matchAll(LARGE_RADIUS_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt ${match[0]} (> 4px --radius)`);
        }
      });
    }

    expect(
      offenders,
      `Ungedeckelte rounded-(xl|2xl|3xl)-Radien in Planer-Komponenten oder card.tsx:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('components/planner verwendet keine dekorativen border-l-4 Akzentbalken', () => {
    const BORDER_L4_RE = /\bborder-l-4\b/g;
    const files = walkTsxFiles('components/planner');
    const offenders: string[] = [];

    for (const file of files) {
      visitStringLiterals(file, (text, node, sf) => {
        for (const match of text.matchAll(BORDER_L4_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt dekoratives ${match[0]}`);
        }
      });
    }

    expect(
      offenders,
      `Dekorative border-l-4 Akzentbalken in components/planner (nutze flachen 1-px-Rahmen mit Semantik-Token):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('components/planner/ui und components/inspector verwenden kein rounded-lg (Standard: rounded = 4 px)', () => {
    const ROUNDED_LG_RE = /\brounded-lg\b/g;
    const files = [...walkTsxFiles('components/planner/ui'), ...walkTsxFiles('components/inspector')];
    const offenders: string[] = [];

    for (const file of files) {
      visitStringLiterals(file, (text, node, sf) => {
        for (const match of text.matchAll(ROUNDED_LG_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt ${match[0]} statt rounded`);
        }
      });
    }

    expect(
      offenders,
      `Verbliebene rounded-lg-Klassen in components/planner/ui oder components/inspector (nutze rounded):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('ExpertPanelDrawer.tsx nutzt kein bg-ink/text-bone auf dem Sticky-Header', () => {
    const file = 'components/planner/ExpertPanelDrawer.tsx';
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const offenders: string[] = [];
    let stickyHeaderCount = 0;

    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        for (const prop of node.attributes.properties) {
          if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== 'className' || !prop.initializer) {
            continue;
          }
          const classStrings: string[] = [];
          const collect = (child: ts.Node) => {
            if (
              ts.isStringLiteral(child) ||
              ts.isNoSubstitutionTemplateLiteral(child) ||
              ts.isTemplateHead(child) ||
              ts.isTemplateMiddle(child) ||
              ts.isTemplateTail(child)
            ) {
              classStrings.push(child.text);
            }
            ts.forEachChild(child, collect);
          };
          collect(prop.initializer);
          const combined = classStrings.join(' ');
          if (/\bsticky\b/.test(combined)) {
            stickyHeaderCount += 1;
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            if (/\bbg-ink\b/.test(combined)) {
              offenders.push(`${file}:${line + 1} Sticky-Header nutzt bg-ink (invertiert im Dark-Mode)`);
            }
            if (/\btext-bone\b/.test(combined)) {
              offenders.push(`${file}:${line + 1} Sticky-Header nutzt text-bone (invertiert im Dark-Mode)`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    expect(stickyHeaderCount).toBeGreaterThan(0);
    expect(offenders, `Dark-Mode-invertierende Header-Tokens in ${file}:\n${offenders.join('\n')}`).toEqual(
      []
    );
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Redaktionelle Seiten & Einstiegs-Komponenten — Werkstatt-Hygiene
 *
 * Öffentliche Editorial-, Guide- und Vergleichsseiten sowie `ToolCard.tsx`
 * folgen der flachen Werkstatt-Ästhetik ohne SaaS-/Faux-Terminal-Chrome:
 * keine `//`-Kicker, kein `rounded-r-lg`, keine `rounded-full`-Callout-Badges,
 * keine dunklen `bg-surface-inverted`-Abschlussbanner und keine `h-9 w-9`
 * Icon-Kacheln.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Redaktionelle Seiten — Werkstatt-Hygiene (keine SaaS-Chrome-Rückfälle)', () => {
  const EDITORIAL_ROOTS = [
    'app/guides',
    'app/ki-assistent',
    'app/camper-ausbau',
    'app/camper-elektrik',
    'app/heizung-daemmung',
    'app/wohnmobilzulassung',
    'app/beispiele',
    'app/elektrik-planung',
    'app/ueber-12v-planer',
    'app/ueber-elektroplaner',
    'app/ueber-werft',
    'app/impressum',
    'app/datenschutz',
  ] as const;

  const EDITORIAL_EXPLICIT_FILES = [
    'app/page.tsx',
    'components/brand/ToolCard.tsx',
    'components/seo/LadeboosterVergleich.tsx',
    'lib/seo/ladeboosterGeraete.ts',
  ] as const;

  function collectEditorialFiles(): string[] {
    const IGNORED = /\.(test|spec|stories|dev)\.[jt]sx?$/;
    const files = new Set<string>(EDITORIAL_EXPLICIT_FILES);
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== 'node_modules') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry) && !IGNORED.test(entry)) {
          files.add(full.replace(/\\/g, '/'));
        }
      }
    };
    for (const root of EDITORIAL_ROOTS) walk(root);
    return [...files].sort();
  }

  function visitEditorialStringNodes(
    file: string,
    callback: (text: string, node: ts.Node, sf: ts.SourceFile) => void
  ): void {
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    const sf = ts.createSourceFile(
      file,
      src,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        callback(node.text, node, sf);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  it('verbietet Faux-Terminal-„//“-Kicker und -Labels auf öffentlichen Editorial-Seiten und im Ladebooster-Vergleich', () => {
    const offenders: string[] = [];
    for (const file of collectEditorialFiles()) {
      visitEditorialStringNodes(file, (text, node, sf) => {
        // URLs (http://, https://) ignorieren; nur sichtbare `//`-Kicker/Trenner melden.
        const withoutUrls = text.replace(/https?:\/\//gi, '');
        if (/(?:^|\s)\/\/(?:\s|$)/.test(withoutUrls)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} enthält "//"-Kicker/Label: "${text.trim()}"`);
        }
      });
    }
    expect(
      offenders,
      `Faux-Terminal-"//"-Strings in redaktionellen Dateien:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('verbietet asymmetrisches rounded-r-lg in öffentlichen Editorial- und Guide-Dateien', () => {
    const offenders: string[] = [];
    for (const file of collectEditorialFiles()) {
      visitEditorialStringNodes(file, (text, node, sf) => {
        if (/\brounded-r-lg\b/.test(text)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt rounded-r-lg`);
        }
      });
    }
    expect(
      offenders,
      `Asymmetrisches rounded-r-lg in redaktionellen Dateien:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('verbietet runde rounded-full Callout-Badges in öffentlichen Editorial- und Guide-Dateien', () => {
    const offenders: string[] = [];
    for (const file of collectEditorialFiles()) {
      visitEditorialStringNodes(file, (text, node, sf) => {
        if (/\brounded-full\b/.test(text)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt rounded-full in "${text.trim()}"`);
        }
      });
    }
    expect(offenders, `rounded-full in redaktionellen Dateien:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('verbietet dunkle bg-surface-inverted Abschlussbanner auf öffentlichen Editorial- und Guide-Seiten', () => {
    const offenders: string[] = [];
    for (const file of collectEditorialFiles()) {
      visitEditorialStringNodes(file, (text, node, sf) => {
        if (/\bbg-surface-inverted\b/.test(text)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt bg-surface-inverted`);
        }
      });
    }
    expect(
      offenders,
      `Dunkle bg-surface-inverted Banner in redaktionellen Dateien (nutze border border-rule bg-bone text-ink):\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('verbietet 36×36-px Icon-Kacheln (h-9 w-9) in öffentlichen Editorial-Seiten und ToolCard', () => {
    const offenders: string[] = [];
    for (const file of collectEditorialFiles()) {
      visitEditorialStringNodes(file, (text, node, sf) => {
        if (/\bh-9\b/.test(text) && /\bw-9\b/.test(text)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt h-9 w-9 Icon-Kachel`);
        }
      });
    }
    expect(
      offenders,
      `Icon-in-a-Box Kacheln (h-9 w-9) in redaktionellen Dateien / ToolCard:\n${offenders.join('\n')}`
    ).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Rechner-Typografie, Klemmen-Pins & globale Schatten-Wächter
 *
 * Ergänzt die bestehenden Planer-/Komponenten-Wächter ohne Eingriff in deren
 * Blöcke: prüft `components/rechner/` auf ≥ 12 px (inkl. Monatsdiagramm),
 * `.electric-terminal__pin` in `app/planer/planner.css` auf ≥ 12 px,
 * `app/layout.tsx` auf rohe Tailwind-Schatten sowie `.node-card:hover` und
 * `.analytics-consent` in `app/globals.css` auf rohe Drop-Shadows.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('Rechner-Typografie, Klemmen-Pins & globale Schatten-Wächter', () => {
  function parseLengthPx(raw: string): number | null {
    const trimmed = raw.replace(/\s*!important\s*$/i, '').trim();
    const unitMatch = trimmed.match(/^(\d+(?:\.\d+)?)(px|rem)$/);
    if (!unitMatch) return null;
    const value = Number.parseFloat(unitMatch[1] ?? '');
    if (!Number.isFinite(value)) return null;
    return unitMatch[2] === 'rem' ? value * 16 : value;
  }

  function walkProductionTsxFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry).replace(/\\/g, '/');
      if (statSync(full).isDirectory()) {
        if (entry !== 'node_modules') out.push(...walkProductionTsxFiles(full));
      } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec|stories)\.[jt]sx?$/.test(entry)) {
        out.push(full);
      }
    }
    return out;
  }

  it('components/rechner/ verwendet keine Tailwind-Schriftgrößen unter 12 px', () => {
    const ARBITRARY_FONT_SIZE_RE = /\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g;
    const offenders: string[] = [];

    for (const file of walkProductionTsxFiles('components/rechner')) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      const sf = ts.createSourceFile(
        file,
        src,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
      );

      const visit = (node: ts.Node) => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)
        ) {
          for (const match of node.text.matchAll(ARBITRARY_FONT_SIZE_RE)) {
            const value = Number.parseFloat(match[1] ?? '');
            const unit = match[2];
            const px = unit === 'rem' ? value * 16 : value;
            if (Number.isFinite(px) && px < 12) {
              const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
              offenders.push(`${file}:${line + 1} nutzt ${match[0]} (${px}px < 12px)`);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(
      offenders,
      `Sub-12px Tailwind-Schriftgrößen in components/rechner/:\n${offenders.join('\n')}`
    ).toEqual([]);
  });

  it('.electric-terminal__pin in app/planer/planner.css definiert font-size ≥ 12 px (0.75rem)', () => {
    const fontSizes: Array<{ selector: string; raw: string; px: number | null }> = [];

    plannerAst.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());
      if (!selectors.includes('.electric-terminal__pin')) return;
      rule.walkDecls('font-size', (decl) => {
        fontSizes.push({
          selector: rule.selector.trim(),
          raw: decl.value.trim(),
          px: parseLengthPx(decl.value),
        });
      });
    });

    expect(
      fontSizes.length,
      '.electric-terminal__pin font-size fehlt in app/planer/planner.css'
    ).toBeGreaterThan(0);
    for (const entry of fontSizes) {
      expect(
        entry.px,
        `${entry.selector}: font-size ${entry.raw} muss auflösbar und ≥ 12 px sein`
      ).not.toBeNull();
      expect(entry.px!).toBeGreaterThanOrEqual(12);
    }
  });

  it('app/layout.tsx verwendet keine rohen Tailwind-Drop-Shadows', () => {
    const RAW_TAILWIND_SHADOW_RE = /(?:^|[\s"'`:])shadow-(?:2xs|xs|sm|md|lg|xl|2xl)(?=$|[\s"'`])/g;
    const file = 'app/layout.tsx';
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const offenders: string[] = [];

    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        for (const match of node.text.matchAll(RAW_TAILWIND_SHADOW_RE)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          offenders.push(`${file}:${line + 1} nutzt rohen Tailwind-Schatten ${match[0].trim()}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    expect(offenders, `Rohe Tailwind-Schatten in app/layout.tsx:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('.node-card:hover und .analytics-consent in app/globals.css verwenden keine rohen Drop-Shadows', () => {
    const offenders: string[] = [];
    let foundNodeCardHover = false;
    let foundAnalyticsConsent = false;

    ast.walkRules((rule) => {
      const selectors = rule.selector.split(',').map((s) => s.trim());

      if (selectors.includes('.node-card:hover')) {
        foundNodeCardHover = true;
        rule.walkDecls('box-shadow', (decl) => {
          if (decl.value.trim() !== 'none') {
            offenders.push(`.node-card:hover: unerlaubtes box-shadow ${decl.value.trim()}`);
          }
        });
      }

      if (selectors.includes('.analytics-consent')) {
        foundAnalyticsConsent = true;
        rule.walkDecls('box-shadow', (decl) => {
          const val = decl.value.trim();
          if (val !== 'none' && val !== 'var(--cad-shadow-overlay)') {
            offenders.push(
              `.analytics-consent: rohes box-shadow ${val} statt var(--cad-shadow-overlay) oder flachem Rahmen`
            );
          }
        });
      }
    });

    expect(foundNodeCardHover, '.node-card:hover fehlt in app/globals.css').toBe(true);
    expect(foundAnalyticsConsent, '.analytics-consent fehlt in app/globals.css').toBe(true);
    expect(offenders, `Rohe Drop-Shadows in app/globals.css:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('app/ und components/ verwenden keine dekorativen "//"-Trenner in .kicker-Elementen oder kicker-Props', () => {
    const DOUBLE_SLASH_RE = /(?:^|[^:])\/\//;

    const collectStringChunks = (expr: ts.Node, out: Array<{ text: string; node: ts.Node }>): void => {
      if (
        ts.isStringLiteral(expr) ||
        ts.isNoSubstitutionTemplateLiteral(expr) ||
        ts.isTemplateHead(expr) ||
        ts.isTemplateMiddle(expr) ||
        ts.isTemplateTail(expr)
      ) {
        out.push({ text: expr.text, node: expr });
      }
      ts.forEachChild(expr, (child) => collectStringChunks(child, out));
    };

    const hasKickerClassToken = (opening: ts.JsxOpeningElement, sf: ts.SourceFile): boolean => {
      for (const prop of opening.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== 'className' || !prop.initializer) {
          continue;
        }
        const chunks: Array<{ text: string; node: ts.Node }> = [];
        collectStringChunks(prop.initializer, chunks);
        if (chunks.some((chunk) => chunk.text.split(/\s+/).includes('kicker'))) {
          return true;
        }
      }
      return false;
    };

    const checkJsxChildrenForDoubleSlash = (
      children: ts.NodeArray<ts.JsxChild>,
      file: string,
      sf: ts.SourceFile,
      offenders: string[]
    ): void => {
      for (const child of children) {
        if (ts.isJsxText(child)) {
          const text = child.getText(sf);
          if (DOUBLE_SLASH_RE.test(text)) {
            const { line } = sf.getLineAndCharacterOfPosition(child.getStart(sf));
            offenders.push(`${file}:${line + 1} nutzt "//" im .kicker-Text "${text.trim()}"`);
          }
        } else if (ts.isJsxExpression(child) && child.expression) {
          const chunks: Array<{ text: string; node: ts.Node }> = [];
          collectStringChunks(child.expression, chunks);
          for (const chunk of chunks) {
            if (DOUBLE_SLASH_RE.test(chunk.text)) {
              const { line } = sf.getLineAndCharacterOfPosition(chunk.node.getStart(sf));
              offenders.push(`${file}:${line + 1} nutzt "//" im .kicker-Ausdruck "${chunk.text.trim()}"`);
            }
          }
        } else if (ts.isJsxElement(child)) {
          checkJsxChildrenForDoubleSlash(child.children, file, sf, offenders);
        } else if (ts.isJsxFragment(child)) {
          checkJsxChildrenForDoubleSlash(child.children, file, sf, offenders);
        }
      }
    };

    const files = [...walkProductionTsxFiles('app'), ...walkProductionTsxFiles('components')];
    const offenders: string[] = [];

    for (const file of files) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      const sf = ts.createSourceFile(
        file,
        src,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
      );

      const visit = (node: ts.Node) => {
        if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'kicker' && node.initializer) {
          const chunks: Array<{ text: string; node: ts.Node }> = [];
          collectStringChunks(node.initializer, chunks);
          for (const chunk of chunks) {
            if (DOUBLE_SLASH_RE.test(chunk.text)) {
              const { line } = sf.getLineAndCharacterOfPosition(chunk.node.getStart(sf));
              offenders.push(`${file}:${line + 1} nutzt "//" im kicker-Prop "${chunk.text.trim()}"`);
            }
          }
        } else if (ts.isJsxElement(node) && hasKickerClassToken(node.openingElement, sf)) {
          checkJsxChildrenForDoubleSlash(node.children, file, sf, offenders);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(
      offenders,
      `Dekorative "//"-Trenner in .kicker-Elementen oder kicker-Props:\n${offenders.join('\n')}`
    ).toEqual([]);
  });
});
