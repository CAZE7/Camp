import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import {
  BUDGETS,
  MESSLAEUFE,
  loeseLighthouseKommando,
  medianeWerte,
  pruefeBudgets,
  type LighthouseBericht,
} from './lighthouseGate';

/**
 * M11-5 ohne Browser prüfen: Die Budgetlogik muss einen Verstoß melden, statt
 * ihn zu übersehen — auch dann, wenn ein Audit im Bericht ganz fehlt.
 */

const gruen: LighthouseBericht = {
  categories: {
    performance: { score: 0.99 },
    accessibility: { score: 1 },
    'best-practices': { score: 1 },
    seo: { score: 1 },
  },
  audits: {
    'largest-contentful-paint': { numericValue: 1500 },
    'cumulative-layout-shift': { numericValue: 0 },
  },
};

const kopie = (aenderung: Partial<LighthouseBericht>): LighthouseBericht => ({
  categories: { ...gruen.categories, ...(aenderung.categories ?? {}) },
  // Ein übergebenes `audits`-Objekt ERSETZT die Basis, damit ein leeres Objekt
  // wirklich „Audit fehlt" bedeutet und nicht still die grünen Werte behält.
  audits: aenderung.audits ?? { ...gruen.audits },
});

const VERGLEICH = BUDGETS['/camper-elektrik/ladebooster/']!;

describe('pruefeBudgets', () => {
  it('meldet nichts, wenn alle Zusagen eingehalten sind', () => {
    expect(pruefeBudgets(gruen, VERGLEICH)).toEqual([]);
  });

  it('meldet eine zu niedrige Performance mit dem gemessenen Wert', () => {
    const meldungen = pruefeBudgets(
      kopie({ categories: { ...gruen.categories, performance: { score: 0.82 } } }),
      VERGLEICH
    );
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toContain('Performance: 82');
  });

  it('meldet LCP und CLS getrennt mit ihren Einheiten', () => {
    const meldungen = pruefeBudgets(
      kopie({
        audits: {
          'largest-contentful-paint': { numericValue: 3600 },
          'cumulative-layout-shift': { numericValue: 0.194 },
        },
      }),
      VERGLEICH
    );
    expect(meldungen.some((m) => m.includes('LCP: 3600 ms'))).toBe(true);
    expect(meldungen.some((m) => m.includes('CLS: 0.194'))).toBe(true);
  });

  it('behandelt ein fehlendes Audit als Verstoß, nicht als Bestehen', () => {
    const meldungen = pruefeBudgets(kopie({ audits: {} }), VERGLEICH);
    expect(meldungen.filter((m) => m.startsWith('LCP') || m.startsWith('CLS'))).toHaveLength(2);
  });

  it('die Startseite hat ein bewusst höheres CLS-Limit (Font-Swap)', () => {
    const start = BUDGETS['/']!;
    expect(start.cls).toBeGreaterThan(VERGLEICH.cls);
    expect(pruefeBudgets(gruen, start)).toEqual([]);
  });
});

describe('BUDGETS', () => {
  it('vermisst die drei Seitentypen mit nachvollziehbaren Grenzen', () => {
    expect(Object.keys(BUDGETS).sort()).toEqual(['/', '/camper-elektrik/ladebooster/', '/impressum/']);
    for (const budget of Object.values(BUDGETS)) {
      expect(budget.accessibility).toBe(100);
      expect(budget.seo).toBe(100);
      // M11-5: Performance >= 90 auf ALLEN vermessenen Seitentypen.
      // Vorher stand die Startseite auf 85 und damit unter der Zusage.
      expect(budget.performance).toBeGreaterThanOrEqual(90);
      expect(budget.lcpMs).toBeLessThanOrEqual(2500);
    }
  });
});

/**
 * M11-5 — die Startseite darf nicht unter der eigenen Zusage budgetiert sein.
 *
 * Der Befund war nicht ein zu langsames Seitenverhalten, sondern ein Budget,
 * das unter der Zusage lag: `performance: 85` bei geforderten >= 90. Gemessen
 * werden 98 Punkte. Ein Budget unter der Zusage haette eine Regression auf 86
 * durchgelassen, obwohl sie die Zusage verletzt.
 */
describe('M11-5 — Startseite hält die Performance-Zusage', () => {
  it('budgetiert die Startseite mit mindestens 90 Punkten', () => {
    const start = BUDGETS['/'];
    expect(start).toBeDefined();
    expect(start!.performance).toBeGreaterThanOrEqual(90);
  });

  it('lässt 86 Punkte auf der Startseite nicht mehr durchgehen', () => {
    const start = BUDGETS['/']!;
    const regression: LighthouseBericht = {
      categories: {
        performance: { score: 0.86 },
        accessibility: { score: 1 },
        'best-practices': { score: 1 },
        seo: { score: 1 },
      },
      audits: {
        'largest-contentful-paint': { numericValue: 1200 },
        'cumulative-layout-shift': { numericValue: 0.06 },
      },
    };
    const verstoesze = pruefeBudgets(regression, start);
    expect(verstoesze.length).toBeGreaterThan(0);
    expect(verstoesze.join(' ')).toMatch(/[Pp]erformance/);
  });

  it('hält den gemessenen Ist-Zustand (98 Punkte) für grün', () => {
    const start = BUDGETS['/']!;
    const gemessen: LighthouseBericht = {
      categories: {
        performance: { score: 0.98 },
        accessibility: { score: 1 },
        'best-practices': { score: 1 },
        seo: { score: 1 },
      },
      audits: {
        'largest-contentful-paint': { numericValue: 1207 },
        'cumulative-layout-shift': { numericValue: 0.063 },
      },
    };
    expect(pruefeBudgets(gemessen, start)).toEqual([]);
  });
});

/**
 * Median über die Messläufe (Review-Befund: Shared-Runner-Streuung erzeugte
 * Ausreißer wie LCP 2858 ms bei stabilem HTML — die Schwelle bleibt dabei
 * unangetastet, bewertet wird der Median der Läufe).
 */
const messung = (perf: number, lcp: number): LighthouseBericht => ({
  categories: { ...gruen.categories, performance: { score: perf } },
  audits: { ...gruen.audits, 'largest-contentful-paint': { numericValue: lcp } },
});

describe('medianeWerte', () => {
  it('bildet je Metrik den Median über die drei Läufe', () => {
    // Echte CI-Werte vom18.12.: Perf 95 mit LCP-Spike, Perf 82/75 normal.
    const median = medianeWerte([messung(0.75, 1514), messung(0.95, 2858), messung(0.82, 1515)]);
    expect(Math.round(median.categories.performance!.score! * 100)).toBe(82);
    expect(median.audits['largest-contentful-paint']!.numericValue).toBe(1515);
    expect(MESSLAEUFE).toBe(3);
  });

  it('lässt einen Ausreißer das Budgetergebnis nicht bestimmen', () => {
    const ausreisser = messung(0.75, 3600);
    expect(pruefeBudgets(medianeWerte([gruen, ausreisser, gruen]), VERGLEICH)).toEqual([]);
  });

  it('ergibt bei einem Lauf exakt dessen Werte', () => {
    const median = medianeWerte([messung(0.97, 1400)]);
    expect(Math.round(median.categories.performance!.score! * 100)).toBe(97);
    expect(median.audits['largest-contentful-paint']!.numericValue).toBe(1400);
    expect(median.audits['cumulative-layout-shift']!.numericValue).toBe(
      gruen.audits['cumulative-layout-shift']!.numericValue
    );
  });

  it('rechnet bei gerader Anzahl den Mittelwert beider Mittelwerte', () => {
    const median = medianeWerte([messung(0.8, 1000), messung(0.9, 2000)]);
    expect(median.categories.performance!.score!).toBeCloseTo(0.85);
    expect(median.audits['largest-contentful-paint']!.numericValue).toBe(1500);
  });

  it('zieht ein nur teilweise gemessenes Audit nur über die vorliegenden Werte', () => {
    const ohneCls = (perf: number): LighthouseBericht => ({
      categories: { ...gruen.categories, performance: { score: perf } },
      audits: { 'largest-contentful-paint': { numericValue: 1500 } },
    });
    const median = medianeWerte([gruen, ohneCls(0.99), ohneCls(0.99)]);
    // CLS liegt nur in einem Lauf vor → dieser Wert wird übernommen, nicht verworfen.
    expect(median.audits['cumulative-layout-shift']!.numericValue).toBe(
      gruen.audits['cumulative-layout-shift']!.numericValue
    );
    // Fehlt CLS in ALLEN Läufen, bleibt die Metrik absent und wird zum Verstoß.
    const meldungen = pruefeBudgets(medianeWerte([ohneCls(0.99), ohneCls(0.99)]), VERGLEICH);
    expect(meldungen.filter((m) => m.startsWith('CLS'))).toHaveLength(1);
    expect(meldungen.filter((m) => m.startsWith('LCP'))).toHaveLength(0);
  });

  it('eine leere Läufliste wertet fail-closed zu Verstößen aus', () => {
    const meldungen = pruefeBudgets(medianeWerte([]), VERGLEICH);
    expect(meldungen).toHaveLength(6); //4 Kategorien + LCP + CLS
  });
});

describe('loeseLighthouseKommando', () => {
  it('respektiert LIGHTHOUSE_BIN, wenn gesetzt, ohne Modulauflösung oder npx', () => {
    const resolveCli = vi.fn(() => '/nicht/verwendet.js');
    const kommando = loeseLighthouseKommando(
      'http://127.0.0.1:4173/',
      '/tmp/report.json',
      { LIGHTHOUSE_BIN: '/custom/lighthouse-cli.js' },
      resolveCli
    );

    expect(resolveCli).not.toHaveBeenCalled();
    expect(kommando.befehl).toBe(process.execPath);
    expect(kommando.parameter[0]).toBe('/custom/lighthouse-cli.js');
    expect(kommando.parameter).toContain('http://127.0.0.1:4173/');
    expect(kommando.parameter).toContain('--output-path=/tmp/report.json');
    expect(kommando.befehl).not.toContain('npx');
    expect(kommando.parameter).not.toContain('npx');
    expect(kommando.parameter).not.toContain('-y');
  });

  it('löst standardmäßig die lokal installierte lighthouse-CLI ohne npx auf', () => {
    const kommando = loeseLighthouseKommando('http://127.0.0.1:4173/', '/tmp/report.json', {});

    expect(kommando.befehl).toBe(process.execPath);
    expect(kommando.parameter[0]).toMatch(/lighthouse[\\/]cli[\\/]index\.js$/);
    expect(existsSync(kommando.parameter[0]!)).toBe(true);
    expect(kommando.befehl).not.toContain('npx');
    expect(kommando.parameter).not.toContain('npx');
    expect(kommando.parameter).not.toContain('-y');
  });

  it('ignoriert leeres LIGHTHOUSE_BIN und nutzt die lokale CLI', () => {
    const resolveCli = vi.fn(() => '/app/node_modules/lighthouse/cli/index.js');
    const kommando = loeseLighthouseKommando(
      'http://127.0.0.1:4173/',
      '/tmp/report.json',
      { LIGHTHOUSE_BIN: '   ' },
      resolveCli
    );

    expect(resolveCli).toHaveBeenCalledWith('lighthouse/cli/index.js');
    expect(kommando.befehl).toBe(process.execPath);
    expect(kommando.parameter[0]).toBe('/app/node_modules/lighthouse/cli/index.js');
  });

  it('scheitert fail-fast, wenn die lokale lighthouse-CLI fehlt', () => {
    const fehlenderResolver = () => {
      throw new Error("Cannot find module 'lighthouse/cli/index.js'");
    };

    expect(() =>
      loeseLighthouseKommando('http://127.0.0.1:4173/', '/tmp/report.json', {}, fehlenderResolver)
    ).toThrow(/Cannot find module/);
  });
});
