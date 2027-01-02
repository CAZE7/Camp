import { expect, test, type Locator, type Page } from '@playwright/test';
import { addComponent, autoWire, openMenubar, openPlanner, showCanvas } from './helpers';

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

/**
 * Der Prüfbericht liegt auf schmalen Geräten als Blatt am Fenster (über der
 * Navigation), ab `md` als Popover unter dem Abzeichen. Zuvor war er am
 * Abzeichen verankert und rutschte auf 375 px links aus dem Bild
 * (gemessen: linke Kante −68 px) — dieser Test hält die Kante fest.
 */
test.describe('M10-2 Prüfbericht bleibt im Bild', () => {
  test('das Blatt liegt vollständig im Fenster', async ({ page }) => {
    await openPlanner(page);
    await showCanvas(page);
    await addComponent(page, 'battery');
    await autoWire(page);

    // Handy-Hülle: Der Prüfbericht ist die Ansicht „Prüfung“ (Spec §6.3),
    // kein Dialog — `Planungsprüfung öffnen` gibt es dort nicht.
    const phoneView = page.getByTestId('planner-phone-view');
    const isPhone = await page
      .getByTestId('nav-tab-pruefung')
      .isVisible()
      .catch(() => false);
    let panel: import('@playwright/test').Locator;
    if (isPhone) {
      await page.getByTestId('nav-tab-pruefung').click();
      panel = phoneView;
    } else {
      const badge = page.getByRole('button', { name: /Planungsprüfung öffnen/ });
      await badge.scrollIntoViewIfNeeded();
      await badge.click();
      panel = page.getByRole('dialog', { name: 'Planungsprüfung' });
    }
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box, 'Prüfbericht ohne Bounding-Box').not.toBeNull();
    expect(box!.x, 'linke Kante außerhalb').toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width, 'rechte Kante außerhalb').toBeLessThanOrEqual(viewport.width + 1);
    expect(box!.y, 'obere Kante außerhalb').toBeGreaterThanOrEqual(-1);
    expect(box!.y + box!.height, 'untere Kante außerhalb').toBeLessThanOrEqual(viewport.height + 1);
  });
});

test.describe('M10-2 Control-Überlappungen', () => {
  test('Statuszeile, MiniMap, Werkzeugzone und Griffe überlappen nicht', async ({ page }) => {
    await openPlanner(page);
    await showCanvas(page);
    await addComponent(page, 'battery');

    // Handy-Hülle (Spec §6.2): Controls und MiniMap werden dort nicht
    // gerendert, die Statuszeile entfällt — es bleiben Werkzeugzone und
    // Werkzeugknöpfe. Am Desktop ist alles wie bisher.
    const named = [
      { name: 'controls', box: await boxOf(page.locator('.react-flow__controls')) },
      { name: 'minimap', box: await boxOf(page.locator('.react-flow__minimap')) },
      { name: 'statusbar', box: await boxOf(page.locator('.planner-statusbar')) },
      { name: 'expert-panel', box: await boxOf(page.getByTestId('expert-panel')) },
      { name: 'phone-canvas-toolbar', box: await boxOf(page.getByTestId('phone-canvas-toolbar')) },
      { name: 'mobile-overview', box: await boxOf(page.getByTestId('mobile-overview')) },
      { name: 'mobile-undo', box: await boxOf(page.getByTestId('mobile-undo')) },
      { name: 'phone-open-detail', box: await boxOf(page.getByTestId('phone-open-detail')) },
    ].filter((item): item is { name: string; box: NonNullable<(typeof item)['box']> } => item.box !== null);

    // Container und Inhalt sind keine „Überlappung“: Die Werkzeugknöpfe
    // LIEGEN in der Werkzeugzone (Spec §6.2) — geprüft wird, dass die Zone
    // nichts anderes überdeckt und nichts anderes sie.
    const containerOfContent = new Set([
      'phone-canvas-toolbar|mobile-overview',
      'phone-canvas-toolbar|mobile-undo',
      'phone-canvas-toolbar|phone-open-detail',
    ]);

    for (let i = 0; i < named.length; i++) {
      for (let j = i + 1; j < named.length; j++) {
        if (containerOfContent.has(`${named[i]!.name}|${named[j]!.name}`)) continue;
        expect(overlap(named[i]!.box, named[j]!.box), `${named[i]!.name} überlappt ${named[j]!.name}`).toBe(
          false
        );
      }
    }
  });
});

async function assertElementHitAtPoint(
  locator: Locator,
  point: { x: number; y: number },
  label: string
): Promise<void> {
  const hitOk = await locator.evaluate((element, pt) => {
    const hit = document.elementFromPoint(pt.x, pt.y);
    return hit !== null && (hit === element || element.contains(hit));
  }, point);
  expect(hitOk, `${label} wird bei elementFromPoint überdeckt`).toBe(true);
}

async function assertElementHitAtCenter(locator: Locator, label: string): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} ohne Bounding-Box`).not.toBeNull();
  await assertElementHitAtPoint(locator, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }, label);
}

async function openShareDialog(page: Page): Promise<Locator> {
  const navMehr = page.getByTestId('nav-tab-mehr');
  if (await navMehr.isVisible().catch(() => false)) {
    await navMehr.click();
    const phoneShare = page.getByTestId('action-share-plan');
    await expect(phoneShare).toBeVisible();
    await phoneShare.click();
  } else {
    const toolbarShare = page.getByRole('button', { name: /^Teilen:/ });
    if (await toolbarShare.isVisible().catch(() => false)) {
      await toolbarShare.click();
    } else {
      await openMenubar(page, 'datei');
      const menuItem = page.getByRole('menu').getByTestId('action-share-plan');
      await expect(menuItem).toBeVisible();
      await menuItem.click();
    }
  }
  const dialog = page.getByRole('dialog', { name: 'Teilen & Forum-Export' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * Tablet-Slide-over (768–1279 px): `#inspector-panel` muss im relativen
 * `planner-workspace` verankert sein (wie `inspector-backdrop`), nicht
 * `md:fixed` mit statischem Top-Offset. Sonst überdeckt der Inspector
 * dynamische Banner oberhalb des Arbeitsbereichs (`PlannerMessageSlot`,
 * `ReadOnlyShareBanner`) und fängt Klicks auf deren Knöpfe ab.
 */
test.describe('Tablet-Inspector verankert am Arbeitsbereich', () => {
  const TABLET_VIEWPORTS = [
    { name: '768x1024', width: 768, height: 1024 },
    { name: '1024x768', width: 1024, height: 768 },
  ] as const;

  for (const vp of TABLET_VIEWPORTS) {
    test(`Inspector schließt bei ${vp.name} bündig mit Backdrop ab und lässt Banner-Knöpfe klickbar`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'tablet-768',
        'Tablet-Breakpoint-Regression läuft gezielt im Projekt tablet-768'
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openPlanner(page);
      await addComponent(page, 'battery');

      // 1. Meldungsplatz (`PlannerMessageSlot`) sichtbar machen und Inspector öffnen.
      await page.keyboard.press('Control+s');
      const dismissMessageBtn = page.getByRole('button', { name: 'Meldung schließen' });
      await expect(dismissMessageBtn).toBeVisible();

      const inspector = page.locator('#inspector-panel');
      const backdrop = page.getByTestId('inspector-backdrop');
      if (!(await inspector.isVisible())) {
        await page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first().click();
      }
      await expect(inspector).toBeVisible();
      await expect(backdrop).toBeVisible();

      const panelBoxWithMessage = await inspector.boundingBox();
      const backdropBoxWithMessage = await backdrop.boundingBox();
      expect(panelBoxWithMessage, 'Inspector ohne Bounding-Box (mit Meldung)').not.toBeNull();
      expect(backdropBoxWithMessage, 'Backdrop ohne Bounding-Box (mit Meldung)').not.toBeNull();
      expect(
        Math.abs(panelBoxWithMessage!.y - backdropBoxWithMessage!.y),
        `Inspector-Oberkante (${panelBoxWithMessage!.y}) weicht von Backdrop (${backdropBoxWithMessage!.y}) ab`
      ).toBeLessThanOrEqual(1);
      await assertElementHitAtCenter(dismissMessageBtn, 'Meldung-schließen-Knopf');

      // 2. Schreibgeschützten Teilen-Link (`#plan=...&view=ro`) erzeugen und öffnen.
      await page.getByRole('button', { name: 'Eigenschaften schließen' }).click();
      await expect(inspector).toBeHidden();

      const shareDialog = await openShareDialog(page);
      const shareUrlInput = shareDialog.getByTestId('share-url-input');
      await expect(shareUrlInput).toBeVisible();
      const shareUrl = await shareUrlInput.inputValue();
      expect(shareUrl).toContain('#plan=');
      expect(shareUrl).toContain('view=ro');
      const shareHash = new URL(shareUrl).hash;

      await page.goto('about:blank');
      await page.goto(`/planer/${shareHash}`);
      const shell = page.getByTestId('planner-shell');
      await expect(shell).toBeVisible({ timeout: 30_000 });
      await expect(shell).toHaveAttribute('data-plan-settled', 'true', { timeout: 30_000 });
      const roBanner = page.getByTestId('readonly-share-banner');
      const editAsCopyBtn = page.getByTestId('readonly-edit-as-copy');
      await expect(roBanner).toBeVisible();
      await expect(editAsCopyBtn).toBeVisible();

      // Im Nur-Lese-Modus dürfen Bauteilkarten weder `cursor-text` tragen noch
      // per Doppelklick Inline-Eingabefelder öffnen.
      const roElectricNodes = page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)');
      await expect(roElectricNodes.first()).toBeVisible();
      await expect(page.locator('.react-flow__node .cursor-text')).toHaveCount(0);
      const firstRoLabel = roElectricNodes.first().locator('.font-bold').first();
      await firstRoLabel.dblclick();
      await expect(page.locator('.react-flow__node input, .react-flow__node select')).toHaveCount(0);

      // Tablet-Inspector im Nur-Lese-Modus über das Ansicht-Menü öffnen.
      if (!(await inspector.isVisible())) {
        await openMenubar(page, 'ansicht');
        const inspectorMenuItem = page.getByRole('menu').getByText('Eigenschaften', { exact: true });
        await expect(inspectorMenuItem).toBeVisible();
        await inspectorMenuItem.click();
      }
      await expect(inspector).toBeVisible();
      await expect(backdrop).toBeVisible();

      const panelBoxRo = await inspector.boundingBox();
      const backdropBoxRo = await backdrop.boundingBox();
      expect(panelBoxRo, 'Inspector ohne Bounding-Box (ReadOnly)').not.toBeNull();
      expect(backdropBoxRo, 'Backdrop ohne Bounding-Box (ReadOnly)').not.toBeNull();
      expect(
        Math.abs(panelBoxRo!.y - backdropBoxRo!.y),
        `ReadOnly: Inspector-Oberkante (${panelBoxRo!.y}) weicht von Backdrop (${backdropBoxRo!.y}) ab`
      ).toBeLessThanOrEqual(1);
      await assertElementHitAtCenter(editAsCopyBtn, 'readonly-edit-as-copy');
    });
  }
});

async function selectPlanView(page: Page, view: 'detail' | 'single-line' | 'circuits'): Promise<void> {
  const button = page.getByTestId(`plan-view-${view}`);
  const phoneToggle = page.getByTestId('phone-controls-toggle');
  if (!(await button.isVisible().catch(() => false)) && (await phoneToggle.isVisible().catch(() => false))) {
    await phoneToggle.click();
  }
  await expect(button).toBeVisible();
  await button.click();
  if (
    (await phoneToggle.isVisible().catch(() => false)) &&
    (await phoneToggle.getAttribute('aria-expanded')) === 'true'
  ) {
    await phoneToggle.click();
  }
}

test.describe('Stromkreise-Ansicht ohne überlagerndes Canvas-EmptyState', () => {
  test('zeigt im leeren Elektrikplan in Stromkreise nur circuit-table-empty ohne Batterie-Overlay', async ({
    page,
  }) => {
    await openPlanner(page);
    await showCanvas(page);

    await selectPlanView(page, 'circuits');

    const circuitEmpty = page.getByTestId('circuit-table-empty');
    await expect(circuitEmpty).toBeVisible();
    await expect(circuitEmpty).toContainText('Noch keine Verbraucher-Stromkreise');
    await assertElementHitAtCenter(circuitEmpty, 'circuit-table-empty');

    await expect(page.getByRole('button', { name: 'Batterie hinzufügen' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Fang mit deiner Batterie an' })).toHaveCount(0);

    // Rückwechsel in Detailplan zeigt das Canvas-EmptyState mit „Batterie hinzufügen“ wieder sofort an.
    await selectPlanView(page, 'detail');
    await expect(page.getByRole('button', { name: 'Batterie hinzufügen' })).toBeVisible();

    // In Einlinien bleibt die Platzierung gesperrt: kein „Batterie hinzufügen“, stattdessen Hinweis + „Zum Detailplan“.
    await selectPlanView(page, 'single-line');
    await expect(page.getByRole('button', { name: 'Batterie hinzufügen' })).toHaveCount(0);
    await expect(page.getByText('Nur im Detailplan verfügbar')).toBeVisible();
    const emptyStateCard = page
      .locator('div')
      .filter({ has: page.getByRole('heading', { name: 'Fang mit deiner Batterie an' }) })
      .filter({ hasText: 'Nur im Detailplan verfügbar' })
      .last();
    await emptyStateCard.getByRole('button', { name: 'Zum Detailplan' }).click();
    await expect(page.getByRole('button', { name: 'Batterie hinzufügen' })).toBeVisible();
  });
});

async function enableFocusMode(page: Page): Promise<void> {
  const phoneNavCanvas = page.getByTestId('nav-tab-schaltplan');
  if (await phoneNavCanvas.isVisible().catch(() => false)) {
    await showCanvas(page);
    const controlsToggle = page.getByTestId('phone-controls-toggle');
    const sheetToggle = (await controlsToggle.isVisible().catch(() => false))
      ? controlsToggle
      : page.getByTestId('phone-display-toggle');
    await expect(sheetToggle).toBeVisible();
    await sheetToggle.click();
    const phoneFocusToggle = page.getByTestId('phone-focus-toggle');
    await expect(phoneFocusToggle).toBeVisible();
    await phoneFocusToggle.click();
    return;
  }

  const toolbarFocus = page.getByRole('button', { name: 'Vollbild (Fokusmodus)' });
  if (await toolbarFocus.isVisible().catch(() => false)) {
    await toolbarFocus.click();
    return;
  }

  await openMenubar(page, 'ansicht');
  const menuFocus = page.getByRole('menuitemcheckbox', { name: 'Vollbild (Fokusmodus)' });
  await expect(menuFocus).toBeVisible();
  await menuFocus.click();
}

test.describe('Fokusmodus im Nur-Lese-Modus überlappt Banner nicht', () => {
  test('focus-mode-exit liegt unterhalb des ReadOnlyShareBanner ohne Klick-Abfang', async ({ page }) => {
    await openPlanner(page);
    await addComponent(page, 'battery');

    const shareDialog = await openShareDialog(page);
    const shareUrlInput = shareDialog.getByTestId('share-url-input');
    await expect(shareUrlInput).toBeVisible();
    const shareUrl = await shareUrlInput.inputValue();
    expect(shareUrl).toContain('#plan=');
    expect(shareUrl).toContain('view=ro');
    const shareHash = new URL(shareUrl).hash;

    await page.goto('about:blank');
    await page.goto(`/planer/${shareHash}`);
    const shell = page.getByTestId('planner-shell');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    await expect(shell).toHaveAttribute('data-plan-settled', 'true', { timeout: 30_000 });

    const roBanner = page.getByTestId('readonly-share-banner');
    const editAsCopyBtn = page.getByTestId('readonly-edit-as-copy');
    await expect(roBanner).toBeVisible();
    await expect(editAsCopyBtn).toBeVisible();

    await enableFocusMode(page);
    await expect(page.locator('.planner-shell--focus')).toBeVisible();

    const exitBtn = page.getByTestId('focus-mode-exit');
    await expect(exitBtn).toBeVisible();
    await expect(roBanner).toBeVisible();
    await expect(editAsCopyBtn).toBeVisible();

    const bannerBox = await roBanner.boundingBox();
    const editBox = await editAsCopyBtn.boundingBox();
    const exitBox = await exitBtn.boundingBox();
    const viewport = page.viewportSize()!;

    expect(bannerBox, 'readonly-share-banner ohne Bounding-Box').not.toBeNull();
    expect(editBox, 'readonly-edit-as-copy ohne Bounding-Box').not.toBeNull();
    expect(exitBox, 'focus-mode-exit ohne Bounding-Box').not.toBeNull();

    expect(overlap(exitBox!, bannerBox!), 'focus-mode-exit überlappt readonly-share-banner').toBe(false);
    expect(overlap(exitBox!, editBox!), 'focus-mode-exit überlappt readonly-edit-as-copy').toBe(false);
    expect(
      exitBox!.y,
      `focus-mode-exit (${exitBox!.y}) liegt nicht unterhalb readonly-share-banner (${bannerBox!.y + bannerBox!.height})`
    ).toBeGreaterThanOrEqual(bannerBox!.y + bannerBox!.height - 1);
    expect(exitBox!.x).toBeGreaterThanOrEqual(-1);
    expect(exitBox!.x + exitBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(exitBox!.y + exitBox!.height).toBeLessThanOrEqual(viewport.height + 1);

    await assertElementHitAtCenter(exitBtn, 'focus-mode-exit');
    await assertElementHitAtCenter(editAsCopyBtn, 'readonly-edit-as-copy');
    await assertElementHitAtPoint(
      editAsCopyBtn,
      { x: editBox!.x + editBox!.width - 6, y: editBox!.y + editBox!.height / 2 },
      'readonly-edit-as-copy (rechter Rand)'
    );

    await page.keyboard.press('Escape');
    await expect(page.locator('.planner-shell--focus')).toHaveCount(0);
  });
});
