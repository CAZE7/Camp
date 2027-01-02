import { expect, test } from '@playwright/test';
import { addComponent, expectNoHorizontalOverflow, openPlanner, showCanvas } from './helpers';

/**
 * Pflichtszenario 2 (AGENTS.md K5):
 * Responsives Layout bei 375, 768 und 1440 px ohne horizontalen Overflow.
 *
 * Die Breakpoints sind die verbindlichen Entscheidungen aus Mission 1:
 *   < 768 px   Bottom-Tabs, ein Bereich sichtbar
 *   768–1279   Sidebar + Canvas, Inspector als Slide-over
 *   ≥ 1280 px  drei Spalten, Inspector angedockt
 */
test.describe('Responsives Layout', () => {
  test('kein horizontaler Overflow — leer und mit Plan', async ({ page }) => {
    await openPlanner(page);
    await expectNoHorizontalOverflow(page);

    await addComponent(page, 'battery');
    await addComponent(page, 'inverter');
    await addComponent(page, 'consumer230v');
    await expectNoHorizontalOverflow(page);
  });

  test('zeigt die für die Breite vorgesehenen Bereiche', async ({ page }) => {
    await openPlanner(page);
    const width = page.viewportSize()?.width ?? 0;

    const bottomNav = page.getByTestId('planner-bottom-nav');
    const sidebar = page.getByTestId('sidebar');

    if (width < 768) {
      // Handy (Spezifikation §5): vier Ansichten in der Fußleiste, der
      // Katalog öffnet als Ebene aus „Bauteile“.
      await expect(bottomNav).toBeVisible();
      await expect(sidebar).toBeHidden();
      await page.getByTestId('nav-tab-bauteile').click();
      // Leerer Plan: Der Einstieg heißt „Batterie hinzufügen“; sonst
      // „Hinzufügen“ (Spec §6.1).
      await page.getByTestId('phone-add').or(page.getByTestId('phone-add-battery')).first().click();
      await expect(sidebar).toBeVisible();
    } else {
      // Tablet und Desktop: Sidebar dauerhaft sichtbar, keine Bottom-Tabs.
      await expect(sidebar).toBeVisible();
      await expect(bottomNav).toBeHidden();
    }
  });

  test('der Canvas behält auf Tablet und Desktop genügend Breite', async ({ page }) => {
    await openPlanner(page);
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width < 768, 'Auf dem Handy ist der Canvas ein eigener Tab.');

    await showCanvas(page);
    const box = await page.getByTestId('planner-canvas-column').boundingBox();
    expect(box).not.toBeNull();
    // Mission-1-Entscheidung: der Canvas darf nie unter 600 px fallen, sobald
    // drei Spalten möglich sind. Auf dem Tablet ist der Inspector ein
    // Slide-over und nimmt keine Spaltenbreite weg.
    const minimum = width >= 1280 ? 600 : 400;
    expect(box!.width).toBeGreaterThanOrEqual(minimum);
  });

  test('M3.5: Tablet erreicht Verlauf und Auto-Wire direkt in der Leiste', async ({ page }) => {
    await openPlanner(page);
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width !== 768, 'Gilt exakt für das Tablet-Projekt.');

    for (const id of ['toolbar-undo', 'toolbar-redo', 'action-more']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    // Nutzer-Entscheidung 2026-11-06: Hier stand `toBeHidden()` — der Knopf war
    // per `.cad-autowire-phone` ausgeblendet und nur über die Schrittleiste
    // erreichbar. Genau das war der gemeldete Defekt. Die Leiste ist entfallen,
    // der Knopf steht jetzt direkt in der Leiste; das Menü bleibt zweiter Weg.
    await expect(page.getByTestId('action-autowire')).toBeVisible();
    await page.getByTestId('action-more').click();
    await expect(page.getByTestId('action-autowire-menu')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('Tablet: Wasserplan und Ansichtsoptionen bleiben trotz fehlender Bottom-Navigation erreichbar', async ({
    page,
  }) => {
    await openPlanner(page);
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width !== 768, 'Gilt exakt für das Tablet-Projekt.');

    // Zwischen md und lg gab es vorher keinen Weg zum Wasserplan: die
    // Bottom-Navigation war ausgeblendet, der Desktop-Umschalter aber noch
    // nicht sichtbar. Die kompakte Toolbar löst diesen Zwischenzustand.
    await page.getByRole('tab', { name: 'Wasserplan anzeigen' }).click();
    await expect(page.getByTestId('sidebar')).toHaveAttribute('aria-label', 'Wasser-Komponenten');

    // Die Domänenfilter gehören ausschließlich zum Elektrikplan; zurück dort
    // liegt ihr kompakter, beschrifteter Zugang am Canvas.
    await page.getByRole('tab', { name: 'Elektrikplan anzeigen' }).click();
    const displayOptions = page.getByTestId('canvas-display-options');
    await expect(displayOptions).toBeVisible();
    const box = await displayOptions.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await displayOptions.click();
    await expect(page.getByRole('group', { name: 'Anzeige und Filter' })).toBeVisible();
  });

  test('Touch-Ziele der Navigation sind mindestens 44 px hoch', async ({ page }) => {
    await openPlanner(page);
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 768, 'Bottom-Navigation existiert nur unter 768 px.');

    for (const id of ['nav-tab-bauteile', 'nav-tab-schaltplan', 'nav-tab-pruefung', 'nav-tab-mehr']) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box, `${id} nicht sichtbar`).not.toBeNull();
      expect(box!.height, `${id} zu klein`).toBeGreaterThanOrEqual(44);
      expect(box!.width, `${id} zu schmal`).toBeGreaterThanOrEqual(44);
    }
  });
});

/**
 * AUD-002a-Folgefehler (Regressionstest).
 *
 * Der 230-V-Grenzhinweis stand auf der Startseite VOR den Handlungsbuttons.
 * Auf 375 px hat er den Haupt-CTA „Schaltplan starten" aus dem sichtbaren
 * Bereich geschoben — ein Nutzer musste scrollen, um überhaupt zu starten.
 * Der Pixel-Abgleich hat die Verschiebung gezeigt; dieser Test hält die
 * Eigenschaft fest, statt nur ein Bild zu vergleichen: Die primäre Handlung
 * bleibt ohne Scrollen erreichbar, und der Hinweis steht danach.
 *
 * Bewusst als Geometrie-Test und nicht als Baseline: Ein Screenshot vergleicht
 *Pixel, aber nicht die Frage „kommt der Nutzer an den Einstieg?".
 */
test.describe('Startseite: Einstieg bleibt ohne Scrollen erreichbar', () => {
  for (const breite of [375, 768, 1440]) {
    test(`Haupt-CTA liegt bei ${breite} px im ersten Bildschirm`, async ({ page }) => {
      await page.setViewportSize({ width: breite, height: breite === 375 ? 812 : 1024 });
      await page.goto('/');
      await expect(page.getByTestId('ac-scope-note')).toBeVisible();
      await expectNoHorizontalOverflow(page);

      const hoehe = page.viewportSize()!.height;
      const cta = page.getByRole('link', { name: /Schaltplan starten/ });
      const ctaBox = await cta.boundingBox();
      expect(ctaBox, 'Haupt-CTA muss ein Layout haben').not.toBeNull();
      expect(
        ctaBox!.y + ctaBox!.height,
        `CTA-Unterkante ${Math.round(ctaBox!.y + ctaBox!.height)} px muss im Viewport (${hoehe} px) liegen`
      ).toBeLessThanOrEqual(hoehe);

      // Der Grenzhinweis darf den Einstieg nicht verdrängen: er steht danach.
      const hinweis = await page.getByTestId('ac-scope-note').boundingBox();
      expect(hinweis!.y).toBeGreaterThan(ctaBox!.y);

      if (breite === 375) {
        // Kompakter Mobil-Hero: #werkzeuge rückt messbar nach oben (zuvor ~1585 px).
        const werkzeugeBox = await page.locator('#werkzeuge').boundingBox();
        expect(werkzeugeBox, '#werkzeuge muss ein Layout haben').not.toBeNull();
        expect(
          werkzeugeBox!.y,
          `#werkzeuge-Start ${Math.round(werkzeugeBox!.y)} px muss unter 1400 px liegen`
        ).toBeLessThan(1400);
      }
    });
  }
});

test.describe('Dach-Planer Mobil (390×844): Warnstreifen, Klemmung, Übergabe & Onboarding', () => {
  test('zeigt Warnstreifen über der Fußleiste, klemmt neue Module in der Safe Zone, wählt sie aus und hält Übergabe eindeutig', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tools/dach/', { waitUntil: 'load' });

    const dock = page.getByTestId('dach-mobile-dock');
    await expect(dock).toBeVisible({ timeout: 30_000 });
    await expectNoHorizontalOverflow(page);

    // Keine doppelte Übergabe-Karte unterhalb des Docks
    await expect(page.getByTestId('dach-handoff-card')).toHaveCount(0);

    // Dritter Dock-Button trägt explizites Verb „Übernehmen“ + Wattzahl
    const handoffBtn = dock.getByRole('button', { name: /Übernehmen\s*200 W/i });
    await expect(handoffBtn).toBeVisible();

    // 5 Solarpanels hinzufügen — alle bleiben innerhalb der Safe Zone (0 Kantenübertritte),
    // und das zuletzt hinzugefügte Modul ist sofort ausgewählt.
    for (let i = 0; i < 5; i += 1) {
      await dock.getByRole('button', { name: /Bauteile/i }).click();
      const sheet = page.getByTestId('dach-mobile-sheet');
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', { name: /Solarpanel aufs Dach setzen/i }).click();
      await expect(sheet).toBeHidden();
    }

    // Warnstreifen liegt sichtbar über der mobilen Fußleiste im Viewport
    const warningStrip = page.getByTestId('dach-mobile-warning-strip');
    await expect(warningStrip).toBeVisible();
    await expect(warningStrip).toContainText(/Überlappung/i);
    await expect(warningStrip).not.toContainText(/Safe Zone/i);

    const stripBox = await warningStrip.boundingBox();
    expect(stripBox).not.toBeNull();
    expect(stripBox!.y + stripBox!.height).toBeLessThanOrEqual(844);

    // Warnstreifen öffnet Hinweise-Tab im Bottom-Sheet ohne Kantenübertritt-Meldungen
    await warningStrip.click();
    const warningsSheet = page.getByTestId('dach-mobile-sheet');
    await expect(warningsSheet).toBeVisible();
    await expect(warningsSheet.getByRole('alert')).toHaveCount(1);
    await expect(warningsSheet.getByText(/ragt .* über die/i)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(warningsSheet).toBeHidden();

    // Neu hinzugefügtes Modul ist automatisch ausgewählt -> „Anpassen“ öffnet direkt den Editor
    await dock.getByRole('button', { name: /Anpassen/i }).click();
    const editorSheet = page.getByTestId('dach-mobile-sheet');
    await expect(editorSheet.getByText('Solarpanel anpassen')).toBeVisible();
    await page.keyboard.press('Escape');

    // „Übernehmen“ öffnet die einzige DachHandoffCard im Sheet
    await dock.getByRole('button', { name: /Übernehmen\s*1200 W/i }).click();
    await expect(page.getByTestId('dach-handoff-card')).toHaveCount(1);
    await expect(page.getByTestId('dach-handoff-transfer-roof')).toBeVisible();
  });

  test('merkt sich geschlossene Anleitung über ein Neuladen hinweg', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      if (!window.localStorage.getItem('elektroplaner-dach-v1')) {
        window.localStorage.setItem(
          'elektroplaner-dach-v1',
          JSON.stringify({ version: 1, selectedVehicleId: 'ducato-l1h1', nodes: [] })
        );
      }
    });

    await page.goto('/tools/dach/', { waitUntil: 'load' });

    const dismissBtn = page.getByRole('button', { name: 'Anleitung schließen' });
    await expect(dismissBtn).toBeVisible({ timeout: 30_000 });
    await dismissBtn.click();
    await expect(dismissBtn).toBeHidden();

    await page.reload({ waitUntil: 'load' });
    await expect(page.getByTestId('dach-mobile-dock')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Anleitung schließen' })).toHaveCount(0);
  });
});
