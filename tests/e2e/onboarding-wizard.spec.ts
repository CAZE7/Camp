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

test.describe('Mobiles Onboarding-Chrome & gefilterte Schritt-3-Vorschau', () => {
  test('hält die klebrige Fußleiste im Hochformat (390×844) einzeilig unter 80 px und filtert Leitungen bei Null-Auswahl', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/planer/');
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();

    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    const actions = dialog.getByTestId('onboarding-actions');

    // Schritt 1: Fußleiste < 80 px
    const step1Footer = await actions.boundingBox();
    expect(step1Footer).not.toBeNull();
    expect(step1Footer!.height).toBeLessThan(80);
    await actions.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }).click();

    // Schritt 2: Fußleiste einzeilig < 80 px
    await expect(dialog.getByTestId('onboarding-step-2')).toBeVisible();
    const step2Footer = await actions.boundingBox();
    expect(step2Footer).not.toBeNull();
    expect(step2Footer!.height).toBeLessThan(80);
    const step2BackBox = await actions.getByRole('button', { name: 'Zurück' }).boundingBox();
    const step2NextBox = await actions
      .getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' })
      .boundingBox();
    expect(step2BackBox).not.toBeNull();
    expect(step2NextBox).not.toBeNull();
    expect(
      Math.abs(step2BackBox!.y + step2BackBox!.height / 2 - (step2NextBox!.y + step2NextBox!.height / 2))
    ).toBeLessThan(4);
    await actions.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }).click();

    // Schritt 3: Fußleiste einzeilig < 80 px, nur Hauptstrang-Leitung sichtbar
    await expect(dialog.getByTestId('onboarding-summary')).toBeVisible();
    const step3Footer = await actions.boundingBox();
    expect(step3Footer).not.toBeNull();
    expect(step3Footer!.height).toBeLessThan(80);

    const cableRuns = dialog.getByTestId('onboarding-cable-runs');
    await expect(cableRuns).toContainText('Batterie → Busbar (Hauptstrang)');
    await expect(cableRuns).toContainText('0,5 m');
    await expect(cableRuns).not.toContainText('Ladebooster');
    await expect(cableRuns).not.toContainText('MPPT-Regler');
    await expect(cableRuns).not.toContainText('Verbraucher-Abzweige');
    await expect(cableRuns).not.toContainText('Wechselrichter → Busbar');

    const createBtn = actions.getByRole('button', { name: 'Schaltplan erstellen' });
    await expect(createBtn).toBeVisible();
    await createBtn.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await expect
      .poll(async () =>
        page.evaluate(() => {
          const raw = localStorage.getItem('elektroplaner-planner-v1');
          if (!raw) return [];
          const parsed = JSON.parse(raw) as { state?: { nodes?: Array<{ id: string }> } };
          return (parsed.state?.nodes ?? []).map((n) => n.id).sort();
        })
      )
      .toEqual([
        'auto-node:mainSwitch:Batterie-Hauptschalter',
        'battery-1',
        'busbar-minus',
        'busbar-plus',
        'fusebox-1',
        'shunt-1',
      ]);
  });

  test('gibt dem scrollbaren Inhalt im Querformat (844×390) deutlich mehr Höhe bei kompakter Fußleiste', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/planer/');
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();

    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    const scrollBody = dialog.getByTestId('onboarding-scroll-body');
    const actions = dialog.getByTestId('onboarding-actions');

    await actions.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }).click();
    await expect(dialog.getByTestId('onboarding-step-2')).toBeVisible();

    const step2BodyBox = await scrollBody.boundingBox();
    const step2FooterBox = await actions.boundingBox();
    expect(step2BodyBox).not.toBeNull();
    expect(step2FooterBox).not.toBeNull();
    expect(step2BodyBox!.height).toBeGreaterThanOrEqual(180);
    expect(step2FooterBox!.height).toBeLessThan(80);

    await actions.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }).click();
    await expect(dialog.getByTestId('onboarding-summary')).toBeVisible();

    const step3BodyBox = await scrollBody.boundingBox();
    const step3FooterBox = await actions.boundingBox();
    expect(step3BodyBox).not.toBeNull();
    expect(step3FooterBox).not.toBeNull();
    expect(step3BodyBox!.height).toBeGreaterThanOrEqual(180);
    expect(step3FooterBox!.height).toBeLessThan(80);
  });
});
