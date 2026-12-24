#!/usr/bin/env node
/**
 * DS-2 · Screenshot-Matrix für den Designentscheidungsbericht 2026-12.
 *
 * Erfasst werden drei Bildserien mit identischen Viewports, identischer
 * Warte-Logik und identischem JPEG-Encoding — nur so sind Produktbestand,
 * Visual-Lab A/B/C und der neue Design-2-Prototyp pixelvergleichbar:
 *
 *   baseline    Produktseiten des Bestands  (/, Ratgeber, Rechner, Planer)
 *   lab         Visual-Lab A/B/C            (/visual-lab/<a|b|c>/<screen>)
 *   proposal    Design-2-Prototyp           (/design-2/<screen>)
 *
 * Nutzung:
 *   node scripts/design/capture-design-2.mjs --series baseline --out docs/design-2/evidence
 *   node scripts/design/capture-design-2.mjs --series proposal --states
 *
 * Browser: Playwright kann in dieser Umgebung keine CDN-Browser laden.
 * Der Chromium-Pfad kommt aus $CHROMIUM_EXECUTABLE_PATH, zusätzliche
 * Shared-Object-Verzeichnisse (z. B. mit libnss3) aus $CHROMIUM_LD_LIBRARY_PATH.
 * Beides ist Umgebungsvariablen-gesteuert und wird nicht Teil der Anwendung.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const SERIES = argValue('--series', 'baseline');
const OUT = argValue('--out', 'docs/design-2/evidence');
const BASE = argValue('--base-url', process.env.DS2_BASE_URL ?? 'http://127.0.0.1:3001');
const WITH_STATES = args.includes('--states');

/** Die vier vereinbarten Browser-Formate des Berichts. */
const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844 },
];

const SCREENS = [
  { id: 'start', title: 'Startseite' },
  { id: 'ratgeber', title: 'Ratgeber Spannungsfall' },
  { id: 'rechner', title: 'Rechner Spannungsfall 12 V' },
  { id: 'planer', title: '12V-Elektroplaner' },
  // Nur im Prototyp: die Systemtafel als Kurzfassung des Berichts in der Oberfläche.
  { id: 'system', title: 'Systemtafel DS 2.0', only: ['proposal'] },
];

/** Pfade je Serie; `full` =ganze Seite, `waitFor` = Shell-/Ladezustand. */
const PATHS = {
  baseline: {
    start: '/',
    ratgeber: '/camper-elektrik/spannungsabfall/',
    rechner: '/rechner/spannungsabfall-12v/',
    planer: '/planer/',
  },
  lab: {
    start: '/visual-lab/VARIANT/start/',
    ratgeber: '/visual-lab/VARIANT/ratgeber/',
    rechner: '/visual-lab/VARIANT/rechner/',
    planer: '/visual-lab/VARIANT/planer/',
  },
  proposal: {
    start: '/design-2/start/',
    ratgeber: '/design-2/ratgeber/',
    rechner: '/design-2/rechner/',
    planer: '/design-2/planer/',
    system: '/design-2/',
  },
};

async function prepare(page, screenId) {
  await page.evaluate(() => document.fonts.ready);
  if (screenId === 'planer') {
    await page
      .locator('[data-testid="planner-shell"], [data-ds2="planer-shell"]')
      .first()
      .waitFor({ state: 'visible', timeout: 60_000 })
      .catch(() => {});
  }
  const dialog = page.getByRole('dialog');
  if ((await dialog.count()) > 0) {
    await dialog
      .getByRole('button', { name: /schließen|überspringen|los geht|starten/i })
      .first()
      .click({ timeout: 2000 })
      .catch(() => {});
  }
  await page.waitForTimeout(screenId === 'planer' ? 1600 : 900);
}

async function shot(page, file, { full = false } = {}) {
  await page.screenshot({ path: file, type: 'jpeg', quality: 82, fullPage: full });
  const buf = await readFile(file);
  return { bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
}

async function main() {
  const dir = path.join(OUT, SERIES);
  await mkdir(dir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-color-profile=srgb'],
  });
  const manifest = [];

  const variants = SERIES === 'lab' ? ['a', 'b', 'c'] : [null];
  for (const vp of VIEWPORTS) {
    for (const variant of variants) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
        locale: 'de-DE',
        timezoneId: 'Europe/Berlin',
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      for (const screen of SCREENS) {
        if (screen.only && !screen.only.includes(SERIES)) continue;
        const tpl = PATHS[SERIES][screen.id];
        const url = `${BASE}${variant ? tpl.replace('VARIANT', variant) : tpl}`;
        const stem = [variant, screen.id, vp.name].filter(Boolean).join('-');
        await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
        await prepare(page, screen.id);
        const meta = await shot(page, path.join(dir, `${stem}.jpg`));
        manifest.push({
          file: `${SERIES}/${stem}.jpg`,
          series: SERIES,
          variant,
          screen: screen.id,
          screenTitle: screen.title,
          viewport: `${vp.width}x${vp.height}`,
          firstView: true,
          ...meta,
        });
        console.log(`✓ ${stem}.jpg ${Math.round(meta.bytes / 1024)} KB`);

        // Ganze Seite: belegt Seitenbasis, Lesespalte und Fuß über die erste Ansicht hinaus
        if (WITH_STATES && vp.name === '1440x900' && ['ratgeber', 'system', 'start'].includes(screen.id)) {
          const fMeta = await shot(page, path.join(dir, `${stem}-ganz.jpg`), { full: true });
          manifest.push({
            file: `${SERIES}/${stem}-ganz.jpg`,
            series: SERIES,
            variant,
            screen: screen.id,
            viewport: `${vp.width}x${vp.height}`,
            state: 'ganzseite',
            ...fMeta,
          });
          console.log(`✓ ${stem}-ganz.jpg ${Math.round(fMeta.bytes / 1024)} KB`);
        }

        if (WITH_STATES && vp.name === '1440x900') {
          const states = STATE_CAPTURES[SERIES]?.[screen.id];
          if (states) {
            for (const [name, run] of Object.entries(states)) {
              await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
              await prepare(page, screen.id);
              await run(page);
              const sMeta = await shot(page, path.join(dir, `${stem}-${name}.jpg`));
              manifest.push({
                file: `${SERIES}/${stem}-${name}.jpg`,
                series: SERIES,
                variant,
                screen: screen.id,
                viewport: `${vp.width}x${vp.height}`,
                state: name,
                ...sMeta,
              });
              console.log(`✓ ${stem}-${name}.jpg ${Math.round(sMeta.bytes / 1024)} KB`);
            }
          }
        }
      }
      await context.close();
    }
  }

  await browser.close();
  const manifestPath = path.join(dir, 'capture-matrix.json');
  let existing = [];
  try {
    existing = JSON.parse(await readFile(manifestPath, 'utf8')).captures ?? [];
  } catch {
    existing = [];
  }
  const merged = [...existing.filter((c) => c.series !== SERIES), ...manifest];
  await writeFile(
    manifestPath,
    `${JSON.stringify({ generated: new Date().toISOString(), captures: merged }, null, 2)}\n`
  );
  console.log(`Manifest: ${manifestPath} (${merged.length} Aufnahmen)`);
}

/** Zustands-Aufnahmen (nur 1440 × 900): Interaktion vor dem Shot. */
const STATE_CAPTURES = {
  proposal: {
    rechner: {
      'ergebnis-ok': async (page) => {
        await page.fill('[data-ds2="feld-strom"] input', '8');
        await page.fill('[data-ds2="feld-laenge"] input', '4');
        await page.waitForTimeout(400);
      },
      'ergebnis-fehler': async (page) => {
        await page.fill('[data-ds2="feld-strom"] input', '40');
        await page.fill('[data-ds2="feld-laenge"] input', '18');
        await page.waitForTimeout(400);
      },
      ungueltig: async (page) => {
        await page.fill('[data-ds2="feld-strom"] input', 'abc');
        await page.fill('[data-ds2="feld-laenge"] input', '4');
        await page.waitForTimeout(400);
      },
      leer: async (page) => {
        await page.waitForTimeout(200);
      },
      'fokus-tastatur': async (page) => {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.waitForTimeout(200);
      },
    },
    planer: {
      'baustein-selektiert': async (page) => {
        await page
          .locator('[data-ds2="planer-node"]')
          .nth(2)
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(700);
      },
      'bibliothek-hover': async (page) => {
        await page
          .locator('[data-ds2="catalog-item"]')
          .first()
          .hover({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(300);
      },
      dunkelblatt: async (page) => {
        await page
          .getByRole('button', { name: 'Dunkelblatt' })
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(600);
      },
      'dialog-offen': async (page) => {
        await page
          .getByRole('button', { name: /Automatisch verbinden/ })
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(500);
      },
      'inspector-leer': async (page) => {
        await page
          .getByRole('button', { name: 'Auswahl aufheben' })
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(500);
      },
      'blatt-leer': async (page) => {
        await page
          .getByRole('button', { name: 'Leerzustand' })
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(500);
      },
    },
    ratgeber: {
      'anker-aktiv': async (page) => {
        await page
          .locator('.d2-toc a')
          .nth(3)
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(400);
      },
    },
    system: {
      'details-offen': async (page) => {
        await page
          .locator('.d2-faq details summary')
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
        await page.waitForTimeout(300);
      },
    },
  },
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
