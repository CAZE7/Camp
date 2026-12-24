import { expect, test } from '@playwright/test';

test.describe('Fahrzeug-Onboarding-Assistent (3 Schritte & Persistenz)', () => {
  test('durchläuft alle 3 Schritte, zeigt Leitungslängen und behält vehicleTemplateId über Reload', async ({
    page,
  }) => {
    await page.goto('/planer/');
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();

    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    // Schritt 1: Fahrzeug & Spannung
    await expect(dialog.getByTestId('onboarding-step-1')).toBeVisible();
    await dialog.getByTestId('vehicle-card-sprinter-l3').click();
    await dialog.getByTestId('voltage-card-24v').click();
    await dialog.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }).click();

    // Schritt 2: Quellen, Wechselrichter & Geräte
    await expect(dialog.getByTestId('onboarding-step-2')).toBeVisible();
    await dialog.getByLabel('Solar').check();
    await dialog.getByLabel('Lichtmaschine mit Ladebooster').check();
    await dialog.getByRole('checkbox', { name: /230-V-Wechselrichter/ }).check();
    await dialog.getByLabel('Kompressorkühlschrank').check();
    await dialog.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }).click();

    // Schritt 3: Vorschau & Leitungen
    await expect(dialog.getByTestId('onboarding-summary')).toBeVisible();
    await expect(dialog.getByTestId('preview-voltage')).toHaveText('24 V');
    await expect(dialog.getByTestId('preview-battery')).toHaveText('100 Ah');
    await expect(dialog.getByTestId('preview-inverter')).toHaveText('1200 W');
    await expect(dialog.getByTestId('onboarding-cable-runs')).toContainText('5,5 m');

    await dialog.getByRole('button', { name: 'Schaltplan erstellen' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // Warte deterministisch auf den Debounce-Flush des Persist-Stores und prüfe localStorage über Reload.
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const raw = localStorage.getItem('elektroplaner-planner-v1');
          if (!raw) return null;
          const parsed = JSON.parse(raw) as { state?: { vehicleTemplateId?: string | null } };
          return parsed.state?.vehicleTemplateId ?? null;
        })
      )
      .toBe('sprinter-l3');

    await page.reload();

    const persistedVehicleId = await page.evaluate(() => {
      const raw = localStorage.getItem('elektroplaner-planner-v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { state?: { vehicleTemplateId?: string | null }; version?: number };
      return parsed.state?.vehicleTemplateId ?? null;
    });
    expect(persistedVehicleId).toBe('sprinter-l3');
  });
});
