import { expect, test } from '@playwright/test';

test.describe('Ladebooster-Vergleich', () => {
  test('filtert Geräte und rechnet den Ladestrom', async ({ page }) => {
    await page.goto('/camper-elektrik/ladebooster/');

    await expect(
      page.getByRole('heading', { name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?' })
    ).toBeVisible();
    await expect(page.getByRole('table', { name: /Geräteüberblick/ })).toBeVisible();

    // Der Rechner initialisiert nach der Hydration mit 330 Ah / 5 h / 180 A.
    await expect(page.getByLabel('Batteriekapazität (Ah)')).toHaveValue('330');
    await expect(page.getByText('79 A · 0,24 C', { exact: true })).toBeVisible();
    await expect(page.getByText('90-A-Klasse', { exact: true })).toBeVisible();
    await expect(page.getByText('130 A · 72 % (Reserve)', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '60–70 A' }).click();
    await expect(page.getByRole('button', { name: '60–70 A' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'BB 60', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'WA 121545', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Orion-Tr Smart 12/12-30', exact: true })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'VCC 1212-90', exact: true })).toBeHidden();

    await page.getByLabel('Batteriekapazität (Ah)').fill('100');
    await page.getByLabel('Gewünschte Fahrzeit (h)').fill('5');
    await page.getByLabel('Lichtmaschine (A)').fill('180');

    await expect(page.getByText('24 A · 0,24 C', { exact: true })).toBeVisible();
    await expect(page.getByText('30-A-Klasse', { exact: true })).toBeVisible();
    await expect(page.getByText('53 A · 30 % (Reserve)', { exact: true })).toBeVisible();
  });

  test('bricht bei 320 px Breite ohne horizontalen Überlauf um (WCAG 1.4.10)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/camper-elektrik/ladebooster/');

    await expect(
      page.getByRole('heading', { name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?' })
    ).toBeVisible();

    const initialOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(initialOverflow.scrollWidth).toBeLessThanOrEqual(initialOverflow.clientWidth);

    const devices = page.locator('article.lb-device');
    const count = await devices.count();
    expect(count).toBeGreaterThan(0);

    for (let index = 0; index < count; index += 1) {
      const card = devices.nth(index);
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
      }
    }

    const details = page.locator('details.lb-vertiefung');
    const detailsCount = await details.count();
    for (let index = 0; index < detailsCount; index += 1) {
      await details.nth(index).locator('> summary').click();
    }

    const expandedOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(expandedOverflow.scrollWidth).toBeLessThanOrEqual(expandedOverflow.clientWidth);
  });

  test('setzt bei Kurzentscheidung-Sprung den aktiven Klassenfilter zurück und scrollt zum Gerät', async ({
    page,
  }) => {
    await page.goto('/camper-elektrik/ladebooster/');

    const filter60 = page.getByRole('button', { name: '60–70 A' });
    const filterAlle = page.getByRole('button', { name: 'Alle' });
    const votronicCard = page.locator('#p-votronic-90');

    await filter60.click();
    await expect(filter60).toHaveAttribute('aria-pressed', 'true');
    await expect(votronicCard).toBeHidden();

    const verdictLink = page.locator('#vergleich-kurz a[href="#p-votronic-90"]');
    await verdictLink.scrollIntoViewIfNeeded();
    await verdictLink.click();

    await expect(filterAlle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-lb-count]')).toHaveText('9 von 9 Geräten');
    await expect(votronicCard).toBeVisible();
    await expect(votronicCard).toBeInViewport();
  });

  test('übergibt geprüfte Gerätekarten in den Schaltplan und blendet die Übergabe bei import-120 aus', async ({
    page,
  }) => {
    await page.goto('/camper-elektrik/ladebooster/');

    // import-120 (stromA: null) bietet nur den Rechner-Sprung, keine Planer-Übergabe.
    const importCard = page.locator('#p-import-120');
    await expect(importCard.getByRole('link', { name: 'Im Rechner prüfen' })).toHaveAttribute(
      'href',
      '#vergleich-rechner'
    );
    await expect(importCard.getByRole('link', { name: 'Im Schaltplan nutzen' })).toHaveCount(0);

    // .lb-weiter unter #geraete-karten verlinkt auf Rechner und Schaltplan.
    const weiterNav = page.locator('nav.lb-weiter');
    await expect(weiterNav.getByRole('link', { name: 'Ladestrom-Rechner' })).toHaveAttribute(
      'href',
      '#vergleich-rechner'
    );
    await expect(weiterNav.getByRole('link', { name: 'Im Schaltplan planen' })).toHaveAttribute(
      'href',
      '/planer/'
    );

    // Direktübergabe einer geprüften Karte (Votronic VCC 1212-90) nach /planer/.
    await page.evaluate(() => {
      localStorage.setItem(
        'elektroplaner-preferences-v1',
        JSON.stringify({
          state: {
            hasOnboarded: true,
            calculatedSolarWatts: 0,
            sizingHandoff: {},
            pendingHandoffArrival: false,
          },
          version: 3,
        })
      );
    });

    const votronicCard = page.locator('#p-votronic-90');
    await votronicCard.getByRole('link', { name: 'Im Schaltplan nutzen' }).click();

    await expect(page).toHaveURL(/\/planer\/$/);
    await expect(async () => {
      const persisted = await page.evaluate(() => localStorage.getItem('elektroplaner-preferences-v1'));
      expect(persisted).toBeTruthy();
      const parsed = JSON.parse(persisted!) as {
        state?: {
          sizingHandoff?: {
            ladebooster?: { sizedCurrentA?: number; deviceClass?: string };
          };
        };
      };
      expect(parsed.state?.sizingHandoff?.ladebooster?.sizedCurrentA).toBe(90);
      expect(parsed.state?.sizingHandoff?.ladebooster?.deviceClass).toBe('90-A-Klasse');
    }).toPass();
    await expect(page.getByText(/90 A \(90-A-Klasse\)/)).toBeVisible();
  });
});
