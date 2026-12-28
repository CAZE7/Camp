import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { addComponent } from './helpers';

async function openExampleCanvas(page: Page): Promise<void> {
  await page.goto('/planer/');
  await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
  const dialog = page.getByRole('dialog');
  await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 8_000 })
    .catch(() => undefined);
  if ((await dialog.count()) > 0) {
    // Close the introduction without choosing “empty plan”: the example's
    // real nodes and connection ports are the accessibility test fixture.
    await dialog.getByRole('button', { name: 'Dialog schließen' }).click();
  }
  await expect(page.locator('.react-flow__node:not(.react-flow__node-backboneGroup)').first()).toBeVisible({
    timeout: 15_000,
  });
  // Handy-Hülle: Die Startansicht ist „Bauteile“, die Zeichenfläche darunter
  // ist `inert` (Spec §5) — ohne den Wechsel zum Schaltplan ist kein Knoten
  // fokussierbar.
  const schaltplan = page.getByTestId('nav-tab-schaltplan');
  if (await schaltplan.isVisible().catch(() => false)) await schaltplan.click();
}

test.describe('Planer-Canvas: Barrierefreiheit', () => {
  test('axe: Bauteile, Anschlussflächen und Plansteuerung ohne schwere Verstöße', async ({ page }) => {
    await openExampleCanvas(page);

    const handles = page.locator('.react-flow__handle.connectable');
    await expect(handles.first()).toHaveAttribute('role', 'button');
    await expect(handles.first()).toHaveAttribute('aria-label', /Eingabetaste oder Leertaste/);
    const descriptionId = await page
      .locator('.react-flow__node:not(.react-flow__node-backboneGroup)')
      .first()
      .getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    await expect(page.locator(`[id="${descriptionId}"]`)).toContainText('Pfeiltasten');

    const result = await new AxeBuilder({ page })
      .include('.react-flow')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    const blocking = result.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious'
    );

    expect(
      blocking,
      blocking
        .map(
          (violation) =>
            `${violation.id} (${violation.impact}): ${violation.help}\n  → ` +
            violation.nodes.map((node) => String(node.target).slice(0, 140)).join('\n  → ')
        )
        .join('\n')
    ).toEqual([]);
  });

  test('§3.6: genau eine Bauteil-Gruppe pro Knoten, deutsch benannt', async ({ page }) => {
    await openExampleCanvas(page);
    const knoten = page.locator('.react-flow__node');
    const anzahl = await knoten.count();
    expect(anzahl, 'das Beispiel muss Knoten auf der Zeichenfläche haben').toBeGreaterThan(0);

    let gruppen = 0;
    for (let index = 0; index < anzahl; index += 1) {
      const wrapper = knoten.nth(index);
      // §3.6 Punkt 3: die Rolle kommt von der Bibliothek, aber nur für
      // fokussierbare Knoten. Dekoration (der Backbone-Rahmen) ist nicht
      // fokussierbar und soll deshalb ausdrücklich keine Gruppe sein.
      if ((await wrapper.getAttribute('role')) !== 'group') {
        await expect(wrapper).not.toHaveAttribute('aria-roledescription', 'Bauteil');
        continue;
      }
      gruppen += 1;
      await expect(wrapper, `Knoten ${index} ohne lokale Rollenbeschreibung`).toHaveAttribute(
        'aria-roledescription',
        'Bauteil'
      );
      const name = await wrapper.getAttribute('aria-label');
      expect((name ?? '').trim(), `Knoten ${index} ohne Accessible Name`).not.toBe('');
      // aria-selected kennt die Rolle group nicht; der Zustand sitzt im Namen.
      await expect(wrapper).not.toHaveAttribute('aria-selected');
      // Genau ein Group-Element je Bauteil: in der Karte darf keine zweite stecken.
      expect(await wrapper.locator('[role="group"]').count(), `Knoten ${index} mit zweiter Gruppe`).toBe(0);
      const karte = wrapper.locator('.node-card');
      if ((await karte.count()) > 0) {
        await expect(karte.first()).not.toHaveAttribute('role');
        await expect(karte.first()).not.toHaveAttribute('aria-label');
      }
    }
    expect(gruppen, 'mindestens ein Bauteil muss eine Gruppe sein').toBeGreaterThan(0);
  });

  test('§3.6: Tastaturauswahl kündigt den Zustand im Namen an', async ({ page }) => {
    await openExampleCanvas(page);
    const alle = page.locator('.react-flow__node');
    const anzahl = await alle.count();
    // Gesucht wird ein Bauteil, das **nicht** schon ausgewählt ist — sonst
    // bewiese der Test nichts.
    let ziel = null;
    for (let index = 0; index < anzahl; index += 1) {
      const kandidat = alle.nth(index);
      if ((await kandidat.getAttribute('role')) !== 'group') continue;
      if (!(await kandidat.getAttribute('aria-label'))?.includes('ausgewählt')) {
        ziel = kandidat;
        break;
      }
    }
    expect(ziel, 'mindestens ein Bauteil ist unausgewählt').not.toBeNull();
    await ziel!.focus();
    await page.keyboard.press('Enter');
    await expect(ziel!).toHaveAttribute('aria-label', /ausgewählt/);
    await expect(ziel!).not.toHaveAttribute('aria-selected');
  });

  test('Inline-Editing: native Labels ohne axe-Verstöße und Fokus-Rückkehr auf .react-flow__node', async ({
    page,
  }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 1024, 'Inline-Doppelklick-Bearbeitung mit Sidebar-Katalog wird auf Desktop geprüft.');

    await openExampleCanvas(page);

    // 1. Solarmodul-Titel: sr-only-Label + Escape stellt Fokus wieder her
    const solarNode = page.locator('.react-flow__node-solar').first();
    await expect(solarNode).toBeVisible();
    await solarNode.locator('.cursor-text').first().dblclick();
    const solarTitleInput = solarNode.getByLabel('Solarmodul Bezeichnung');
    await expect(solarTitleInput).toBeFocused();

    const solarAxe = await new AxeBuilder({ page }).include('.react-flow').withRules(['label']).analyze();
    expect(solarAxe.violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(solarTitleInput).toHaveCount(0);
    await expect(solarNode).toBeFocused();

    // 2. Batterie-Kennwert: umschließendes Label mit Einheit + Enter stellt Fokus wieder her
    const batteryNode = page.locator('.react-flow__node-battery').first();
    await expect(batteryNode).toBeVisible();
    await batteryNode.getByText(/Kapazität:/).dblclick();
    const capacityInput = batteryNode.getByLabel(/Kapazität:.*Ah/);
    await expect(capacityInput).toBeFocused();

    const batteryAxe = await new AxeBuilder({ page }).include('.react-flow').withRules(['label']).analyze();
    expect(batteryAxe.violations).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(capacityInput).toHaveCount(0);
    await expect(batteryNode).toBeFocused();

    // 3. Charger-Subtyp (Ladebooster DC-DC): spezifisches Label + Ladeleistung-Metrik
    await addComponent(page, 'dcdcCharger');
    const dcdcNode = page.locator('.react-flow__node-dcdcCharger').last();
    await expect(dcdcNode).toBeVisible();
    await dcdcNode.locator('.cursor-text').first().dblclick();
    const dcdcTitleInput = dcdcNode.getByLabel('Ladebooster (DC-DC) Bezeichnung');
    await expect(dcdcTitleInput).toBeFocused();

    const dcdcTitleAxe = await new AxeBuilder({ page }).include('.react-flow').withRules(['label']).analyze();
    expect(dcdcTitleAxe.violations).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(dcdcTitleInput).toHaveCount(0);
    await expect(dcdcNode).toBeFocused();

    await dcdcNode.getByText(/Ladeleistung:/).dblclick();
    const dcdcMetricInput = dcdcNode.getByLabel(/Ladeleistung:.*A/);
    await expect(dcdcMetricInput).toBeFocused();

    const dcdcMetricAxe = await new AxeBuilder({ page })
      .include('.react-flow')
      .withRules(['label'])
      .analyze();
    expect(dcdcMetricAxe.violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(dcdcMetricInput).toHaveCount(0);
    await expect(dcdcNode).toBeFocused();

    // 4. Netzvorrangschaltung (TransferSwitchNode)
    await addComponent(page, 'transferSwitch');
    const atsNode = page.locator('.react-flow__node-transferSwitch').last();
    await expect(atsNode).toBeVisible();
    await atsNode.locator('.cursor-text').first().dblclick();
    const atsTitleInput = atsNode.getByLabel('Netzvorrangschaltung Bezeichnung');
    await expect(atsTitleInput).toBeFocused();

    const atsAxe = await new AxeBuilder({ page }).include('.react-flow').withRules(['label']).analyze();
    expect(atsAxe.violations).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(atsTitleInput).toHaveCount(0);
    await expect(atsNode).toBeFocused();
  });

  test('genau ein Tastatur-Tab-Stopp pro Leitung, deutsch benannt auf dem Wrapper', async ({ page }) => {
    await openExampleCanvas(page);
    const kanten = page.locator('.react-flow__edge');
    const anzahl = await kanten.count();
    expect(anzahl, 'das Beispiel muss Leitungen auf der Zeichenfläche haben').toBeGreaterThan(0);

    for (let index = 0; index < anzahl; index += 1) {
      const wrapper = kanten.nth(index);
      await expect(wrapper, `Leitung ${index} ohne Tab-Stopp`).toHaveAttribute('tabindex', '0');
      await expect(wrapper, `Leitung ${index} ohne lokale Rollenbeschreibung`).toHaveAttribute(
        'aria-roledescription',
        'Leitung'
      );
      const name = await wrapper.getAttribute('aria-label');
      expect((name ?? '').trim(), `Leitung ${index} ohne Accessible Name`).not.toBe('');
      expect(name ?? '', `Leitung ${index} trägt englisches Standard-Label`).not.toMatch(/^Edge from /);

      const descriptionId = await wrapper.getAttribute('aria-describedby');
      expect(descriptionId, `Leitung ${index} ohne aria-describedby`).toBeTruthy();

      // Kein zweiter Tab-Stopp innerhalb der Leitung (Trefferpfad ist rein für Zeiger).
      expect(
        await wrapper.locator('[tabindex="0"], [role="button"]').count(),
        `Leitung ${index} hat doppelten inneren Tab-Stopp`
      ).toBe(0);
    }

    const ersteKante = kanten.first();
    await ersteKante.focus();
    await page.keyboard.press('Enter');
    await expect(ersteKante).toHaveAttribute('aria-label', /ausgewählt/);
  });

  test('Leerrohr rendert keine internen Handles als Tastatur- oder Screenreader-Stopps', async ({ page }) => {
    await openExampleCanvas(page);
    // Auf dem Handy liegt der Katalog hinter „Hinzufügen“ in der Ansicht
    // Bauteile (Spezifikation §6.1); ab 768 px ist er eine Spalte.
    const sidebarTab = page.getByTestId('nav-tab-bauteile');
    if (await sidebarTab.isVisible()) {
      await sidebarTab.click();
      const add = page.getByTestId('phone-add');
      if (await add.isVisible()) await add.click();
    }
    const search = page.getByTestId('sidebar-search');
    await search.fill('Leerrohr');
    const conduit = page.locator('[data-testid="sidebar-item"][data-component-type="conduit"]').first();
    await expect(conduit).toBeVisible();
    await conduit.click();
    const conduitNode = page.locator('.react-flow__node-conduit');
    await expect(conduitNode).toHaveCount(1);

    // Leerrohre sind reine Füllgrad-Container ohne Anschluss-Handles — weder
    // sichtbare noch versteckte Dummy-Handles dürfen als Fokus- oder
    // Screenreader-Stopps auftauchen.
    await expect(conduitNode.locator('.react-flow__handle')).toHaveCount(0);
    await expect(conduitNode.locator('[role="button"], [tabindex="0"]')).toHaveCount(0);
    await expect(page.locator('.react-flow__handle:not(.connectable)')).toHaveCount(0);
  });

  test('§11: die sichtbare Planer-Wortmarke hat eine 44-px-Trefferhöhe', async ({ page }) => {
    await openExampleCanvas(page);
    const home = page.locator('.cad-menubar__home');
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();

    // Auf dem Telefon ersetzt der 44-px-Menüknopf die gesamte Menüleiste.
    if (viewport!.width < 768) {
      await expect(home).toBeHidden();
      return;
    }

    await expect(home).toBeVisible();
    const box = await home.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  for (const schema of ['light', 'dark'] as const) {
    test(`WCAG 1.4.3: gedimmte Bauteile bei Auswahl und Hover halten ≥ 4,5:1 Kontrast (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: schema });
      await openExampleCanvas(page);

      const nodes = page.locator('.react-flow__node[role="group"]');
      await expect(nodes.first()).toBeVisible({ timeout: 20_000 });
      const nodeCount = await nodes.count();
      expect(nodeCount).toBeGreaterThan(1);

      // 1. Auswahl (planner-trace-dim / planner-trace-active)
      const targetNode = nodes.last();
      await targetNode.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.react-flow__node.planner-trace-dim').first()).toBeAttached({
        timeout: 10_000,
      });

      const traceDimOpacities = await page
        .locator('.react-flow__node.planner-trace-dim')
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
      expect(traceDimOpacities.length).toBeGreaterThan(0);
      for (const opacity of traceDimOpacities) {
        expect(Number.parseFloat(opacity)).toBe(1);
      }

      const traceAxe = await new AxeBuilder({ page })
        .include('.react-flow')
        .withRules(['color-contrast'])
        .analyze();
      const traceBlocking = traceAxe.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(
        traceBlocking,
        `Auswahl-Dimming (${schema}): ${traceBlocking
          .map((v) => `${v.id}: ${v.nodes.map((n) => n.failureSummary).join(' | ')}`)
          .join('\n')}`
      ).toEqual([]);

      // 2. Hover ohne Auswahl (planner-focus-dim / planner-focus-active)
      await page.keyboard.press('Escape');
      await expect(page.locator('.react-flow__node.planner-trace-dim')).toHaveCount(0, { timeout: 10_000 });

      await targetNode.dispatchEvent('mouseenter');
      const focusDimNodes = page.locator('.react-flow__node.planner-focus-dim');
      if ((await focusDimNodes.count()) > 0) {
        const focusDimOpacities = await focusDimNodes.evaluateAll((els) =>
          els.map((el) => getComputedStyle(el).opacity)
        );
        for (const opacity of focusDimOpacities) {
          expect(Number.parseFloat(opacity)).toBe(1);
        }

        const focusAxe = await new AxeBuilder({ page })
          .include('.react-flow')
          .withRules(['color-contrast'])
          .analyze();
        const focusBlocking = focusAxe.violations.filter(
          (v) => v.impact === 'critical' || v.impact === 'serious'
        );
        expect(
          focusBlocking,
          `Hover-Dimming (${schema}): ${focusBlocking
            .map((v) => `${v.id}: ${v.nodes.map((n) => n.failureSummary).join(' | ')}`)
            .join('\n')}`
        ).toEqual([]);
      }
    });
  }
  test('WCAG 2.5.8: mobile Anschlüsse auf /planer/?template=kastenwagen halten ≥ 24×24 CSS-px ohne target-size-Verstoß', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-375', 'Mobil-Zoom-Prüfung auf 375×812');

    await page.goto('/planer/?template=kastenwagen');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    await page.getByTestId('nav-tab-schaltplan').click();
    const toolsToggle = page.getByTestId('phone-controls-toggle');
    await expect(toolsToggle).toBeVisible();
    if ((await toolsToggle.getAttribute('aria-expanded')) === 'false') {
      await toolsToggle.click();
    }
    await expect(page.getByTestId('phone-controls-sheet')).toBeVisible();

    const handles = page.locator('.react-flow__handle.connectable');
    await expect(handles.first()).toBeVisible({ timeout: 15_000 });
    const undersized = await handles.evaluateAll((els) =>
      els
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            id: el.getAttribute('data-id') ?? '',
            width: Number(rect.width.toFixed(2)),
            height: Number(rect.height.toFixed(2)),
          };
        })
        .filter((item) => item.width < 23.9 || item.height < 23.9)
    );
    expect(undersized, `Anschlüsse unter 24×24 CSS-px: ${JSON.stringify(undersized)}`).toEqual([]);

    const axeResults = await new AxeBuilder({ page }).include('.react-flow').withTags(['wcag22aa']).analyze();
    const targetSizeViolations = axeResults.violations.filter((v) => v.id === 'target-size');
    expect(
      targetSizeViolations,
      JSON.stringify(
        targetSizeViolations.map((v) =>
          v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
        ),
        null,
        2
      )
    ).toEqual([]);
  });
});

test.describe('globale reduzierte Bewegung', () => {
  test('respektiert prefers-reduced-motion auf allen Viewports', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/planer/');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

    const motion = await page.evaluate(() => {
      const button = document.querySelector('button');
      return {
        preference: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        transitionDuration: button ? getComputedStyle(button).transitionDuration : '',
        animationIterations: button ? getComputedStyle(button).animationIterationCount : '',
      };
    });

    expect(motion.preference).toBe(true);
    expect(motion.scrollBehavior).toBe('auto');
    expect(Number.parseFloat(motion.transitionDuration)).toBeLessThanOrEqual(0.00001);
    expect(motion.animationIterations).toBe('1');
  });
});
