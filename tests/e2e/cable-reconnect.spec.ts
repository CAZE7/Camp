import { expect, test, type Page } from '@playwright/test';
import { PLANNER_URL, showCanvas } from './helpers';

const SEEDED_PLAN = {
  version: 1,
  state: {
    viewMode: 'electric',
    season: 'summer',
    planView: 'detail',
    nodes: [
      {
        id: 'bus-1',
        type: 'busbar',
        position: { x: 80, y: 180 },
        data: { label: 'Plus-Schiene', role: 'plus' },
      },
      {
        id: 'cons-a',
        type: 'consumer',
        position: { x: 460, y: 80 },
        data: { label: 'Kühlschrank', watts: 60 },
      },
      {
        id: 'cons-b',
        type: 'consumer',
        position: { x: 460, y: 280 },
        data: { label: 'Standheizung', watts: 120 },
      },
    ],
    edges: [
      {
        id: 'edge-reconnect-e2e',
        source: 'bus-1',
        target: 'cons-a',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: {
          length: 4.2,
          lengthIsAssumption: false,
          crossSection: 6,
          fuseSize: 30,
          edgeDomain: 'DC_12V',
          autoWired: false,
          intent: 'user',
        },
      },
    ],
    waterNodes: [],
    waterEdges: [],
  },
};

type PersistedEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data?: {
    length?: number;
    crossSection?: number;
    fuseSize?: number;
    intent?: string;
  };
};

async function seedAndOpenPlanner(page: Page): Promise<void> {
  await page.addInitScript((planJson: string) => {
    window.localStorage.setItem('elektroplaner-planner-v1', planJson);
    window.localStorage.setItem(
      'elektroplaner-preferences-v1',
      JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
    );
  }, JSON.stringify(SEEDED_PLAN));

  await page.goto(PLANNER_URL);
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30000 });
  await showCanvas(page);
  await expect(page.locator('.react-flow__node')).toHaveCount(3, { timeout: 15000 });
  await expect(page.locator('.react-flow__edge')).toHaveCount(1, { timeout: 15000 });
}

async function readStoredEdge(page: Page, edgeId: string): Promise<PersistedEdge | null> {
  return page.evaluate((id: string) => {
    const raw = window.localStorage.getItem('elektroplaner-planner-v1');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { state?: { edges?: PersistedEdge[] } };
      return parsed.state?.edges?.find((edge) => edge.id === id) ?? null;
    } catch {
      return null;
    }
  }, edgeId);
}

async function edgeStrokeClientPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const path = document.querySelector<SVGPathElement>('.react-flow__edge-interaction');
    if (!path) return null;
    const ctm = path.getScreenCTM();
    if (!ctm) return null;
    const mid = path.getPointAtLength(path.getTotalLength() * 0.5);
    return {
      x: mid.x * ctm.a + mid.y * ctm.c + ctm.e,
      y: mid.x * ctm.b + mid.y * ctm.d + ctm.f,
    };
  });
  expect(point, 'Kanten-Pfad sollte einen klickbaren Mittelpunkt haben').not.toBeNull();
  return point!;
}

test.describe('UX-009: Kabel-Umhängen auf Canvas, Kontextmenü und Inspector', () => {
  test('Ziehen des Zielhandles hängt das Kabel zerstörungsfrei um und Undo stellt den alten Endpunkt her', async ({
    page,
  }) => {
    test.skip((page.viewportSize()?.width ?? 1280) < 1024, 'Desktop-Drag-Test läuft ab 1024 px Viewport');

    await seedAndOpenPlanner(page);

    // Kante auswählen, damit der Reconnect-Anker über Node-Handles liegt
    const strokePoint = await edgeStrokeClientPoint(page);
    await page.mouse.click(strokePoint.x, strokePoint.y);

    const updater = page.locator('.react-flow__edgeupdater-target').first();
    await expect(updater).toBeAttached({ timeout: 10000 });

    const targetHandle = page
      .locator('.react-flow__node[data-id="cons-b"] .react-flow__handle.target[data-handleid="plus"]')
      .first();
    await expect(targetHandle).toBeVisible();

    const updaterBox = await updater.boundingBox();
    const targetBox = await targetHandle.boundingBox();
    expect(updaterBox, 'Edge-Reconnect-Anchor sollte eine BoundingBox haben').not.toBeNull();
    expect(targetBox, 'Ziel-Handle von Standheizung sollte eine BoundingBox haben').not.toBeNull();

    await page.mouse.move(updaterBox!.x + updaterBox!.width / 2, updaterBox!.y + updaterBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, {
      steps: 12,
    });
    await page.mouse.up();

    await expect
      .poll(async () => (await readStoredEdge(page, 'edge-reconnect-e2e'))?.target, {
        message: 'Kabel sollte nach Drag auf cons-b zeigen',
        timeout: 10000,
      })
      .toBe('cons-b');

    const movedEdge = await readStoredEdge(page, 'edge-reconnect-e2e');
    expect(movedEdge?.id).toBe('edge-reconnect-e2e');
    expect(movedEdge?.data?.length).toBe(4.2);
    expect(movedEdge?.data?.crossSection).toBe(6);
    expect(movedEdge?.data?.fuseSize).toBe(30);

    // Undo stellt den vorherigen Endpunkt in einem Schritt wieder her
    await page.keyboard.press('Control+z');
    await expect
      .poll(async () => (await readStoredEdge(page, 'edge-reconnect-e2e'))?.target, {
        message: 'Undo sollte cons-a wiederherstellen',
        timeout: 10000,
      })
      .toBe('cons-a');
  });

  test('Kontextmenü öffnet die Anschluss-Auswahl im EdgeInspector und hängt das Kabel ohne Datenverlust um', async ({
    page,
  }) => {
    test.skip(
      (page.viewportSize()?.width ?? 1280) < 1024,
      'Desktop-Kontextmenü-Test läuft ab 1024 px Viewport'
    );

    await seedAndOpenPlanner(page);

    const strokePoint = await edgeStrokeClientPoint(page);
    await page.mouse.click(strokePoint.x, strokePoint.y, { button: 'right' });

    const menu = page.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Verbindung umhängen' }).click();

    const targetSelect = page.getByTestId('edge-target-endpoint');
    await expect(targetSelect).toBeVisible();
    await expect(targetSelect).toBeFocused();

    const standheizungValue = await targetSelect.evaluate((el: HTMLSelectElement) => {
      const opt = Array.from(el.options).find((o) => o.textContent?.includes('Standheizung'));
      return opt?.value ?? '';
    });
    expect(standheizungValue).not.toBe('');

    await targetSelect.selectOption(standheizungValue);

    await expect
      .poll(async () => (await readStoredEdge(page, 'edge-reconnect-e2e'))?.target, {
        message: 'Inspector-Auswahl sollte Kante auf cons-b umhängen',
        timeout: 10000,
      })
      .toBe('cons-b');

    const updated = await readStoredEdge(page, 'edge-reconnect-e2e');
    expect(updated?.data?.length).toBe(4.2);
    expect(updated?.data?.crossSection).toBe(6);
    expect(updated?.data?.fuseSize).toBe(30);

    if (process.env.CAPTURE_SCREENSHOTS === '1') {
      await page.screenshot({ path: '/tmp/cable-reconnect-desktop.png' });
    }
  });

  test('Mobile Inspector erlaubt zerstörungsfreies Umhängen über die Anschluss-Auswahl', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1280) >= 1024, 'Mobile-Test läuft unter 1024 px Viewport');

    await seedAndOpenPlanner(page);

    const strokePoint = await edgeStrokeClientPoint(page);
    await page.mouse.click(strokePoint.x, strokePoint.y);

    const detailsButton = page.getByRole('button', { name: /Details\s*\(1\)/i });
    if (await detailsButton.isVisible().catch(() => false)) {
      await detailsButton.click();
    }

    const targetSelect = page.getByTestId('edge-target-endpoint');
    await expect(targetSelect).toBeVisible({ timeout: 10000 });

    const standheizungValue = await targetSelect.evaluate((el: HTMLSelectElement) => {
      const opt = Array.from(el.options).find((o) => o.textContent?.includes('Standheizung'));
      return opt?.value ?? '';
    });
    expect(standheizungValue).not.toBe('');

    await targetSelect.selectOption(standheizungValue);

    await expect
      .poll(async () => (await readStoredEdge(page, 'edge-reconnect-e2e'))?.target, {
        message: 'Mobile Inspector-Auswahl sollte Kante auf cons-b umhängen',
        timeout: 10000,
      })
      .toBe('cons-b');

    const updated = await readStoredEdge(page, 'edge-reconnect-e2e');
    expect(updated?.data?.length).toBe(4.2);
    expect(updated?.data?.crossSection).toBe(6);
    expect(updated?.data?.fuseSize).toBe(30);

    if (process.env.CAPTURE_SCREENSHOTS === '1') {
      await page.screenshot({ path: '/tmp/cable-reconnect-mobile.png' });
    }
  });
});
