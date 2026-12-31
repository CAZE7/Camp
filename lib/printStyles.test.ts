import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const globalsCss = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8');
const darkEngineeringCss = readFileSync(resolve(process.cwd(), 'app/dark-engineering.css'), 'utf8');

const globalsAst = postcss.parse(globalsCss, { from: 'app/globals.css' });
const darkEngineeringAst = postcss.parse(darkEngineeringCss, { from: 'app/dark-engineering.css' });

function channelLuminance(c8: number): number {
  const c = c8 / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const lum = (hex: string) => {
    const clean = hex.replace('#', '');
    return (
      0.2126 * channelLuminance(parseInt(clean.slice(0, 2), 16)) +
      0.7152 * channelLuminance(parseInt(clean.slice(2, 4), 16)) +
      0.0722 * channelLuminance(parseInt(clean.slice(4, 6), 16))
    );
  };
  const [lighter, darker] = [lum(fgHex), lum(bgHex)].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function collectPrintTokens(rootAst: postcss.Root): {
  selectors: string[];
  colorScheme: string | undefined;
  tokens: Map<string, string>;
} {
  const selectors: string[] = [];
  let colorScheme: string | undefined;
  const tokens = new Map<string, string>();

  rootAst.walkAtRules('media', (atRule) => {
    if (atRule.params.trim() !== 'print') return;
    atRule.walkRules((rule) => {
      const parts = rule.selector.split(',').map((s) => s.trim());
      if (
        parts.includes(':root') ||
        parts.includes('html.dark') ||
        parts.includes(":root[data-theme='dark-engineering']")
      ) {
        selectors.push(...parts);
        rule.walkDecls((decl) => {
          if (decl.prop === 'color-scheme') {
            colorScheme = decl.value.trim();
          } else if (decl.prop.startsWith('--')) {
            tokens.set(decl.prop.slice(2), decl.value.trim());
          }
        });
      }
    });
  });

  return { selectors, colorScheme, tokens };
}

describe('Shared print styles & light-paper tokens', () => {
  it('defines light-paper token overrides in app/globals.css @media print', () => {
    const { selectors, colorScheme, tokens } = collectPrintTokens(globalsAst);

    expect(selectors).toContain(':root');
    expect(selectors).toContain('html.dark');
    expect(selectors).toContain(":root[data-theme='dark-engineering']");
    expect(colorScheme).toBe('light');

    const canvas = tokens.get('surface-canvas') ?? '';
    const panel = tokens.get('surface-panel') ?? '';
    const textHigh = tokens.get('text-high') ?? '';
    const textMed = tokens.get('text-med') ?? '';

    expect(['#ffffff', '#fafafa']).toContain(canvas.toLowerCase());
    expect(['#ffffff', '#fafafa']).toContain(panel.toLowerCase());
    expect(textHigh).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(contrastRatio(textHigh, canvas)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(textHigh, panel)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(textMed, canvas)).toBeGreaterThanOrEqual(7);
    expect(tokens.has('rule')).toBe(true);
    expect(tokens.has('rule-strong')).toBe(true);
  });

  it('defines matching light-paper token overrides in app/dark-engineering.css @media print', () => {
    const { selectors, colorScheme, tokens } = collectPrintTokens(darkEngineeringAst);

    expect(selectors).toContain(':root');
    expect(selectors).toContain('html.dark');
    expect(selectors).toContain(":root[data-theme='dark-engineering']");
    expect(colorScheme).toBe('light');

    const surface0 = tokens.get('de-surface-0') ?? '';
    const surface1 = tokens.get('de-surface-1') ?? '';
    const textHigh = tokens.get('de-text-high') ?? '';

    expect(['#ffffff', '#fafafa']).toContain(surface0.toLowerCase());
    expect(['#ffffff', '#fafafa']).toContain(surface1.toLowerCase());
    expect(contrastRatio(textHigh, surface0)).toBeGreaterThanOrEqual(7);
    expect(tokens.has('de-rule')).toBe(true);
    expect(tokens.has('de-rule-strong')).toBe(true);
  });

  it('hides .analytics-consent and applies pagination rules in app/globals.css @media print', () => {
    let hidesConsent = false;
    let headingBreakAfterAvoid = false;
    let blockBreakInsideAvoid = false;

    globalsAst.walkAtRules('media', (atRule) => {
      if (atRule.params.trim() !== 'print') return;
      atRule.walkRules((rule) => {
        if (rule.selector.includes('.analytics-consent')) {
          rule.walkDecls('display', (decl) => {
            if (decl.value.trim() === 'none') hidesConsent = true;
          });
        }
        if (/\bh1\b/.test(rule.selector) && /\bh2\b/.test(rule.selector)) {
          rule.walkDecls('break-after', (decl) => {
            if (decl.value.trim() === 'avoid') headingBreakAfterAvoid = true;
          });
        }
        if (/\btable\b/.test(rule.selector) && rule.selector.includes('.node-card')) {
          rule.walkDecls('break-inside', (decl) => {
            if (decl.value.trim() === 'avoid') blockBreakInsideAvoid = true;
          });
        }
      });
    });

    expect(hidesConsent).toBe(true);
    expect(headingBreakAfterAvoid).toBe(true);
    expect(blockBreakInsideAvoid).toBe(true);
  });

  it('applies print:hidden and print flow resets on shared chrome, guide, and calculator components', () => {
    const read = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

    expect(read('components/brand/SiteHeader.tsx')).toContain('print:hidden');
    expect(read('components/brand/SiteFooter.tsx')).toContain('print:hidden');
    expect(read('components/brand/MobileBottomNav.tsx')).toContain('print:hidden');
    expect(read('components/seo/PinPreviewSection.tsx')).toContain('print:hidden');
    expect(read('components/seo/RechnerLeiste.tsx')).toContain('print:hidden');

    const pageShell = read('components/brand/PageShell.tsx');
    expect(pageShell).toContain('print:hidden');
    expect(pageShell).toContain('print:pb-0');

    const ausbauFahrplan = read('app/guides/ausbau-fahrplan/page.tsx');
    expect(ausbauFahrplan).toContain('print:hidden');

    const heizungClient = read('app/tools/heizung/HeizungRechnerClient.tsx');
    expect(heizungClient).toContain('print:hidden');
    expect(heizungClient).toContain('print:static');
    expect(heizungClient).toContain('print:overflow-visible');
  });
});
