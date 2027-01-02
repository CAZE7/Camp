import { expect, test, type Page } from '@playwright/test';

type ActiveElement = {
  testId: string | null;
  id: string | null;
  dataId: string | null;
  nodeId: string | null;
  handleId: string | null;
  className: string;
};

const NODE_SELECTOR = '.react-flow__node:not(.react-flow__node-backboneGroup)';

async function activeElement(page: Page): Promise<ActiveElement> {
  return page.evaluate(() => {
    const element = document.activeElement;
    return {
      testId: element?.getAttribute('data-testid') ?? null,
      id: element?.id ?? null,
      dataId: element?.getAttribute('data-id') ?? null,
      nodeId: element?.getAttribute('data-nodeid') ?? null,
      handleId: element?.getAttribute('data-handleid') ?? null,
      className: typeof element?.className === 'string' ? element.className : '',
    };
  });
}

async function focusSearchByTab(page: Page): Promise<void> {
  const search = page.getByTestId('sidebar-search');
  for (let index = 0; index < 120; index += 1) {
    if (await search.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Die Bauteilsuche war per Tab nicht erreichbar.');
}

async function focusSearchWithShiftTab(page: Page): Promise<void> {
  const search = page.getByTestId('sidebar-search');
  const brandFilterCount = await page.getByTestId('sidebar-brand-filters').getByRole('button').count();
  const maxSteps = Math.max(20, brandFilterCount + 6);
  for (let index = 0; index < maxSteps; index += 1) {
    if (await search.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Shift+Tab');
  }
  throw new Error('Von der Bauteilzeile führte Shift+Tab nicht zur Bauteilsuche.');
}

async function addByKeyboard(page: Page, query: string, componentType: string): Promise<void> {
  const search = page.getByTestId('sidebar-search');
  if (!(await search.evaluate((element) => element === document.activeElement))) {
    await focusSearchWithShiftTab(page);
  }

  const before = await page.locator(NODE_SELECTOR).count();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(query);
  await page.keyboard.press('Enter');

  const tile = page.locator(`[data-testid="sidebar-item"][data-component-type="${componentType}"]`).first();
  await expect(tile).toBeFocused();
  // B5: listbox/option ist bereits die richtige Semantik; der Fokus muss den
  // bislang hart falschen Auswahlzustand tatsächlich setzen.
  await expect(tile).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBe(before + 1);
  await expect(tile).toBeFocused();
  await expect(tile).toHaveAttribute('aria-selected', 'true');
}

async function focusByTab(
  page: Page,
  matches: (active: ActiveElement) => boolean,
  description: string,
  maxTabs = 240
): Promise<void> {
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press('Tab');
    if (matches(await activeElement(page))) return;
  }
  throw new Error(`Kein Tastaturfokus auf ${description} nach ${maxTabs} Tab-Schritten.`);
}

test.describe('Planer-Canvas: kompletter Mini-Plan nur per Tastatur', () => {
  test('Bauteile hinzufügen, verbinden, verschieben und löschen ohne Zeigeraktion', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Die Tastatur-Interaktion wird einmal im Desktop-Projekt geprüft.'
    );

    // Vorhandenes leeres Projekt und abgeschlossene Einführung: Das ist nur
    // die Test-Fixture; jede Planänderung danach erfolgt ausschließlich über
    // Tab, Eingabe, Pfeiltasten, Entf und Escape.
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem(
        'elektroplaner-planner-v1',
        JSON.stringify({
          state: {
            nodes: [],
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
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(0);
    await expect(page.getByTestId('sidebar-search')).toBeVisible();

    // Start at the document and reach the catalog by normal Tab navigation.
    await focusSearchByTab(page);
    await addByKeyboard(page, 'Batterie', 'battery');
    const batteryId = await page.locator('.react-flow__node-battery').getAttribute('data-id');
    expect(batteryId).toBeTruthy();

    await addByKeyboard(page, 'Sammelschiene', 'busbar');
    const busbars = page.locator('.react-flow__node-busbar');
    await expect(busbars).toHaveCount(1);
    const busbarId = await busbars.first().getAttribute('data-id');
    expect(busbarId).toBeTruthy();

    await addByKeyboard(page, 'Sammelschiene', 'busbar');
    await expect(busbars).toHaveCount(2);
    const removableBusbarId = await busbars.nth(1).getAttribute('data-id');
    expect(removableBusbarId).toBeTruthy();

    // Tab to the positive battery output; Enter selects the first endpoint.
    await focusByTab(
      page,
      (active) =>
        active.nodeId === batteryId && active.handleId === 'plus' && active.className.includes(' source'),
      'Batterie-Plus-Ausgang'
    );
    const batteryOutput = page.locator(
      `.react-flow__handle.source[data-nodeid="${batteryId}"][data-handleid="plus"]`
    );
    await expect(batteryOutput).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(batteryOutput).toHaveClass(/tap-connect-selected/);

    // Continue by Tab to the positive busbar input and complete the wire.
    await focusByTab(
      page,
      (active) =>
        active.nodeId === busbarId && active.handleId === 'plus' && active.className.includes(' target'),
      'Plus-Eingang der Sammelschiene'
    );
    const busbarInput = page.locator(
      `.react-flow__handle.target[data-nodeid="${busbarId}"][data-handleid="plus"]`
    );
    await page.keyboard.press('Enter');
    await expect.poll(() => page.locator('.react-flow__edge').count()).toBe(1);
    await expect(busbarInput).not.toHaveClass(/tap-connect-selected/);

    // Select the second, unconnected busbar by keyboard and move it with an
    // arrow key. This exercises React Flow's actual node keyboard handler.
    await focusByTab(
      page,
      (active) => active.dataId === removableBusbarId && active.className.includes('react-flow__node '),
      'zweite Sammelschiene'
    );
    const removableBusbar = page.locator(`.react-flow__node[data-id="${removableBusbarId}"]`);
    const positionBefore = await removableBusbar.evaluate((element) => element.style.transform);
    await page.keyboard.press('Enter');
    await expect(removableBusbar).toHaveClass(/selected/);
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => removableBusbar.evaluate((element) => element.style.transform))
      .not.toBe(positionBefore);

    // Bare `?` must not open the shortcut overlay (WCAG 2.2 SC 2.1.4).
    // `Strg + /` (`Control+/`) opens the help as a real keyboard dialog: focus
    // moves inside, Tab is trapped, and Escape returns focus to the selected
    // canvas object.
    const focusBeforeHelp = await page.evaluateHandle(() => document.activeElement);
    const help = page.getByRole('dialog', { name: 'Tastaturkürzel' });
    await page.keyboard.press('?');
    await expect(help).toBeHidden();
    await page.keyboard.press('Control+/');
    await expect(help).toBeVisible();
    const closeHelp = help.getByRole('button', { name: 'Tastaturkürzel schließen' });
    await expect(closeHelp).toBeFocused();
    await expect(help).toContainText('Verbindung beginnen oder abschließen');
    await expect(help).toContainText('Ausgewähltes Bauteil verschieben');
    const shortcutList = help.getByRole('region', { name: 'Liste der Tastaturkürzel' });
    await page.keyboard.press('Tab');
    await expect(shortcutList).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(closeHelp).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    expect(await page.evaluate((element) => document.activeElement === element, focusBeforeHelp)).toBe(true);
    await focusBeforeHelp.dispose();

    // Entf asks for confirmation. Confirm it from the keyboard and preserve
    // the connected two-node mini-plan.
    await page.keyboard.press('Delete');
    const confirmation = page.getByRole('dialog', { name: 'Bitte bestätigen' });
    await expect(confirmation).toBeVisible();
    await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await page.keyboard.press('Tab');
    const proceed = confirmation.getByRole('button', { name: 'Fortfahren' });
    await expect(proceed).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirmation).toBeHidden();
    await expect(removableBusbar).toHaveCount(0);
    await expect(page.locator(NODE_SELECTOR)).toHaveCount(2);
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  });

  test('Stromkreise- und Einlinien-Ansicht sperren Element-Bearbeitung im Menü und per Tastatur', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Die Ansichts-Sperre wird einmal im Desktop-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    // Load the Wochenend template from the onboarding wizard.
    await page.getByRole('button', { name: /Feste Vorlagen ansehen/i }).click();
    await page
      .getByRole('button', { name: /Wochenend/i })
      .first()
      .click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBeGreaterThan(2);
    const initialNodeCount = await page.locator(NODE_SELECTOR).count();

    // Switch to Stromkreise view and click a consumer row (which traces & selects the upstream circuit).
    await page.getByTestId('plan-view-circuits').click();
    await expect(page.getByTestId('circuit-table-view')).toBeVisible();
    const firstCircuitRow = page.locator('[data-testid^="circuit-row-"]').first();
    await expect(firstCircuitRow).toBeVisible();
    await firstCircuitRow.click();

    // Inspector must not expose multi-selection duplicate/delete buttons in Stromkreise.
    await expect(page.getByTestId('inspector-multi-duplicate')).toHaveCount(0);
    await expect(page.getByTestId('inspector-multi-delete')).toHaveCount(0);

    // Open Bearbeiten menu and verify all four element edit commands are disabled with German Detailplan hint.
    await page.getByTestId('menubar-bearbeiten').click();
    const editMenu = page.locator('.cad-menu[role="menu"]');
    await expect(editMenu).toBeVisible();

    for (const label of ['Duplizieren', 'Kopieren', 'Einfügen', 'Auswahl löschen']) {
      const item = editMenu.getByRole('menuitem', { name: new RegExp(label) });
      await expect(item).toBeDisabled();
      await expect(item).toContainText('Nur im Detailplan');
      await expect(item).toHaveAttribute('title', 'Nur im Detailplan verfügbar');
    }

    // Close menu and verify keyboard shortcuts perform no mutation and open no confirmation dialog.
    await page.keyboard.press('Escape');
    await expect(editMenu).toBeHidden();

    const confirmation = page.getByRole('dialog', { name: 'Bitte bestätigen' });
    for (const shortcut of ['Delete', 'Backspace', 'Control+d', 'Control+c', 'Control+v']) {
      await page.keyboard.press(shortcut);
      await expect(confirmation).toBeHidden();
    }

    // Switch to Einlinien view and verify shortcuts and Bearbeiten menu stay locked.
    await page.getByTestId('plan-view-single-line').click();
    await expect(page.getByTestId('circuit-table-view')).toBeHidden();
    for (const shortcut of ['Delete', 'Backspace', 'Control+d', 'Control+c', 'Control+v']) {
      await page.keyboard.press(shortcut);
      await expect(confirmation).toBeHidden();
    }

    await page.getByTestId('menubar-bearbeiten').click();
    await expect(editMenu).toBeVisible();
    for (const label of ['Duplizieren', 'Kopieren', 'Einfügen', 'Auswahl löschen']) {
      const item = editMenu.getByRole('menuitem', { name: new RegExp(label) });
      await expect(item).toBeDisabled();
      await expect(item).toContainText('Nur im Detailplan');
    }
    await page.keyboard.press('Escape');

    // Switch back to Detailplan: node count is intact and editing is restored.
    await page.getByTestId('plan-view-detail').click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBe(initialNodeCount);

    await page.locator(NODE_SELECTOR).first().click();
    await page.getByTestId('menubar-bearbeiten').click();
    await expect(editMenu.getByRole('menuitem', { name: /Duplizieren/ })).toBeEnabled();
    await expect(editMenu.getByRole('menuitem', { name: /Kopieren/ })).toBeEnabled();
    await expect(editMenu.getByRole('menuitem', { name: /Auswahl löschen/ })).toBeEnabled();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Delete');
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(confirmation).toBeHidden();
  });

  test('Canvas-Suche bleibt beim Sprung aus Stromkreise, beim Weiterschalten mit Enter und beim Rückwechsel erhalten', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Die Suche über Ansichts-Wechsel wird einmal im Desktop-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    // Load the Wochenend template from the onboarding wizard.
    await page.getByRole('button', { name: /Feste Vorlagen ansehen/i }).click();
    await page
      .getByRole('button', { name: /Wochenend/i })
      .first()
      .click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBeGreaterThan(2);

    // Switch to Stromkreise view and open canvas search with Ctrl+F.
    await page.getByTestId('plan-view-circuits').click();
    await expect(page.getByTestId('circuit-table-view')).toBeVisible();

    await page.keyboard.press('Control+f');
    const searchInput = page.getByTestId('canvas-search-input');
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toBeFocused();

    // Search for a term with multiple matches in Wochenend (e.g. 12V cables/components).
    await searchInput.fill('12V');
    const counter = page.getByTestId('canvas-search-counter');
    await expect(counter).toHaveText(/^1 \/ \d+$/);
    const totalMatches = Number((await counter.innerText()).split('/')[1]?.trim());
    expect(totalMatches).toBeGreaterThanOrEqual(2);

    // Press Enter to jump to the first match: switches to Detailplan while keeping search open and focused.
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('circuit-table-view')).toBeHidden();
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveValue('12V');
    await expect(searchInput).toBeFocused();
    await expect(counter).toHaveText(`1 / ${totalMatches}`);

    // Press Enter again to advance to the second match.
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`2 / ${totalMatches}`);
    await expect(searchInput).toBeFocused();

    // Click Stromkreise in PlanViewSwitch: search stays open and focus stays on PlanViewSwitch.
    const circuitsTab = page.getByTestId('plan-view-circuits');
    await circuitsTab.click();
    await expect(page.getByTestId('circuit-table-view')).toBeVisible();
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveValue('12V');
    await expect(counter).toHaveText(`2 / ${totalMatches}`);
    await expect(searchInput).not.toBeFocused();

    // Press Escape to close the search bar cleanly.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('canvas-search-bar')).toBeHidden();
  });

  test('Escape schließt nur offene Popover oder Menüleiste und bewahrt Auswahl, Kabelplan und Fokusmodus', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Die gestaffelte Escape-Schließung wird einmal im Desktop-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    // Load the Wochenend template so nodes, cables, Energiebilanz, and Kabelplan are available.
    await page.getByRole('button', { name: /Feste Vorlagen ansehen/i }).click();
    await page
      .getByRole('button', { name: /Wochenend/i })
      .first()
      .click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBeGreaterThan(2);

    // 1. Active node selection must survive Escape dismissal of Energiebilanz, Darstellung, and Menubar.
    const firstNode = page.locator(NODE_SELECTOR).first();
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);

    const metricsTrigger = page.getByRole('button', { name: /Energiebilanz/ });
    const metricsRegion = page.getByRole('region', { name: 'Energiebilanz' });
    await metricsTrigger.click();
    await expect(metricsRegion).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(metricsRegion).toBeHidden();
    await expect(metricsTrigger).toBeFocused();
    await expect(firstNode).toHaveClass(/selected/);

    const displayTrigger = page.getByTestId('canvas-display-options');
    await displayTrigger.click();
    await expect(displayTrigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(displayTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(displayTrigger).toBeFocused();
    await expect(firstNode).toHaveClass(/selected/);

    const dateiTrigger = page.getByTestId('menubar-datei');
    const openMenu = page.locator('.cad-menu[role="menu"]');
    await dateiTrigger.click();
    await expect(openMenu).toBeVisible();
    await dateiTrigger.focus();
    await page.keyboard.press('Escape');
    await expect(openMenu).toBeHidden();
    await expect(dateiTrigger).toBeFocused();
    await expect(firstNode).toHaveClass(/selected/);

    // Modal stacking: Control+/ over open Energiebilanz closes only the modal on first Escape,
    // then closes Energiebilanz on second Escape while still keeping node selection intact.
    await metricsTrigger.click();
    await expect(metricsRegion).toBeVisible();
    await page.keyboard.press('Control+/');
    const shortcutHelp = page.getByRole('dialog', { name: 'Tastaturkürzel' });
    await expect(shortcutHelp).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(shortcutHelp).toBeHidden();
    await expect(metricsRegion).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(metricsRegion).toBeHidden();
    await expect(firstNode).toHaveClass(/selected/);

    // 2. Open KabelplanDrawer must stay open when Escape closes Energiebilanz, Darstellung, or Menubar.
    await page.getByTestId('action-kabelplan').click();
    const kabelplanDrawer = page.getByTestId('kabelplan-drawer');
    await expect(kabelplanDrawer).toBeVisible();

    await metricsTrigger.click();
    await expect(metricsRegion).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(metricsRegion).toBeHidden();
    await expect(kabelplanDrawer).toBeVisible();

    await displayTrigger.click();
    await expect(displayTrigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(displayTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(kabelplanDrawer).toBeVisible();

    await dateiTrigger.click();
    await expect(openMenu).toBeVisible();
    await dateiTrigger.focus();
    await page.keyboard.press('Escape');
    await expect(openMenu).toBeHidden();
    await expect(kabelplanDrawer).toBeVisible();

    // Next Escape closes KabelplanDrawer itself.
    await page.keyboard.press('Escape');
    await expect(kabelplanDrawer).toBeHidden();

    // 3. Focus mode stays active when Escape closes a canvas overlay, and exits on the next Escape.
    await page.getByTestId('menubar-ansicht').click();
    await expect(openMenu).toBeVisible();
    await openMenu.getByRole('menuitemcheckbox', { name: 'Fokusmodus' }).click();
    const exitFocusBtn = page.getByRole('button', { name: 'Fokusmodus verlassen' });
    await expect(exitFocusBtn).toBeVisible();

    await firstNode.click({ button: 'right' });
    const contextMenu = page.getByRole('menu');
    await expect(contextMenu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(contextMenu).toBeHidden();
    await expect(exitFocusBtn).toBeVisible();

    // Next Escape exits focus mode.
    await page.keyboard.press('Escape');
    await expect(exitFocusBtn).toBeHidden();
  });

  test('Handy-Blätter (Katalog, Detail, Kabelplan) halten Tastaturfokus, schließen per Escape und geben Fokus zurück', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile-375',
      'Die mobilen Blatt-Fokusketten werden im 375x812-Handy-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem(
        'elektroplaner-preferences-v1',
        JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
      );
    });

    await page.goto('/planer/', { waitUntil: 'load' });
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-bottom-nav')).toBeVisible();

    // 1. Mobile Catalog: phone-add -> #component-search -> Escape -> phone-add
    const phoneAdd = page.getByTestId('phone-add');
    await expect(phoneAdd).toBeVisible();
    await phoneAdd.focus();
    await page.keyboard.press('Enter');

    const componentSearch = page.locator('#component-search');
    await expect(componentSearch).toBeVisible();
    await expect(componentSearch).toBeFocused();
    await expect(page.getByTestId('planner-bottom-nav')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
    await expect(page.getByTestId('phone-add')).toBeFocused();

    // 2. Mobile Inspector Detail: phone-part-* -> #inspector-panel -> Escape & Close -> phone-part-*
    const firstPart = page.locator('[data-testid^="phone-part-"]').first();
    await expect(firstPart).toBeVisible();
    const partTestId = await firstPart.getAttribute('data-testid');
    expect(partTestId).toBeTruthy();

    await firstPart.focus();
    await page.keyboard.press('Enter');
    const inspectorPanel = page.locator('#inspector-panel');
    await expect(inspectorPanel).toBeVisible();
    await expect(inspectorPanel).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
    await expect(page.getByTestId(partTestId!)).toBeFocused();

    await page.getByTestId(partTestId!).focus();
    await page.keyboard.press('Enter');
    await expect(inspectorPanel).toBeFocused();
    await page.getByRole('button', { name: 'Eigenschaften schließen' }).click();
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
    await expect(page.getByTestId(partTestId!)).toBeFocused();

    // 3. Mobile Kabelplan: Mehr -> action-kabelplan -> kabelplan-drawer -> LengthCellInput Escape -> Escape -> action-kabelplan
    await page.getByTestId('nav-tab-mehr').click();
    const kabelplanTrigger = page.getByTestId('action-kabelplan');
    await expect(kabelplanTrigger).toBeVisible();
    await kabelplanTrigger.focus();
    await page.keyboard.press('Enter');

    const kabelplanDrawer = page.getByTestId('kabelplan-drawer');
    await expect(kabelplanDrawer).toBeVisible();
    await expect(kabelplanDrawer).toBeFocused();

    // First Escape inside LengthCellInput cancels draft edit without closing the sheet
    const lengthInput = page.locator('[data-testid^="kabelplan-length-"]').first();
    if ((await lengthInput.count()) > 0) {
      await lengthInput.focus();
      await page.keyboard.press('Escape');
      await expect(kabelplanDrawer).toBeVisible();
    }

    // Subsequent Escape closes Mobile Kabelplan and restores focus to action-kabelplan
    await page.keyboard.press('Escape');
    await expect(kabelplanDrawer).toBeHidden();
    await expect(page.getByTestId('action-kabelplan')).toBeFocused();

    // Modal stacking: BOMModal over Mobile Kabelplan closes only the modal on Escape
    await page.getByTestId('action-kabelplan').focus();
    await page.keyboard.press('Enter');
    await expect(kabelplanDrawer).toBeFocused();

    await page.getByTestId('kabelplan-print-report').click();
    const bomDialog = page.locator('[role="dialog"][aria-modal="true"]');
    await expect(bomDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bomDialog).toBeHidden();
    await expect(kabelplanDrawer).toBeVisible();

    // Closing via kabelplan-close restores focus to action-kabelplan
    await page.getByTestId('kabelplan-close').click();
    await expect(kabelplanDrawer).toBeHidden();
    await expect(page.getByTestId('action-kabelplan')).toBeFocused();
  });

  test('Escape, Auswahl aufheben und Moduswechsel leeren .react-flow__node.selected ohne klebende Auswahl', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Die Auswahl-Synchronisation wird einmal im Desktop-Projekt geprüft.'
    );

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    await page.getByRole('button', { name: /Feste Vorlagen ansehen/i }).click();
    await page
      .getByRole('button', { name: /Wochenend/i })
      .first()
      .click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBeGreaterThan(2);

    const nodes = page.locator(NODE_SELECTOR);
    const firstNode = nodes.nth(0);
    const secondNode = nodes.nth(1);
    const selectedNodes = page.locator('.react-flow__node.selected');
    const inspector = page.getByTestId('inspector-panel');

    // 1. Escape after focusing action-focus-mode clears .selected and allows clean re-select & shift-click.
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);
    await expect(inspector).toBeVisible();

    await page.getByTestId('action-focus-mode').focus();
    await page.keyboard.press('Escape');
    await expect(selectedNodes).toHaveCount(0);
    await expect(firstNode).not.toHaveClass(/selected/);

    // Single-clicking the same node again re-selects it and repopulates the inspector.
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);
    await expect(inspector).toBeVisible();

    // Clear with Escape again, then Shift+click second node -> only second node is selected.
    await page.getByTestId('action-focus-mode').focus();
    await page.keyboard.press('Escape');
    await expect(selectedNodes).toHaveCount(0);

    await secondNode.click({ modifiers: ['Shift'] });
    await expect(selectedNodes).toHaveCount(1);
    await expect(secondNode).toHaveClass(/selected/);
    await expect(firstNode).not.toHaveClass(/selected/);

    // 2. Pane context menu "Auswahl aufheben" clears .selected and restores single-click + shift-click.
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);

    const pane = page.locator('.react-flow__pane');
    await pane.dispatchEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 600, clientY: 220 });
    const clearMenuItem = page.getByRole('menuitem', { name: 'Auswahl aufheben' });
    await expect(clearMenuItem).toBeVisible();
    await clearMenuItem.click();
    await expect(selectedNodes).toHaveCount(0);
    await expect(firstNode).not.toHaveClass(/selected/);

    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);
    await expect(inspector).toBeVisible();

    await pane.dispatchEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 600, clientY: 220 });
    await expect(clearMenuItem).toBeVisible();
    await clearMenuItem.click();
    await expect(selectedNodes).toHaveCount(0);

    await secondNode.click({ modifiers: ['Shift'] });
    await expect(selectedNodes).toHaveCount(1);
    await expect(secondNode).toHaveClass(/selected/);
    await expect(firstNode).not.toHaveClass(/selected/);

    // 3. Switching electric -> water -> electric leaves zero stale highlights and clean shift-click.
    await firstNode.click();
    await expect(firstNode).toHaveClass(/selected/);

    await page.getByRole('tab', { name: 'Wasser' }).click();
    await expect(selectedNodes).toHaveCount(0);

    await page.getByRole('tab', { name: 'Elektrik' }).click();
    await expect.poll(() => page.locator(NODE_SELECTOR).count()).toBeGreaterThan(2);
    await expect(selectedNodes).toHaveCount(0);
    await expect(firstNode).not.toHaveClass(/selected/);

    await secondNode.click({ modifiers: ['Shift'] });
    await expect(selectedNodes).toHaveCount(1);
    await expect(secondNode).toHaveClass(/selected/);
    await expect(firstNode).not.toHaveClass(/selected/);
  });

  test('Tablet-Inspector-Overlay (1024x768): Dialog-Semantik, inert-Isolation, keine verdeckten Tab-Stops, Modal-Stapelung und Escape-Fokus-Rückkehr', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'tablet-768',
      'Tablet-Inspector-Fokus-Regression läuft gezielt im Projekt tablet-768.'
    );

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem(
        'elektroplaner-preferences-v1',
        JSON.stringify({ state: { calculatedSolarWatts: 0, hasOnboarded: true }, version: 2 })
      );
    });

    await page.goto('/planer/');
    const shell = page.getByTestId('planner-shell');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    await expect(shell).toHaveAttribute('data-plan-settled', 'true', { timeout: 30_000 });

    const nodes = page.locator(NODE_SELECTOR);
    await expect.poll(() => nodes.count()).toBeGreaterThan(2);

    // Pick a hit-testable node closest to the center of the visible canvas surface
    // and retry via toPass so an ongoing initial fitView animation cannot move a
    // left-edge node (e.g. solar-1) underneath the sidebar between pick and click.
    const inspector = page.locator('#inspector-panel');
    const selectedNode: { id: string | null } = { id: null };
    await expect(async () => {
      const candidateId = await page.evaluate((selector) => {
        const surface = document.querySelector('[data-testid="planner-canvas-surface"]');
        if (!surface) return null;
        const sRect = surface.getBoundingClientRect();
        const surfaceCenterX = (sRect.left + sRect.right) / 2;
        const surfaceCenterY = (sRect.top + sRect.bottom) / 2;
        let bestId: string | null = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          if (
            cx <= sRect.left + 8 ||
            cx >= sRect.right - 8 ||
            cy <= sRect.top + 8 ||
            cy >= sRect.bottom - 8
          ) {
            continue;
          }
          const hit = document.elementFromPoint(cx, cy);
          if (hit && el.contains(hit)) {
            const id = el.getAttribute('data-id');
            if (!id) continue;
            const dist = Math.hypot(cx - surfaceCenterX, cy - surfaceCenterY);
            if (dist < bestDist) {
              bestDist = dist;
              bestId = id;
            }
          }
        }
        return bestId;
      }, NODE_SELECTOR);
      expect(candidateId).toBeTruthy();

      // Select the node to open the tablet 320px inspector slide-over.
      await page.locator(`.react-flow__node[data-id="${candidateId}"]`).click({ timeout: 5_000 });
      await expect(inspector).toBeVisible({ timeout: 5_000 });
      selectedNode.id = candidateId;
    }).toPass({ timeout: 30_000 });
    const targetNodeId = selectedNode.id;
    expect(targetNodeId).toBeTruthy();
    await expect(inspector).toHaveAttribute('role', 'dialog');
    await expect(inspector).toHaveAttribute('aria-modal', 'true');
    await expect(inspector).toHaveAttribute('tabindex', '-1');

    const heading = inspector.getByRole('heading', { level: 2, name: 'Eigenschaften' });
    await expect(heading).toBeVisible();
    const headingId = await heading.getAttribute('id');
    expect(headingId).toBeTruthy();
    await expect(inspector).toHaveAttribute('aria-labelledby', headingId!);

    // Obscured background regions behind inspector-backdrop must be inert + aria-hidden.
    await expect(page.getByTestId('planner-sidebar-slot')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('planner-sidebar-slot')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByTestId('planner-canvas-column')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('planner-canvas-column')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByTestId('planner-canvas-surface')).toHaveAttribute('inert', '');
    await expect(page.getByTestId('planner-canvas-surface')).toHaveAttribute('aria-hidden', 'true');

    // Focus must move inside #inspector-panel on open.
    const focusInsideInspector = await page.evaluate(() => {
      const panel = document.getElementById('inspector-panel');
      return Boolean(panel && document.activeElement && panel.contains(document.activeElement));
    });
    expect(focusInsideInspector).toBe(true);

    // Tabbing across controls must produce zero obscured Tab stops behind #inspector-panel.
    let obscuredStops = 0;
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press('Tab');
      const isObscured = await page.evaluate(() => {
        const active = document.activeElement;
        const panel = document.getElementById('inspector-panel');
        if (!(active instanceof HTMLElement) || !panel) return false;
        if (panel.contains(active)) return false;
        const inBg = Boolean(
          active.closest('[data-testid="planner-sidebar-slot"], [data-testid="planner-canvas-column"]')
        );
        if (inBg) return true;
        const aRect = active.getBoundingClientRect();
        const pRect = panel.getBoundingClientRect();
        if (aRect.width === 0 || aRect.height === 0) return false;
        const fullyCovered =
          aRect.left >= pRect.left &&
          aRect.right <= pRect.right &&
          aRect.top >= pRect.top &&
          aRect.bottom <= pRect.bottom;
        return fullyCovered;
      });
      if (isObscured) obscuredStops += 1;
    }
    expect(obscuredStops).toBe(0);

    // Modal stacking: opening a higher modal dialog above #inspector-panel must intercept Escape first.
    await page.getByRole('menuitem', { name: 'Hilfe' }).click();
    await page.getByRole('menuitem', { name: /Tastaturkürzel/i }).click();
    const shortcutDialog = page.locator('[role="dialog"][aria-modal="true"]:not(#inspector-panel)');
    await expect(shortcutDialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(shortcutDialog).toBeHidden();
    await expect(inspector).toBeVisible();

    // Subsequent Escape closes #inspector-panel, clears selection, removes inert, and restores focus.
    await page.keyboard.press('Escape');
    await expect(inspector).toBeHidden();
    await expect(page.locator('.react-flow__node.selected')).toHaveCount(0);
    await expect(page.getByTestId('planner-sidebar-slot')).not.toHaveAttribute('inert');
    await expect(page.getByTestId('planner-canvas-column')).not.toHaveAttribute('inert');
    await expect(page.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');

    const restoredToTriggerOrMain = await page.evaluate((nodeId) => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return false;
      if (active.id === 'main') return true;
      return Boolean(nodeId && active.closest(`.react-flow__node[data-id="${nodeId}"]`));
    }, targetNodeId);
    expect(restoredToTriggerOrMain).toBe(true);
  });
});
