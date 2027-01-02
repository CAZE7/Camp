import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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
    await dialog.getByTestId('vehicle-brand-tab-mercedes-benz').click();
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

  test('zeigt Schritt 1 bei 1280×800 ohne Scrollen und spiegelt Fahrzeugprofil sowie 24-V-Legende im Inspector', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/planer/');
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload();

    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    // Spannungswähler und aktive Fahrzeugkarten passen bei 1280×800 ohne Scrollen in den Dialog
    const scrollBody = dialog.getByTestId('onboarding-scroll-body');
    const metrics = await scrollBody.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight);

    const voltageBox = await dialog.getByTestId('voltage-card-24v').boundingBox();
    const vehicleBox = await dialog.getByTestId('vehicle-card-ducato-l4h2').boundingBox();
    const scrollerBox = await scrollBody.boundingBox();
    expect(voltageBox).not.toBeNull();
    expect(vehicleBox).not.toBeNull();
    expect(scrollerBox).not.toBeNull();
    expect(voltageBox!.y).toBeGreaterThanOrEqual(scrollerBox!.y);
    expect(vehicleBox!.y + vehicleBox!.height).toBeLessThanOrEqual(scrollerBox!.y + scrollerBox!.height + 2);

    // 24 V + Sprinter L3 wählen und Plan über Schritt 2 & 3 erstellen
    await dialog.getByTestId('voltage-card-24v').click();
    await dialog.getByTestId('vehicle-brand-tab-mercedes-benz').click();
    await dialog.getByTestId('vehicle-card-sprinter-l3').click();
    await dialog.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }).click();
    await dialog.getByLabel('Solar').check();
    await dialog.getByLabel('Kompressorkühlschrank').check();
    await dialog.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }).click();
    await dialog.getByRole('button', { name: 'Schaltplan erstellen' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // Inspector öffnen (falls auf 1280 px eingeklappt) und Fahrzeugprofil sowie 24-V-Legende prüfen
    const expandInspectorBtn = page.getByRole('button', { name: 'Rechte Sidebar ausklappen' });
    if (await expandInspectorBtn.isVisible()) {
      await expandInspectorBtn.click();
    }
    const inspector = page.locator('#inspector-panel');
    await expect(inspector.getByTestId('inspector-vehicle-summary')).toBeVisible();
    await expect(inspector.getByTestId('inspector-vehicle-summary')).toContainText('Sprinter');
    await expect(inspector).toContainText('24 V DC · Plus');
    await expect(inspector).toContainText('24 V DC · Minus');

    // Fahrzeugprofil im Inspector wechseln, ohne den Plan zu leeren
    const nodeCountBefore = await page.locator('.react-flow__node').count();
    await inspector.getByTestId('inspector-vehicle-select').selectOption('ducato-l2h2');
    await expect(inspector.getByTestId('inspector-vehicle-summary')).toContainText('Ducato');
    expect(await page.locator('.react-flow__node').count()).toBe(nodeCountBefore);
  });

  test('erfüllt WCAG-2.2-Barrierefreiheit für Radiogroup, Stepper, Live-Region, Tastatur-Scroll und Vorlagen', async ({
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

    // 1. Systemspannungs-Radiogroup: Roving tabIndex + Pfeiltasten + Home/End
    const card12v = dialog.getByTestId('voltage-card-12v');
    const card24v = dialog.getByTestId('voltage-card-24v');
    const card48v = dialog.getByTestId('voltage-card-48v');
    await expect(card12v).toHaveAttribute('tabindex', '0');
    await expect(card24v).toHaveAttribute('tabindex', '-1');
    await expect(card48v).toHaveAttribute('tabindex', '-1');

    await card12v.focus();
    await page.keyboard.press('ArrowRight');
    await expect(card24v).toHaveAttribute('aria-checked', 'true');
    await expect(card24v).toBeFocused();

    await page.keyboard.press('End');
    await expect(card48v).toHaveAttribute('aria-checked', 'true');
    await expect(card48v).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(card12v).toHaveAttribute('aria-checked', 'true');
    await expect(card12v).toBeFocused();

    await page.keyboard.press('ArrowLeft');
    await expect(card48v).toHaveAttribute('aria-checked', 'true');
    await expect(card48v).toBeFocused();

    // 2. Schritt 2: Stepper ohne doppelte Nummern + persistente Live-Region für 230-V-Hinweis
    await dialog.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }).click();
    await expect(dialog.getByTestId('onboarding-step-2')).toBeVisible();

    const stepper = dialog.getByTestId('onboarding-stepper');
    const width = page.viewportSize()?.width ?? 0;
    const expectedStep1Name =
      width >= 640 ? '1. Fahrzeug & Spannung (abgeschlossen)' : '1. Fahrzeug (abgeschlossen)';
    await expect(stepper.getByRole('button', { name: expectedStep1Name })).toBeVisible();

    const liveRegion = dialog.getByRole('status');
    await expect(liveRegion).toHaveAttribute('aria-live', 'polite');
    await expect(liveRegion).toHaveAttribute('aria-atomic', 'true');
    await expect(dialog.getByTestId('onboarding-ac-scope-note')).toHaveCount(0);

    await dialog.getByLabel('Landstrom vom Campingplatz').check();
    await expect(liveRegion.getByTestId('onboarding-ac-scope-note')).toBeVisible();

    // 3. Schritt 3: Scrollbarer Dialogkörper fokussierbar und per Tastatur scrollbar
    await dialog.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }).click();
    await expect(dialog.getByTestId('onboarding-summary')).toBeVisible();

    const bodyRegion = dialog.getByRole('region', { name: 'Inhalt des Einrichtungsassistenten' });
    await expect(bodyRegion).toHaveAttribute('tabindex', '0');
    await bodyRegion.focus();
    await expect(bodyRegion).toBeFocused();

    const overflows = await bodyRegion.evaluate((el) => el.scrollHeight > el.clientHeight);
    if (overflows) {
      await page.keyboard.press('PageDown');
      await expect.poll(() => bodyRegion.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    }

    // 4. Feste Vorlagen: Kein aria-label-Mismatch und 0 kritische/schwere axe-Verstöße
    await dialog.getByRole('button', { name: 'Feste Vorlagen ansehen' }).click();
    const templatesRegion = dialog.getByRole('region', { name: 'Feste Vorlagen' });
    await expect(templatesRegion).toBeVisible();

    const templateButtons = templatesRegion.getByRole('button');
    const count = await templateButtons.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i += 1) {
      await expect(templateButtons.nth(i)).not.toHaveAttribute('aria-label', /.+/);
    }

    const axeResults = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const blocking = axeResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(blocking, blocking.map((v) => `${v.id} (${v.impact}): ${v.help}`).join('\n')).toEqual([]);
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
    await expect(cableRuns).toContainText('Batterie → Sammelschiene (Hauptstrang)');
    await expect(cableRuns).toContainText('0,5 m');
    await expect(cableRuns).not.toContainText('Ladebooster');
    await expect(cableRuns).not.toContainText('MPPT-Regler');
    await expect(cableRuns).not.toContainText('Verbraucher-Abzweige');
    await expect(cableRuns).not.toContainText('Wechselrichter → Sammelschiene');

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
