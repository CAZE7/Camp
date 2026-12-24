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
});
