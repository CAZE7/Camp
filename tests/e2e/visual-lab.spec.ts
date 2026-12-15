import { expect, test } from '@playwright/test';

const VARIANTS = ['a', 'b', 'c'] as const;
const SCREENS = ['start', 'ratgeber', 'rechner', 'planer'] as const;
const REVIEW_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;
const CONTENT_SELECTORS = {
  start: '.cp-home',
  ratgeber: '.cp-article-page',
  rechner: '.cp-calculator-page',
  planer: '.cp-planner-page',
} as const;

function runOnceOnDesktopProject(): void {
  test.skip(test.info().project.name !== 'desktop-1440', 'Die Vergleichsmatrix läuft einmal pro E2E-Lauf.');
}

test.describe('VIS-PR-01 · isolierte Designexploration', () => {
  test('alle zwölf Routen bleiben an den vier Vergleichs-Viewports bedienbar', async ({ page }) => {
    runOnceOnDesktopProject();
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const viewport of REVIEW_VIEWPORTS) {
      await page.setViewportSize(viewport);

      for (const screen of SCREENS) {
        const comparableContent: string[] = [];

        for (const variant of VARIANTS) {
          const route = `/visual-lab/${variant}/${screen}/`;
          const response = await page.goto(route, { waitUntil: 'load' });

          expect(response?.status(), `${route} muss erreichbar sein`).toBe(200);
          await expect(page.locator('[data-prototype-screen]')).toHaveAttribute(
            'data-prototype-screen',
            screen
          );
          await expect(page.locator('[data-prototype-variant]')).toHaveAttribute(
            'data-prototype-variant',
            variant
          );
          await expect(page.locator('h1')).toHaveCount(1);
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

          const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(
            documentWidth,
            `${route} darf bei ${viewport.width}px nicht horizontal überlaufen`
          ).toBeLessThanOrEqual(viewport.width);
          const content = await page
            .locator(CONTENT_SELECTORS[screen])
            .evaluate((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '');
          comparableContent.push(content);
        }

        expect(comparableContent[1], `${screen}: Inhalt A/B muss gleich sein`).toBe(comparableContent[0]);
        expect(comparableContent[2], `${screen}: Inhalt A/C muss gleich sein`).toBe(comparableContent[0]);
      }
    }

    expect(pageErrors, 'Prototyp-Routen sollen keine Laufzeitfehler werfen').toEqual([]);
  });

  test('Ratgeber teilt in A/B/C Formel, Tabelle, Warnung, Quellen und FAQ', async ({ page }) => {
    runOnceOnDesktopProject();

    let referenceContent: string | undefined;
    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/ratgeber/`);
      await expect(page.locator('.cp-formula-block')).not.toHaveCount(0);
      await expect(page.locator('.cp-article-table-figure table')).not.toHaveCount(0);
      await expect(page.locator('.cp-callout--warning')).not.toHaveCount(0);
      await expect(page.locator('#quellen')).toHaveCount(1);
      await expect(page.locator('.cp-article-faq details')).not.toHaveCount(0);

      const content = await page
        .locator('.cp-article-page')
        .evaluate((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '');
      if (referenceContent === undefined) referenceContent = content;
      else
        expect(content, `Ratgeber-Inhalt ${variant} muss dem Referenzinhalt entsprechen`).toBe(
          referenceContent
        );
    }
  });

  test('Rechner zeigt in A/B/C dieselben Beispiel-, Fehler- und Leerzustände', async ({ page }) => {
    runOnceOnDesktopProject();

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/rechner/`);
      await expect(page.getByTestId('calculator-filled')).toContainText('0,44');
      await expect(page.getByTestId('calculator-filled')).toContainText('3,68');

      const current = page.locator('#cp-current');
      await current.fill('501');
      await expect(current).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByTestId('calculator-error')).toBeVisible();

      await page.getByRole('button', { name: 'Leeren', exact: true }).click();
      await expect(page.getByTestId('calculator-empty')).toBeVisible();
      await expect(page.getByTestId('calculator-filled')).toHaveCount(0);
    }
  });

  test('mobiler Planer wechselt zwischen Bauteilen, Plan, Inspector und Prüfung', async ({ page }) => {
    runOnceOnDesktopProject();
    await page.setViewportSize({ width: 390, height: 844 });

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/planer/`);
      const workspace = page.locator('.cp-planner-workspace');
      const tabs = page.locator('.cp-planner-phone-nav');
      await expect(tabs).toBeVisible();

      await tabs.getByRole('button', { name: 'Bauteile' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'parts');
      await expect(page.locator('.cp-mobile-parts')).toBeVisible();

      await tabs.getByRole('button', { name: 'Plan', exact: true }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'canvas');
      await expect(page.locator('.cp-mobile-schematic')).toBeVisible();

      await tabs.getByRole('button', { name: 'Inspector' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'details');

      await tabs.getByRole('button', { name: 'Prüfung' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'checks');
      await expect(page.locator('.cp-mobile-checks')).toBeVisible();
    }
  });

  test('Planer bleibt Read-only und teilt Auswahl, Hinweis und Leerzustand in A/B/C', async ({ page }) => {
    runOnceOnDesktopProject();

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/planer/`);
      await expect(page.getByText('Lesemodus', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();

      const solarNode = page.getByTestId('plan-node-solar-1');
      await solarNode.click();
      await expect(solarNode).toHaveAttribute('aria-pressed', 'true');

      await page.getByRole('button', { name: '1 Modellhinweis', exact: true }).click();
      await expect(page.getByTestId('planner-warning')).toBeVisible();

      await page.getByRole('button', { name: 'Leeren', exact: true }).click();
      await expect(page.getByTestId('planner-empty')).toBeVisible();
      await page.getByRole('button', { name: 'Plan laden', exact: true }).click();
      await expect(page.getByTestId('planner-empty')).toHaveCount(0);
    }
  });
});
