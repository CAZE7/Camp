import { expect, test } from '@playwright/test';

/** Host-Vertrag im echten Browser; Live-HTML/Assets kommen ausschließlich aus out/. */
test('Vorschau zeigt keine funktionslosen Cookie-Einstellungen', async ({ page }) => {
  await page.goto('/impressum/');
  await expect(page.getByRole('heading', { level: 1, name: 'Impressum' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cookie-Einstellungen' })).toHaveCount(0);
  await expect(page.locator('#ga4-src')).toHaveCount(0);
});

test('Live-Host behält Zustimmung und erreichbaren Widerruf; kein Google-Netzzugriff im Test', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Static-Export-Testserver fehlt');
  await page.route('https://12v-planer.de/**', async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href });
    await route.fulfill({ response });
  });
  let googleLoads = 0;
  await page.route('https://www.googletagmanager.com/**', async (route) => {
    googleLoads += 1;
    await route.fulfill({ contentType: 'application/javascript', body: '' });
  });
  await page.route('https://**.google-analytics.com/**', (route) => route.abort());

  await page.goto('https://12v-planer.de/impressum/');
  const consent = page.getByRole('dialog', { name: 'Einwilligung in die Reichweitenmessung' });
  await expect(consent).toBeVisible();
  expect(googleLoads).toBe(0);
  await consent.getByRole('button', { name: 'Akzeptieren' }).click();
  await expect(consent).toHaveCount(0);
  await expect.poll(() => googleLoads).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('12v-consent'))).toBe('granted');

  const settings = page.getByRole('link', { name: 'Cookie-Einstellungen' });
  await expect(settings).toBeVisible();
  expect((await settings.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await Promise.all([page.waitForEvent('load'), settings.click()]);
  await expect(consent).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('12v-consent'))).toBeNull();
  await expect(page.locator('#ga4-src')).toHaveCount(0);
  expect(googleLoads).toBe(1);
});

test('Heizlast: kompakter Einstieg, bedienbare Eingaben und Einordnung erst nach dem Ergebnis', async ({
  page,
}) => {
  await page.goto('/tools/heizung/');
  await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner', exact: true })).toBeVisible();
  const temperature = page.locator('#temp-inside');
  await expect(temperature).toHaveValue('20');
  await temperature.fill('25');
  await expect(temperature).toHaveValue('25');
  const explanation = page.getByRole('heading', {
    level: 2,
    name: 'Heizlastrechner Camper: 2 kW oder 4 kW?',
  });
  await explanation.scrollIntoViewIfNeeded();
  await expect(explanation).toBeVisible();
  const results = await page.locator('#section-ergebnis').boundingBox();
  const advice = await explanation.boundingBox();
  expect(advice!.y).toBeGreaterThanOrEqual(results!.y + results!.height);
  await expect(page.getByText(/Bis etwa 2.200 W Heizlast/)).toBeVisible();
});
