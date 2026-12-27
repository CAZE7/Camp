import { expect, test } from '@playwright/test';

import { PIXEL_MARKER } from './pixelMarker';

/**
 * D-9 / UI-BASELINE: Visuelles Gate des Relaunchs.
 *
 * Kernrouten als Pixel-Baselines — hell + dunkel (System-Schema, siehe
 * SystemThemeSync), 375/768/1440 px (die drei AGENTS-Breakpoints; das
 * touch-pixel5-Projekt nimmt bewusst teil, da 375 x Touch die mobilste
 * Darstellung ist). Getestet wird der gebaute Static Export (./out).
 *
 * Der Freeze-Punkt ist in docs/UI-BASELINE.md dokumentiert. Geschützt sind
 * Homepage, Planner, Sidebar/Canvas/Inspector-Chrome, WarningCenter-Zustand,
 * Mobile und Dark Mode. V2-Architekturarbeit darf diese Baseline nicht als
 * Nebenwirkung verschieben.
 *
 * Route `planung`: Der Planer ist auf die eigene Anwendungsroute `/planer/`
 * umgezogen (volles Browserfenster, ohne Website-Kopfleiste) und wird dort
 * eingefroren; `elektrik-wissen` hält die Wissens- und Rechnerseite
 * `/elektrik-planung/`, auf der er vorher als Block im Artikel stand. Beide
 * Baselines sind nach dem Umzug neu zu ziehen — der Weg dafür ist der
 * Workflow `.github/workflows/baselines.yml`
 * (`npx playwright test tests/e2e/visual.spec.ts --update-snapshots`).
 *
 * Schwelle: 2 % abweichende Pixel (maxDiffPixelRatio) — tolerant gegen
 * Anti-Aliasing, hart gegen Layout-/Farb-Brüche. Baselines liegen in
 * tests/e2e/visual.spec.ts-snapshots/; Refresh nur nach UI-Freigabe mit
 * `npx playwright test tests/e2e/visual.spec.ts --update-snapshots`.
 *
 * Eingefroren wird der **hydratisierte** Zustand (s. `ready` unten). Für die
 * Planner-Route ist das der Normalfall: Erstbesuch, Onboarding-Dialog offen,
 * Hinweis-Abzeichen sichtbar (docs/UI-BASELINE.md §2). Die Schrittleiste ist
 * am 2026-11-06 entfallen — sie fehlt im eingefrorenen Frame jetzt absichtlich.
 */

const SNAPSHOT = { maxDiffPixelRatio: 0.02, animations: 'disabled' as const };

/**
 * `ready` benennt das `data-testid`, auf das zusätzlich gewartet wird, bevor
 * fotografiert wird — dieselbe Kennung, die `tests/e2e/helpers.ts`
 * (`openPlanner`) benutzt und die `components/e2eSelectors.test.tsx` als
 * Vertrag festhält. Der Planner wird dynamisch importiert; ohne dieses Warten
 * ist der eingefrorene Frame eine Momentaufnahme des halb montierten
 * Dashboards (gemessen 2026-09-28: die Baselines aus der Tablet-Breite
 * zeigten genau das — fehlende Hinweis-Abzeichen —, was den Lauf auf beiden
 * Schemata um 2,4–4,1 % abweichen ließ).
 */
const ROUTES: Array<{
  path: string;
  name: string;
  fullPage: boolean;
  ready?: string;
  /**
   * Erst fotografieren, wenn der Plan FERTIG aufgebaut ist.
   *
   * Ein Bild der Hülle ist kein Bild der Anwendung: Einstieg (Vorlage/Beispiel)
   * und ELK-Struktur laufen asynchron nach der Montage. Am 2026-12-11 gemessen
   * (statischer Export, Desktop): Hülle nach ~200 ms, Vorlage nach ~900 ms,
   * Struktur nach ~2,2 s. Wer früher auslöst, friert einen halb aufgebauten
   * Plan ein — genau das war die Ursache der drei roten Pixel-Tests in CI #700:
   * die Erwartung zeigte 13 Bauteile · 13 Leitungen bei 78 %, das Bild 14 · 22
   * bei 47 %. Die beiden Schemata liefen unterschiedlich schnell, deshalb fiel
   * nur `light` um. `data-plan-settled` ist der Zustand dafür (kein Warten auf
   * die Uhr, keine Toleranz).
   */
  settled?: boolean;
}> = [
  { path: '/', name: 'start', fullPage: true },
  { path: '/tools/dach/', name: 'dach', fullPage: false, ready: 'dach-planer-shell' },
  { path: '/tools/heizung/', name: 'heizung', fullPage: false },
  { path: '/planer/', name: 'planung', fullPage: false, ready: 'planner-shell', settled: true },
  { path: '/elektrik-planung/', name: 'elektrik-wissen', fullPage: false },
  { path: '/impressum/', name: 'impressum', fullPage: true },
];

const SCHEMES = ['light', 'dark'] as const;

for (const scheme of SCHEMES) {
  test.describe(`D-9 visuelles Gate (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    for (const route of ROUTES) {
      test(`${route.name} ${PIXEL_MARKER}`, async ({ page }) => {
        await page.goto(route.path, { waitUntil: 'load' });
        // Der visuelle Vertrag gilt nur für den gebauten Export: Ein alter
        // Live-Stand darf keine Baselines schreiben.
        await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\//);
        await expect(page.locator('body')).toContainText('12V-Planer');
        // Onboarding-Dialoge sind Teil des Erstbesuchs-Erlebnisses und damit
        // deterministisch — sie werden NICHT weggeklickt. Gewartet wird nur
        // auf Zustände: fertiges DOM, montierte App-Shell, gebündelte
        // Schriften geladen.
        await expect(page.locator('body')).not.toBeEmpty();
        await expect(page.locator('body')).toBeVisible();
        if (route.ready) {
          await expect(page.getByTestId(route.ready)).toBeVisible({ timeout: 30_000 });
          // Zwei Frames Ruhe: React Flow/Layout schreiben nach der Montage
          // noch eine Runde an den Stil-Attributen.
          await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          );
        }
        if (route.settled) {
          // Einstieg + Struktur durch (siehe `settled` oben). Der Timeout ist
          // die Obergrenze für den langsamsten Lauf, nicht die Wartezeit.
          await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
            timeout: 30_000,
          });
          // Nach dem letzten Struktur-Schritt schreibt React Flow noch eine
          // Runde Transform und die Einpassung folgt zwei Frames später.
          await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          );
        }
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`route-${route.name}-${scheme}.png`, {
          fullPage: route.fullPage,
          ...SNAPSHOT,
        });
      });
    }
  });
}
