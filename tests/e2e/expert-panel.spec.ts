import { expect, test, type Locator } from '@playwright/test';
import { addComponent, openMenubar, openPlanner, showCanvas } from './helpers';

function overlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  const pad = 1;
  return (
    a.x + pad < b.x + b.width &&
    a.x + a.width - pad > b.x &&
    a.y + pad < b.y + b.height &&
    a.y + a.height - pad > b.y
  );
}

async function boxOf(locator: Locator) {
  if ((await locator.count()) === 0) return null;
  if (!(await locator.first().isVisible())) return null;
  return locator.first().boundingBox();
}

test.describe('M8-2 Fachwissen-Panel', () => {
  test('X ist sichtbar/klickbar und überlappt MiniMap/Status/Übersicht nicht', async ({ page }) => {
    await openPlanner(page);
    await showCanvas(page);
    await addComponent(page, 'battery');

    // Handy (Spec §6.4): „Hilfe & Fachwissen“ ist eine Zeile in „Mehr“.
    // Am Desktop öffnet das FAB, sonst der Menüeintrag.
    const moreTab = page.getByTestId('nav-tab-mehr');
    const openFab = page.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    if (await moreTab.isVisible().catch(() => false)) {
      await moreTab.click();
      await page.getByTestId('action-help').click();
    } else if ((await openFab.count()) > 0 && (await openFab.isVisible())) {
      await openFab.click();
    } else {
      await openMenubar(page, 'hilfe');
      await page.getByRole('menuitem', { name: /Hilfe & Fachwissen/ }).click();
    }

    const close = page.getByTestId('expert-panel-close');
    await expect(close).toBeVisible();
    await expect(close).toBeEnabled();
    const closeBox = await close.boundingBox();
    expect(closeBox, 'Schließen-Button ohne Box').not.toBeNull();
    // Sub-Pixel-Toleranz (Beleg CI 2026-09-08, Run 34285434939): Ubuntu/Playwright
    // rechnet h-11 (44 px) gelegentlich als 43.99998 px zurück — Flake, kein
    // Touch-Target-Defizit. Der eigentliche Schutz (Button nicht real zu klein,
    // also ≫ 10 px Abweichung) bleibt voll wirksam.
    const SUBPX_EPS = 0.05;
    expect(closeBox!.width).toBeGreaterThanOrEqual(44 - SUBPX_EPS);
    expect(closeBox!.height).toBeGreaterThanOrEqual(44 - SUBPX_EPS);

    const panel = await boxOf(page.getByTestId('expert-panel-open'));
    expect(panel).not.toBeNull();

    const neighbors = [
      { name: 'minimap', box: await boxOf(page.locator('.react-flow__minimap')) },
      { name: 'statusbar', box: await boxOf(page.locator('.planner-statusbar')) },
      // Handy: Die Übersicht liegt in der Werkzeugzone des Schaltplans.
      { name: 'mobile-overview', box: await boxOf(page.getByTestId('mobile-overview')) },
    ];
    for (const neighbor of neighbors) {
      if (!neighbor.box) continue;
      expect(overlap(panel!, neighbor.box), `Fachwissen-Panel überlappt ${neighbor.name}`).toBe(false);
    }

    await close.click();
    await expect(page.getByTestId('expert-panel-open')).toHaveCount(0);
  });

  for (const vp of [
    { name: '390x844', width: 390, height: 844 },
    { name: '360x640', width: 360, height: 640 },
  ]) {
    test(`Mobiles Fachwissen-Blatt (${vp.name}) blockiert Fußnavigation nicht und wechselt Tabs in einem Tippen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openPlanner(page);

      const header = page.getByTestId('planner-phone-header');
      const bottomNav = page.getByTestId('planner-bottom-nav');
      const canvasSurface = page.getByTestId('planner-canvas-surface');

      for (const target of [
        { tab: 'nav-tab-bauteile', expectedView: 'bauteile' },
        { tab: 'nav-tab-schaltplan', expectedView: null },
        { tab: 'nav-tab-pruefung', expectedView: 'pruefung' },
        { tab: 'nav-tab-mehr', expectedView: 'mehr' },
      ]) {
        await page.getByTestId('nav-tab-mehr').click();
        await page.getByTestId('action-help').click();

        const sheet = page.getByTestId('expert-panel-open');
        await expect(sheet).toBeVisible();
        await expect(sheet).toHaveAttribute('role', 'region');
        await expect(bottomNav).not.toHaveAttribute('inert');
        await expect(header).not.toHaveAttribute('inert');
        await expect(canvasSurface).toHaveAttribute('inert');
        await expect(canvasSurface).toHaveAttribute('aria-hidden', 'true');
        await expect(page.locator('.planner-sheet-backdrop')).toHaveCount(0);

        // Full-bleed flush width and height inside workspace (no outer card gap or peeking canvas).
        const sheetBox = await boxOf(sheet);
        const headerBox = await boxOf(header);
        const navBox = await boxOf(bottomNav);
        const workspaceBox = await boxOf(page.getByTestId('planner-workspace'));
        expect(sheetBox).not.toBeNull();
        expect(headerBox).not.toBeNull();
        expect(navBox).not.toBeNull();
        expect(workspaceBox).not.toBeNull();
        expect(sheetBox!.x).toBeLessThanOrEqual(1);
        expect(sheetBox!.x + sheetBox!.width).toBeGreaterThanOrEqual(vp.width - 1);
        expect(sheetBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
        expect(sheetBox!.y).toBeLessThanOrEqual(workspaceBox!.y + 1);
        expect(sheetBox!.y + sheetBox!.height).toBeGreaterThanOrEqual(
          workspaceBox!.y + workspaceBox!.height - 1
        );
        expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(navBox!.y + 1);

        // One tap on bottom nav closes help sheet and switches directly to the tapped tab.
        await page.getByTestId(target.tab).click();
        await expect(sheet).toHaveCount(0);
        await expect(page.getByTestId(target.tab)).toHaveAttribute('aria-current', 'page');
        if (target.expectedView) {
          await expect(page.getByTestId('planner-phone-view')).toHaveAttribute(
            'data-phone-view',
            target.expectedView
          );
        }
      }

      // Close button returns to Mehr and restores focus to action-help.
      await page.getByTestId('nav-tab-mehr').click();
      await page.getByTestId('action-help').click();
      await expect(page.getByTestId('expert-panel-open')).toBeVisible();
      await page.getByTestId('expert-panel-close').click();
      await expect(page.getByTestId('expert-panel-open')).toHaveCount(0);
      await expect(page.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'mehr');
      await expect(page.getByTestId('action-help')).toBeFocused();

      // Escape key also closes and returns focus to action-help.
      await page.getByTestId('action-help').click();
      await expect(page.getByTestId('expert-panel-open')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('expert-panel-open')).toHaveCount(0);
      await expect(page.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'mehr');
      await expect(page.getByTestId('action-help')).toBeFocused();
    });
  }

  test('Desktop (1280x800) behält modales AccessibleDialog-Verhalten mit Backdrop, Fokusfalle und Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openPlanner(page);

    const openFab = page.getByRole('button', { name: /^Hilfe & Fachwissen.*öffnen$/ });
    await expect(openFab).toBeVisible();
    await openFab.click();

    const dialog = page.getByTestId('expert-panel-open');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('.planner-sheet-backdrop')).toHaveCount(1);

    // Focus trap inside modal dialog.
    await dialog.focus();
    await page.keyboard.press('Shift+Tab');
    const trapped = await dialog.evaluate(
      (el) => el.contains(document.activeElement) && document.activeElement !== el
    );
    expect(trapped).toBe(true);

    // Escape closes and restores focus to FAB.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(openFab).toBeFocused();

    // Backdrop click also dismisses on desktop.
    await openFab.click();
    await expect(dialog).toBeVisible();
    await page.locator('.planner-sheet-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(dialog).toHaveCount(0);
  });

  test('Desktop (1280x800) öffnet Fachwissen per Enter und gibt Fokus bei Escape an den Auslöser zurück', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openPlanner(page);

    const openFab = page.locator('button[aria-label*="Hilfe & Fachwissen"]');
    await expect(openFab).toBeVisible();
    await openFab.focus();
    await expect(openFab).toBeFocused();
    await page.keyboard.press('Enter');

    const dialog = page.getByTestId('expert-panel-open');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(openFab).toBeVisible();
    await expect(openFab).toBeFocused();

    const activeElementInfo = await page.evaluate(() => ({
      tag: document.activeElement?.tagName ?? '',
      id: document.activeElement?.id ?? '',
      ariaLabel: document.activeElement?.getAttribute('aria-label') ?? '',
    }));
    expect(activeElementInfo.tag).toBe('BUTTON');
    expect(activeElementInfo.id).not.toBe('main');
    expect(activeElementInfo.ariaLabel).toContain('Hilfe & Fachwissen');
  });
});
