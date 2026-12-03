import { expect, test, type Page } from '@playwright/test';
import simplePlan from '../../knownPlans/simple.json';
import { isPhoneShell, openCheckEntry, openMoreMenuItem, openPlanner, showCanvas } from './helpers';

/**
 * Seit 2026-10-26 steht „Kabel optimieren“ NICHT mehr als eigener Chip in der
 * Werkzeugleiste (Nutzer-Rückmeldung: dort lagen zwei widersprüchliche
 * Automatikknöpfe nebeneinander). Der einzige Weg ist der Eintrag
 * `action-optimize-routing` in der Menügruppe „Automatik“ — in Menüleiste →
 * Werkzeuge, im `⋯`-Überlauf und auf dem Handy in der Ansicht „Mehr“ (§6.4)
 * derselbe Datensatz. Der Helfer toleriert weiterhin einen sichtbaren Knopf,
 * damit ein künftiger zweiter Zugang die Suite nicht bricht; die Zusicherung
 * selbst — Geräte bleiben stehen, ein zweiter Lauf bleibt gesperrt — gilt
 * unabhängig vom Weg.
 */
async function runOptimize(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Kabel optimieren', exact: true });
  if (await button.isVisible()) {
    await expect(button).toBeEnabled();
    await button.click();
    await expect(button).toBeDisabled();
    return;
  }
  await openMoreMenuItem(page, 'action-optimize-routing');
}

test('explicit optimization leaves device positions unchanged', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((plan) => {
    localStorage.setItem(
      'elektroplaner-planner-v1',
      JSON.stringify({ state: { nodes: plan.nodes, edges: plan.edges, viewMode: 'electric' }, version: 1 })
    );
    localStorage.setItem(
      'elektroplaner-preferences-v1',
      JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
    );
  }, simplePlan.autoWire);
  await openPlanner(page);
  await showCanvas(page);
  const positions = () =>
    page
      .locator('.react-flow__node')
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.getAttribute('data-id'), (node as HTMLElement).style.transform])
      );
  const before = await positions();
  await runOptimize(page);
  // Der Routing-Zustand steht seit 2026-10-26 im gemeinsamen Prüf-Einstieg
  // (eine Zahl für Planungs- UND Trassenbefunde). Er ist dort zu sehen,
  // sobald der Bericht offen ist — auf jeder Breite derselbe Weg.
  if (await openCheckEntry(page)) {
    await expect(
      page.locator(
        '[data-testid="routing-status-partial"], [data-testid="routing-status-optimized"], [data-testid="routing-status-retained"], [data-testid="routing-status-stale"], [data-testid="routing-status-invalid"]'
      )
    ).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await showCanvas(page);
  expect(await positions()).toEqual(before);
  // Der Live-Pfad rechnet in `cableRouteStore` auf dem Hauptthread.
  // Ein Turbopack-Modul-Worker lässt die Bootstrap-Datei offen und
  // blockiert `networkidle` (axe auf `/planer/`). Der Client
  // `routingWorkerClient` bleibt unit-getestet, hängt aber nicht im Lauf.
  expect(errors).toEqual([]);
  // Ein zweiter Lauf auf derselben Eingabe bleibt gesperrt — in der Leiste,
  // im Überlaufmenü oder auf dem Handy in „Mehr“.
  const button = page.getByRole('button', { name: 'Kabel optimieren', exact: true });
  if (await button.isVisible()) {
    await expect(button).toBeDisabled();
  } else if (await isPhoneShell(page)) {
    await page.getByTestId('nav-tab-mehr').click();
    await expect(
      page.getByTestId('planner-phone-view').getByTestId('action-optimize-routing')
    ).toBeDisabled();
  } else {
    await page.getByTestId('action-more').click();
    await expect(page.getByRole('menu').getByTestId('action-optimize-routing')).toBeDisabled();
  }
});
