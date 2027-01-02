import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { addComponent, autoWire, dismissOnboarding, openMenubar, openPlanner } from './helpers';

async function expandLadeboosterDisclosures(page: Page): Promise<void> {
  for (const selector of ['details#vergleich-foren', 'details#vergleich-quellen']) {
    const disclosure = page.locator(selector);
    const isOpen = await disclosure.evaluate((el: HTMLDetailsElement) => el.open);
    if (!isOpen) {
      await disclosure.locator('summary').click();
    }
    await expect(disclosure).toHaveAttribute('open', '');
  }
}

/**
 * Automatisiertes Barrierefreiheits-Gate (ersetzt das frühere, händische
 * „Lighthouse 100 halten"-Versprechen durch einen erzwingbaren Check).
 *
 * Es wird der gebaute Static Export bewertet — also genau das, was auf
 * GitHub Pages ausgeliefert wird. Fail-Schwelle: Verstöße der Stufen
 * 'critical' und 'serious' (Impact-basiert, wcag2a/aa-Regelwerk). Leichtere
 * Stufen werden als Report geloggt, damit sie sichtbar bleiben, ohne den
 * Build wegen kosmetischer Hinweise zu blockieren.
 *
 * Der Planer-Canvas (React Flow) ist eine Editor-Oberfläche mit eigenem
 * Bedienmodell (DAG-Manipulation); er wird gezielt ausgeschlossen (Begründung
 * unten im Code), nicht pauschal.
 */

const PAGES: Array<{ path: string; name: string }> = [
  { path: '/', name: 'Startseite' },
  { path: '/tools/dach/', name: 'Dachplaner' },
  { path: '/tools/heizung/', name: 'Heizlast-Rechner' },
  { path: '/planer/', name: '12V-Planer (Anwendung)' },
  { path: '/elektrik-planung/', name: 'Elektrik-Wissensseite' },
  // Die inhaltsgetriebenen Seiten teilen sich ein Gerüst (`components/seo/`).
  // Sie stehen hier stellvertretend für die drei Seitentypen — Pillar,
  // Cluster mit Rechner, Vertrauensseite —, damit ein Fehler im Gerüst nicht
  // unbemerkt bleibt. Weitere Themen nutzen dieselben Bausteine.
  { path: '/camper-elektrik/', name: 'Elektrik-Pillar' },
  { path: '/camper-elektrik/kabelquerschnitt/', name: 'Kabelquerschnitt' },
  { path: '/camper-elektrik/ladebooster/', name: 'Ladebooster-Vergleich' },
  { path: '/rechner/spannungsabfall-12v/', name: 'Spannungsabfall-Rechner' },
  { path: '/rechner/solaranlage/', name: 'Solaranlagen-Rechner' },
  { path: '/ueber-12v-planer/', name: 'Über 12V-Planer' },
];

for (const { path, name } of PAGES) {
  test(`axe: ${name} (${path}) ohne kritische/schwere Verstöße`, async ({ page }) => {
    await page.goto(path);
    // Auf Inhalte warten statt auf die Uhr: axe soll das fertige DOM sehen.
    await expect(page.locator('body')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');

    if (path === '/camper-elektrik/ladebooster/') {
      await expandLadeboosterDisclosures(page);
    }

    const builder = new AxeBuilder({ page }).withTags([
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22aa',
    ]);

    if (path === '/planer/') {
      // Der React-Flow-Canvas ist eine Anwendung mit Zeiger-/Tastatur-Modell
      // (Pfeiltasten-Verschiebung, Verbindungsmodus) und kein Dokumenten-
      // Fließtext: axe-Regeln für Dokumentstruktur (z. B. 'region' pro
      // verschachteltem Node-Element) sind dort nicht das Bedienmodell.
      // Chrome installiert axe nur im Seiten-Kontext — der Ausschluss gilt
      // ausschließlich dem Editor-Canvas, nicht der restlichen Shell. Der
      // Canvas erhält einen eigenen Axe-Scan inkl. WCAG 2.2 Target Size in
      // `planner-canvas-a11y.spec.ts`.
      builder.exclude('.react-flow');
    }

    const results = await builder.analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    const minor = results.violations.filter((v) => v.impact === 'minor' || v.impact === 'moderate');

    if (minor.length > 0) {
      console.warn(
        `[a11y-Hinweise ${name}]`,
        minor.map((v) => `${v.id}: ${v.nodes.length} Stelle(n)`).join('; ')
      );
    }

    expect(
      blocking,
      blocking
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes.map((n) => String(n.target).slice(0, 120)).join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);
  });
}

/**
 * Barrierefreiheits-Gate der Blätter (M12).
 *
 * Der Durchlauf oben bewertet den Startzustand. Genau die Zustände, die in
 * dieser Runde umgebaut wurden — Katalog als Blatt, Eigenschaften als Blatt,
 * das `⋯`-Menü als Blatt —, waren bisher ungeprüft: Ein Blatt über der
 * Zeichenfläche ist eine eigene Ebene mit eigenen Fokus- und Kontrastfragen.
 * Geprüft wird auf dem Handy (dort sind es Blätter); ab 768 px sind dieselben
 * Bereiche Spalten bzw. Dropdowns und werden vom Startzustand erfasst.
 */
test.describe('axe: Planer-Blätter auf dem Handy', () => {
  for (const step of [
    { name: 'Bauteilkatalog-Ebene', open: 'nav-tab-bauteile', trigger: 'phone-add' },
    { name: 'Eigenschaften-Ebene', open: 'nav-tab-schaltplan', trigger: 'phone-open-detail' },
  ] as const) {
    test(`${step.name} ohne kritische/schwere Verstöße`, async ({ page }) => {
      const width = page.viewportSize()?.width ?? 0;
      test.skip(width >= 768, 'Blätter gibt es nur unter 768 px.');

      await page.goto('/planer/');
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      // Der Einführungsdialog liegt beim Erstbesuch über allem und fängt
      // Klicks ab — er ist selbst Teil der Startprüfung oben, hier geht es um
      // die Blätter dahinter.
      await dismissOnboarding(page);
      // Handy-Hülle (Spezifikation §5.2/§7): Die Ebene öffnet aus der Ansicht
      // heraus. Ein Fußziel schließt sie wieder — `aria-expanded` gibt es
      // deshalb nicht mehr; geprüft wird die sichtbare Ebene selbst.
      await page.getByTestId(step.open).click();
      const trigger = page.getByTestId(step.trigger);
      if (step.trigger === 'phone-open-detail') {
        // „Details“ ist ohne Auswahl absichtlich deaktiviert — erst ein
        // Bauteil setzen und in „Bauteile“ auswählen (Spec §7).
        if (!(await trigger.isEnabled().catch(() => false))) {
          await addComponent(page, 'battery');
          await page.getByTestId('nav-tab-bauteile').click();
          await page.getByTestId('phone-parts-list').getByRole('button').first().click();
          await page.getByTestId('nav-tab-schaltplan').click();
        }
        await expect(trigger).toBeEnabled();
        await trigger.click();
      } else if (await trigger.isVisible()) {
        await trigger.click();
      } else {
        // Leerer Plan: Der Einstieg heißt „Batterie hinzufügen“.
        await page.getByTestId('phone-add-battery').click();
      }
      await expect(
        page.getByTestId(step.trigger === 'phone-add' ? 'sidebar' : 'inspector-panel')
      ).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        // Wie oben: Der Editor-Canvas hat ein eigenes Bedienmodell.
        .exclude('.react-flow')
        .analyze();
      const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(blocking, blocking.map((v) => `${v.id} (${v.impact}): ${v.help}`).join('\n')).toEqual([]);
    });
  }

  test('Werkzeugmenü (⋯) ohne kritische/schwere Verstöße', async ({ page }) => {
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await dismissOnboarding(page);
    if (
      await page
        .getByTestId('nav-tab-mehr')
        .isVisible()
        .catch(() => false)
    ) {
      // Handy-Hülle: „Weitere Aktionen“ ist die Ansicht „Mehr“ (§6.4), kein
      // ⋯-Menü — und damit kein `role="menu"`.
      await page.getByTestId('nav-tab-mehr').click();
      await expect(page.getByTestId('planner-phone-view')).toBeVisible();
    } else {
      await page.getByTestId('action-more').click();
      await expect(page.getByRole('menu', { name: 'Weitere Aktionen' })).toBeVisible();
    }

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .exclude('.react-flow')
      .analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(blocking, blocking.map((v) => `${v.id} (${v.impact}): ${v.help}`).join('\n')).toEqual([]);
  });
});

test.describe('axe & Tastatur: Planer-Menüs und Kontextmenü', () => {
  async function openExamplePlanner(page: Page): Promise<void> {
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    const dialog = page.getByRole('dialog');
    await dialog
      .first()
      .waitFor({ state: 'visible', timeout: 8_000 })
      .catch(() => undefined);
    if ((await dialog.count()) > 0) {
      await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
    }
    await expect(page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first()).toBeVisible({
      timeout: 15_000,
    });
  }

  async function expectNoBlockingAxe(page: Page): Promise<void> {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('.react-flow')
      .analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(
      blocking,
      blocking
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
              .map((n) => String(n.target).slice(0, 120))
              .join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);
  }

  test('TemplateMenuButton, PlannerMenubar und OverflowMenu erfüllen ARIA-Rollen und Tastaturführung', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'Menüleiste und Desktop-Toolbar-Dropdowns sind ab 768 px aktiv.');

    await openExamplePlanner(page);

    // 1. TemplateMenuButton
    const templateTrigger = page.getByTestId('action-templates');
    await templateTrigger.click();
    const templateMenu = page.getByRole('menu', { name: 'Vorlage laden' });
    await expect(templateMenu).toBeVisible();
    await expectNoBlockingAxe(page);

    const examplesLink = templateMenu.getByTestId('toolbar-template-examples');
    await expect(examplesLink).toHaveAttribute('role', 'menuitem');
    await expect(examplesLink).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('ArrowUp');
    await expect(examplesLink).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(templateMenu).toBeHidden();
    await expect(templateTrigger).toBeFocused();

    // Tab schließt das Vorlagenmenü mit einem Tastendruck
    await templateTrigger.click();
    await expect(templateMenu).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(templateMenu).toBeHidden();

    // EBL-Assistent über das Vorlagenmenü öffnen und per Escape schließen: Fokus kehrt zu action-templates zurück
    await templateTrigger.click();
    await expect(templateMenu).toBeVisible();
    await templateMenu.getByTestId('toolbar-template-ebl-wizard').click();
    const eblDialog = page.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
    await expect(eblDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(eblDialog).toBeHidden();
    await expect(templateTrigger).toBeFocused();

    // 2. PlannerMenubar (Roving tabIndex, Pfeiltasten auf Leiste & im offenen Dropdown)
    const menubar = page.getByRole('menubar', { name: 'Hauptmenü des Planers' });
    const menubarTriggers = menubar.getByRole('menuitem');
    await expect(menubarTriggers).toHaveCount(7);
    await expect(menubar.locator('[role="menuitem"][tabindex="0"]')).toHaveCount(1);
    await expect(menubar.locator('[role="menuitem"][tabindex="-1"]')).toHaveCount(6);

    const projekteTrigger = page.getByTestId('menubar-projekte');
    const dateiTrigger = page.getByTestId('menubar-datei');
    const bearbeitenTrigger = page.getByTestId('menubar-bearbeiten');
    const ansichtTrigger = page.getByTestId('menubar-ansicht');
    const hilfeTrigger = page.getByTestId('menubar-hilfe');

    await projekteTrigger.focus();
    await page.keyboard.press('ArrowRight');
    await expect(dateiTrigger).toBeFocused();
    await expect(dateiTrigger).toHaveAttribute('tabindex', '0');
    await expect(projekteTrigger).toHaveAttribute('tabindex', '-1');

    await page.keyboard.press('End');
    await expect(hilfeTrigger).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(projekteTrigger).toBeFocused();
    await page.keyboard.press('Home');
    await expect(projekteTrigger).toBeFocused();

    // ArrowDown öffnet Datei auf dem ersten Eintrag; ArrowRight wechselt ins Nachbarmenü Bearbeiten
    await page.keyboard.press('ArrowRight');
    await expect(dateiTrigger).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const menubarDropdown = page.getByRole('menu', { name: 'Menü' });
    await expect(menubarDropdown).toBeVisible();
    await expect(dateiTrigger).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('ArrowRight');
    await expect(bearbeitenTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(menubarDropdown).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(dateiTrigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(menubarDropdown).toBeHidden();
    await expect(projekteTrigger).toBeFocused();

    // Ansicht enthält Standard- und menuitemcheckbox-Einträge; ArrowUp öffnet auf letztem Eintrag
    await ansichtTrigger.focus();
    await page.keyboard.press('ArrowUp');
    await expect(menubarDropdown).toBeVisible();
    await expectNoBlockingAxe(page);

    const allMenubarItems = menubarDropdown.locator(
      '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'
    );
    const checkboxes = menubarDropdown.getByRole('menuitemcheckbox');
    expect(await checkboxes.count()).toBeGreaterThan(0);
    await expect(checkboxes.first()).toHaveAttribute('aria-checked', /true|false/);
    await expect(allMenubarItems.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(allMenubarItems.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(allMenubarItems.nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menubarDropdown).toBeHidden();
    await expect(ansichtTrigger).toBeFocused();

    // Tab schließt das offene Menüleisten-Dropdown mit einem Tastendruck
    await page.keyboard.press('ArrowDown');
    await expect(menubarDropdown).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menubarDropdown).toBeHidden();

    // 3. OverflowMenu
    const moreTrigger = page.getByTestId('action-more');
    await moreTrigger.click();
    const overflowMenu = page.getByRole('menu', { name: 'Weitere Aktionen' });
    await expect(overflowMenu).toBeVisible();
    await expectNoBlockingAxe(page);
    expect(await overflowMenu.getByRole('menuitemcheckbox').count()).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(overflowMenu).toBeHidden();
    await expect(moreTrigger).toBeFocused();

    await moreTrigger.click();
    await expect(overflowMenu).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(overflowMenu).toBeHidden();
  });

  test('CanvasContextMenu ist barrierefrei, per Pfeiltasten navigierbar und schließt sofort mit Escape', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === 'touch-pixel5',
      'Auf Touch-Geräten öffnet das Kontextmenü per 500-ms-Long-Press statt contextmenu.'
    );
    await openExamplePlanner(page);

    const schaltplanTab = page.getByTestId('nav-tab-schaltplan');
    if (await schaltplanTab.isVisible().catch(() => false)) {
      await schaltplanTab.click();
    }

    const firstNode = page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first();
    await firstNode.dispatchEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 200,
    });

    const contextMenu = page.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
    await expect(contextMenu).toBeVisible();
    await expectNoBlockingAxe(page);

    const items = contextMenu.getByRole('menuitem');
    const enabledItems = contextMenu.locator('[role="menuitem"]:not(:disabled):not([aria-disabled="true"])');
    const itemCount = await items.count();
    expect(itemCount).toBeGreaterThanOrEqual(7);
    await expect(contextMenu.locator('[role="menuitem"][tabindex="-1"]')).toHaveCount(itemCount);
    await expect(enabledItems.first()).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(enabledItems.nth(1)).toBeFocused();

    // 2D-Pfeiltasten im Fein-verschieben-Kreuz (Links <-> Rechts)
    await page.keyboard.press('ArrowRight');
    await expect(enabledItems.nth(2)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(enabledItems.nth(1)).toBeFocused();

    await page.keyboard.press('End');
    await expect(enabledItems.last()).toBeFocused();

    await page.keyboard.press('Home');
    await expect(enabledItems.first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(contextMenu).toBeHidden();

    // Tab schließt das Kontextmenü mit einem Tastendruck
    await firstNode.dispatchEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 200,
    });
    await expect(contextMenu).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(contextMenu).toBeHidden();
  });

  test('SelectionArrangeBar nutzt Roving-tabIndex mit Pfeiltasten, Home und End', async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'SelectionArrangeBar wird auf Desktop/Tablet über Mehrfachauswahl getestet.');

    await openExamplePlanner(page);

    // Auf schmaleren Viewports (z. B. tablet-768) liegen Randknoten bei geöffneter
    // linker Sidebar außerhalb des sichtbaren Canvas-Ausschnitts; ein erzwungener
    // Klick auf nodes.nth(1) landet dann auf der Sidebar statt auf dem Knoten.
    const collapseSidebar = page.getByRole('button', { name: 'Linke Sidebar einklappen' });
    if (width < 1024 && (await collapseSidebar.isVisible().catch(() => false))) {
      await collapseSidebar.click();
      await expect(page.getByTestId('sidebar')).toBeHidden();
    }

    const paneBox = await page.locator('.react-flow').boundingBox();
    expect(paneBox).not.toBeNull();

    const nodes = page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)');
    const nodeCount = await nodes.count();
    expect(nodeCount).toBeGreaterThanOrEqual(2);

    const visibleIndices: number[] = [];
    for (let i = 0; i < nodeCount && visibleIndices.length < 2; i += 1) {
      const box = await nodes.nth(i).boundingBox();
      if (!box || !paneBox) continue;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      if (
        cx > paneBox.x + 24 &&
        cx < paneBox.x + paneBox.width - 24 &&
        cy > paneBox.y + 120 &&
        cy < paneBox.y + paneBox.height - 80
      ) {
        visibleIndices.push(i);
      }
    }
    expect(visibleIndices).toHaveLength(2);
    const [firstNodeIndex, secondNodeIndex] = visibleIndices;
    if (firstNodeIndex === undefined || secondNodeIndex === undefined) {
      throw new Error('Weniger als zwei sichtbare Knoten im Canvas gefunden.');
    }

    const inspectorBackdrop = page.getByTestId('inspector-backdrop');
    await nodes.nth(firstNodeIndex).click({ force: true });
    // Im Tablet-Slide-over-Bereich (768–1279 px) öffnet die erste Auswahl den
    // Inspector mit Backdrop über dem Canvas; erst schließen, damit der
    // Control+Klick auf den zweiten Knoten nicht vom Backdrop abgefangen wird.
    if (width < 1280) {
      await expect(inspectorBackdrop).toBeVisible();
      await inspectorBackdrop.click();
      await expect(inspectorBackdrop).toBeHidden();
    }

    await nodes.nth(secondNodeIndex).click({ modifiers: ['Control'], force: true });
    if (width < 1280) {
      await expect(inspectorBackdrop).toBeVisible();
      await inspectorBackdrop.click();
      await expect(inspectorBackdrop).toBeHidden();
    }

    const arrangeBar = page.getByTestId('selection-arrange-bar');
    await expect(arrangeBar).toBeVisible();
    await expectNoBlockingAxe(page);

    await expect(arrangeBar.locator('button[tabindex="0"]')).toHaveCount(1);
    await expect(arrangeBar.locator('button[tabindex="-1"]')).toHaveCount(7);

    const alignLeft = arrangeBar.getByTestId('arrange-align-left');
    const alignCenterX = arrangeBar.getByTestId('arrange-align-centerX');
    const alignBottom = arrangeBar.getByTestId('arrange-align-bottom');

    await alignLeft.focus();
    await page.keyboard.press('ArrowRight');
    await expect(alignCenterX).toBeFocused();
    await expect(alignCenterX).toHaveAttribute('tabindex', '0');

    await page.keyboard.press('End');
    await expect(alignBottom).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(alignLeft).toBeFocused();

    await page.keyboard.press('ArrowLeft');
    await expect(alignBottom).toBeFocused();

    await page.keyboard.press('Home');
    await expect(alignLeft).toBeFocused();
  });

  test('BOMModal-Scrollbereich ist per Tastatur fokussierbar, scrollbar und ohne kritische/schwere axe-Verstöße', async ({
    page,
  }) => {
    await openExamplePlanner(page);

    await openMenubar(page, 'datei');
    await page.getByTestId('action-bom').click();

    const dialog = page.getByRole('dialog', { name: 'Stückliste' });
    await expect(dialog).toBeVisible();
    await expectNoBlockingAxe(page);

    const scrollBody = dialog.getByTestId('bom-scroll-body');
    await expect(scrollBody).toHaveAttribute('tabindex', '0');
    await expect(scrollBody).toHaveAttribute('role', 'region');
    await expect(scrollBody).toHaveAttribute('aria-label', 'Inhalt der Stückliste');

    const closeButton = dialog.getByRole('button', { name: 'Dialog schließen' });
    await expect(closeButton).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(scrollBody).toBeFocused();

    const metrics = await scrollBody.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    expect(metrics.scrollTop).toBe(0);

    await page.keyboard.press('PageDown');
    await expect.poll(() => scrollBody.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('SharePlanModal-Vorschau ist per Tastatur scrollbar und Zwischenablage-Fallback ist beschriftet ohne axe-Verstöße', async ({
    page,
  }) => {
    await openExamplePlanner(page);

    await openMenubar(page, 'datei');
    await page.getByTestId('action-share-plan').click();

    const dialog = page.getByRole('dialog', { name: 'Teilen & Forum-Export' });
    await expect(dialog).toBeVisible();
    await expectNoBlockingAxe(page);

    const preview = dialog.getByTestId('share-markdown-preview');
    await expect(preview).toHaveAttribute('tabindex', '0');
    await expect(preview).toHaveAttribute('role', 'region');
    await expect(preview).toHaveAttribute('aria-labelledby', 'share-markdown-preview-label');

    await preview.focus();
    await expect(preview).toBeFocused();

    const metrics = await preview.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    expect(metrics.scrollTop).toBe(0);

    await page.keyboard.press('PageDown');
    await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: () => Promise.reject(new Error('Clipboard blocked in test')),
        },
        configurable: true,
      });
    });

    await dialog.getByTestId('share-copy-markdown').click();

    const fallbackTextarea = dialog.getByLabel('Alternativ zum manuellen Kopieren (bereits vorausgewählt):');
    await expect(fallbackTextarea).toBeVisible();
    await expect(fallbackTextarea).toHaveAttribute('data-testid', 'share-copy-fallback');
    await expect(fallbackTextarea).toHaveAttribute('readonly', '');
    await expectNoBlockingAxe(page);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('ShortcutOverlay-Scrollbereich ist bei 1280x600 per Tastatur fokussierbar, scrollbar und ohne axe-Verstöße', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'Desktop-Viewport 1280x600 wird nur in Desktop-Projekten geprüft.');

    await page.setViewportSize({ width: 1280, height: 600 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await openExamplePlanner(page);

    await page.keyboard.press('Control+/');

    const dialog = page.getByRole('dialog', { name: 'Tastaturkürzel' });
    await expect(dialog).toBeVisible();
    await expectNoBlockingAxe(page);

    const scrollRegion = dialog.getByRole('region', { name: 'Liste der Tastaturkürzel' });
    await expect(scrollRegion).toHaveAttribute('tabindex', '0');

    const closeButton = dialog.getByRole('button', { name: 'Tastaturkürzel schließen' });
    await expect(closeButton).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(scrollRegion).toBeFocused();

    const metrics = await scrollRegion.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    expect(metrics.scrollTop).toBe(0);

    await page.keyboard.press('PageDown');
    await expect.poll(() => scrollRegion.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await page.keyboard.press('Tab');
    await expect(closeButton).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test.describe('axe: Ladebooster-Vergleich im dunklen Schema', () => {
  test.use({ colorScheme: 'dark' });

  test('ohne kritische/schwere Verstöße', async ({ page }) => {
    await page.goto('/camper-elektrik/ladebooster/');
    await expect(page.locator('body')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
    await expandLadeboosterDisclosures(page);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious'
    );

    expect(
      blocking,
      blocking
        .map(
          (violation) =>
            `${violation.id} (${violation.impact}): ${violation.help}\n  → ${violation.nodes
              .map((node) => String(node.target).slice(0, 120))
              .join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);
  });
});

test.describe('Tastaturfokus: Planer-Overlays (WCAG 2.2 SC 2.4.3 / SC 4.1.2)', () => {
  test('AccessibleDialog fängt Shift+Tab vom Dialog-Container ein und hält Hintergrund inert', async ({
    page,
  }) => {
    await page.goto('/planer/');
    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Hintergrund ist inert, solange der Dialog offen ist.
    const backgroundInert = await page.evaluate(() => {
      const shell = document.querySelector('.planner-shell');
      return Boolean(shell?.closest('[inert]'));
    });
    expect(backgroundInert).toBe(true);

    // Fokus auf den Dialog-Container (tabIndex=-1) setzen und Shift+Tab drücken.
    await dialog.focus();
    await page.keyboard.press('Shift+Tab');

    const focusState = await dialog.evaluate((el) => ({
      inside: el.contains(document.activeElement),
      isContainer: document.activeElement === el,
      tag: document.activeElement?.tagName ?? '',
    }));
    expect(focusState.inside).toBe(true);
    expect(focusState.isContainer).toBe(false);
    expect(focusState.tag).not.toBe('BODY');
  });

  test('OnboardingWizard bewegt Fokus bei Ansichts-Wechsel auf die neue Überschrift', async ({ page }) => {
    await page.goto('/planer/');
    const dialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    const toTemplates = dialog.getByRole('button', { name: 'Feste Vorlagen ansehen' });
    await toTemplates.focus();
    await page.keyboard.press('Enter');

    const templatesHeading = dialog.getByRole('heading', { level: 3, name: 'Feste Vorlagen' });
    await expect(templatesHeading).toBeFocused();

    const backToConfig = dialog.getByRole('button', { name: 'Zurück zur Konfiguration' });
    await backToConfig.focus();
    await page.keyboard.press('Enter');

    const configHeading = dialog.getByRole('heading', { level: 3, name: '1. Fahrzeug & Spannung' });
    await expect(configHeading).toBeFocused();
  });

  test('ExpertPanel öffnet als Dialog, fängt Tab ein und gibt Fokus bei Escape zurück', async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'Das schwebende Fachwissen-FAB ist ab 768 px sichtbar.');

    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await dismissOnboarding(page);

    const fab = page.getByRole('button', { name: /^Hilfe & Fachwissen.*öffnen$/ });
    await expect(fab).toBeVisible();
    await fab.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByTestId('expert-panel-open');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await dialog.focus();
    await page.keyboard.press('Shift+Tab');
    const trappedAfterShiftTab = await dialog.evaluate(
      (el) => el.contains(document.activeElement) && document.activeElement !== el
    );
    expect(trappedAfterShiftTab).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Hilfe & Fachwissen.*öffnen$/ })).toBeFocused();
  });

  test('WarningCenter verknüpft aria-controls, fängt Tab ein und gibt Fokus bei Escape zurück', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'WarningCenter-Dialog sitzt in PlannerDashboard (ab 768 px).');

    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await dismissOnboarding(page);

    let trigger = page.getByRole('button', { name: /Planungsprüfung öffnen/ });
    if (!(await trigger.isVisible().catch(() => false))) {
      await addComponent(page, 'battery');
      await autoWire(page);
      trigger = page.getByRole('button', { name: /Planungsprüfung öffnen/ });
    }
    await expect(trigger).toBeVisible();
    const controlsId = await trigger.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();

    await trigger.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Planungsprüfung' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('id', controlsId!);

    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await dialog.focus();
    await page.keyboard.press('Shift+Tab');
    const trappedAfterShiftTab = await dialog.evaluate(
      (el) => el.contains(document.activeElement) && document.activeElement !== el
    );
    expect(trappedAfterShiftTab).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('Mobiles Fachwissen-Blatt öffnet als nicht-modales Blatt ohne inert auf Kopf/Fuß und gibt Fokus bei Escape zurück', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 768, 'Handy-Hülle gibt es nur unter 768 px.');

    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await dismissOnboarding(page);

    await page.getByTestId('nav-tab-mehr').click();
    const helpTrigger = page.getByRole('button', { name: /Hilfe & Fachwissen/ });
    await expect(helpTrigger).toBeVisible();
    await helpTrigger.focus();
    await page.keyboard.press('Enter');

    const sheet = page.getByTestId('expert-panel-open');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('role', 'region');
    await expect(sheet).not.toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('planner-bottom-nav')).not.toHaveAttribute('inert');
    await expect(page.getByTestId('planner-phone-header')).not.toHaveAttribute('inert');
    await expect(page.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');

    await expect.poll(() => sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(helpTrigger).toBeFocused();
  });
});

test.describe('axe & WCAG 2.2: Energiebilanz (Desktop & Mobil)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Schalter-Name, Zielgrößen, Abstand und Badge-Kontrast (${colorScheme})`, async ({ page }) => {
      // reducedMotion deaktiviert die 150-ms-transition-colors (globals.css),
      // damit axe-core nach Preset-Wechseln stets den Ruhezustand statt eines
      // Zwischenframes der Farbinterpolation misst.
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/planer/?template=kastenwagen');
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.react-flow__node').first()).toBeAttached({ timeout: 30_000 });

      const width = page.viewportSize()?.width ?? 0;
      let region = page.getByRole('region', { name: 'Energiebilanz' });

      if (width < 768) {
        await page.getByTestId('nav-tab-mehr').click();
        await page.getByTestId('phone-energy-balance').click();
        region = page.getByTestId('phone-energy-balance-sheet');
      } else {
        await page.getByRole('button', { name: /Energiebilanz/ }).click();
      }
      await expect(region).toBeVisible();

      // WCAG 2.2 SC 2.5.8: Zielgrößen >= 24x24 px für Reiseregion, Manuell-Toggle und Landstrom-Schalter
      const regionSelect = region.getByRole('combobox', { name: 'Reiseregion' });
      const regionSelectBox = await regionSelect.boundingBox();
      expect(regionSelectBox).not.toBeNull();
      expect(regionSelectBox!.width).toBeGreaterThanOrEqual(24);
      expect(regionSelectBox!.height).toBeGreaterThanOrEqual(24);

      const monthButtons = region
        .getByRole('group', { name: 'Jahresverlauf Januar bis Dezember' })
        .getByRole('button');
      expect(await monthButtons.count()).toBe(12);

      const manualToggle = region.getByRole('button', { name: 'Manuell' });
      await expect(manualToggle).toHaveAttribute('aria-expanded', 'false');
      const manualBox = await manualToggle.boundingBox();
      expect(manualBox).not.toBeNull();
      expect(manualBox!.width).toBeGreaterThanOrEqual(24);
      expect(manualBox!.height).toBeGreaterThanOrEqual(24);
      await manualToggle.click();
      const regionToggle = region.getByRole('button', { name: 'Region' });
      await expect(regionToggle).toHaveAttribute('aria-expanded', 'true');
      await regionToggle.click();
      await expect(manualToggle).toHaveAttribute('aria-expanded', 'false');

      // WCAG 2.2 SC 2.5.3 (sichtbarer Name im Accessible Name via aria-labelledby), SC 4.1.2 (eindeutiger Slider-Name) & SC 2.5.8 (Zielgröße + kein Überlappen mit #eb-shore-hours)
      const shoreSwitch = region.getByRole('switch', { name: 'Landstrom Aus', exact: true });
      await expect(shoreSwitch).toHaveAttribute('aria-labelledby', 'eb-shore-label eb-shore-switch-state');
      await expect(shoreSwitch).not.toHaveAttribute('aria-label');
      await expect(shoreSwitch).toHaveAttribute('aria-checked', 'false');
      await expect(shoreSwitch).toContainText('Aus');

      const shoreSlider = region.getByRole('slider', { name: 'Landstrom (h/Tag)', exact: true });
      await expect(shoreSlider).toBeDisabled();

      const switchBox = await shoreSwitch.boundingBox();
      const sliderBox = await shoreSlider.boundingBox();
      expect(switchBox).not.toBeNull();
      expect(sliderBox).not.toBeNull();
      expect(switchBox!.width).toBeGreaterThanOrEqual(24);
      expect(switchBox!.height).toBeGreaterThanOrEqual(24);
      expect(switchBox!.y + switchBox!.height).toBeLessThanOrEqual(sliderBox!.y);

      const shoreLabel = region.locator('label#eb-shore-label');
      await expect(shoreLabel).toHaveText('Landstrom');
      await shoreLabel.click();
      const activeShoreSwitch = region.getByRole('switch', { name: 'Landstrom Aktiv', exact: true });
      await expect(activeShoreSwitch).toHaveAttribute('aria-checked', 'true');
      await expect(activeShoreSwitch).toContainText('Aktiv');
      await expect(shoreSlider).toBeEnabled();

      await activeShoreSwitch.click();
      await expect(shoreSwitch).toHaveAttribute('aria-checked', 'false');
      await expect(shoreSwitch).toContainText('Aus');
      await expect(shoreSlider).toBeDisabled();

      const expectNoAxeViolations = async (label: string) => {
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .exclude('.react-flow')
          .analyze();
        const blocking = results.violations.filter(
          (v) => v.impact === 'critical' || v.impact === 'serious' || v.id === 'color-contrast'
        );
        expect(
          blocking,
          `[${colorScheme} / ${label}]\n` +
            blocking
              .map(
                (v) =>
                  `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes.map((n) => String(n.target).slice(0, 120)).join('\n  → ')}`
              )
              .join('\n')
        ).toEqual([]);
      };

      // Zustand 1: Selbsttragend (über Juni + Fahrzeit absichern)
      await region.getByTestId('eb-month-6').click();
      const netRow = region.getByTestId('eb-net-row');
      if (!(await netRow.textContent())?.includes('Selbsttragend')) {
        await region.locator('#eb-driving-hours').fill('6');
      }
      await expect(netRow).toContainText('Autarkie: Selbsttragend');
      await expectNoAxeViolations('self_sustaining');

      // Zustand 2: Defizit (Dezember Flachdach ohne Fahrt/Landstrom)
      await region.locator('#eb-driving-hours').fill('0');
      await region.getByTestId('eb-month-12').click();
      await expect(netRow).toContainText(/Autarkie: .* Tage/);
      await expectNoAxeViolations('deficit');
    });
  }
});

const FOCUS_VISIBILITY_ROUTES = [
  '/',
  '/beispiele/',
  '/guides/ausbau-fahrplan/',
  '/camper-elektrik/',
  '/heizung-daemmung/diesel-standheizung/',
] as const;

test.describe('Tastaturfokus: SiteHeader scroll-padding-top & Disclosure (WCAG 2.2 SC 2.4.11)', () => {
  test('berechnet scrollPaddingTop = 65px auf html im hellen Schema', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const scrollPaddingTop = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).scrollPaddingTop
    );
    expect(scrollPaddingTop).toBe('65px');
  });

  test('berechnet scrollPaddingTop = 65px auf html im dunklen Schema', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    const scrollPaddingTop = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).scrollPaddingTop
    );
    expect(scrollPaddingTop).toBe('65px');
  });

  test('setzt kein scrollPaddingTop auf /planer/ ohne sticky SiteHeader', async ({ page }) => {
    await page.goto('/planer/');
    const scrollPaddingTop = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).scrollPaddingTop
    );
    expect(scrollPaddingTop).toBe('auto');
  });

  for (const route of FOCUS_VISIBILITY_ROUTES) {
    test(`Shift+Tab vom Footer verdeckt keine fokussierten Elemente unter SiteHeader (${route})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(route);
      await expect(page.getByRole('banner')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();

      const lastFooterFocusable = page
        .getByRole('contentinfo')
        .locator('a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])')
        .last();
      await lastFooterFocusable.scrollIntoViewIfNeeded();
      await lastFooterFocusable.focus();

      const obscured: Array<{ label: string; top: number; headerBottom: number }> = [];
      let checked = 0;
      let reachedHeader = false;

      for (let step = 0; step < 150; step += 1) {
        await page.keyboard.press('Shift+Tab');
        const info = await page.evaluate(() => {
          const active = document.activeElement;
          const header = document.querySelector('header.sticky');
          if (!active || !header) return null;
          if (header.contains(active)) {
            return { inHeader: true, isBody: false, visible: false, top: 0, headerBottom: 0, label: '' };
          }
          if (active === document.body || active === document.documentElement) {
            return { inHeader: false, isBody: true, visible: false, top: 0, headerBottom: 0, label: '' };
          }
          const rect = active.getBoundingClientRect();
          const headerRect = header.getBoundingClientRect();
          const label =
            active.getAttribute('aria-label') || active.textContent?.trim().slice(0, 60) || active.tagName;
          return {
            inHeader: false,
            isBody: false,
            visible: rect.width > 0 && rect.height > 0,
            top: rect.top,
            headerBottom: headerRect.bottom,
            label,
          };
        });

        if (!info || info.isBody) break;
        if (info.inHeader) {
          reachedHeader = true;
          break;
        }
        if (info.visible) {
          checked += 1;
          if (info.top < info.headerBottom - 0.5) {
            obscured.push({ label: info.label, top: info.top, headerBottom: info.headerBottom });
          }
        }
      }

      expect(checked).toBeGreaterThan(0);
      expect(reachedHeader).toBe(true);
      expect(
        obscured,
        obscured
          .map((o) => `${o.label}: top=${o.top.toFixed(1)} < headerBottom=${o.headerBottom.toFixed(1)}`)
          .join('\n')
      ).toEqual([]);
    });
  }

  const HEIZUNG_BOTTOM_BAR_VIEWPORTS = [
    { name: 'Reflow 320x568', width: 320, height: 568, project: 'mobile-375' },
    { name: 'Mobile 375x812', width: 375, height: 812, project: 'mobile-375' },
    { name: 'Tablet 768x1024', width: 768, height: 1024, project: 'tablet-768' },
    { name: 'Tablet 1020x700', width: 1020, height: 700, project: 'tablet-768' },
  ] as const;

  for (const vp of HEIZUNG_BOTTOM_BAR_VIEWPORTS) {
    test(`Tab-Navigation auf /tools/heizung/ wird bei ${vp.name} nicht von heizung-mobile-summary-bar verdeckt`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== vp.project,
        `Heizungs-Summary-Bar-Prüfung für ${vp.name} läuft gezielt im Projekt ${vp.project}.`
      );

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/tools/heizung/', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeVisible();
      await expect(page.getByTestId('heizung-mobile-summary-bar')).toBeVisible();

      const firstMainFocusable = page
        .locator('#main')
        .locator(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])'
        )
        .filter({ visible: true })
        .first();
      await firstMainFocusable.focus();

      const obscured: Array<{ label: string; bottom: number; barTop: number }> = [];
      let checked = 0;

      for (let step = 0; step < 120; step += 1) {
        const info = await page.evaluate(() => {
          const active = document.activeElement;
          const bar = document.querySelector('[data-testid="heizung-mobile-summary-bar"]');
          const nav = document.querySelector('nav[data-mobile-bottom-nav]');
          if (!active || active === document.body || active === document.documentElement) {
            return { done: true, skip: false, bottom: 0, barTop: 0, label: '' };
          }
          if (!bar) {
            return { done: true, skip: false, bottom: 0, barTop: 0, label: '' };
          }
          if (bar.contains(active) || nav?.contains(active)) {
            return { done: false, skip: true, bottom: 0, barTop: 0, label: '' };
          }
          const barRect = bar.getBoundingClientRect();
          if (barRect.width === 0 || barRect.height === 0) {
            return { done: true, skip: false, bottom: 0, barTop: 0, label: '' };
          }
          const rect = active.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) {
            return { done: false, skip: true, bottom: 0, barTop: 0, label: '' };
          }
          const label =
            active.getAttribute('aria-label') || active.textContent?.trim().slice(0, 60) || active.tagName;
          return {
            done: false,
            skip: false,
            bottom: rect.bottom,
            barTop: barRect.top,
            label,
          };
        });

        if (info.done) break;
        if (!info.skip) {
          checked += 1;
          if (info.bottom > info.barTop + 0.5) {
            obscured.push({ label: info.label, bottom: info.bottom, barTop: info.barTop });
          }
        }
        await page.keyboard.press('Tab');
      }

      expect(checked).toBeGreaterThan(0);
      expect(
        obscured,
        obscured
          .map((o) => `${o.label}: bottom=${o.bottom.toFixed(1)} > barTop=${o.barTop.toFixed(1)}`)
          .join('\n')
      ).toEqual([]);
    });
  }

  test('setzt auf /tools/heizung/ am Desktop (1280x800) kein scrollPaddingBottom', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Desktop-Prüfung für scrollPaddingBottom läuft gezielt im Projekt desktop-1440.'
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tools/heizung/', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeVisible();
    const scrollPaddingBottom = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).scrollPaddingBottom
    );
    expect(scrollPaddingBottom).toBe('auto');
  });

  test('Mobilnavigation schließt mit Escape und gibt Fokus an den Menü-Toggle zurück', async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 768, 'Mobilnavigation ist nur unter 768 px (md) aktiv.');

    await page.goto('/');
    const toggle = page.getByRole('banner').locator('button[aria-controls="site-mobile-nav"]');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-label', 'Menü öffnen');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-controls', 'site-mobile-nav');

    await toggle.click();
    const mobileNav = page.locator('#site-mobile-nav');
    await expect(mobileNav).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-label', 'Menü schließen');

    await page.keyboard.press('Tab');
    await expect.poll(() => mobileNav.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(mobileNav).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-label', 'Menü öffnen');
    await expect(toggle).toBeFocused();
  });

  test('Tab hinter dem letzten Link der Mobilnavigation fokussiert <main> und schließt #site-mobile-nav', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 768, 'Mobilnavigation ist nur unter 768 px (md) aktiv.');

    await page.goto('/');
    const toggle = page.getByRole('banner').locator('button[aria-controls="site-mobile-nav"]');
    await toggle.click();

    const mobileNav = page.locator('#site-mobile-nav');
    await expect(mobileNav).toBeVisible();

    const lastLink = mobileNav.getByRole('link', { name: 'Planer öffnen' });
    await lastLink.focus();
    await expect(lastLink).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(mobileNav).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const focusedInMain = await page.evaluate(() => Boolean(document.activeElement?.closest('main')));
    expect(focusedInMain).toBe(true);
  });
});

test.describe('axe & Tastatur: CustomPresetManagerModal', () => {
  test('CustomPresetManagerModal erfüllt Fokus, Listbox-Semantik und axe-Gate leer und befüllt', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await dismissOnboarding(page);

    const width = page.viewportSize()?.width ?? 0;
    if (width < 768) {
      await page.getByTestId('nav-tab-bauteile').click();
      const phoneAdd = page.getByTestId('phone-add');
      if (await phoneAdd.isVisible()) {
        await phoneAdd.click();
      } else {
        await page.getByTestId('phone-add-battery').click();
      }
      await expect(page.getByTestId('sidebar')).toBeVisible();
    }

    const manageBtn = page.getByTestId('sidebar-manage-custom-presets');
    await manageBtn.scrollIntoViewIfNeeded();
    await manageBtn.click();

    const modal = page.getByTestId('custom-preset-manager-modal');
    await expect(modal).toBeVisible();

    // Initial focus must land on the first visible control, not the hidden file input
    await expect(page.getByTestId('custom-preset-import-btn')).toBeFocused();
    await expect(modal.getByRole('listbox')).toHaveCount(0);

    const expectNoBlockingModalAxe = async () => {
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .exclude('.react-flow')
        .analyze();
      const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(
        blocking,
        blocking
          .map(
            (v) =>
              `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                .map((n) => String(n.target).slice(0, 120))
                .join('\n  → ')}`
          )
          .join('\n')
      ).toEqual([]);
    };

    const isMobile = width < 768;
    const mobileNav = modal.getByTestId('custom-preset-mobile-nav');
    const listPane = modal.getByTestId('custom-preset-list-pane');
    const editorPane = modal.getByTestId('custom-preset-editor-pane');

    if (isMobile) {
      await page.setViewportSize({ width: 375, height: 667 });
      await expect(mobileNav).toBeVisible();
      await expect(editorPane).toBeVisible();
      await expect(listPane).toBeHidden();
      // Single-pane mobile editor must have adequate scroll height inside AccessibleDialog (375x667)
      const editorScrollBox = await modal.getByTestId('custom-preset-editor-scroll').boundingBox();
      expect(editorScrollBox).not.toBeNull();
      expect(editorScrollBox!.height).toBeGreaterThanOrEqual(240);
    } else {
      await expect(mobileNav).toBeHidden();
      await expect(listPane).toBeVisible();
      await expect(editorPane).toBeVisible();
    }

    // Empty state axe check
    await expectNoBlockingModalAxe();

    // Populate two presets and verify German comma decimal input + listbox semantics + arrow-key navigation
    await page.getByTestId('custom-preset-label').fill('Alpha 280Ah');
    const voltageInput = modal.getByLabel('Nennspannung (V)');
    await voltageInput.fill('12,8');
    await page.getByTestId('custom-preset-save').click();
    await expect(modal.getByRole('status')).toContainText('gespeichert');

    if (isMobile) {
      await modal.getByTestId('custom-preset-mobile-tab-list').click();
      await expect(listPane).toBeVisible();
      await expect(editorPane).toBeHidden();
    }

    await page.getByTestId('custom-preset-new').click();
    if (isMobile) {
      await expect(editorPane).toBeVisible();
      await expect(listPane).toBeHidden();
    }
    await page.getByTestId('custom-preset-label').fill('Beta 100Ah');
    await page.getByTestId('custom-preset-save').click();
    await expect(modal.getByRole('status')).toContainText('gespeichert');

    if (isMobile) {
      await modal.getByTestId('custom-preset-mobile-back').click();
      await expect(listPane).toBeVisible();
      await expect(editorPane).toBeHidden();
    }

    const listbox = modal.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    await expect(listbox).toBeVisible();
    const options = listbox.getByRole('option');
    await expect(options).toHaveCount(2);

    await options.first().focus();
    await expect(options.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(1)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(options.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(options.nth(1)).toBeFocused();

    // Populated state axe check
    await expectNoBlockingModalAxe();
  });
});

test.describe('axe & Tastatur: Dach-Planer Mobile-Sheet', () => {
  test('Dach-Planer Mobile-Sheet erfüllt Fokusreihenfolge, aria-controls, Escape und axe-Gate', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 1024, 'Das Dach-Planer Mobile-Sheet ist nur unter 1024 px aktiv.');

    await page.goto('/tools/dach/');
    const dock = page.getByTestId('dach-mobile-dock');
    await expect(dock).toBeVisible({ timeout: 30_000 });

    const canvasWrapper = page.locator('.react-flow-wrapper');
    const controls = page.locator('.react-flow__controls');
    await expect(canvasWrapper).not.toHaveAttribute('inert', /.*/);
    await expect(canvasWrapper).not.toHaveAttribute('aria-hidden', 'true');
    await expect(controls).toBeVisible();

    const componentsBtn = dock.getByRole('button', { name: /Bauteile/i });
    const editorBtn = dock.getByRole('button', { name: /Anpassen/i });
    const handoffBtn = dock.getByRole('button', { name: /\d+ W/i });

    await expect(componentsBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(componentsBtn).not.toHaveAttribute('aria-controls', /.+/);

    // 1. Sheet öffnen: Fokus geht ins Sheet, DOM-Reihenfolge Trigger -> Sheet, aria-controls gesetzt
    await componentsBtn.click();
    const sheet = page.getByTestId('dach-mobile-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('id', 'dach-mobile-sheet-panel');
    await expect(sheet).toHaveAttribute('tabindex', '0');
    await expect(componentsBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(componentsBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
    await expect(sheet).toBeFocused();

    // Canvas ist inert und aria-hidden, Zoom-Controls sind ausgeblendet
    await expect(canvasWrapper).toHaveAttribute('inert', '');
    await expect(canvasWrapper).toHaveAttribute('aria-hidden', 'true');
    await expect(controls).toHaveCount(0);

    const triggerPrecedesSheet = await dock.evaluate(() => {
      const sheetEl = document.querySelector('[data-testid="dach-mobile-sheet"]');
      const firstBtn = document.querySelector('[data-testid="dach-mobile-dock"] button');
      if (!sheetEl || !firstBtn) return false;
      return Boolean(firstBtn.compareDocumentPosition(sheetEl) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(triggerPrecedesSheet).toBe(true);

    // Tab ab dem offenen Sheet führt in die Bedienelemente innerhalb des Sheets
    await page.keyboard.press('Tab');
    await expect.poll(() => sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);

    // Keine verdeckten Canvas-Steuerelemente dürfen Fokus erhalten (WCAG 2.2 SC 2.4.11)
    const focusableCanvasControls = await page.evaluate(() => {
      const wrapper = document.querySelector('.react-flow-wrapper');
      if (!wrapper) return -1;
      const buttons = Array.from(wrapper.querySelectorAll<HTMLElement>('.react-flow__controls button'));
      return buttons.filter((btn) => {
        btn.focus();
        return document.activeElement === btn;
      }).length;
    });
    expect(focusableCanvasControls).toBe(0);

    // Axe-Check mit geöffnetem Mobile-Sheet (inkl. target-size ohne .react-flow__controls auszuschließen)
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('.react-flow__renderer')
      .analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(
      blocking,
      blocking
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes.map((n) => String(n.target).slice(0, 120)).join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);

    const targetSizeResults = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
    expect(targetSizeResults.violations).toEqual([]);

    // 2. Tab-Wechsel zu Anpassen: Fokus wechselt erneut ins Sheet, Escape kehrt zu Anpassen zurück
    await editorBtn.click();
    await expect(editorBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
    await expect(componentsBtn).not.toHaveAttribute('aria-controls', /.+/);
    await expect(sheet).toBeFocused();
    await expect(canvasWrapper).toHaveAttribute('inert', '');
    await expect(controls).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(editorBtn).toBeFocused();
    await expect(canvasWrapper).not.toHaveAttribute('inert', /.*/);
    await expect(canvasWrapper).not.toHaveAttribute('aria-hidden', 'true');
    await expect(controls).toBeVisible();

    // Nach Schließen sind alle 4 Canvas-Controls wieder ≥ 44×44 px groß (WCAG 2.2 SC 2.5.8)
    const restoredButtons = controls.locator('button');
    await expect(restoredButtons).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) {
      const box = await restoredButtons.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    // 3. Schließen-Button und addNode stellen Fokus jeweils auf Bauteile zurück
    await componentsBtn.click();
    await expect(sheet).toBeFocused();
    await expect(controls).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Unteres Panel schließen' }).click();
    await expect(sheet).toBeHidden();
    await expect(componentsBtn).toBeFocused();
    await expect(controls).toBeVisible();

    await componentsBtn.click();
    await expect(sheet).toBeFocused();
    await sheet.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }).click();
    await expect(sheet).toBeHidden();
    await expect(componentsBtn).toBeFocused();
    await expect(controls).toBeVisible();

    // Handoff-Tab öffnet ohne hängende aria-controls auf den anderen Buttons
    await handoffBtn.click();
    await expect(handoffBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
    await expect(sheet).toBeFocused();
    await expect(canvasWrapper).toHaveAttribute('inert', '');
    await expect(controls).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(handoffBtn).toBeFocused();
    await expect(canvasWrapper).not.toHaveAttribute('inert', /.*/);
    await expect(controls).toBeVisible();
  });

  test('Dach-Planer Mobile-Sheet sperrt verdeckte Canvas-Controls auch bei 320×568 und 375×812 (WCAG 2.2 SC 2.5.8 & 2.4.11)', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 1024, 'Das Dach-Planer Mobile-Sheet ist nur unter 1024 px aktiv.');

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/tools/dach/');
      const dock = page.getByTestId('dach-mobile-dock');
      await expect(dock).toBeVisible({ timeout: 30_000 });

      const canvasWrapper = page.locator('.react-flow-wrapper');
      const controls = page.locator('.react-flow__controls');
      await expect(controls).toBeVisible();

      await dock.getByRole('button', { name: /Bauteile/i }).click();
      const sheet = page.getByTestId('dach-mobile-sheet');
      await expect(sheet).toBeVisible();
      await expect(canvasWrapper).toHaveAttribute('inert', '');
      await expect(canvasWrapper).toHaveAttribute('aria-hidden', 'true');
      await expect(controls).toHaveCount(0);

      // Kein Element im inerten Canvas-Wrapper darf Fokus erhalten
      const canvasReceivedFocus = await page.evaluate(() => {
        const wrapper = document.querySelector('.react-flow-wrapper');
        if (!wrapper) return true;
        const focusables = wrapper.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        for (const el of focusables) {
          el.focus();
          if (wrapper.contains(document.activeElement)) {
            return true;
          }
        }
        return false;
      });
      expect(canvasReceivedFocus).toBe(false);

      // Keine axe target-size Verstöße ohne Ausschluss von .react-flow__controls
      const targetSizeResults = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
      expect(targetSizeResults.violations).toEqual([]);

      // Schließen stellt 44×44 px Controls wieder her
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(canvasWrapper).not.toHaveAttribute('inert', /.*/);
      await expect(controls).toBeVisible();
      const buttons = controls.locator('button');
      await expect(buttons).toHaveCount(4);
      for (let i = 0; i < 4; i += 1) {
        const box = await buttons.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    }
  });
});

test.describe('axe: Dach-Planer Warnlisten (WCAG 2.2 SC 1.3.1 & SC 4.1.3)', () => {
  test('Hinweis- und Überlappungslisten behalten Listensemantik innerhalb von role="alert" ohne axe-Verstöße', async ({
    page,
  }) => {
    // Ein Panel außerhalb der rechten Safe-Zone-Kante + zwei überlappende Panels
    // erzeugen deterministisch sowohl „Hinweise“ als auch „Überlappung“.
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'elektroplaner-dach-v1',
        JSON.stringify({
          version: 1,
          selectedVehicleId: 'ducato-l1h1',
          nodes: [
            {
              id: 'solar-1',
              type: 'roofSolar',
              position: { x: 40, y: 100 },
              width: 200,
              height: 120,
              data: { label: 'Solarpanel', watts: 200, width: 100, height: 60 },
            },
            {
              id: 'solar-overrun',
              type: 'roofSolar',
              position: { x: 110, y: 120 },
              width: 200,
              height: 120,
              data: { label: 'Solarpanel', watts: 200, width: 100, height: 60 },
            },
          ],
        })
      );
    });

    await page.goto('/tools/dach/');
    await expect(page.locator('body')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');

    const width = page.viewportSize()?.width ?? 0;

    let alertContainer;
    if (width < 1024) {
      const warningStrip = page.getByTestId('dach-mobile-warning-strip');
      await expect(warningStrip).toBeVisible({ timeout: 30_000 });
      await warningStrip.click();
      alertContainer = page.getByTestId('dach-mobile-sheet');
      await expect(alertContainer).toBeVisible();
    } else {
      alertContainer = page.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' });
    }

    const alerts = alertContainer.getByRole('alert');
    await expect(alerts).toHaveCount(2);

    const criticalAlert = alerts.filter({
      has: page.getByRole('heading', { level: 2, name: 'Hinweise' }),
    });
    const overlapAlert = alerts.filter({
      has: page.getByRole('heading', { level: 2, name: 'Überlappung' }),
    });

    await expect(criticalAlert).toHaveCount(1);
    await expect(overlapAlert).toHaveCount(1);

    for (const alertRegion of [criticalAlert, overlapAlert]) {
      const list = alertRegion.getByRole('list');
      await expect(list).toHaveCount(1);
      await expect(list).not.toHaveAttribute('role', 'alert');
      expect(await list.getByRole('listitem').count()).toBeGreaterThanOrEqual(1);
    }

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');

    expect(
      blocking,
      blocking
        .map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
              .map((n) => String(n.target).slice(0, 120))
              .join('\n  → ')}`
        )
        .join('\n')
    ).toEqual([]);
  });
});

test.describe('WCAG 2.2 SC 2.4.7 & SC 1.4.11: Dach-Planer Tastaturfokus auf Canvas-Nodes', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Auswählbare Dach-Nodes zeigen bei Tastaturfokus einen sichtbaren Fokusring (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/tools/dach/', { waitUntil: 'load' });

      const selectableNode = page.locator('.react-flow-wrapper .react-flow__node.selectable').first();
      await expect(selectableNode).toBeVisible({ timeout: 30_000 });

      let reachedSelectableNode = false;
      for (let step = 0; step < 80; step += 1) {
        await page.keyboard.press('Tab');
        reachedSelectableNode = await page.evaluate(
          () => document.activeElement?.matches('.react-flow__node.selectable') ?? false
        );
        if (reachedSelectableNode) break;
      }

      expect(reachedSelectableNode, `Kein auswählbarer Dach-Node per Tab erreichbar (${colorScheme})`).toBe(
        true
      );

      const focusStyle = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return null;
        const style = window.getComputedStyle(el);
        return {
          matchesSelectable: el.matches('.react-flow__node.selectable'),
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidthPx: Number.parseFloat(style.outlineWidth),
        };
      });

      expect(focusStyle).not.toBeNull();
      expect(
        focusStyle?.matchesSelectable,
        `Fokussiertes Element ist kein .react-flow__node.selectable (${colorScheme})`
      ).toBe(true);
      expect(focusStyle?.matchesFocusVisible, `Dach-Node :focus-visible inaktiv (${colorScheme})`).toBe(true);
      expect(focusStyle?.outlineStyle, `Dach-Node fehlender Fokusring (${colorScheme})`).toBe('solid');
      expect(
        focusStyle?.outlineWidthPx ?? 0,
        `Dach-Node Fokusring zu schmal (${colorScheme})`
      ).toBeGreaterThanOrEqual(3);
    });
  }
});

test.describe('axe & WCAG 2.2: Solaranlagen-Rechner Monatsbalken (SC 2.5.8 & SC 1.4.10)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Monatsbalken erfüllen 24x24 px Zielgröße ohne Seiten-Überlauf (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/rechner/solaranlage/');
      await expect(page.locator('body')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');

      const chart = page.getByTestId('solar-monthly-coverage');
      await expect(chart).toBeVisible();

      const monthButtons = chart.locator('button[data-month]');
      await expect(monthButtons).toHaveCount(12);

      const currentViewport = page.viewportSize() ?? { width: 1440, height: 900 };
      const viewports =
        currentViewport.width === 375 ? [{ width: 320, height: 568 }, currentViewport] : [currentViewport];

      for (const viewport of viewports) {
        if (viewport.width !== currentViewport.width || viewport.height !== currentViewport.height) {
          await page.setViewportSize(viewport);
        }
        await expect(chart).toBeVisible();

        const geometry = await page.evaluate(() => {
          const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
          const group = document.querySelector<HTMLElement>('[data-testid="solar-monthly-coverage"]');
          const wrapper = group?.parentElement ?? null;
          const wrapperOverflow = wrapper ? wrapper.scrollWidth - wrapper.clientWidth : 0;
          const buttons = Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              '[data-testid="solar-monthly-coverage"] button[data-month]'
            )
          ).map((btn) => {
            const rect = btn.getBoundingClientRect();
            return {
              month: btn.dataset.month ?? '',
              width: rect.width,
              height: rect.height,
            };
          });
          return { docOverflow, wrapperOverflow, buttons };
        });

        expect(
          geometry.docOverflow,
          `Kein horizontaler Dokument-Überlauf bei ${viewport.width}x${viewport.height}`
        ).toBeLessThanOrEqual(0);
        if (viewport.width >= 1024) {
          expect(
            geometry.wrapperOverflow,
            `Desktop ${viewport.width}x${viewport.height} zeigt alle 12 Monate ohne Scrollbalken`
          ).toBeLessThanOrEqual(0);
        }
        expect(geometry.buttons).toHaveLength(12);
        for (const btn of geometry.buttons) {
          expect(
            btn.width,
            `Monat ${btn.month} Breite >= 24 px bei ${viewport.width}x${viewport.height}`
          ).toBeGreaterThanOrEqual(24);
          expect(
            btn.height,
            `Monat ${btn.month} Höhe >= 24 px bei ${viewport.width}x${viewport.height}`
          ).toBeGreaterThanOrEqual(24);
        }

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(
          blocking,
          `[${colorScheme} / ${viewport.width}x${viewport.height}]\n` +
            blocking
              .map(
                (v) =>
                  `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                    .map((n) => String(n.target).slice(0, 120))
                    .join('\n  → ')}`
              )
              .join('\n')
        ).toEqual([]);
      }
    });
  }
});

test.describe('WCAG 2.2 SC 1.4.1: Inline-Links mit dauerhafter Unterstreichung', () => {
  const INLINE_LINK_CASES: ReadonlyArray<{
    path: string;
    label: string;
    linkName: string | RegExp;
  }> = [
    { path: '/', label: 'Startseite (Zur Guides-Übersicht)', linkName: 'Zur Guides-Übersicht' },
    { path: '/guides/', label: 'Guides-Übersicht (Zu den Rechnern)', linkName: 'Zu den Rechnern' },
    {
      path: '/beispiele/',
      label: 'Beispiele-Galerie (Passend dazu)',
      linkName: /Ladebooster|Kabelquerschnitt|Sicherungen/,
    },
    {
      path: '/camper-elektrik/',
      label: 'SEO-Seite TrustBlock (Über 12V-Planer)',
      linkName: 'Über 12V-Planer',
    },
    {
      path: '/rechner/spannungsabfall-12v/',
      label: 'Rechner-Seite TrustBlock (Über 12V-Planer)',
      linkName: 'Über 12V-Planer',
    },
  ];

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Inline-Links tragen im Ruhezustand eine Unterstreichung und sichtbaren Fokusring (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });

      for (const testCase of INLINE_LINK_CASES) {
        await page.goto(testCase.path, { waitUntil: 'load' });
        const main = page.getByRole('main');
        await expect(main).toBeVisible();

        const link =
          testCase.path === '/beispiele/'
            ? main.locator('p', { hasText: 'Passend dazu:' }).getByRole('link').first()
            : main.getByRole('link', { name: testCase.linkName }).first();

        await expect(link, `${testCase.label} (${colorScheme}) nicht gefunden`).toBeVisible();

        const restDecoration = await link.evaluate((el) => window.getComputedStyle(el).textDecorationLine);
        expect(
          restDecoration,
          `${testCase.label} (${colorScheme}): fehlende Unterstreichung im Ruhezustand`
        ).toContain('underline');

        // Tastaturmodalität aktivieren, damit Chromium :focus-visible anwendet
        await page.keyboard.press('Tab');
        await link.focus();
        await expect(link).toBeFocused();

        const focusStyle = await link.evaluate((el) => {
          const style = window.getComputedStyle(el);
          return {
            matchesFocusVisible: el.matches(':focus-visible'),
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
          };
        });
        expect(
          focusStyle.matchesFocusVisible,
          `${testCase.label} (${colorScheme}): :focus-visible inaktiv`
        ).toBe(true);
        expect(focusStyle.outlineStyle, `${testCase.label} (${colorScheme}): fehlender Fokusring`).not.toBe(
          'none'
        );
        expect(focusStyle.outlineWidth, `${testCase.label} (${colorScheme}): Fokusringbreite 0px`).not.toBe(
          '0px'
        );
      }
    });
  }
});

const CALCULATOR_SHELL_REFLOW_ROUTES = [
  '/rechner/spannungsabfall-12v/',
  '/camper-elektrik/kabelquerschnitt/',
  '/elektrik-planung/',
  '/rechner/ladebooster/',
  '/rechner/batteriekapazitaet/',
  '/rechner/solaranlage/',
  '/rechner/wechselrichter/',
] as const;

test.describe('Reflow bei 320x640 (WCAG 2.2 SC 1.4.10): CalculatorShell & SizingHandoffFooter', () => {
  for (const route of CALCULATOR_SHELL_REFLOW_ROUTES) {
    test(`kein horizontaler Überlauf und kein Ausbruch aus CalculatorShell (${route})`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'mobile-375',
        '320x640-Reflow wird einmalig im mobilen Projekt geprüft.'
      );

      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();

      const primaryCta = page
        .locator('main a[href="/planer/"]')
        .filter({ hasText: /Für Schaltplan-Kabel vormerken|In den Schaltplan übernehmen/ })
        .first();
      await expect(primaryCta).toBeVisible({ timeout: 15_000 });

      const metrics = await primaryCta.evaluate((ctaEl) => {
        const doc = document.documentElement;
        const panel = ctaEl.closest('[role="status"]');
        const shell = panel?.parentElement ?? null;
        const panelRect = panel?.getBoundingClientRect() ?? null;
        const shellRect = shell?.getBoundingClientRect() ?? null;
        const ctaRect = ctaEl.getBoundingClientRect();
        const arrowRect = ctaEl.querySelector('svg')?.getBoundingClientRect() ?? null;

        return {
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          panelRight: panelRect?.right ?? null,
          shellRight: shellRect?.right ?? null,
          ctaRight: ctaRect.right,
          ctaHeight: ctaRect.height,
          arrowWidth: arrowRect?.width ?? null,
        };
      });

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.panelRight).not.toBeNull();
      expect(metrics.shellRight).not.toBeNull();
      expect(metrics.panelRight!).toBeLessThanOrEqual(metrics.shellRight! + 0.5);
      expect(metrics.ctaRight).toBeLessThanOrEqual(metrics.panelRight! + 0.5);
      expect(metrics.ctaHeight).toBeGreaterThanOrEqual(44);
      expect(metrics.arrowWidth).not.toBeNull();
      expect(metrics.arrowWidth!).toBeGreaterThanOrEqual(15.5);
    });
  }
});

test.describe('Reflow bei 320x568 und 375x812 (WCAG 2.2 SC 1.4.10): Heizlast-Rechner InfoHint-Popovers', () => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
  ] as const) {
    test(`alle sechs InfoHint-Popovers bleiben bei ${viewport.width}x${viewport.height} im Viewport ohne Überlauf`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'mobile-375',
        'Mobile InfoHint-Reflow-Prüfung läuft einmalig im mobilen Projekt.'
      );

      await page.setViewportSize(viewport);
      await page.goto('/tools/heizung/', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeVisible();

      const advancedDisclosure = page.getByTestId('heizung-advanced-disclosure');
      if (!(await advancedDisclosure.evaluate((el: HTMLDetailsElement) => el.open))) {
        await advancedDisclosure.locator('> summary').click();
        await expect(advancedDisclosure).toHaveAttribute('open', '');
      }

      const infoHints = page.locator('details:has(> summary[aria-label^="Erklärung zu "])');
      await expect(infoHints).toHaveCount(6);

      for (let i = 0; i < 6; i += 1) {
        const hint = infoHints.nth(i);
        const summary = hint.locator('> summary');
        const panel = hint.locator('> div');
        const label = (await summary.getAttribute('aria-label')) ?? `InfoHint #${i + 1}`;

        await summary.scrollIntoViewIfNeeded();
        await summary.click();
        await expect(hint, `${label}: details sollte geöffnet sein`).toHaveAttribute('open', '');
        await expect(panel, `${label}: Popover-Panel sollte sichtbar sein`).toBeVisible();

        const metrics = await panel.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const doc = document.documentElement;
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            scrollWidth: doc.scrollWidth,
            clientWidth: doc.clientWidth,
          };
        });

        expect(metrics.left, `${label}: links abgeschnitten (${metrics.left}px)`).toBeGreaterThanOrEqual(0);
        expect(
          metrics.right,
          `${label}: rechts abgeschnitten (${metrics.right}px > ${viewport.width}px)`
        ).toBeLessThanOrEqual(viewport.width + 0.5);
        expect(metrics.top, `${label}: oben abgeschnitten (${metrics.top}px)`).toBeGreaterThanOrEqual(0);
        expect(
          metrics.bottom,
          `${label}: unten abgeschnitten (${metrics.bottom}px > ${viewport.height}px)`
        ).toBeLessThanOrEqual(viewport.height + 0.5);
        expect(
          metrics.scrollWidth,
          `${label}: horizontaler Dokumentüberlauf (${metrics.scrollWidth}px > ${metrics.clientWidth}px)`
        ).toBeLessThanOrEqual(metrics.clientWidth);

        await page.keyboard.press('Escape');
        await expect(hint, `${label}: Escape sollte Popover schließen`).not.toHaveAttribute('open', '');
        await expect(summary, `${label}: Fokus sollte nach Escape auf summary zurückkehren`).toBeFocused();
      }
    });
  }
});

test.describe('WCAG 2.2 SC 1.4.11: Formular-Bedienkanten im Planer (≥ 3:1 Kontrast)', () => {
  async function measureBorderContrast(
    page: Page,
    selector: string
  ): Promise<{
    borderColor: string;
    innerBg: string;
    outerBg: string;
    ratioVsInner: number;
    ratioVsOuter: number;
  }> {
    return page.evaluate((sel) => {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) throw new Error(`Element nicht gefunden: ${sel}`);

      type Rgba = { r: number; g: number; b: number; a: number };

      const parseColor = (raw: string): Rgba => {
        const match = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (!match) throw new Error(`Unbekanntes Farbformat: ${raw}`);
        return {
          r: Number(match[1]),
          g: Number(match[2]),
          b: Number(match[3]),
          a: match[4] !== undefined ? Number(match[4]) : 1,
        };
      };

      const blendOver = (fg: Rgba, bg: Rgba): Rgba => {
        const a = fg.a + bg.a * (1 - fg.a);
        if (a === 0) return { r: 255, g: 255, b: 255, a: 0 };
        return {
          r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
          g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
          b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
          a,
        };
      };

      const effectiveBackground = (start: HTMLElement | null): Rgba => {
        const layers: Rgba[] = [];
        let cur: HTMLElement | null = start;
        while (cur) {
          const bg = parseColor(window.getComputedStyle(cur).backgroundColor);
          if (bg.a > 0) {
            layers.push(bg);
            if (bg.a >= 0.999) break;
          }
          cur = cur.parentElement;
        }
        let acc: Rgba = { r: 255, g: 255, b: 255, a: 1 };
        for (let i = layers.length - 1; i >= 0; i -= 1) {
          const layer = layers[i];
          if (layer) acc = blendOver(layer, acc);
        }
        return acc;
      };

      const luminance = (c: Rgba): number => {
        const channel = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
      };

      const contrast = (a: Rgba, b: Rgba): number => {
        const la = luminance(a);
        const lb = luminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
      };

      const style = window.getComputedStyle(el);
      const borderRaw = parseColor(style.borderTopColor);
      const innerBg = effectiveBackground(el);
      const outerBg = effectiveBackground(el.parentElement);
      const borderOnInner = blendOver(borderRaw, innerBg);
      const borderOnOuter = blendOver(borderRaw, outerBg);

      return {
        borderColor: style.borderTopColor,
        innerBg: `rgb(${Math.round(innerBg.r)}, ${Math.round(innerBg.g)}, ${Math.round(innerBg.b)})`,
        outerBg: `rgb(${Math.round(outerBg.r)}, ${Math.round(outerBg.g)}, ${Math.round(outerBg.b)})`,
        ratioVsInner: contrast(borderOnInner, innerBg),
        ratioVsOuter: contrast(borderOnOuter, outerBg),
      };
    }, selector);
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Formular-Rahmen auf /planer/?plan=default erreichen ≥ 3:1 Kontrast (${colorScheme})`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440',
        'Desktop-Inspektor und Sidebar werden im Desktop-Projekt bei 1280x800 geprüft.'
      );

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/planer/?plan=default', { waitUntil: 'load' });
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
        timeout: 30_000,
      });

      // Onboarding-Dialog schließen, ohne den geladenen Standardplan zu leeren
      const dialog = page.getByRole('dialog');
      if ((await dialog.count()) > 0 && (await dialog.first().isVisible())) {
        await dialog.first().getByRole('button', { name: 'Dialog schließen' }).click();
        await expect(dialog).toHaveCount(0);
      }

      // Falls der rechte Inspector eingeklappt ist, aufklappen
      const vehicleSelect = page.getByTestId('inspector-vehicle-select');
      if (!(await vehicleSelect.isVisible().catch(() => false))) {
        const expandInspector = page.locator('button[aria-controls="inspector-panel"]');
        if (await expandInspector.isVisible().catch(() => false)) {
          await expandInspector.click();
        }
      }

      // 1. Sidebar-Suchfeld, Hersteller-Filter und Fahrzeug-Auswahl im Idle-Inspektor
      for (const control of [
        { label: 'sidebar-search', selector: '[data-testid="sidebar-search"]' },
        { label: 'sidebar-brand-select', selector: '[data-testid="sidebar-brand-select"]' },
        { label: 'inspector-vehicle-select', selector: '[data-testid="inspector-vehicle-select"]' },
      ]) {
        await expect(page.locator(control.selector)).toBeVisible();
        const m = await measureBorderContrast(page, control.selector);
        expect(
          m.ratioVsOuter,
          `[${colorScheme}] ${control.label} Rahmen (${m.borderColor}) gegen Umfeld (${m.outerBg})`
        ).toBeGreaterThanOrEqual(3);
        expect(
          m.ratioVsInner,
          `[${colorScheme}] ${control.label} Rahmen (${m.borderColor}) gegen Fläche (${m.innerBg})`
        ).toBeGreaterThanOrEqual(3);
      }

      // 2. Bauteil auswählen -> Bezeichnungsfeld im Inspector prüfen
      const firstNode = page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first();
      await expect(firstNode).toBeVisible();
      await firstNode.click({ force: true });

      const labelInput = page.locator('[data-testid="inspector-panel"] input[placeholder="Bezeichnung"]');
      await expect(labelInput).toBeVisible();
      const labelMetrics = await measureBorderContrast(
        page,
        '[data-testid="inspector-panel"] input[placeholder="Bezeichnung"]'
      );
      expect(
        labelMetrics.ratioVsOuter,
        `[${colorScheme}] Node-Bezeichnung Rahmen (${labelMetrics.borderColor}) gegen Umfeld (${labelMetrics.outerBg})`
      ).toBeGreaterThanOrEqual(3);

      // 3. Leitung auswählen -> RadioCardOption (Verbindlichkeit: unselektiert + selektiert)
      const firstEdge = page.locator('.react-flow__edge-interaction').first();
      await expect(firstEdge).toBeAttached();
      await firstEdge.dispatchEvent('click');

      const routingSectionToggle = page
        .getByTestId('inspector-panel')
        .getByText('Automatik & Routing')
        .first();
      await expect(routingSectionToggle).toBeVisible();
      await routingSectionToggle.click();

      const intentSelected = page.locator('[data-testid^="edge-intent-"][aria-checked="true"]').first();
      const intentUnselected = page.locator('[data-testid^="edge-intent-"][aria-checked="false"]').first();
      await expect(intentSelected).toBeVisible();
      await expect(intentUnselected).toBeVisible();

      for (const radio of [
        {
          label: 'edge-intent (selektiert)',
          selector: '[data-testid^="edge-intent-"][aria-checked="true"]',
        },
        {
          label: 'edge-intent (unselektiert)',
          selector: '[data-testid^="edge-intent-"][aria-checked="false"]',
        },
      ]) {
        const m = await measureBorderContrast(page, radio.selector);
        expect(
          m.ratioVsOuter,
          `[${colorScheme}] ${radio.label} Rahmen (${m.borderColor}) gegen Umfeld (${m.outerBg})`
        ).toBeGreaterThanOrEqual(3);
        expect(
          m.ratioVsInner,
          `[${colorScheme}] ${radio.label} Rahmen (${m.borderColor}) gegen Fläche (${m.innerBg})`
        ).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

test.describe('WCAG 2.2 SC 3.3.1 / 1.4.10: BoundedField-Fehlermeldungen auf /tools/heizung/ ohne Überlappung', () => {
  const BOUNDED_FIELDS = [
    { id: 'temp-inside', label: 'Innentemperatur', invalidValue: '999' },
    { id: 'temp-outside', label: 'Außentemperatur', invalidValue: '999' },
    { id: 'window-area', label: 'Fensterfläche', invalidValue: '99' },
    { id: 'insulation-coverage', label: 'Abdeckungsgrad der Dämmung', invalidValue: '999' },
  ] as const;

  const VIEWPORTS = [
    { name: 'Desktop 1280x800', width: 1280, height: 800, project: 'desktop-1440' },
    { name: 'Mobile 375x812', width: 375, height: 812, project: 'mobile-375' },
    { name: 'Reflow 320x568', width: 320, height: 568, project: 'mobile-375' },
  ] as const;

  for (const vp of VIEWPORTS) {
    test(`alle vier BoundedField-Fehlermeldungen überlappen bei ${vp.name} keinen StepperSlider und erzeugen keinen Überlauf`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== vp.project,
        `BoundedField-Überlappungsprüfung für ${vp.name} läuft gezielt im Projekt ${vp.project}.`
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/tools/heizung/', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeVisible();

      const advancedDisclosure = page.getByTestId('heizung-advanced-disclosure');
      if (!(await advancedDisclosure.evaluate((el: HTMLDetailsElement) => el.open))) {
        await advancedDisclosure.locator('> summary').click();
        await expect(advancedDisclosure).toHaveAttribute('open', '');
      }

      for (const field of BOUNDED_FIELDS) {
        const input = page.locator(`#${field.id}`);
        await input.scrollIntoViewIfNeeded();
        await input.fill(field.invalidValue);

        const alert = page.locator(`#${field.id}-fehler`);
        await expect(alert, `#${field.id}-fehler sollte sichtbar sein`).toBeVisible();
        await expect(alert).toHaveAttribute('role', 'alert');
        await expect(input).toHaveAttribute('aria-describedby', `${field.id}-fehler`);
        await expect(input).toHaveAttribute('aria-invalid', 'true');

        const position = await alert.evaluate((el) => window.getComputedStyle(el).position);
        expect(position, `#${field.id}-fehler darf nicht absolut positioniert sein`).not.toBe('absolute');

        const sliderContainer = page.locator(`div:has(> button[aria-label="${field.label} verringern"])`);
        await expect(sliderContainer).toBeVisible();

        const alertBox = await alert.boundingBox();
        const sliderBox = await sliderContainer.boundingBox();
        expect(alertBox, `#${field.id}-fehler ohne BoundingBox`).not.toBeNull();
        expect(sliderBox, `StepperSlider für ${field.label} ohne BoundingBox`).not.toBeNull();

        const overlaps =
          alertBox!.x < sliderBox!.x + sliderBox!.width &&
          alertBox!.x + alertBox!.width > sliderBox!.x &&
          alertBox!.y < sliderBox!.y + sliderBox!.height &&
          alertBox!.y + alertBox!.height > sliderBox!.y;
        expect(
          overlaps,
          `${vp.name}: #${field.id}-fehler (${JSON.stringify(alertBox)}) überlappt StepperSlider (${JSON.stringify(sliderBox)})`
        ).toBe(false);
        expect(
          alertBox!.y + alertBox!.height,
          `${vp.name}: #${field.id}-fehler sollte oberhalb des StepperSliders enden`
        ).toBeLessThanOrEqual(sliderBox!.y + 0.5);

        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `${vp.name}: #${field.id}-fehler verursacht horizontalen Überlauf (${overflow.scrollWidth}px > ${overflow.clientWidth}px)`
        ).toBeLessThanOrEqual(overflow.clientWidth);
      }
    });
  }
});

test.describe('WCAG 2.2 SC 2.5.3: Label in Name für kompakte Werkzeugleiste (1024x768)', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`action-autowire erfüllt label-content-name-mismatch bei 1024x768 (${colorScheme})`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440',
        'Kompakt-Desktop-Prüfung (1024x768) läuft einmal im Desktop-Projekt.'
      );

      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 1024, height: 768 });
      await openPlanner(page);

      const autowire = page.getByTestId('action-autowire');
      await expect(autowire).toBeVisible();
      await expect(autowire.locator('.tb-label--kurz')).toBeVisible();
      await expect(autowire.locator('.tb-label--kurz')).toHaveText('Verbinden');
      await expect(autowire.locator('.tb-label--mittel')).toBeHidden();

      const enabledResults = await new AxeBuilder({ page })
        .include('[data-testid="action-autowire"]')
        .withRules(['label-content-name-mismatch'])
        .analyze();
      expect(
        enabledResults.violations,
        `[${colorScheme}] Aktiv: ${enabledResults.violations.map((v) => `${v.id}: ${v.help}`).join('\n')}`
      ).toEqual([]);

      await page.getByTestId('viewmode-water').click();
      await expect(autowire).toBeDisabled();
      await expect(autowire.locator('.tb-label--kurz')).toBeVisible();

      const disabledResults = await new AxeBuilder({ page })
        .include('[data-testid="action-autowire"]')
        .withRules(['label-content-name-mismatch'])
        .analyze();
      expect(
        disabledResults.violations,
        `[${colorScheme}] Gesperrt (Wasser): ${disabledResults.violations.map((v) => `${v.id}: ${v.help}`).join('\n')}`
      ).toEqual([]);
    });
  }
});

test.describe('WCAG 2.2 SC 2.5.8: Breadcrumbs Target Size im gescrollten Zustand', () => {
  const BREADCRUMB_ROUTES = [
    '/rechner/ladebooster/',
    '/rechner/batteriekapazitaet/',
    '/beispiele/wochenend-camper/',
  ] as const;

  const VIEWPORTS = [
    { name: 'Desktop 1280x800', width: 1280, height: 800, project: 'desktop-1440', minHeight: 24 },
    { name: 'Mobile 375x812', width: 375, height: 812, project: 'mobile-375', minHeight: 44 },
  ] as const;

  for (const vp of VIEWPORTS) {
    for (const route of BREADCRUMB_ROUTES) {
      test(`${route} erfüllt wcag22aa target-size bei ${vp.name} (scrollY = 10)`, async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== vp.project,
          `Breadcrumbs target-size für ${vp.name} läuft gezielt im Projekt ${vp.project}.`
        );

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(route, { waitUntil: 'load' });
        await expect(page.locator('body')).not.toBeEmpty();

        const breadcrumbNav = page.getByRole('navigation', { name: 'Pfad' });
        await expect(breadcrumbNav).toBeVisible();

        const visibleLinks = breadcrumbNav.locator('a:visible');
        const linkCount = await visibleLinks.count();
        expect(linkCount, `${route} (${vp.name}): sichtbare Breadcrumb-Links erwartet`).toBeGreaterThan(0);

        for (let i = 0; i < linkCount; i += 1) {
          const box = await visibleLinks.nth(i).boundingBox();
          expect(box, `${route} (${vp.name}): Link #${i} ohne BoundingBox`).not.toBeNull();
          expect(
            box!.width,
            `${route} (${vp.name}): Breadcrumb-Link #${i} schmaler als 24px (${box!.width}px)`
          ).toBeGreaterThanOrEqual(24);
          expect(
            box!.height,
            `${route} (${vp.name}): Breadcrumb-Link #${i} niedriger als ${vp.minHeight}px (${box!.height}px)`
          ).toBeGreaterThanOrEqual(vp.minHeight);
        }

        await page.evaluate(() => window.scrollTo(0, 10));
        await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThanOrEqual(10);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag22aa'])
          .withRules(['target-size'])
          .analyze();
        const targetSizeViolations = results.violations.filter((v) => v.id === 'target-size');

        expect(
          targetSizeViolations,
          targetSizeViolations
            .map(
              (v) =>
                `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                  .map((n) => `${String(n.target).slice(0, 120)}: ${n.failureSummary ?? ''}`)
                  .join('\n  → ')}`
            )
            .join('\n')
        ).toEqual([]);
      });
    }
  }
});

test.describe('WCAG 2.2 SC 2.5.8: Kabelplan-Desktop-Tabelle hält 960 px Mindestbreite und 172 px für Verbindung', () => {
  const VIEWPORTS = [
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1024x768', width: 1024, height: 768 },
  ] as const;

  for (const colorScheme of ['light', 'dark'] as const) {
    for (const vp of VIEWPORTS) {
      test(`Kabelplan erfüllt target-size und Verbindung >= 172 px bei ${vp.name} (${colorScheme})`, async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== 'desktop-1440',
          'Kabelplan-Desktop-Tabellenprüfung läuft gezielt im Projekt desktop-1440.'
        );

        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto('/planer/', { waitUntil: 'load' });
        await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
        const dialog = page.getByRole('dialog');
        await dialog
          .first()
          .waitFor({ state: 'visible', timeout: 8_000 })
          .catch(() => undefined);
        if ((await dialog.count()) > 0) {
          await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
        }
        await expect(
          page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first()
        ).toBeVisible({ timeout: 15_000 });

        await page.getByTestId('action-kabelplan').click();
        const drawer = page.getByTestId('kabelplan-drawer');
        await expect(drawer).toBeVisible();

        const table = drawer.getByRole('table', { name: 'Kabelplan' });
        await expect(table).toBeVisible();

        const scrollContainer = drawer.getByTestId('kabelplan-scroll-container');
        const scrollMetrics = await scrollContainer.evaluate((el) => ({
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
        expect(scrollMetrics.scrollWidth).toBeGreaterThanOrEqual(960);

        const tableBox = await table.boundingBox();
        expect(tableBox, 'Kabelplan-Tabelle ohne BoundingBox').not.toBeNull();
        expect(tableBox!.width).toBeGreaterThanOrEqual(960);

        const connectionHeader = table.getByRole('columnheader', { name: /Verbindung/ });
        const connectionBox = await connectionHeader.boundingBox();
        expect(connectionBox, 'Verbindung-Spaltenkopf ohne BoundingBox').not.toBeNull();
        expect(connectionBox!.width).toBeGreaterThanOrEqual(172);

        const pageOverflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          pageOverflow.scrollWidth,
          `Seitenüberlauf bei ${vp.name} (${colorScheme}): ${pageOverflow.scrollWidth}px > ${pageOverflow.clientWidth}px`
        ).toBeLessThanOrEqual(pageOverflow.clientWidth);

        const pageWcag22Results = await new AxeBuilder({ page })
          .withTags(['wcag22aa'])
          .exclude('.react-flow')
          .analyze();

        const targetSizeViolations = pageWcag22Results.violations.filter((v) => v.id === 'target-size');
        expect(
          targetSizeViolations,
          targetSizeViolations
            .map((v) => `${v.id}: ${v.nodes.map((n) => n.failureSummary ?? String(n.target)).join(' | ')}`)
            .join('\n')
        ).toEqual([]);

        const drawerResults = await new AxeBuilder({ page })
          .include('[data-testid="kabelplan-drawer"]')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();

        const blocking = drawerResults.violations.filter(
          (v) => v.impact === 'critical' || v.impact === 'serious'
        );
        expect(
          blocking,
          blocking
            .map(
              (v) =>
                `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                  .map((n) => String(n.target).slice(0, 120))
                  .join('\n  → ')}`
            )
            .join('\n')
        ).toEqual([]);
      });
    }
  }
});

test.describe('WCAG 2.2 SC 2.5.3: Heizlast-Rechner Aufheizzuschlag-Schalter trägt volles Label im Accessible Name', () => {
  test('role="switch" auf /tools/heizung/ nutzt aria-labelledby statt gekürztem aria-label', async ({
    page,
  }) => {
    await page.goto('/tools/heizung/', { waitUntil: 'load' });
    await expect(page.locator('body')).not.toBeEmpty();

    const advancedDisclosure = page.getByTestId('heizung-advanced-disclosure');
    if (!(await advancedDisclosure.evaluate((el: HTMLDetailsElement) => el.open))) {
      await advancedDisclosure.locator('> summary').click();
      await expect(advancedDisclosure).toHaveAttribute('open', '');
    }

    const quickHeatSwitch = page.getByRole('switch', {
      name: 'Aufheizzuschlag (schnelles Warmwerden)',
      exact: true,
    });
    await expect(quickHeatSwitch).toBeVisible();
    await expect(quickHeatSwitch).toHaveAttribute('aria-labelledby', 'quick-heat-label');
    await expect(quickHeatSwitch).not.toHaveAttribute('aria-label');
    await expect(quickHeatSwitch).toHaveAttribute('aria-checked', 'false');

    const quickHeatLabel = page.locator('label#quick-heat-label');
    await expect(quickHeatLabel).toHaveText('Aufheizzuschlag (schnelles Warmwerden)');
    await quickHeatLabel.click();
    await expect(quickHeatSwitch).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('WCAG 2.2 SC 1.4.3: Veraltete Solar-Monatskarte hält Kontrast ohne Opacity-Dimmung', () => {
  const VIEWPORTS = [
    { name: 'Desktop 1280x800', width: 1280, height: 800, project: 'desktop-1440' },
    { name: 'Mobile 375x812', width: 375, height: 812, project: 'mobile-375' },
  ] as const;

  for (const colorScheme of ['light', 'dark'] as const) {
    for (const vp of VIEWPORTS) {
      test(`/rechner/solaranlage/ veraltete Monatskarte ohne color-contrast-Verstöße bei ${vp.name} (${colorScheme})`, async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== vp.project,
          `Solar-Stale-Kontrastprüfung für ${vp.name} läuft gezielt im Projekt ${vp.project}.`
        );

        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto('/rechner/solaranlage/', { waitUntil: 'load' });
        await expect(page.locator('body')).not.toBeEmpty();
        await page.waitForLoadState('networkidle');

        const energyInput = page.locator('#solar-energie');
        await expect(energyInput).toBeVisible();
        await energyInput.fill('9999999');

        await expect(page.locator('#solar-energie-fehler')).toBeVisible();
        await expect(page.getByText('Letztes gültiges Ergebnis — Eingabe vervollständigen.')).toBeVisible();

        const coverageCard = page.getByTestId('solar-monthly-coverage-card');
        await expect(coverageCard).toBeVisible();
        await expect(coverageCard).not.toHaveClass(/opacity-70/);
        await expect(coverageCard).toHaveClass(/border-dashed/);

        const computedOpacity = await coverageCard.evaluate((el) => getComputedStyle(el).opacity);
        expect(computedOpacity).toBe('1');

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();

        const contrastViolations = results.violations.filter((v) => v.id === 'color-contrast');
        expect(
          contrastViolations,
          `[${colorScheme} ${vp.name}] color-contrast:\n${contrastViolations
            .map(
              (v) =>
                `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                  .map((n) => `${String(n.target).slice(0, 120)}: ${n.failureSummary ?? ''}`)
                  .join('\n  → ')}`
            )
            .join('\n')}`
        ).toEqual([]);

        const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(
          blocking,
          `[${colorScheme} ${vp.name}] blocking:\n${blocking
            .map(
              (v) =>
                `${v.id} (${v.impact}): ${v.help}\n  → ${v.nodes
                  .map((n) => String(n.target).slice(0, 120))
                  .join('\n  → ')}`
            )
            .join('\n')}`
        ).toEqual([]);
      });
    }
  }
});

test.describe('WCAG 2.2 SC 2.4.7 & 2.5.8: Skip-Link Fokus-Ring und Breadcrumbs in <main>', () => {
  const SKIP_LINK_ROUTES = [
    '/planer/',
    '/guides/camper-ausbauguide/',
    '/rechner/batteriekapazitaet/',
  ] as const;

  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of SKIP_LINK_ROUTES) {
      test(`${route} (${colorScheme}): erster Tab zeigt zweifarbigen Fokus-Indikator auf dem Skip-Link`, async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== 'desktop-1440',
          'Skip-Link-Fokusprüfung läuft gezielt im Projekt desktop-1440.'
        );

        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.goto(route, { waitUntil: 'load' });
        await expect(page.locator('body')).not.toBeEmpty();

        if (route === '/planer/') {
          await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
          await dismissOnboarding(page);
          await page.reload({ waitUntil: 'load' });
          await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
        }

        await page.keyboard.press('Tab');

        const skipLink = page.locator('a[href="#main"]').first();
        await expect(skipLink).toBeFocused();
        await expect(skipLink).toBeVisible();

        const styles = await skipLink.evaluate((el) => {
          const cs = window.getComputedStyle(el);
          return {
            outlineStyle: cs.outlineStyle,
            outlineWidth: parseFloat(cs.outlineWidth),
            outlineOffset: parseFloat(cs.outlineOffset),
            boxShadow: cs.boxShadow,
          };
        });

        expect(styles.outlineStyle).not.toBe('none');
        expect(styles.outlineWidth).toBeGreaterThanOrEqual(2);
        expect(styles.outlineOffset).toBeGreaterThanOrEqual(2);
        expect(styles.boxShadow).not.toBe('none');
      });
    }
  }

  const BREADCRUMB_SKIP_ROUTES = ['/guides/camper-ausbauguide/', '/rechner/batteriekapazitaet/'] as const;

  for (const route of BREADCRUMB_SKIP_ROUTES) {
    test(`${route}: Skip-Link-Aktivierung hält scrollY = 0 und Breadcrumbs unverdeckt (>= 36px, 0 target-size Fehler)`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440',
        'Skip-Link-Breadcrumb-Prüfung läuft gezielt im Projekt desktop-1440.'
      );

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route, { waitUntil: 'load' });
      await expect(page.locator('body')).not.toBeEmpty();

      await page.keyboard.press('Tab');
      const skipLink = page.locator('a[href="#main"]').first();
      await expect(skipLink).toBeFocused();

      await page.keyboard.press('Enter');

      await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);

      const headerBox = await page.locator('header.sticky').first().boundingBox();
      expect(headerBox).not.toBeNull();
      const headerBottom = headerBox!.y + headerBox!.height;

      const breadcrumbNav = page.locator('main#main').getByRole('navigation', { name: 'Pfad' });
      await expect(breadcrumbNav).toBeVisible();

      const visibleLinks = breadcrumbNav.locator('a:visible');
      const linkCount = await visibleLinks.count();
      expect(linkCount).toBeGreaterThan(0);

      for (let i = 0; i < linkCount; i += 1) {
        const box = await visibleLinks.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(
          box!.y,
          `${route}: Breadcrumb-Link #${i} unter sticky SiteHeader verdeckt`
        ).toBeGreaterThanOrEqual(headerBottom - 0.5);
        const visibleHeight = box!.y + box!.height - Math.max(box!.y, headerBottom);
        expect(visibleHeight, `${route}: Breadcrumb-Link #${i} sichtbare Höhe < 36px`).toBeGreaterThanOrEqual(
          35.5
        );
        expect(box!.width, `${route}: Breadcrumb-Link #${i} Breite < 24px`).toBeGreaterThanOrEqual(24);
      }

      const results = await new AxeBuilder({ page })
        .withTags(['wcag22aa'])
        .withRules(['target-size'])
        .analyze();
      const targetSizeViolations = results.violations.filter((v) => v.id === 'target-size');
      expect(targetSizeViolations).toEqual([]);
    });
  }
});
