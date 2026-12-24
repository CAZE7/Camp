import { expect, test } from '@playwright/test';

import { SPANNUNGSABFALL_12V_CONTENT } from '@/lib/seo/content/spannungsabfall-12v';
import { SPANNUNGSABFALL_CONTENT } from '@/lib/seo/content/spannungsabfall';
import { voltageDropFor } from '@/lib/cableSizing';

/**
 * DS 2.0 · Phase 1 — Wächter des isolierten Prototyps.
 *
 * Die Studie darf drei Dinge nicht verletzen, und dieser Spec hält genau die:
 *
 *   1. Kapselung: Die Routen unter `/design-2/` existieren für sich, tragen
 *      `noindex` und laufen ohne JavaScript-Fehler in allen vier Ansichten.
 *   2. Vergleichbarkeit: Titel und Rechnung sind dieselben Zeichenketten und
 *      dasselbe Ergebnis wie im Produkt — nur anders dargestellt.
 *   3. Bestandschutz: Kein Produkt-Token und keine Produktklasse wird von der
 *      Studie überschrieben; die Produktseiten bleiben unangetastet.
 *
 * Viewports: 1440×900, 1024×768, 768×1024, 390×844 — identisch zur Screenshot-
 * Matrix in `scripts/design/capture-design-2.mjs`.
 */

const SCREENS = ['system', 'start', 'ratgeber', 'rechner', 'planer'] as const;
const ROUTE: Record<(typeof SCREENS)[number], string> = {
  system: '/design-2/',
  start: '/design-2/start/',
  ratgeber: '/design-2/ratgeber/',
  rechner: '/design-2/rechner/',
  planer: '/design-2/planer/',
};
const REVIEW_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;

function runOnceOnDesktopProject(): void {
  test.skip(test.info().project.name !== 'desktop-1440', 'Die Vergleichsmatrix läuft einmal pro E2E-Lauf.');
}

test.describe('DS 2.0 · isolierte Designstudie', () => {
  test('fünf Routen bleiben an den vier Vergleichs-Viewports fehlerfrei und ohne Seitensprung', async ({
    page,
  }) => {
    runOnceOnDesktopProject();
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const viewport of REVIEW_VIEWPORTS) {
      await page.setViewportSize(viewport);

      for (const screen of SCREENS) {
        const response = await page.goto(ROUTE[screen], { waitUntil: 'load' });
        expect(response?.status(), `${ROUTE[screen]} muss erreichbar sein`).toBe(200);

        await expect(page.locator('h1'), `${ROUTE[screen]} trägt genau eine H1`).toHaveCount(1);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
        await expect(page.locator('[data-ds2="study-frame"], [data-ds2="systemtafel"]')).toHaveCount(1);

        const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(
          documentWidth,
          `${ROUTE[screen]} darf bei ${viewport.width}px nicht überlaufen`
        ).toBeLessThanOrEqual(viewport.width + 1);

        // Freie Farbliterale in der Oberfläche: Farbe kommt ausschließlich aus Tokens.
        const literals = await page.evaluate(() => {
          const inline = Array.from(document.querySelectorAll<HTMLElement>('[style]'));
          return inline
            .map((element) => element.getAttribute('style') ?? '')
            .filter((style) => /#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(/.test(style));
        });
        expect(literals, `${ROUTE[screen]} darf keine Farbe im Markup tragen`).toEqual([]);
      }
    }

    expect(pageErrors, 'Prototyp-Routen sollen keine Laufzeitfehler werfen').toEqual([]);
  });

  test('Inhalt und Rechnung sind mit dem Produkt identisch', async ({ page }) => {
    runOnceOnDesktopProject();

    await page.goto(ROUTE.ratgeber, { waitUntil: 'load' });
    await expect(page.locator('h1')).toHaveText(SPANNUNGSABFALL_CONTENT.h1);
    await expect(page.locator('.d2-lead')).toHaveText(SPANNUNGSABFALL_CONTENT.lead);

    await page.goto(ROUTE.rechner, { waitUntil: 'load' });
    await expect(page.locator('h1')).toHaveText(SPANNUNGSABFALL_12V_CONTENT.h1);

    const ergebnis = voltageDropFor(8, 4, 2.5);
    expect(ergebnis.dropV).toBeCloseTo(0.44, 2);
    expect(ergebnis.recommendedCrossSectionMm2).toBe(4);
    await expect(page.locator('[data-ds2="readout"]')).toContainText('0,44 V');
    await expect(page.locator('[data-ds2="readout"]')).toContainText('3,68 %');
    await expect(page.locator('[data-ds2="feld-querschnitt"] select')).toHaveValue('2.5');
  });

  test('Zustandswörterbuch ist bedienbar: Fehler, Auswahl, Dunkelblatt', async ({ page }) => {
    runOnceOnDesktopProject();

    await page.goto(ROUTE.rechner, { waitUntil: 'load' });
    await page.fill('[data-ds2="feld-strom"] input', 'abc');
    await expect(page.locator('[data-ds2="feld-strom"]')).toHaveClass(/d2-field--error/);
    await expect(page.locator('[data-ds2="feld-strom"] [role="alert"]')).toBeVisible();

    await page.goto(ROUTE.planer, { waitUntil: 'load' });
    await expect(page.locator('[data-ds2="planer-shell"]')).toBeVisible();
    const baustein = page.locator('[data-ds2="planer-node"]').nth(3);
    const kennung = (await baustein.locator('[data-ds2="planer-node-id"]').textContent())?.trim();
    const namen = (await baustein.locator('[data-ds2="planer-node-name"]').textContent())?.trim();
    expect(kennung, 'Baustein trägt seine Produktkennung im Blatt').toBeTruthy();
    await baustein.click();
    const inspector = page.getByRole('complementary', { name: 'Eigenschaften' });
    await expect(inspector, 'Inspector zeigt dieselbe Bauteilkennung wie das Blatt').toContainText(kennung!);
    await expect(inspector).toContainText(namen!);

    await page.getByRole('button', { name: 'Dunkelblatt' }).click();
    await expect(page.locator('[data-ds2="canvas"]')).toHaveAttribute('data-canvas', 'dark');
    await page.getByRole('button', { name: 'Dunkelblatt' }).click();
    await expect(page.locator('[data-ds2="canvas"]')).toHaveAttribute('data-canvas', 'light');
  });

  test('Studie überschreibt kein Produkt-Token: die Produktseiten bleiben beim Bestand', async ({ page }) => {
    runOnceOnDesktopProject();

    await page.goto('/camper-elektrik/spannungsabfall/', { waitUntil: 'load' });
    const produkt = await page.evaluate(() => {
      const main = document.querySelector('main');
      const style = main ? getComputedStyle(main) : null;
      return {
        oxide: getComputedStyle(document.documentElement).getPropertyValue('--oxide').trim(),
        radius: getComputedStyle(document.documentElement).getPropertyValue('--radius').trim(),
        surface: style?.backgroundColor ?? '',
      };
    });

    await page.goto(ROUTE.rechner, { waitUntil: 'load' });
    const studie = await page.evaluate(() => ({
      oxide: getComputedStyle(document.documentElement).getPropertyValue('--oxide').trim(),
      radius: getComputedStyle(document.documentElement).getPropertyValue('--radius').trim(),
    }));

    expect(studie.oxide, 'Die Studie darf das Produkt-Akzenttoken nicht ändern').toBe(produkt.oxide);
    expect(studie.radius, 'Die Studie darf das Produkt-Radius-Token nicht ändern').toBe(produkt.radius);

    await page.goto(ROUTE.planer, { waitUntil: 'load' });
    await expect(page.locator('[data-ds2="planer-shell"]')).toBeVisible();

    await page.goto('/planer/', { waitUntil: 'load' });
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
  });
});
