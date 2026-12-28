import { expect, test, type Page } from '@playwright/test';

function overlapArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

/**
 * Wählt im statisch exportierten Batterierechner die Zielspannung und wartet
 * per `toPass()`, bis React hydratisiert ist und den Wert übernommen hat
 * (erkennbar an `systemVoltageV=<V>` in der synchronisierten URL).
 */
async function selectBatteryVoltage(page: Page, voltage: '12' | '24' | '48'): Promise<void> {
  const select = page.locator('#batterie-spannung');
  const expectedQuery = new RegExp(`[?&]systemVoltageV=${voltage}(?:&|$)`);
  await expect(async () => {
    await select.selectOption(voltage);
    await expect(page).toHaveURL(expectedQuery, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test.describe('Schaltplan-Übergabe: Onboarding-Bypass & angedockte Leiste', () => {
  test('Desktop 1280×800: 24-V-Batterierechner-Übergabe ohne Onboarding-Modal und 0 px Überlappung mit MiniMap & Hilfe', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Desktop-Geometrie wird im Desktop-Projekt geprüft');
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Mit leerem Speicher im Batterierechner 24 V wählen und in den Schaltplan übernehmen.
    await page.goto('/rechner/batteriekapazitaet/');
    await selectBatteryVoltage(page, '24');
    await page.getByRole('link', { name: /In den Schaltplan übernehmen/i }).click();

    await expect(page).toHaveURL(/\/planer\/?$/);
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    // 2. Kein Onboarding-Modal darf erscheinen.
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // 3. Angedockte Übergabe-Leiste ist sichtbar mit Spannungskonflikt 24 V vs. 12 V.
    const handoffBar = page.getByTestId('sizing-handoff-bar');
    await expect(handoffBar).toBeVisible();
    await expect(handoffBar).toHaveAttribute('data-variant', 'docked-desktop');
    await expect(page.getByTestId('sizing-handoff-voltage-conflict')).toContainText('24 V');

    // 4. 0 px Überlappung gegen MiniMap, Hilfe & Fachwissen sowie Statuszeile.
    const minimapToggle = page.getByTestId('minimap-toggle');
    if (await minimapToggle.isVisible()) {
      await minimapToggle.click();
    }
    const minimap = page.locator('.react-flow__minimap');
    const expertBtn = page.getByTestId('expert-panel');
    const statusbar = page.locator('.planner-statusbar');
    await expect(minimap).toBeVisible();
    await expect(statusbar).toBeVisible();

    const barBox = await handoffBar.boundingBox();
    const minimapBox = await minimap.boundingBox();
    const statusBox = await statusbar.boundingBox();
    const expertBox = (await expertBtn.isVisible()) ? await expertBtn.boundingBox() : null;

    expect(barBox).not.toBeNull();
    expect(minimapBox).not.toBeNull();
    expect(statusBox).not.toBeNull();

    expect(overlapArea(barBox!, minimapBox!)).toBe(0);
    expect(overlapArea(barBox!, statusBox!)).toBe(0);
    if (expertBox) {
      expect(overlapArea(barBox!, expertBox)).toBe(0);
    }
    // MiniMap liegt strikt oberhalb der angedockten Leiste; Statuszeile liegt darunter.
    expect(minimapBox!.y + minimapBox!.height).toBeLessThanOrEqual(barBox!.y + 1);
    expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(statusBox!.y + 1);

    // 5. Auf 24 V umstellen und übernehmen — danach verschwindet die Leiste und Onboarding bleibt aus.
    await page.getByTestId('voltage-policy-apply').click();
    await expect(page.getByTestId('voltage-policy-apply')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('sizing-handoff-apply').click();
    await expect(handoffBar).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');
  });

  test('Desktop 1280×800: Manuelles Öffnen des Assistenten bei 24-V-Übergabe wählt 24 V vor', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Desktop-Test');
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto('/rechner/batteriekapazitaet/');
    await selectBatteryVoltage(page, '24');
    await page.getByRole('link', { name: /In den Schaltplan übernehmen/i }).click();

    await expect(page.getByTestId('sizing-handoff-bar')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Assistent manuell über das Hilfe-Menü öffnen.
    await page.getByRole('menuitem', { name: 'Hilfe' }).click();
    await page.getByRole('menuitem', { name: /Einführung/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('voltage-card-24v')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('voltage-card-12v')).toHaveAttribute('aria-checked', 'false');
  });

  test('Direktbesuch auf /planer/ ohne Übergabe öffnet weiterhin den OnboardingWizard', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Desktop-Test');
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('voltage-card-12v')).toHaveAttribute('aria-checked', 'true');
  });

  test('Mobile 390×844: /tools/heizung/-Übergabe ohne Modal, direkt über Bottom-Nav auf Bauteile-Tab bedienbar', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-375', 'Mobile-Test');
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/tools/heizung/');
    await page.getByRole('link', { name: /In den Schaltplan übernehmen/i }).click();

    await expect(page).toHaveURL(/\/planer\/?$/);
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    // Kein blockierendes Onboarding-Modal.
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Startansicht ist Bauteile, Übergabe-Leiste liegt sichtbar über Bottom-Nav und außerhalb von inert.
    await expect(page.getByTestId('nav-tab-bauteile')).toHaveAttribute('aria-current', 'page');
    const handoffBar = page.getByTestId('sizing-handoff-bar');
    await expect(handoffBar).toBeVisible();
    await expect(handoffBar).toHaveAttribute('data-variant', 'docked-mobile');

    const insideInert = await handoffBar.evaluate((el) => el.closest('[inert]') !== null);
    expect(insideInert).toBe(false);

    const barBox = await handoffBar.boundingBox();
    const navBox = await page.getByTestId('planner-bottom-nav').boundingBox();
    expect(barBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(navBox!.y + 1);

    // Minimieren -> Badge auf Schaltplan-Tab -> Tippen auf Schaltplan öffnet Leiste wieder.
    await page.getByTestId('sizing-handoff-minimize').click();
    await expect(handoffBar).toHaveCount(0);
    await expect(page.getByTestId('nav-tab-schaltplan-handoff-badge')).toHaveText('1');

    await page.getByTestId('nav-tab-schaltplan').click();
    await expect(handoffBar).toBeVisible();
    await expect(page.getByTestId('nav-tab-schaltplan-handoff-badge')).toHaveCount(0);

    // Zurück zu Bauteile und direkt übernehmen.
    await page.getByTestId('nav-tab-bauteile').click();
    await expect(handoffBar).toBeVisible();
    await page.getByTestId('sizing-handoff-apply').click();
    await expect(handoffBar).toHaveCount(0);
    await expect(page.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');
  });
});
