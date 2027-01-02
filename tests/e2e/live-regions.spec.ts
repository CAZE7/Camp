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

    // Lokale persistente Status-Region im Dialog existiert vor dem Klick (zunächst sr-only)
    const bomStatus = dialog.getByTestId('bom-copy-status');
    await expect(bomStatus).toHaveAttribute('role', 'status');
    await expect(bomStatus).toHaveAttribute('aria-live', 'polite');
    await expect(bomStatus).toHaveAttribute('aria-atomic', 'true');
    await expect(bomStatus).toHaveText('');
    await expect(bomStatus).toHaveClass(/\bsr-only\b/);

    // Forum-Zusammenfassung kopieren -> sichtbare Bestätigungspille ohne Fokusverlust
    const exportTrigger = dialog.getByTestId('bom-export-menu-trigger');
    await exportTrigger.click();
    const copyMdBtn = dialog.getByTestId('bom-copy-markdown');
    await copyMdBtn.click();
    await expect(bomStatus).toHaveText('Forum-Zusammenfassung in die Zwischenablage kopiert.');
    await expect(bomStatus).not.toHaveClass(/\bsr-only\b/);
    const mdStatusBox = await bomStatus.boundingBox();
    expect(mdStatusBox).not.toBeNull();
    expect(mdStatusBox!.height).toBeGreaterThan(16);
    await expect(exportTrigger).toBeFocused();

    // JSON kopieren -> aktualisiert sichtbare Bestätigungspille
    await exportTrigger.click();
    const copyJsonBtn = dialog.getByTestId('bom-copy-json');
    await copyJsonBtn.click();
    await expect(bomStatus).toHaveText('Stückliste als JSON in die Zwischenablage kopiert.');
    await expect(bomStatus).not.toHaveClass(/\bsr-only\b/);
    await expect(exportTrigger).toBeFocused();

    // Nach 2,5 s kehrt bom-copy-status automatisch in sr-only zurück
    await expect(bomStatus).toHaveClass(/\bsr-only\b/, { timeout: 6_000 });
  });

  test('BOMModal: „Prüfung öffnen“ erscheint im gesperrten Zustand und öffnet Prüfung auf Desktop und Mobil', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
      'BOM-Prüfungs-CTA wird auf Desktop (1440px) und Mobil (375px) geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem(
        'elektroplaner-planner-v1',
        JSON.stringify({
          state: {
            nodes: [
              {
                id: 'bat-crit-1',
                type: 'battery',
                position: { x: 160, y: 160 },
                data: { label: 'Aufbaubatterie', capacity: 200 },
              },
              {
                id: 'inv-crit-1',
                type: 'inverter',
                position: { x: 460, y: 160 },
                data: { label: 'Wechselrichter', watts: 2000 },
              },
            ],
            edges: [
              {
                id: 'edge-crit-1',
                source: 'bat-crit-1',
                target: 'inv-crit-1',
                sourceHandle: 'plus',
                targetHandle: 'plus',
                type: 'cable',
                data: { length: 2, crossSection: 1.5, edgeDomain: 'DC_12V' },
              },
            ],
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
    });

    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    if (testInfo.project.name === 'mobile-375') {
      await page.getByTestId('nav-tab-mehr').click();
      await page.getByTestId('action-bom').click();
    } else {
      await page.getByRole('button', { name: 'Stückliste' }).click();
    }

    const dialog = page.getByRole('dialog', { name: 'Stückliste' });
    await expect(dialog).toBeVisible();

    const releaseStatus = dialog.getByTestId('bom-release-status');
    await expect(releaseStatus).toHaveAttribute('data-status', 'gesperrt');

    const openWarningsBtn = releaseStatus.getByTestId('bom-open-warnings');
    await expect(openWarningsBtn).toBeVisible();
    await expect(openWarningsBtn).toHaveText('Prüfung öffnen');
    const btnBox = await openWarningsBtn.boundingBox();
    expect(btnBox).not.toBeNull();
    expect(btnBox!.height).toBeGreaterThanOrEqual(44);

    // Kein horizontaler Überlauf im Dialog-Scrollbereich
    const hasOverflow = await dialog
      .getByTestId('bom-scroll-body')
      .evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(hasOverflow).toBe(false);

    await openWarningsBtn.click();
    await expect(dialog).not.toBeVisible();

    if (testInfo.project.name === 'mobile-375') {
      await expect(page.getByTestId('phone-check-verdict')).toBeVisible();
      await expect(page.getByTestId('nav-tab-pruefung')).toHaveAttribute('aria-current', 'page');
    } else {
      await expect(page.getByRole('dialog', { name: 'Planungsprüfung' })).toBeVisible();
    }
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

    const brandSelect = page.getByTestId('sidebar-brand-select');
    await brandSelect.focus();
    await brandSelect.selectOption('Victron Energy');

    await expect(brandSelect).toHaveValue('Victron Energy');
    await expect(brandSelect).toBeFocused();
    await expect(sidebarStatus).toHaveText(/^Filter Victron: \d+ Treffer\.$/);
    await expect(slot).toHaveAttribute('data-empty', 'true');

    await brandSelect.selectOption('');

    await expect(brandSelect).toHaveValue('');
    await expect(brandSelect).toBeFocused();
    await expect(sidebarStatus).toHaveText(/^Alle Hersteller: \d+ im Katalog\.$/);
    await expect(slot).toHaveAttribute('data-empty', 'true');

    // Suche wird nach 300 ms entprellt angekündigt
    const searchInput = page.getByTestId('sidebar-search');
    await searchInput.fill('Solar');
    await expect(sidebarStatus).toHaveText(/^Suche „Solar“: \d+ Treffer\.$/);
    await expect(searchInput).toBeFocused();
    await expect(slot).toHaveAttribute('data-empty', 'true');
  });

  test('SizingHandoffBar: Zielkabel-Select zeigt Fokus-Umriss, Verwerfen meldet Status und Fokus verlässt BODY', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Übergabe-Fokus- und Live-Region-Vertrag wird einmal im Desktop-Projekt (1440x900) geprüft.'
    );

    const seedWithCableHandoff = async () => {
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
                  data: { label: 'Aufbaubatterie', capacity: 200, nominalVoltage: 12 },
                },
                {
                  id: 'bus-e2e-1',
                  type: 'busbar',
                  position: { x: 460, y: 160 },
                  data: { label: 'Sammelschiene' },
                },
              ],
              edges: [
                {
                  id: 'edge-e2e-1',
                  source: 'bat-e2e-1',
                  target: 'bus-e2e-1',
                  type: 'cable',
                  data: { edgeDomain: 'DC_12V', crossSection: 10, fuseSize: 40 },
                },
              ],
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
          JSON.stringify({
            state: {
              calculatedSolarWatts: 0,
              hasOnboarded: true,
              sizingHandoff: {
                cable: {
                  currentA: 40,
                  lengthM: 2,
                  crossSectionMm2: 16,
                  fuseA: 50,
                  maxFuseA: 50,
                  voltageDropPercent: 1.2,
                  criterion: 'voltageDrop',
                  updatedAt: 1000,
                },
              },
            },
            version: 2,
          })
        );
      });

      await page.goto('/planer/');
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
        timeout: 30_000,
      });
      await expect(page.getByTestId('sizing-handoff-bar')).toBeVisible();
    };

    await seedWithCableHandoff();

    // 1. Zielkabel-Select nutzt NativeSelect mit sichtbarem Fokus-Umriss und >= 44 px Höhe
    const select = page.getByTestId('sizing-handoff-target-cable');
    await expect(select).toBeVisible();
    await expect(select).toHaveAttribute('data-slot', 'native-select');
    const selectBox = await select.boundingBox();
    expect(selectBox).not.toBeNull();
    expect(selectBox!.height).toBeGreaterThanOrEqual(44);

    // Fokus per Tastatur auslösen, damit :focus-visible aktiv ist
    const dismissBtn = page.getByTestId('sizing-handoff-dismiss');
    await dismissBtn.focus();
    await page.keyboard.press('Tab');
    await expect(select).toBeFocused();
    const outlineStyle = await select.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outlineStyle).not.toBe('none');

    // 2. Verwerfen per Enter meldet deutschen Status und stellt Fokus außerhalb von BODY wieder her
    await dismissBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('sizing-handoff-bar')).toHaveCount(0);

    const slot = page.getByTestId('planner-message-slot');
    await expect(slot).toHaveAttribute('data-empty', 'false');
    await expect(slot).toContainText('Rechner-Übergabe verworfen.');
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null)).not.toBe('BODY');

    // 3. Übernehmen per Enter stellt Fokus ebenfalls außerhalb von BODY wieder her
    await seedWithCableHandoff();
    const applyBtn = page.getByTestId('sizing-handoff-apply');
    await applyBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('sizing-handoff-bar')).toHaveCount(0);
    await expect(slot).toHaveAttribute('data-empty', 'false');
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null)).not.toBe('BODY');
  });

  test('PlannerMessageSlot: Schließen per Enter stellt Fokus auf Desktop und Mobil außerhalb von BODY wieder her', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
      'Fokus-Übergabe im PlannerMessageSlot wird auf Desktop (1440px) und Mobil (375px) geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem(
        'elektroplaner-preferences-v1',
        JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
      );
    });

    await page.goto('/planer/?template=kastenwagen');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    const slot = page.getByTestId('planner-message-slot');
    await expect(slot).toHaveAttribute('data-empty', 'false');

    const closeBtn = slot.getByRole('button', { name: 'Meldung schließen' });
    await expect(closeBtn).toBeVisible();
    await closeBtn.focus();
    await expect(closeBtn).toBeFocused();

    await page.keyboard.press('Enter');

    await expect(slot).toHaveAttribute('data-empty', 'true');
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null)).not.toBe('BODY');
  });

  test('Tastatur-Löschung stellt Fokus auf .de-canvas wieder her und meldet Status beim Löschen und Ausrichten', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Lösch-Fokus und Ausricht-Live-Region werden einmal im Desktop-Projekt (1440x900) geprüft.'
    );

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
                position: { x: 128, y: 128 },
                data: { label: 'Aufbaubatterie', capacity: 200 },
              },
              {
                id: 'cons-e2e-1',
                type: 'consumer',
                position: { x: 320, y: 272 },
                data: { label: 'Kühlbox', watts: 45, hours: 8 },
              },
              {
                id: 'cons-e2e-2',
                type: 'consumer',
                position: { x: 704, y: 176 },
                data: { label: 'LED-Licht', watts: 20, hours: 6 },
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
    });

    await page.goto('/planer/', { waitUntil: 'load' });
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(3);

    const slot = page.getByTestId('planner-message-slot');
    await expect(slot).toHaveAttribute('role', 'status');
    await expect(slot).toHaveAttribute('aria-live', 'polite');

    // 1. Drei Bauteile auswählen und über SelectionArrangeBar ausrichten + verteilen
    const batNode = page.locator('.react-flow__node[data-id="bat-e2e-1"]');
    const cons1Node = page.locator('.react-flow__node[data-id="cons-e2e-1"]');
    const cons2Node = page.locator('.react-flow__node[data-id="cons-e2e-2"]');

    await batNode.click();
    await cons1Node.click({ modifiers: ['Control'] });
    await cons2Node.click({ modifiers: ['Control'] });

    const alignTopBtn = page.getByTestId('arrange-align-top');
    await expect(alignTopBtn).toBeVisible();
    await alignTopBtn.click();
    await expect(slot).toHaveAttribute('data-empty', 'false');
    await expect(slot).toContainText('3 Bauteile oben ausgerichtet.');

    const distributeHorizontalBtn = page.getByTestId('arrange-distribute-horizontal');
    await distributeHorizontalBtn.click();
    await expect(slot).toContainText('3 Bauteile horizontal verteilt.');

    // Erneutes Ausrichten oben bei bereits ausgerichteten Bauteilen bleibt stumm (No-Op)
    await alignTopBtn.click();
    await expect(slot).toContainText('3 Bauteile horizontal verteilt.');

    // 2. Mehrfachauswahl aufheben, dann einzelnes Bauteil per Tastatur löschen -> Fokus landet auf .de-canvas[tabindex="-1"], nicht main#main
    await page.keyboard.press('Escape');
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(0);
    await cons2Node.click();
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(1);
    await expect(cons2Node).toHaveClass(/selected/);
    await cons2Node.focus();
    await expect(cons2Node).toBeFocused();

    await page.keyboard.press('Delete');
    const confirmation = page.getByRole('dialog', { name: 'Bitte bestätigen' });
    await expect(confirmation).toBeVisible();
    await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirmation.getByRole('button', { name: 'Fortfahren' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(confirmation).toBeHidden();
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(2);
    await expect(slot).toHaveAttribute('data-empty', 'false');
    const firstDeleteText = await slot.textContent();
    expect(firstDeleteText).toContain('1 Element gelöscht.');

    const canvas = page.locator('.de-canvas[tabindex="-1"]');
    await expect(canvas).toBeFocused();

    // 3. Zweite aufeinanderfolgende Löschung wechselt DOM-Text (NBSP) und hält Fokus auf .de-canvas
    await cons1Node.click();
    await expect(cons1Node).toHaveClass(/selected/);
    await cons1Node.focus();
    await page.keyboard.press('Delete');
    await expect(confirmation).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(confirmation).toBeHidden();
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(1);
    const secondDeleteText = await slot.textContent();
    expect(secondDeleteText).toContain('1 Element gelöscht.');
    expect(secondDeleteText).not.toBe(firstDeleteText);
    await expect(canvas).toBeFocused();
  });
});

test.describe('WCAG 2.4.3 & 4.1.3: Dach-Planer Tastatur-Löschung und Live-Region (/tools/dach/)', () => {
  test('Hinzufügen und Backspace-Löschung aktualisieren Status-Live-Region und halten Fokus außerhalb von BODY', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Dach-Planer Tastatur-Löschung wird im Desktop-Projekt (1440x900) geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });

    await page.goto('/tools/dach/', { waitUntil: 'load' });

    const placedNodes = page.locator('.react-flow-wrapper .react-flow__node.selectable');
    await expect(placedNodes).toHaveCount(1, { timeout: 30_000 });

    const status = page.getByTestId('dach-status-announcement');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveAttribute('aria-atomic', 'true');

    // Dachfenster per Button hinzufügen -> Live-Region meldet Label und neue Gesamtanzahl
    await page.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }).click();
    await expect(placedNodes).toHaveCount(2);
    await expect(status).toHaveText('Dachfenster wurde auf das Dach gesetzt. 2 Elemente auf dem Dach.');

    // Erstes platziertes Element auswählen und per Backspace löschen -> Fokus wechselt auf verbleibendes Element
    const firstNode = placedNodes.first();
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);
    await page.keyboard.press('Backspace');

    await expect(placedNodes).toHaveCount(1);
    await expect(status).toHaveText(/wurde entfernt\. Noch 1 Element auf dem Dach\.$/);
    await expect(placedNodes.first()).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null)).not.toBe('BODY');

    // Verbleibendes Element auswählen und per Backspace löschen -> Fokus wechselt auf Desktop-Sidebar, nicht BODY
    await placedNodes.first().click();
    await expect(placedNodes.first()).toHaveClass(/selected/);
    await page.keyboard.press('Backspace');

    await expect(placedNodes).toHaveCount(0);
    await expect(status).toHaveText(/wurde entfernt\. Keine Elemente mehr auf dem Dach\.$/);
    await expect(page.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' })).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? null)).not.toBe('BODY');
  });
});
