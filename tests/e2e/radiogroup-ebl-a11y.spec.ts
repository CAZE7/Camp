import { expect, test, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function assertRovingTabStop(group: Locator): Promise<void> {
  const radios = group.locator('[role="radio"]');
  const count = await radios.count();
  expect(count).toBeGreaterThanOrEqual(2);

  const tabStops = await radios.evaluateAll((elements) =>
    elements.map((el) => ({
      tabIndex: el.getAttribute('tabindex'),
      checked: el.getAttribute('aria-checked'),
    }))
  );
  expect(tabStops.filter((item) => item.tabIndex === '0')).toHaveLength(1);
  expect(tabStops.filter((item) => item.tabIndex === '-1')).toHaveLength(count - 1);
  expect(tabStops.find((item) => item.checked === 'true')?.tabIndex).toBe('0');
}

test.describe('Roving-Radiogroups, EBL-Live-Alerts und Mobile-Stepper', () => {
  test('alle Radiogroups in OnboardingWizard, EblRetrofitWizard, SharePlanModal und EdgeInspector nutzen Roving-Fokus und Live-Regions', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Tastatur- und Live-Region-Vertrag wird im Desktop-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    // 1. OnboardingWizard: Systemspannung radiogroup
    const onboardingDialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(onboardingDialog).toBeVisible();
    const voltageGroup = onboardingDialog.getByRole('radiogroup', { name: 'Systemspannung wählen' });
    await assertRovingTabStop(voltageGroup);

    const card12v = onboardingDialog.getByTestId('voltage-card-12v');
    const card24v = onboardingDialog.getByTestId('voltage-card-24v');
    await card12v.focus();
    await page.keyboard.press('ArrowRight');
    await expect(card24v).toBeFocused();
    await expect(card24v).toHaveAttribute('aria-checked', 'true');

    // 2. EblRetrofitWizard über Onboarding öffnen
    await onboardingDialog.getByTestId('onboarding-open-ebl-wizard').click();
    const eblDialog = page.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
    await expect(eblDialog).toBeVisible();

    // Schritt 1: EBL-Modell
    const modelGroup = eblDialog.getByRole('radiogroup', { name: 'EBL-Modell' });
    await assertRovingTabStop(modelGroup);
    const firstModel = modelGroup.locator('[role="radio"]').first();
    const secondModel = modelGroup.locator('[role="radio"]').nth(1);
    await firstModel.focus();
    await page.keyboard.press('ArrowRight');
    await expect(secondModel).toBeFocused();
    await expect(secondModel).toHaveAttribute('aria-checked', 'true');

    // Schritt 2: Kapazität & Ladebooster
    await eblDialog.getByTestId('ebl-wizard-next').click();
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'LiFePO4 Kapazität' }));
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'Ladebooster' }));

    // Schritt 3: Trennrelais & Shunt + Live-Regions
    await eblDialog.getByTestId('ebl-wizard-next').click();
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'Trennrelais-Modus' }));
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'Shunt-Führung' }));

    const alertRegion = eblDialog.getByTestId('ebl-blocking-alert');
    const statusRegion = eblDialog.getByTestId('ebl-checklist-status');
    await expect(alertRegion).toHaveAttribute('role', 'alert');
    await expect(alertRegion).toHaveAttribute('aria-live', 'assertive');
    await expect(alertRegion).toHaveText('');
    await expect(statusRegion).toHaveAttribute('role', 'status');
    await expect(statusRegion).toHaveAttribute('aria-live', 'polite');

    const trennDisabled = eblDialog.getByTestId('ebl-trennrelais-disabled');
    const trennActive = eblDialog.getByTestId('ebl-trennrelais-active');
    await trennDisabled.focus();
    await page.keyboard.press('End');
    await expect(trennActive).toBeFocused();
    await expect(trennActive).toHaveAttribute('aria-checked', 'true');
    await expect(alertRegion).toContainText('Trennrelais-Schleife');

    const shuntExternal = eblDialog.getByTestId('ebl-shunt-external');
    const shuntInternal = eblDialog.getByTestId('ebl-shunt-internal');
    await shuntExternal.focus();
    await page.keyboard.press('ArrowRight');
    await expect(shuntInternal).toBeFocused();
    await expect(shuntInternal).toHaveAttribute('aria-checked', 'true');
    await expect(statusRegion).toContainText('Interner EBL-Shunt');

    // Schritt 4: Solar & Wechselrichter
    await eblDialog.getByTestId('ebl-wizard-next').click();
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'Solarleistung' }));
    await assertRovingTabStop(eblDialog.getByRole('radiogroup', { name: 'Wechselrichter' }));

    // EBL-Dialog schließen
    await page.keyboard.press('Escape');
    await expect(eblDialog).toBeHidden();

    // 3. SharePlanModal: Freigabe-Modus radiogroup
    await page.getByRole('button', { name: /^Teilen:/ }).click();
    const shareDialog = page.getByRole('dialog', { name: 'Teilen & Forum-Export' });
    await expect(shareDialog).toBeVisible();
    const shareGroup = shareDialog.getByRole('radiogroup', { name: 'Freigabe-Modus' });
    await assertRovingTabStop(shareGroup);

    const shareRo = shareDialog.getByTestId('share-mode-ro');
    const shareEdit = shareDialog.getByTestId('share-mode-edit');
    await shareRo.focus();
    await page.keyboard.press('ArrowRight');
    await expect(shareEdit).toBeFocused();
    await expect(shareEdit).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Home');
    await expect(shareRo).toBeFocused();
    await expect(shareRo).toHaveAttribute('aria-checked', 'true');

    await page.keyboard.press('Escape');
    await expect(shareDialog).toBeHidden();

    // 4. EdgeInspector: Verbindlichkeit radiogroup
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });
    const firstEdge = page.locator('.react-flow__edge-interaction').first();
    await expect(firstEdge).toBeAttached();
    await firstEdge.dispatchEvent('click');

    const routingSectionBtn = page.getByRole('button', { name: /Automatik & Routing/i });
    await expect(routingSectionBtn).toBeVisible();
    if ((await routingSectionBtn.getAttribute('aria-expanded')) !== 'true') {
      await routingSectionBtn.click();
    }

    const intentGroup = page.getByRole('radiogroup', { name: 'Verbindlichkeit' });
    await expect(intentGroup).toBeVisible();
    await assertRovingTabStop(intentGroup);

    const activeIntent = intentGroup.locator('[role="radio"][tabindex="0"]');
    await activeIntent.focus();
    await page.keyboard.press('End');
    const lockedIntent = page.getByTestId('edge-intent-locked');
    await expect(lockedIntent).toBeFocused();
    await expect(lockedIntent).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Home');
    const autoIntent = page.getByTestId('edge-intent-auto');
    await expect(autoIntent).toBeFocused();
    await expect(autoIntent).toHaveAttribute('aria-checked', 'true');
  });

  test('EBL-Mobile-Stepper bei 375x667 hält >= 44x44px Hitboxes ohne horizontale Überlappung', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile-375',
      'Mobile-Stepper-Geometrie wird im 375-px-Projekt geprüft.'
    );

    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    const onboardingDialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(onboardingDialog).toBeVisible();
    await onboardingDialog.getByTestId('onboarding-open-ebl-wizard').click();

    const eblDialog = page.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
    await expect(eblDialog).toBeVisible();

    const boxes: Array<{ step: number; x: number; y: number; width: number; height: number }> = [];
    for (const step of [1, 2, 3, 4] as const) {
      const btn = eblDialog.getByTestId(`ebl-mobile-step-btn-${step}`);
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box, `Schritt-Button ${step} ohne Bounding-Box`).not.toBeNull();
      expect(box!.width, `Schritt-Button ${step} schmaler als 44px`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `Schritt-Button ${step} flacher als 44px`).toBeGreaterThanOrEqual(44);
      expect(box!.x, `Schritt-Button ${step} links außerhalb`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `Schritt-Button ${step} rechts außerhalb`).toBeLessThanOrEqual(375);
      boxes.push({ step, ...box! });
    }

    for (let i = 0; i < boxes.length - 1; i += 1) {
      const current = boxes[i]!;
      const next = boxes[i + 1]!;
      const horizontalGap = next.x - (current.x + current.width);
      expect(
        horizontalGap,
        `Überlappung zwischen Schritt ${current.step} und ${next.step} (Gap ${horizontalGap}px)`
      ).toBeGreaterThanOrEqual(0);
    }
  });

  test('EBL-Schritt 2 (Kapazität & Ladebooster) im Light-Mode ohne kritische/schwere color-contrast-Verstöße', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    const onboardingDialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(onboardingDialog).toBeVisible();
    await onboardingDialog.getByTestId('onboarding-open-ebl-wizard').click();

    const eblDialog = page.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
    await expect(eblDialog).toBeVisible();

    await eblDialog.getByTestId('ebl-wizard-next').click();
    await expect(eblDialog.getByRole('radiogroup', { name: 'LiFePO4 Kapazität' })).toBeVisible();
    await expect(eblDialog.getByRole('radiogroup', { name: 'Ladebooster' })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();

    const contrastViolations = results.violations.filter(
      (v) => v.id === 'color-contrast' && (v.impact === 'critical' || v.impact === 'serious')
    );

    expect(
      contrastViolations,
      contrastViolations
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes.map((n) => String(n.target).slice(0, 120)).join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);
  });
});
