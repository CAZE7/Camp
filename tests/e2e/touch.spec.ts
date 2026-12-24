import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addComponent,
  autoWire,
  edgeCount,
  nodeCount,
  openPlanner,
  showCanvas,
  sidebarItem,
} from './helpers';

/**
 * Wartet, bis React Flows `fitView`-Zoom/Pan-Animation abgeschlossen ist und
 * sich die Bildschirmbox des Anschlusses über zwei Animationsframes nicht mehr
 * verändert. Ohne diese Stabilisierung kann `boundingBox()` noch die alte
 * Zoomstufe messen, sodass `handle.tap({ position })` nach Ende der Animation
 * neben dem Anschluss auf `.react-flow__pane` landet.
 */
async function waitForStableHandle(handle: Locator): Promise<void> {
  await handle.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        let prev = el.getBoundingClientRect();
        let stableFrames = 0;
        const check = () => {
          const next = el.getBoundingClientRect();
          const moved =
            Math.abs(next.x - prev.x) > 0.5 ||
            Math.abs(next.y - prev.y) > 0.5 ||
            Math.abs(next.width - prev.width) > 0.5 ||
            Math.abs(next.height - prev.height) > 0.5;
          prev = next;
          stableFrames = moved ? 0 : stableFrames + 1;
          if (stableFrames >= 2) {
            resolve();
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      })
  );
}

/**
 * React Flow platziert das 60-px-Touchziel außerhalb der Karte, damit es nicht
 * von ihr verdeckt wird; die eigentliche Trefferfläche (`::before`) ist 44×44
 * Bildschirm-px groß und sitzt an der Kartenkante. Am Viewportrand liegt der
 * Mittelpunkt dieses Ziels manchmal außerhalb des Bildschirms; reale Finger
 * treffen den sichtbaren Teil. Der Helper wartet auf eine stabile Box und tippt
 * dann in die sichtbare Schnittmenge der Trefferfläche innerhalb der
 * Zeichenfläche.
 *
 * Nach `addComponent` läuft `requestAutoFit()` asynchron und verkleinert den
 * Zoom (z. B. Handle 110×110 px → 53×53 px). `toPass()` berechnet die
 * sichtbare Schnittmenge neu, falls der erste Versuch während des Einpassens
 * ins Leere läuft.
 */
async function tapVisibleHandle(page: Page, handle: Locator) {
  await expect(async () => {
    await waitForStableHandle(handle);
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    const bounds = box!;
    const handlePos = await handle.getAttribute('data-handlepos');
    const hitSize = 44;

    let hitLeft = bounds.x + Math.max(0, (bounds.width - hitSize) / 2);
    let hitRight = bounds.x + Math.min(bounds.width, (bounds.width + hitSize) / 2);
    let hitTop = bounds.y + Math.max(0, (bounds.height - hitSize) / 2);
    let hitBottom = bounds.y + Math.min(bounds.height, (bounds.height + hitSize) / 2);

    if (handlePos === 'right') {
      hitLeft = bounds.x;
      hitRight = bounds.x + Math.min(bounds.width, hitSize);
    } else if (handlePos === 'left') {
      hitLeft = bounds.x + Math.max(0, bounds.width - hitSize);
      hitRight = bounds.x + bounds.width;
    } else if (handlePos === 'bottom') {
      hitTop = bounds.y;
      hitBottom = bounds.y + Math.min(bounds.height, hitSize);
    } else if (handlePos === 'top') {
      hitTop = bounds.y + Math.max(0, bounds.height - hitSize);
      hitBottom = bounds.y + bounds.height;
    }

    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const canvas = await page.getByTestId('planner-canvas-column').boundingBox();
    const clipLeft = Math.max(0, canvas?.x ?? 0);
    const clipRight = Math.min(viewport.width, canvas ? canvas.x + canvas.width : viewport.width);
    const clipTop = Math.max(0, canvas?.y ?? 0);
    const clipBottom = Math.min(viewport.height, canvas ? canvas.y + canvas.height : viewport.height);

    const left = Math.max(clipLeft, hitLeft);
    const right = Math.min(clipRight, hitRight);
    const top = Math.max(clipTop, hitTop);
    const bottom = Math.min(clipBottom, hitBottom);

    expect(right).toBeGreaterThan(left);
    expect(bottom).toBeGreaterThan(top);
    await handle.tap({
      position: {
        x: (left + right) / 2 - bounds.x,
        y: (top + bottom) / 2 - bounds.y,
      },
      timeout: 5_000,
    });
  }).toPass({ timeout: 20_000 });
}

/**
 * Pflichtszenario 4 (AGENTS.md K5):
 * Touch-/Tap-Interaktion, soweit im Browser automatisierbar.
 *
 * Grenzen der Emulation sind in docs/E2E-TESTS.md dokumentiert: Chromium
 * emuliert Touch-Events und `hasTouch`, aber weder echte Fingergrößen noch
 * Betriebssystem-Gesten (Pinch-Zoom, Scroll-Momentum, Haptik).
 */
test.describe('Touch-Bedienung', () => {
  test.skip(({ hasTouch }) => !hasTouch, 'Nur in Touch-Projekten sinnvoll.');

  test('Antippen einer Kachel fügt ein Bauteil hinzu', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    expect(await nodeCount(page)).toBe(1);
  });

  test('die vier Ansichten wechseln und öffnen Katalog und Eigenschaften', async ({ page }) => {
    await openPlanner(page);

    // Startansicht ist Bauteile; der leere Plan zeigt „Batterie hinzufügen“
    // (`phone-add-battery`), ein gefüllter Plan „Hinzufügen“ (`phone-add`).
    await page.getByTestId('nav-tab-bauteile').tap();
    const emptyAdd = page.getByTestId('phone-add-battery');
    if (await emptyAdd.isVisible()) {
      await emptyAdd.tap();
    } else {
      await page.getByTestId('phone-add').tap();
    }
    await expect(page.getByTestId('sidebar')).toBeVisible();

    // Kachel antippen legt ein Bauteil an, wählt es aus und öffnet auf dem
    // Handy direkt die Eigenschaften-Ebene (Spec §6.1 Schritt 2).
    await sidebarItem(page, 'battery').tap();
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
    await expect.poll(async () => nodeCount(page)).toBe(1);

    // Fußziel schließt die Ebene und wechselt zur Fläche (Spec §7).
    await page.getByTestId('nav-tab-schaltplan').tap();
    await expect(page.getByTestId('planner-canvas-column')).toBeVisible();

    // Karte antippen wählt sie aus; danach öffnet der Knopf der Werkzeugzone
    // die Eigenschaften (Spec §6.2 / §7).
    await page.locator('.react-flow__node-battery').first().tap();
    await expect(page.getByTestId('phone-open-detail')).toBeEnabled();
    await page.getByTestId('phone-open-detail').tap();
    await expect(page.getByTestId('inspector-panel')).toBeVisible();
  });

  test('Tap-to-Connect verbindet zwei Anschlüsse', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    await addComponent(page, 'busbar');
    await showCanvas(page);

    const before = await edgeCount(page);

    // React Flow vergibt an jedem Anschluss `data-nodeid` und `data-handleid`
    // — beides Teil seiner öffentlichen API und damit stabile Selektoren.
    const batteryPlus = page
      .locator('.react-flow__node-battery .react-flow__handle[data-handleid="plus"]')
      .first();
    const busbarPlus = page
      .locator('.react-flow__node-busbar .react-flow__handle[data-handleid="plus"]')
      .first();

    await expect(batteryPlus).toBeVisible();
    await expect(busbarPlus).toBeVisible();

    await tapVisibleHandle(page, batteryPlus);
    // Nach dem ersten Tap meldet der Planer den gewählten Anschluss.
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /Anschluss/i })
        .first()
    ).toBeVisible();

    await tapVisibleHandle(page, busbarPlus);
    await expect.poll(async () => edgeCount(page)).toBeGreaterThan(before);
  });

  test('ein zweiter Tap auf denselben Anschluss bricht ab', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    await showCanvas(page);

    const before = await edgeCount(page);
    const handle = page
      .locator('.react-flow__node-battery .react-flow__handle[data-handleid="plus"]')
      .first();

    await tapVisibleHandle(page, handle);
    await tapVisibleHandle(page, handle);

    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /abgebrochen/i })
        .first()
    ).toBeVisible();
    expect(await edgeCount(page)).toBe(before);
  });

  test('M3.4: Long-Press öffnet auf Touch dasselbe Kontextmenü', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    await showCanvas(page);
    // §3.6: Die Gruppe sitzt am Node-Wrapper, nicht mehr an der Karte.
    const card = page.locator('.react-flow__node-battery[role="group"]').first();
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    await card.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: box!.x + box!.width / 2,
      clientY: box!.y + box!.height / 2,
    });
    await expect(page.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' })).toBeVisible();
    await card.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
  });

  test('M3.1: Undo und Redo funktionieren auf 375 px ohne Tastatur', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    await showCanvas(page);
    expect(await nodeCount(page)).toBe(1);

    const undo = page.getByTestId('mobile-undo');
    const redo = page.getByTestId('mobile-redo');
    await expect(undo).toBeVisible();
    await expect(undo).toBeEnabled();
    await undo.tap();
    await expect.poll(async () => nodeCount(page)).toBe(0);

    await expect(redo).toBeEnabled();
    await redo.tap();
    await expect.poll(async () => nodeCount(page)).toBe(1);
  });

  test('Auto-Wire funktioniert auch mit Touch', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');
    await addComponent(page, 'consumer');
    await autoWire(page);
    expect(await edgeCount(page)).toBeGreaterThan(0);
  });
});
