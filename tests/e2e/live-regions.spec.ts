import { expect, test, type Page } from '@playwright/test';

const NODE_SELECTOR = '.react-flow__node:not(.react-flow__node-backboneGroup)';

async function seedPlannerWithBattery(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem(
      'elektroplaner-planner-v1',
      JSON.stringify({
        state: {
          nodes: [
            {
              id: 'bat-e2e-1',
              type: 'battery',
              position: { x: 160, y: 160 },
              data: { label: 'Aufbaubatterie', capacity: 200 },
            },
          ],
          edges: [],
          waterNodes: [],
          waterEdges: [],
          viewMode: 'electric',
          season: 'summer',
          isSidebarOpen: true,
        },
        version: 1,
      })
    );
    localStorage.setItem(
      'elektroplaner-preferences-v1',
      JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
    );

    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () => Promise.resolve(),
      },
      configurable: true,
    });
  });

  await page.goto('/planer/');
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
    timeout: 30_000,
  });
  await expect(page.locator(NODE_SELECTOR)).toHaveCount(1);
}

test.describe('WCAG 4.1.3 Live-Regions auf /planer/', () => {
  test('Tastaturkürzel und Bearbeiten-Menü aktualisieren PlannerMessageSlot, No-Ops bleiben stumm', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Live-Region-Vertrag wird einmal im Desktop-Projekt (1440x900) geprüft.'
    );

    await seedPlannerWithBattery(page);

    const slot = page.getByTestId('planner-message-slot');
    await expect(slot).toHaveAttribute('role', 'status');
    await expect(slot).toHaveAttribute('aria-live', 'polite');

    // No-op: Strg+Z bei leerer Historie darf keine Statusmeldung erzeugen
    await page.keyboard.press('Control+z');
    await expect(slot).toHaveAttribute('data-empty', 'true');

    // Bauteil auf dem Canvas auswählen
    const batteryNode = page.locator('.react-flow__node-battery').first();
    await batteryNode.click();
    await expect(batteryNode).toHaveClass(/selected/);

    // Strg+C → kopieren
    await page.keyboard.press('Control+c');
    await expect(slot).toHaveAttribute('data-empty', 'false');
    await expect(slot).toContainText('1 Bauteil kopiert.');

    // Strg+V (zweimal hintereinander) → beide Male DOM-Textänderung
    await page.keyboard.press('Control+v');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(2);
    const firstPasteText = await slot.textContent();
    expect(firstPasteText).toContain('1 Bauteil eingefügt.');

    await page.keyboard.press('Control+v');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(3);
    const secondPasteText = await slot.textContent();
    expect(secondPasteText).toContain('1 Bauteil eingefügt.');
    expect(secondPasteText).not.toBe(firstPasteText);

    // Strg+D → duplizieren
    await page.keyboard.press('Control+d');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(4);
    await expect(slot).toContainText('1 Bauteil dupliziert.');

    // Strg+Z (zweimal hintereinander) → beide Male DOM-Textänderung
    await page.keyboard.press('Control+z');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(3);
    const firstUndoText = await slot.textContent();
    expect(firstUndoText).toContain('Letzte Änderung rückgängig gemacht.');

    await page.keyboard.press('Control+z');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(2);
    const secondUndoText = await slot.textContent();
    expect(secondUndoText).toContain('Letzte Änderung rückgängig gemacht.');
    expect(secondUndoText).not.toBe(firstUndoText);

    // Strg+Y → wiederholen
    await page.keyboard.press('Control+y');
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(3);
    await expect(slot).toContainText('Änderung wiederholt.');

    // Bearbeiten-Menü liefert identische Statusmeldungen
    const bearbeitenTrigger = page.getByRole('menuitem', { name: 'Bearbeiten' });
    await bearbeitenTrigger.click();
    await page.getByRole('menuitem', { name: /Rückgängig/ }).click();
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(2);
    await expect(slot).toContainText('Letzte Änderung rückgängig gemacht.');

    await bearbeitenTrigger.click();
    await page.getByRole('menuitem', { name: /Wiederholen/ }).click();
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(3);
    await expect(slot).toContainText('Änderung wiederholt.');

    await bearbeitenTrigger.click();
    await page.getByRole('menuitem', { name: /Einfügen/ }).click();
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(4);
    await expect(slot).toContainText('1 Bauteil eingefügt.');
  });

  test('BOMModal-Kopieraktionen nutzen lokale role="status"-Region im Dialog ohne Fokusverlust', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Live-Region-Vertrag wird einmal im Desktop-Projekt (1440x900) geprüft.'
    );

    await seedPlannerWithBattery(page);

    // Stückliste öffnen
    await page.getByRole('button', { name: 'Stückliste' }).click();
    const dialog = page.getByRole('dialog', { name: 'Stückliste' });
    await expect(dialog).toBeVisible();

    // PlannerMessageSlot ist während des offenen Dialogs ausgeblendet
    await expect(page.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');

    // Lokale persistente Status-Region im Dialog existiert vor dem Klick
    const bomStatus = dialog.getByTestId('bom-copy-status');
    await expect(bomStatus).toHaveAttribute('role', 'status');
    await expect(bomStatus).toHaveAttribute('aria-live', 'polite');
    await expect(bomStatus).toHaveAttribute('aria-atomic', 'true');
    await expect(bomStatus).toHaveText('');

    // Forum-Zusammenfassung kopieren
    const exportTrigger = dialog.getByTestId('bom-export-menu-trigger');
    await exportTrigger.click();
    const copyMdBtn = dialog.getByTestId('bom-copy-markdown');
    await copyMdBtn.click();
    await expect(bomStatus).toHaveText('Forum-Zusammenfassung in die Zwischenablage kopiert.');
    await expect(exportTrigger).toBeFocused();

    // JSON kopieren
    await exportTrigger.click();
    const copyJsonBtn = dialog.getByTestId('bom-copy-json');
    await copyJsonBtn.click();
    await expect(bomStatus).toHaveText('Stückliste als JSON in die Zwischenablage kopiert.');
    await expect(exportTrigger).toBeFocused();
  });

  test('Sidebar-Markenfilter und Suche aktualisieren lokale role="status"-Region ohne Fokusverlust oder PlannerMessageSlot', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Live-Region-Vertrag wird einmal im Desktop-Projekt (1440x900) geprüft.'
    );

    await seedPlannerWithBattery(page);

    const slot = page.getByTestId('planner-message-slot');
    const sidebarStatus = page.getByTestId('sidebar-filter-status');
    await expect(sidebarStatus).toHaveAttribute('role', 'status');
    await expect(sidebarStatus).toHaveAttribute('aria-live', 'polite');
    await expect(sidebarStatus).toHaveAttribute('aria-atomic', 'true');
    await expect(sidebarStatus).toHaveText('');

    const brandFilters = page.getByTestId('sidebar-brand-filters');
    const victronBtn = brandFilters.getByRole('button', { name: 'Victron' });
    await victronBtn.focus();
    await victronBtn.click();

    await expect(victronBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(victronBtn).toBeFocused();
    await expect(sidebarStatus).toHaveText(/^Filter Victron: \d+ Treffer\.$/);
    await expect(slot).toHaveAttribute('data-empty', 'true');

    const allBtn = brandFilters.getByRole('button', { name: 'Alle' });
    await allBtn.focus();
    await allBtn.click();

    await expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(allBtn).toBeFocused();
    await expect(sidebarStatus).toHaveText(/^Alle Hersteller: \d+ im Katalog\.$/);
    await expect(slot).toHaveAttribute('data-empty', 'true');

    // Suche wird nach 300 ms entprellt angekündigt
    const searchInput = page.getByTestId('sidebar-search');
    await searchInput.fill('Solar');
    await expect(sidebarStatus).toHaveText(/^Suche „Solar“: \d+ Treffer\.$/);
    await expect(searchInput).toBeFocused();
    await expect(slot).toHaveAttribute('data-empty', 'true');
  });
});
