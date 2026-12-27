import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers';

/**
 * E2E-Vertrag für die gemeinsame Auto-Fix-Vorschau auf Handy (390×844) und
 * Desktop (1440×900):
 * - Handy-Prüfung zeigt `open-auto-fix-review` (≥ 44 px), öffnet den
 *   responsiven Review-Dialog, erlaubt das Abwählen einzelner Leitungen mit
 *   Live-Simulation, übernimmt Änderungen atomar und zeigt die Bestätigung im
 *   Meldungsplatz.
 * - Im Wasserplan bleibt `open-auto-fix-review` ausgeblendet.
 * - Am Desktop bleibt der bestehende `WarningCenter`-Ablauf unverändert intakt.
 */

const PLANNER_STORAGE_KEY = 'elektroplaner-planner-v1';
const CAPTURE_SCREENSHOTS = process.env.CAPTURE_SCREENSHOTS === '1';

async function seedFixableStarterViolation(page: Page): Promise<string> {
  await page.goto('/planer/');
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.reload();
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

  // Onboarding schließen ohne den Starter-Plan zu leeren
  const dialog = page.getByRole('dialog');
  await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 8_000 })
    .catch(() => undefined);
  if ((await dialog.count()) > 0) {
    await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
    await expect(dialog).toBeHidden();
  }

  // Warten bis der Starter-Plan im localStorage persistiert ist
  await expect
    .poll(
      async () =>
        page.evaluate((key) => {
          const raw = window.localStorage.getItem(key);
          if (!raw) return false;
          const parsed = JSON.parse(raw) as { state?: { edges?: Array<{ id?: string }> } };
          return (parsed.state?.edges?.length ?? 0) > 0;
        }, PLANNER_STORAGE_KEY),
      { message: 'Starter-Plan wurde nicht im localStorage persistiert' }
    )
    .toBe(true);

  // Eine hochstromführende abgesicherte Hauptleitung auf 1,5 mm² setzen, damit
  // eine sichere, automatisch korrigierbare AMP-001-Verletzung entsteht.
  const targetEdgeId = await page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) throw new Error('Planner-Speicher fehlt');
    const parsed = JSON.parse(raw) as {
      state: {
        edges: Array<{
          id: string;
          data?: { crossSection?: number; fuseSize?: number; [k: string]: unknown };
        }>;
      };
    };
    const candidate =
      parsed.state.edges.find((edge) => edge.id === 'e-batt-plus') ??
      parsed.state.edges.find(
        (edge) => (edge.data?.crossSection ?? 0) >= 10 && (edge.data?.fuseSize ?? 0) >= 40
      ) ??
      parsed.state.edges[0];
    if (!candidate) throw new Error('Keine Leitung im Starter-Plan gefunden');
    parsed.state.edges = parsed.state.edges.map((edge) =>
      edge.id === candidate.id ? { ...edge, data: { ...(edge.data ?? {}), crossSection: 1.5 } } : edge
    );
    window.localStorage.setItem(key, JSON.stringify(parsed));
    return candidate.id;
  }, PLANNER_STORAGE_KEY);

  await page.reload();
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
  return targetEdgeId;
}

test.describe('Auto-Fix-Vorschau auf Handy (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Prüfung zeigt Korrektur-Vorschau, simuliert Auswahl live und übernimmt Änderungen', async ({
    page,
  }) => {
    const targetEdgeId = await seedFixableStarterViolation(page);

    await page.getByTestId('nav-tab-pruefung').click();
    await expect(page.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'pruefung');
    await expect(page.getByTestId('phone-check-verdict')).toBeVisible();

    const trigger = page.getByTestId('open-auto-fix-review');
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveText(/Korrektur-Vorschau öffnen/);
    const triggerBox = await trigger.boundingBox();
    expect(triggerBox, 'Trigger ohne Bounding-Box').not.toBeNull();
    expect(triggerBox!.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/phone-pruefung-autofix.png' });
    }

    // Öffnen → gestapelte Mobilspalten, umschaltbare Diff-Karten und Live-Urteil
    await trigger.click();
    const dialog = page.getByTestId('auto-fix-review-dialog');
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const diffCard = dialog.getByTestId(`auto-fix-edge-card-${targetEdgeId}`);
    await expect(diffCard).toBeVisible();
    const simulatedVerdict = dialog.getByTestId('auto-fix-simulated-verdict');
    await expect(simulatedVerdict).toContainText(/Nach Übernahme: Keine kritischen Fehler/);

    // Gestapelte Mobilspalten dürfen sich nicht überlappen
    const changesSectionBox = await dialog
      .getByRole('region', { name: 'Vorgeschlagene Änderungen' })
      .boundingBox();
    const resultSectionBox = await dialog
      .getByRole('region', { name: 'Ergebnis nach Übernahme' })
      .boundingBox();
    expect(changesSectionBox, 'Änderungsbereich ohne Box').not.toBeNull();
    expect(resultSectionBox, 'Ergebnisbereich ohne Box').not.toBeNull();
    expect(changesSectionBox!.y + changesSectionBox!.height).toBeLessThanOrEqual(resultSectionBox!.y + 2);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/phone-autofix-dialog.png' });
    }

    // Abwählen → simuliertes Urteil springt live zurück auf „Anlage nicht sicher“
    const checkbox = diffCard.getByRole('checkbox');
    await checkbox.click();
    await expect(simulatedVerdict).toContainText(/Anlage nicht sicher/);

    // Wieder anwählen und übernehmen
    await checkbox.click();
    await expect(simulatedVerdict).toContainText(/Nach Übernahme: Keine kritischen Fehler/);

    const applyBtn = dialog.getByTestId('auto-fix-apply-btn');
    const applyBox = await applyBtn.boundingBox();
    expect(applyBox!.height).toBeGreaterThanOrEqual(44);
    await applyBtn.click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('open-auto-fix-review')).toHaveCount(0);
    await expect(page.getByTestId('planner-message-slot')).toContainText(
      /Leitungsänderung.*aus der Korrektur-Vorschau übernommen/
    );

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/phone-pruefung-after-apply.png' });
    }
  });

  test('blendet Korrektur-Vorschau im Wasserplan aus', async ({ page }) => {
    await seedFixableStarterViolation(page);

    await page.getByTestId('nav-tab-bauteile').click();
    await page.getByTestId('phone-parts-viewmode-water').click();
    await page.getByTestId('nav-tab-pruefung').click();
    await expect(page.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'pruefung');
    await expect(page.getByTestId('open-auto-fix-review')).toHaveCount(0);
  });
});

test.describe('Auto-Fix-Vorschau am Desktop (1440×900)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('WarningCenter öffnet weiterhin die Korrektur-Vorschau und übernimmt Änderungen', async ({ page }) => {
    await seedFixableStarterViolation(page);

    await page.getByRole('button', { name: /Planungsprüfung öffnen/ }).click();
    const trigger = page.getByTestId('open-auto-fix-review');
    await expect(trigger).toBeVisible();
    await trigger.click();

    const dialog = page.getByTestId('auto-fix-review-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('auto-fix-apply-btn').click();
    await expect(dialog).toHaveCount(0);
  });
});
