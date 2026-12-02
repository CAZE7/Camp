import { expect, test, type Page } from '@playwright/test';

/**
 * Wiederherstellungsliste im echten Browser.
 * Gesicherte Stände liegen in sessionStorage (PLANNER_RECOVERY_STORAGE_KEY). Die Liste
 * erscheint nur, wenn es Stände gibt. Übernehmen lädt genau den gewählten Plan, sichert
 * den bisherigen Stand und entfernt nur den übernommenen Eintrag. Der Zustand muss einen
 * Reload überstehen.
 */

const PLAN_KEY = 'elektroplaner-planner-v1';
const RECOVERY_KEY = 'elektroplaner-planner-recovery-v1';

async function openPlanner(page: Page): Promise<void> {
  await page.goto('/planer/');
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
  const dialog = page.getByRole('dialog');
  await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 8_000 })
    .catch(() => undefined);
  if ((await dialog.count()) > 0) {
    await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.locator('.react-flow__node').first()).toBeAttached({ timeout: 15_000 });
}

async function nodeIds(page: Page): Promise<string[]> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { state?: { nodes?: Array<{ id: string }> } };
    return (parsed.state?.nodes ?? []).map((node) => node.id).sort();
  }, PLAN_KEY);
}

test.describe('Wiederherstellungsliste', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('zeigt gesicherte Stände, übernimmt den gewählten Plan und hält ihn nach Reload', async ({ page }) => {
    await openPlanner(page);
    // Warten, bis der Beispielplan persistiert ist: Grundlage für die gesicherten Stände.
    await expect
      .poll(async () => (await nodeIds(page)).length, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(3);

    // Zwei gesicherte Stände: der erste ohne den letzten Knoten, der zweite ohne die
    // letzten beiden. Die Liste ist chronologisch sortiert (älteste zuerst).
    const expectedSecond: string[] = await page.evaluate(
      ({ planKey, recoveryKey }) => {
        const raw = window.localStorage.getItem(planKey)!;
        const parsed = JSON.parse(raw) as {
          state: { nodes: Array<{ id: string }>; edges: Array<{ source: string; target: string }> };
          version: number;
        };
        const withoutLast = (count: number) => {
          const keep = parsed.state.nodes.slice(0, parsed.state.nodes.length - count);
          const ids = new Set(keep.map((node) => node.id));
          return JSON.stringify({
            state: {
              ...parsed.state,
              nodes: keep,
              edges: parsed.state.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
            },
            version: parsed.version,
          });
        };
        const entries = [
          { key: planKey, value: withoutLast(1), reason: 'conflict', at: Date.now() - 2000 },
          { key: planKey, value: withoutLast(2), reason: 'write-failed', at: Date.now() - 1000 },
        ];
        window.sessionStorage.setItem(recoveryKey, JSON.stringify(entries));
        // Erwartete IDs des zweiten Eintrags, direkt aus dem geschriebenen Seed.
        const secondState = (JSON.parse(entries[1]!.value) as { state: { nodes: Array<{ id: string }> } })
          .state;
        return secondState.nodes.map((node) => node.id).sort();
      },
      { planKey: PLAN_KEY, recoveryKey: RECOVERY_KEY }
    );

    await page.reload();
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    const panel = page.getByTestId('recovery-snapshots');
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/fremder Stand im Speicher/)).toBeVisible();
    await expect(panel.getByText(/nach Schreibfehler/)).toBeVisible();

    // Den zweiten Eintrag (ohne die letzten zwei Knoten) gezielt auswählen und übernehmen.
    await panel.getByRole('button', { name: 'Übernehmen' }).nth(1).click();
    await expect(panel.getByRole('status')).toHaveText(/Stand übernommen/);

    // Der gewählte Plan steht im Speicher, nicht der andere.
    await expect.poll(() => nodeIds(page)).toEqual(expectedSecond);
    await expect(page.locator('.react-flow__node').first()).toBeAttached();

    // Der übernommene Eintrag ist weg; der vorherige Stand ist als neuer Eintrag gesichert.
    const remaining = await page.evaluate(
      (key) => JSON.parse(window.sessionStorage.getItem(key) ?? '[]') as Array<{ reason: string }>,
      RECOVERY_KEY
    );
    expect(remaining.map((entry) => entry.reason)).toEqual(['conflict', 'conflict']);

    // Nach einem Reload bleibt der übernommene Stand erhalten.
    await page.reload();
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => nodeIds(page)).toEqual(expectedSecond);
  });
});
