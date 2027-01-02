import { expect, test } from '@playwright/test';

import { isPhoneShell, PLANNER_URL } from './helpers';

/**
 * tests/e2e/rendered-contrast.spec.ts — AP-2 Wächter auf GEMALTE Elemente.
 *
 * Der Token-Guard in `lib/designTokens.test.ts` rechnet mit deklarierten Werten
 * aus globals.css. Genau das hat zweimal hintereinander falsche Sicherheit
 * gegeben: die Legacy-Map in `app/dark-engineering.css` lag unlayered über dem
 * `@layer base`-Block und hat fünf Leitungsrollen überschrieben, ohne dass der
 * Guard es sah (gemessen 03.11.2026: deklariert #f87171, gemalt #ff6b6b).
 *
 * Dieser Test fragt deshalb NICHTS ab, was in einer CSS-Datei steht. Er liest
 * die computed styles der tatsächlich gemalten Pfade, der Legendenproben und
 * der Flächen und rechnet den Kontrast gegen die Fläche, die wirklich dahinter
 * liegt. WCAG 1.4.11 (nicht-textuelle Inhalte) verlangt 3:1 für Leitungen.
 */

/**
 * Die Legende liegt im Inspector und der ist immer eingeklappt gestartet —
 * gemessen über 375, 768, 1024 und 1440 px: der Schalter
 * „Rechte Sidebar ausklappen“ (PlannerInspector.tsx) existiert auf jeder
 * Breite ab 1280 px; auf dem Handy öffnet `phone-open-detail` in der
 * Werkzeugzone des Schaltplans dieselbe Ebene (Spezifikation §6.2).
 *
 * Wichtig: Die Legende steht im Zustand „Kein Element ausgewählt“
 * (Inspector.tsx: EmptySelection → RoutingLegend). Wer für die Legende ein
 * Bauteil anklickt, blendet sie wieder aus.
 */
/**
 * Klickt den ersten Bauteil-Knoten, der WIRKLICH im Bild steht.
 *
 * Auf schmalen Flächen zeigt der eingepasste Plan nur einen Ausschnitt — bei
 * 375 px Breite und der Zoom-Untergrenze 0,25 liegen die linken Knoten
 * außerhalb. `locator.click()` würde sie anspringen wollen und endlos
 * scrollen; gemessen wird deshalb der Mittelpunkt: Liegt er im Fenster und
 * trifft dort der Knoten selbst (kein Anschluss-Punkt eines Nachbarn), wird
 * geklickt.
 */
async function clickVisibleNode(
  page: import('@playwright/test').Page,
  knoten: import('@playwright/test').Locator,
  viewport: { width: number; height: number }
): Promise<string | null> {
  const anzahl = await knoten.count();
  for (let index = 0; index < anzahl; index += 1) {
    const kandidat = knoten.nth(index);
    const box = await kandidat.boundingBox();
    if (!box) continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (x < 4 || y < 4 || x > viewport.width - 4 || y > viewport.height - 4) continue;
    const trifft = await page.evaluate(
      ({ px, py, id }) => {
        const top = document.elementFromPoint(px, py);
        return top?.closest('.react-flow__node')?.getAttribute('data-id') === id;
      },
      { px: x, py: y, id: await kandidat.getAttribute('data-id') }
    );
    if (!trifft) continue;
    await page.mouse.click(x, y);
    return (await kandidat.getAttribute('data-id')) ?? '';
  }
  return null;
}

/**
 * Wartet, bis der Plan entschieden ist UND die Fläche stillsteht.
 *
 * `data-plan-settled` fällt, sobald Vorlage und Anordnung feststehen; danach
 * schiebt das animierte Einpassen die Bauteile noch rund 450 ms über den
 * Schirm. Ein Klick auf eine vorher gemessene Position traf in dieser Zeit die
 * leere Fläche. Geprüft wird der Zustand (Lage der Fläche über 20 Bilder
 * unverändert), nicht die Uhr.
 */
async function planStehtStill(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
    timeout: 30_000,
  });
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const lage = () => document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
        const start = lage();
        let bilder = 0;
        const pruefe = () => {
          if (lage() !== start) return resolve(false);
          bilder += 1;
          if (bilder >= 20) return resolve(true);
          requestAnimationFrame(pruefe);
        };
        requestAnimationFrame(pruefe);
      }),
    undefined,
    { timeout: 15_000 }
  );
}

async function zeigeLegende(page: import('@playwright/test').Page): Promise<boolean> {
  const legende = page.locator('.cad-routing-legend').first();
  if (await legende.isVisible().catch(() => false)) return true;

  const handle = page.getByRole('button', { name: /Rechte Sidebar ausklappen/ });
  const reiter = page.getByTestId('phone-open-detail');
  if (await handle.isVisible().catch(() => false)) {
    await handle.click();
  } else if (await reiter.isVisible().catch(() => false)) {
    await page.getByTestId('nav-tab-schaltplan').click();
    await reiter.click();
  } else {
    return false;
  }
  await expect(legende).toBeVisible({ timeout: 15_000 });
  return true;
}

function toRgb(hex: string): [number, number, number] {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error(`kein 6-stelliges Hex: ${hex}`);
  const s = m[1] ?? '';
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number];
}

function relativLuminanz(hex: string): number {
  const [r, g, b] = toRgb(hex);
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function kontrast(a: string, b: string): number {
  const x = relativLuminanz(a);
  const y = relativLuminanz(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test.describe('Kontrast gemalter Elemente', () => {
  test('die Kontrastrechnung selbst ist korrekt', () => {
    // Ohne diesen Nachweis ist jede Zahl weiter unten wertlos.
    expect(kontrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(kontrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
  });

  for (const schema of ['hell', 'dunkel'] as const) {
    test(`Leitungen halten 3:1 auf der gemalten Zeichenfläche (${schema})`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.react-flow__edge').first()).toBeAttached({ timeout: 30_000 });

      const mess = await page.evaluate(() => {
        const hex = (value: string) => {
          const m = value.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const parts = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if ((parts[3] ?? 1) < 0.02) return null;
          const zwei = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${zwei(parts[0] ?? 0)}${zwei(parts[1] ?? 0)}${zwei(parts[2] ?? 0)}`;
        };
        const undurchsichtigeFlaeche = (el: Element | null) => {
          for (let n = el; n; n = n.parentElement) {
            const c = hex(getComputedStyle(n).backgroundColor);
            if (c) return c;
          }
          return '#ffffff';
        };

        const leitungen = new Map<string, number>();
        document.querySelectorAll('.react-flow__edge path').forEach((p) => {
          const s = getComputedStyle(p);
          const farbe = hex(s.stroke);
          if (!farbe) return;
          if (parseFloat(s.strokeWidth) < 0.4) return; // Trefferflächen sind unsichtbar
          leitungen.set(farbe, (leitungen.get(farbe) ?? 0) + 1);
        });

        const legende = [...document.querySelectorAll('.cad-routing-legend__row')].map((row) => {
          const pfad = row.querySelector('path');
          return {
            label: row.textContent?.trim() ?? '',
            stroke: pfad ? hex(getComputedStyle(pfad).stroke) : null,
            flaeche: undurchsichtigeFlaeche(row),
          };
        });

        return {
          leitungen: [...leitungen.entries()].map(([farbe, anzahl]) => ({ farbe, anzahl })),
          legende,
          zeichenflaeche:
            hex(getComputedStyle(document.querySelector('.react-flow')!).backgroundColor) ?? '#ffffff',
          seitenflaeche: hex(getComputedStyle(document.body).backgroundColor) ?? '#ffffff',
        };
      });

      expect(mess.leitungen.length, 'gar keine Leitungen gemalt').toBeGreaterThan(0);

      const fehlend: string[] = [];
      for (const leitung of mess.leitungen) {
        const ratio = kontrast(leitung.farbe, mess.zeichenflaeche);
        if (ratio < 3) fehlend.push(`${leitung.farbe} auf ${mess.zeichenflaeche} = ${ratio.toFixed(2)}:1`);
      }
      expect(fehlend, `Leitungen unter 3:1 auf der Zeichenfläche:\n${fehlend.join('\n')}`).toEqual([]);

      await testInfo.attach('gemalte-leitungen', {
        body: JSON.stringify({ schema, ...mess }, null, 1),
        contentType: 'application/json',
      });
    });

    test(`Legende malt dieselben Farben wie die Leitungen (${schema})`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      await expect(page.locator('.react-flow__edge').first()).toBeAttached({ timeout: 30_000 });

      const erreichbar = await zeigeLegende(page);
      if (!erreichbar) {
        // Bei 768 px gibt es keinen Schalter, der die Legende ohne Auswahl
        // öffnet, und mit Auswahl blendet EmptySelection sie aus. Die Legende
        // ist auf dieser Breite nicht erreichbar — gemessen, nicht vermutet.
        // Der Befund gehört nach AP-4 (Planer-Chrome); hier wird er vermerkt.
        testInfo.annotations.push({
          type: 'Legende bei dieser Breite nicht erreichbar',
          description: `Viewport ${testInfo.project.use?.viewport?.width ?? '?'} px: Slide-over öffnet nur mit Auswahl, die Legende gehört zu „Kein Element ausgewählt“.`,
        });
        return;
      }

      const mess = await page.evaluate(() => {
        const hex = (value: string) => {
          const m = value.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const parts = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if ((parts[3] ?? 1) < 0.02) return null;
          const zwei = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${zwei(parts[0] ?? 0)}${zwei(parts[1] ?? 0)}${zwei(parts[2] ?? 0)}`;
        };
        const gemalt = new Set<string>();
        document.querySelectorAll('.react-flow__edge path').forEach((p) => {
          const s = getComputedStyle(p);
          if (parseFloat(s.strokeWidth) < 0.4) return;
          const c = hex(s.stroke);
          if (c) gemalt.add(c);
        });
        return {
          leitungsFarben: [...gemalt],
          legende: [...document.querySelectorAll('.cad-routing-legend__row')].map((row) => {
            const pfad = row.querySelector('path')!;
            const flaeche = (() => {
              for (let n = row as Element | null; n; n = n.parentElement) {
                const c = hex(getComputedStyle(n).backgroundColor);
                if (c) return c;
              }
              return '#ffffff';
            })();
            return {
              label: row.textContent?.trim() ?? '',
              stroke: hex(getComputedStyle(pfad).stroke),
              flaeche,
            };
          }),
        };
      });

      const abweichend: string[] = [];
      for (const eintrag of mess.legende) {
        if (!eintrag.stroke) continue;
        if (!mess.leitungsFarben.includes(eintrag.stroke)) {
          abweichend.push(
            `${eintrag.label}: Legende ${eintrag.stroke}, gemalt ${mess.leitungsFarben.join('/')}`
          );
        }
      }
      expect(abweichend, `Legende und Leitung zeigen verschiedene Farben:\n${abweichend.join('\n')}`).toEqual(
        []
      );

      const duenn: string[] = [];
      for (const eintrag of mess.legende) {
        if (!eintrag.stroke) continue;
        const ratio = kontrast(eintrag.stroke, eintrag.flaeche);
        if (ratio < 3)
          duenn.push(`${eintrag.label}: ${eintrag.stroke} auf ${eintrag.flaeche} = ${ratio.toFixed(2)}:1`);
      }
      expect(duenn, `Legendenproben unter 3:1 auf ihrer Fläche:\n${duenn.join('\n')}`).toEqual([]);
    });

    test(`Auswahl ist Form, nicht Farbe (${schema})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      // NICHT `.first()`: Auf schmalen Flächen zeigt der eingepasste Plan nur
      // einen Ausschnitt (der Kastenwagen-Plan ist 610 px breit bei 375 px
      // Fläche, Zoom-Untergrenze 0,25), und der erste Knoten liegt links
      // außerhalb. Gesucht ist ein Knoten, der wirklich im Bild steht.
      const knoten = page
        .locator('.react-flow__node')
        .filter({ has: page.locator('.node-card') })
        .filter({ hasNot: page.locator('[data-id^="__"]') });
      await expect(knoten.first()).toBeAttached({ timeout: 30_000 });

      // Die Zeichenfläche ist `inert`, solange eine Hülle-Ansicht offen ist —
      // der Knoten wäre gefunden, aber nicht anklickbar. „Schaltplan“ ist die
      // Ansicht, in der die Fläche selbst bedienbar ist (Spec §6.1). Die Hülle
      // entsteht erst nach dem ersten Rendern; vorher gäbe es keinen Tab.
      if (await page.getByTestId('nav-tab-schaltplan').count()) {
        await page.getByTestId('nav-tab-schaltplan').click();
        // Einpassen abwarten, bis mindestens ein Knoten im Bild steht: Die
        // Fläche ist im Schaltplan kürzer als in der Startansicht (483 → 298
        // px). NICHT den ersten Knoten prüfen: Der eingepasste Plan ist bei
        // 375 px breiter als die Fläche, seine linke Spalte bleibt draußen.
        // Geprüft wird der Zustand, nicht die Uhr.
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
                return nodes.some((node) => {
                  const box = node.getBoundingClientRect();
                  const x = box.x + box.width / 2;
                  const y = box.y + box.height / 2;
                  if (box.width < 8) return false;
                  if (x < 4 || y < 4 || x > innerWidth - 4 || y > innerHeight - 4) return false;
                  const top = document.elementFromPoint(x, y);
                  return top?.closest('.react-flow__node') === node;
                });
              }),
            { timeout: 10_000 }
          )
          .toBe(true);
      }
      await planStehtStill(page);
      const viewport = page.viewportSize()!;
      const auswahl = await clickVisibleNode(page, knoten, viewport);
      expect(auswahl, 'kein Bauteil im Bild anklickbar').not.toBeNull();
      await expect(page.locator('.node-card--selected').first()).toBeVisible({ timeout: 10_000 });

      const nach = await page
        .locator('.node-card--selected')
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { outlineFarbe: s.outlineColor, outlineBreite: s.outlineWidth };
        });

      // Der Auswahl-Umriss folgt --text-high, nicht dem Akzent: Oxid (#a34a24)
      // und die Plus-Leitung (#c62f21) liegen bei 1,08:1 und wären
      // verwechselbar. Verglichen wird der gemessene Wert, nicht „hat sich
      // geändert“ — die Vorlage kann einen Knoten bereits ausgewählt liefern.
      const textHigh = schema === 'dunkel' ? 'rgb(232, 235, 238)' : 'rgb(22, 24, 26)';
      expect(nach.outlineBreite).toBe('2px');
      expect(nach.outlineFarbe).toBe(textHigh);
      expect(nach.outlineFarbe).not.toBe('rgb(163, 74, 36)');
      expect(nach.outlineFarbe).not.toBe('rgb(226, 136, 95)');
      expect(nach.outlineFarbe).not.toBe('rgb(198, 47, 33)');
      expect(nach.outlineFarbe).not.toBe('rgb(255, 107, 107)');
    });

    test(`Zeichen- und Seitenfläche sind getrennte Rollen (${schema})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      await expect(page.locator('.react-flow').first()).toBeVisible({ timeout: 30_000 });

      const flaechen = await page.evaluate(() => {
        const hex = (value: string) => {
          const m = value.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const parts = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          const zwei = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${zwei(parts[0] ?? 0)}${zwei(parts[1] ?? 0)}${zwei(parts[2] ?? 0)}`;
        };
        return {
          zeichnen: hex(getComputedStyle(document.querySelector('.react-flow')!).backgroundColor),
          zeichnenContainer: hex(getComputedStyle(document.querySelector('.de-canvas')!).backgroundColor),
          seite: hex(getComputedStyle(document.body).backgroundColor),
        };
      });

      // Die Zeichenfläche malt die Rollen-Farbe, nicht die Seitenfarbe: der
      // Inline-Hintergrund von FlowCanvas (--canvas-bg) liegt über .de-canvas
      // (--surface-drawing). Beide müssen übereinstimmen, sonst liegt ein
      // 1-px-Rand der falschen Farbe um das Blatt.
      expect(flaechen.zeichnen).toBe(flaechen.zeichnenContainer);

      // Drei Stufen, seit Designkonzept 2026-12: Seite/Panels (`--surface-canvas`)
      // und Zeichenblatt (`--surface-sheet`) sind getrennte Rollen — das Blatt
      // ist die hellste Fläche der Anwendung, in dunkel die tiefste. Geprüft
      // wird die GEMALTE Farbe gegen die Tokens aus `globals.css`; die alten
      // Werte (#eceef0/#131518) standen hier, solange beide Rollen denselben
      // Wert hatten.
      if (schema === 'dunkel') {
        expect(flaechen.zeichnen).toBe('#0e1114'); // --surface-sheet = --de-surface-0
        expect(flaechen.seite).toBe('#131518'); // --surface-canvas
      } else {
        expect(flaechen.zeichnen).toBe('#f8fafb'); // --surface-sheet
        expect(flaechen.seite).toBe('#e4e8ea'); // --surface-canvas
      }
      // Die Trennung ist die Aussage: In beiden Schemata dürfen Blatt und Seite
      // NICHT dieselbe Farbe tragen.
      expect(flaechen.zeichnen).not.toBe(flaechen.seite);
    });
  }
});

test.describe('Katalog und angewandte Prüfungen', () => {
  test('das Siegel trennt Regelkatalog von ausgeführten Prüfungen', async ({ page }) => {
    await page.goto(`${PLANNER_URL}?template=kastenwagen`);
    // Am Desktop sitzt das Siegel in der Werkzeugleiste, in der Handy-Hülle in
    // der Ansicht „Prüfung“ (Spec §5.2/§6.3): Die Werkzeugleiste gibt es dort
    // nicht, der Bericht ist aber derselbe. Die Hülle entsteht erst nach dem
    // ersten Rendern (Medienabfrage in `PlannerInner`) — vorher schlägt
    // `isPhoneShell` falsch an.
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    // Die Hülle entsteht nach der Medienabfrage; „Prüfung“ ist ihr Merkmal.
    await page
      .getByTestId('nav-tab-pruefung')
      .waitFor({ state: 'visible', timeout: 5_000 })
      .catch(() => undefined);
    if (await isPhoneShell(page)) {
      await page.getByTestId('nav-tab-pruefung').click();
      await expect(page.getByTestId('planner-phone-view')).toBeVisible();
    }
    const siegel = page.getByTestId('verification-seal-toggle');
    await expect(siegel).toBeVisible({ timeout: 30_000 });

    // "29 Regeln" ohne Zusatz wäre falsch: angewandt sind nur die mit Gegenstand.
    await expect(siegel).not.toHaveText(/(?<!von )29 Regeln/);

    await siegel.click();
    const bericht = page.getByTestId('verification-sheet-body');
    await expect(bericht).toContainText(/einen Gegenstand/);
    await expect(bericht).toContainText(/\d+ von \d+ Regeln|29 Regeln/);

    // Kein Durchgang darf als "erfüllt" gelten, wenn er nichts geprüft hat.
    const zeilen = await bericht.locator('li').allTextContents();
    const falsch = zeilen.filter((text) => /erfüllt/.test(text) && /0 von \d+ Regeln/.test(text));
    expect(falsch, `Durchgänge ohne Gegenstand als erfüllt:\n${falsch.join('\n')}`).toEqual([]);
  });
});

/**
 * §10 · Befund B6 (Freigabe 2026-11-04): „Statusanzeigen sind nie gefüllte
 * Knöpfe." Die Decisions-Stufe in `lib/designTokens.test.ts` rechnet mit
 * Klassennamen; hier wird die gemalte Fläche selbst befragt — dasselbe Muster,
 * das schon die Legacy-Map überführt hat (Zeilen 8-12 oben).
 */

/**
 * Der Löschknopf sitzt im Inspector, und der ist nicht auf jeder Breite offen:
 * ab Desktop gibt es den Klappgriff, unter 768 px den Knopf `phone-open-detail`
 * in der Werkzeugzone des Schaltplans. Beides wird versucht — gemessen an
 * `zeigeLegende`.
 */
async function zeigeLoeschKnopf(
  page: import('@playwright/test').Page
): Promise<import('@playwright/test').Locator> {
  const loesch = page.getByRole('button', { name: /^Löschen$/ }).first();
  if (await loesch.isVisible().catch(() => false)) return loesch;

  const reiter = page.getByTestId('phone-open-detail');
  if (await reiter.isVisible().catch(() => false)) {
    await page.getByTestId('nav-tab-schaltplan').click();
    await reiter.click();
  } else {
    const griff = page.getByRole('button', { name: /Rechte Sidebar ausklappen/ });
    if (await griff.isVisible().catch(() => false)) await griff.click();
  }
  await expect(loesch, 'Inspector zeigt keinen Löschknopf').toBeVisible({ timeout: 15_000 });
  return loesch;
}
test.describe('§10 B6 — der Löschknopf malt keine Fehlerfläche', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`Löschknopf im Inspector: Umriss in Fehlerfarbe, Kontrast ≥ 4,5:1 (${schema})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });

      // Der Einstiegsassistent kann (muss aber nicht) stehen. Er schließt sich
      // beim ersten Schritt selbst — ein Klick auf „Dialog schließen“ traf
      // deshalb ins Leere, während der Dialog schon ausblendete (im Lauf
      // gemessen: „element is not visible“, Retry bis zum Timeout). Erst
      // warten, dann nur klicken, wenn der Knopf noch steht.
      const schliessen = page.getByRole('dialog').getByRole('button', { name: 'Dialog schließen' });
      await schliessen
        .first()
        .waitFor({ state: 'visible', timeout: 8_000 })
        .catch(() => undefined);
      if (
        await schliessen
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        await schliessen
          .first()
          .click({ timeout: 5_000 })
          .catch(() => undefined);
      }
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10_000 });

      // Bauteil auswählen — derselbe Tastaturweg wie im A11y-Szenario.
      // Die Hülle startet in „Bauteile“; dort ist die Zeichenfläche `inert`,
      // also weder fokussierbar noch bedienbar (Spec §6.1).
      await page
        .getByTestId('nav-tab-schaltplan')
        .waitFor({ state: 'visible', timeout: 5_000 })
        .catch(() => undefined);
      if (await page.getByTestId('nav-tab-schaltplan').count()) {
        await page.getByTestId('nav-tab-schaltplan').click();
      }
      const knoten = page.locator('.react-flow__node[role="group"]').first();
      await expect(knoten).toBeVisible({ timeout: 20_000 });
      await knoten.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.node-card--selected').first()).toBeVisible({ timeout: 10_000 });

      // Der Inspector startet je Breite anders: Klappgriff oder Reiter.
      const loesch = await zeigeLoeschKnopf(page);

      const gemessen = await loesch.evaluate((el) => {
        const hex = (wert: string): string | null => {
          const trimmed = wert.trim();
          if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
          const m = trimmed.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const teile = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if ((teile[3] ?? 1) < 0.02) return null; // durchsichtig
          const zwei = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${zwei(teile[0] ?? 0)}${zwei(teile[1] ?? 0)}${zwei(teile[2] ?? 0)}`;
        };
        const stil = getComputedStyle(el);
        const eigeneFlaeche = hex(stil.backgroundColor);
        const flaeche =
          eigeneFlaeche ??
          (() => {
            for (let n = el.parentElement; n; n = n.parentElement) {
              const c = hex(getComputedStyle(n).backgroundColor);
              if (c) return c;
            }
            return '#ffffff';
          })();
        return {
          schrift: hex(stil.color),
          rand: hex(stil.borderColor),
          flaeche,
          gefüllt: eigeneFlaeche,
          fehlerfarbe: hex(getComputedStyle(document.documentElement).getPropertyValue('--destructive')),
        };
      });

      // Ohne diesen Nachweis wären die drei Vergleiche darunter vacuous: ein
      // nicht auflösbares Token lieferte `null` und „nicht gleich null" fiele
      // nie auf.
      expect(gemessen.fehlerfarbe, '--destructive ist nicht auflösbar').not.toBeNull();
      // 1. Keine Fehlerfläche: der Knopf darf nicht in der Statusfarbe grundiert
      //    sein — genau das war der Befund.
      expect(gemessen.gefüllt, `Grundierung ${gemessen.gefüllt} = Fehlerfarbe`).not.toBe(
        gemessen.fehlerfarbe
      );
      // 2. Umriss und Text tragen die Fehlerfarbe.
      expect(gemessen.rand).toBe(gemessen.fehlerfarbe);
      expect(gemessen.schrift).toBe(gemessen.fehlerfarbe);
      // 3. Der Text bleibt lesbar: gegen die tatsächlich gemalte Fläche.
      expect(gemessen.schrift, `unbekannte Schriftfarbe ${schema}`).not.toBeNull();
      const x = relativLuminanz(gemessen.schrift ?? '#000000');
      const y = relativLuminanz(gemessen.flaeche ?? '#ffffff');
      const verhaeltnis = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      expect(
        verhaeltnis,
        `${schema}: ${gemessen.schrift} auf ${gemessen.flaeche} = ${verhaeltnis.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
});

const FORM_CONTRAST_ROUTES = [
  '/tools/dach/',
  '/tools/heizung/',
  '/rechner/batteriekapazitaet/',
  '/rechner/spannungsabfall-12v/',
  '/rechner/solaranlage/',
  '/camper-elektrik/ladebooster/',
] as const;

test.describe('WCAG 1.4.11 & G195 — Formularfeld-Kontrast und Fokusring', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`sichtbare Formularfelder halten ≥ 3:1 Randkontrast und zeigen sichtbaren Fokusring (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });

      const borderViolations: string[] = [];
      const focusViolations: string[] = [];

      for (const route of FORM_CONTRAST_ROUTES) {
        await page.goto(route);

        const controls = page.locator(
          'input:not([type="hidden"]):not([type="range"]):not([aria-hidden="true"]), select:not([aria-hidden="true"]), [data-slot="select-trigger"]'
        );
        await expect(controls.first(), `${route} zeigt kein sichtbares Formularfeld`).toBeVisible({
          timeout: 15_000,
        });
        const count = await controls.count();
        let checkedOnRoute = 0;

        for (let i = 0; i < count; i += 1) {
          const control = controls.nth(i);
          if (!(await control.isVisible().catch(() => false))) continue;

          const borderInfo = await control.evaluate((el) => {
            const toHex = (value: string): string | null => {
              const m = value.match(/rgba?\(([^)]+)\)/);
              if (!m) return null;
              const parts = (m[1] ?? '')
                .split(/[,\s/]+/)
                .filter(Boolean)
                .map(Number);
              if ((parts[3] ?? 1) < 0.02) return null;
              const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
              return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
            };
            const effectiveBg = (node: Element | null): string => {
              for (let cur = node; cur; cur = cur.parentElement) {
                const c = toHex(getComputedStyle(cur).backgroundColor);
                if (c) return c;
              }
              return '#ffffff';
            };
            const style = getComputedStyle(el);
            const id = el.id || el.getAttribute('name') || el.getAttribute('aria-label') || el.tagName;
            const isNativeCheckbox =
              el.tagName.toLowerCase() === 'input' &&
              (el as HTMLInputElement).type === 'checkbox' &&
              style.appearance === 'auto';
            return {
              id,
              tag: el.tagName.toLowerCase(),
              isNativeCheckbox,
              borderWidth: parseFloat(style.borderTopWidth) || 0,
              borderColor: toHex(style.borderTopColor),
              bg: effectiveBg(el),
              parentBg: effectiveBg(el.parentElement),
            };
          });

          checkedOnRoute += 1;

          if ((!borderInfo.isNativeCheckbox && borderInfo.borderWidth <= 0) || !borderInfo.borderColor) {
            borderViolations.push(`${route} [${borderInfo.id}]: kein sichtbarer Rahmen`);
          } else {
            const ratioOnSelf = kontrast(borderInfo.borderColor, borderInfo.bg);
            const ratioOnParent = kontrast(borderInfo.borderColor, borderInfo.parentBg);
            const bestRatio = Math.max(ratioOnSelf, ratioOnParent);
            if (bestRatio < 3) {
              borderViolations.push(
                `${route} [${borderInfo.id}]: Rand ${borderInfo.borderColor} auf ${borderInfo.bg}/${borderInfo.parentBg} = ${bestRatio.toFixed(2)}:1 (< 3:1)`
              );
            }
          }

          await control.scrollIntoViewIfNeeded();
          // Tastaturmodalität aktivieren, damit :focus-visible auf Buttons/Checkboxen greift (G195).
          await page.keyboard.press('Shift');
          await control.focus();

          const focusInfo = await control.evaluate((el) => {
            const toHex = (value: string): string | null => {
              const m = value.match(/rgba?\(([^)]+)\)/);
              if (!m) return null;
              const parts = (m[1] ?? '')
                .split(/[,\s/]+/)
                .filter(Boolean)
                .map(Number);
              if ((parts[3] ?? 1) < 0.02) return null;
              const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
              return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
            };
            const effectiveBg = (node: Element | null): string => {
              for (let cur = node; cur; cur = cur.parentElement) {
                const c = toHex(getComputedStyle(cur).backgroundColor);
                if (c) return c;
              }
              return '#ffffff';
            };
            const firstOpaqueColor = (value: string): string | null => {
              const matches = value.matchAll(/rgba?\(([^)]+)\)/g);
              for (const m of matches) {
                const candidate = toHex(`rgba(${m[1] ?? ''})`);
                if (candidate) return candidate;
              }
              return null;
            };
            const style = getComputedStyle(el);
            const outlineWidth = style.outlineStyle !== 'none' ? parseFloat(style.outlineWidth) || 0 : 0;
            const outlineColor = outlineWidth > 0 ? toHex(style.outlineColor) : null;
            const shadowColor = style.boxShadow !== 'none' ? firstOpaqueColor(style.boxShadow) : null;
            return {
              id: el.id || el.getAttribute('name') || el.getAttribute('aria-label') || el.tagName,
              outlineWidth,
              outlineColor,
              shadowColor,
              bg: effectiveBg(el),
              parentBg: effectiveBg(el.parentElement),
            };
          });

          const outlineRatio = focusInfo.outlineColor
            ? Math.max(
                kontrast(focusInfo.outlineColor, focusInfo.bg),
                kontrast(focusInfo.outlineColor, focusInfo.parentBg)
              )
            : 0;
          const shadowRatio = focusInfo.shadowColor
            ? Math.max(
                kontrast(focusInfo.shadowColor, focusInfo.bg),
                kontrast(focusInfo.shadowColor, focusInfo.parentBg)
              )
            : 0;

          if (outlineRatio < 3 && shadowRatio < 3) {
            focusViolations.push(
              `${route} [${focusInfo.id}]: kein Fokusring ≥ 3:1 (outline=${focusInfo.outlineWidth}px ${focusInfo.outlineColor ?? 'none'}, shadow=${focusInfo.shadowColor ?? 'none'})`
            );
          }
        }

        expect(checkedOnRoute, `${route} hat keine sichtbaren Formularfelder`).toBeGreaterThan(0);
      }

      expect(
        borderViolations,
        `Formularfeld-Ränder unter 3:1 (${schema}):\n${borderViolations.join('\n')}`
      ).toEqual([]);
      expect(
        focusViolations,
        `Fehlende oder kontrastarme Fokusrings (${schema}):\n${focusViolations.join('\n')}`
      ).toEqual([]);
    });
  }
});

interface RouteControlGroups {
  route: string;
  /** Optionale `<details>`-Container, die vor der Kontrastprüfung geöffnet werden (z. B. standardmäßig eingeklappte Sektionen). */
  openDisclosures?: readonly string[];
  groups: readonly {
    label: string;
    selector: string;
    /** Wenn gesetzt, wird der sichtbare Rahmen auf diesem inneren Element gemessen (z. B. Info-Badge). */
    borderTargetSelector?: string;
  }[];
}

const INTERACTIVE_BUTTON_CONTRAST_ROUTES: readonly RouteControlGroups[] = [
  {
    route: '/camper-elektrik/ladebooster/',
    groups: [
      { label: 'Ladebooster-Filter', selector: '.lb-filter button' },
      { label: 'Ladebooster-Sortierung', selector: '.lb-sort button' },
    ],
  },
  {
    route: '/tools/heizung/',
    openDisclosures: ['[data-testid="heizung-advanced-disclosure"]'],
    groups: [
      {
        label: 'Heizung-Dämmstärke-Schalter (inaktiv)',
        selector: '[aria-labelledby="insulation-thickness-title"] button[aria-pressed="false"]',
      },
      {
        label: 'Heizung-Info-Trigger',
        selector: 'details > summary[aria-label^="Erklärung zu "]',
        borderTargetSelector: 'span.rounded-sm',
      },
      {
        label: 'Heizung-Details-Klappfeld',
        selector: '[data-testid="heizung-details-disclosure"] > summary',
      },
    ],
  },
  {
    route: '/rechner/wechselrichter/',
    groups: [
      {
        label: 'Wechselrichter-Preset-Chips',
        selector:
          '#wechselrichter-geraet-hinzufuegen >> xpath=ancestor::div[1]/following-sibling::div[1]//button',
      },
    ],
  },
  {
    route: '/elektrik-planung/',
    groups: [
      {
        label: 'Elektrik-Planung sekundäre CTA-Links',
        selector: '.node-card a.border',
      },
    ],
  },
  {
    route: '/',
    groups: [
      {
        label: 'Startseite interaktive Werkzeug- und Guide-Karten',
        selector: '#werkzeuge li > a, #guides li > a',
      },
    ],
  },
] as const;

test.describe('WCAG 1.4.11 & G195 — Interaktive Schalter-, Preset- und Disclosure-Ränder', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`alle Schalter-, Sortier-, Preset- und Disclosure-Ränder halten ≥ 3:1 (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({
        colorScheme: schema === 'dunkel' ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });

      const borderViolations: string[] = [];
      const hoverViolations: string[] = [];
      const focusViolations: string[] = [];

      const measureBorderAndFocus = async (
        locator: import('@playwright/test').Locator,
        borderTargetSelector?: string
      ) =>
        locator.evaluate(async (el, innerSelector) => {
          const toHex = (value: string): string | null => {
            const m = value.match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const parts = (m[1] ?? '')
              .split(/[,\s/]+/)
              .filter(Boolean)
              .map(Number);
            if ((parts[3] ?? 1) < 0.02) return null;
            const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
            return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
          };
          const effectiveBg = (node: Element | null): string => {
            for (let cur = node; cur; cur = cur.parentElement) {
              const c = toHex(getComputedStyle(cur).backgroundColor);
              if (c) return c;
            }
            return '#ffffff';
          };
          const opaqueColors = (value: string): string[] => {
            const colors: string[] = [];
            const matches = value.matchAll(/rgba?\(([^)]+)\)/g);
            for (const m of matches) {
              const candidate = toHex(`rgba(${m[1] ?? ''})`);
              if (candidate) colors.push(candidate);
            }
            return colors;
          };
          const borderEl = innerSelector ? (el.querySelector(innerSelector) ?? el) : el;
          // Under prefers-reduced-motion: reduce, globals.css sets transition-duration: 0.01ms,
          // so box-shadow/border-color transitions still start at t=0 until the next frame ticks.
          // Force style recalc and await any active transitions before reading computed styles.
          void getComputedStyle(el).boxShadow;
          void getComputedStyle(borderEl).borderTopColor;
          const animations = [...el.getAnimations(), ...(borderEl !== el ? borderEl.getAnimations() : [])];
          if (animations.length > 0) {
            await Promise.allSettled(animations.map((animation) => animation.finished));
          }
          const borderStyle = getComputedStyle(borderEl);
          const focusStyle = getComputedStyle(el);
          const outlineWidth =
            focusStyle.outlineStyle !== 'none' ? parseFloat(focusStyle.outlineWidth) || 0 : 0;
          const outlineColor = outlineWidth > 0 ? toHex(focusStyle.outlineColor) : null;
          const shadowColors = focusStyle.boxShadow !== 'none' ? opaqueColors(focusStyle.boxShadow) : [];
          return {
            name:
              el.getAttribute('aria-label') ||
              el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) ||
              el.tagName,
            borderWidth: parseFloat(borderStyle.borderTopWidth) || 0,
            borderColor: toHex(borderStyle.borderTopColor),
            bg: effectiveBg(borderEl),
            parentBg: effectiveBg(borderEl.parentElement),
            focusBg: effectiveBg(el),
            focusParentBg: effectiveBg(el.parentElement),
            outlineWidth,
            outlineColor,
            shadowColors,
          };
        }, borderTargetSelector);

      for (const { route, openDisclosures, groups } of INTERACTIVE_BUTTON_CONTRAST_ROUTES) {
        await page.goto(route);

        for (const disclosureSelector of openDisclosures ?? []) {
          const disclosure = page.locator(disclosureSelector);
          await expect(disclosure, `${route} Disclosure ${disclosureSelector} nicht gefunden`).toBeVisible({
            timeout: 15_000,
          });
          if (!(await disclosure.evaluate((el) => el.hasAttribute('open')))) {
            await disclosure.locator('> summary').click();
            await expect(disclosure).toHaveAttribute('open', '');
          }
        }

        const collected: {
          label: string;
          borderTargetSelector?: string;
          items: import('@playwright/test').Locator[];
        }[] = [];

        // Pass 1: Grundzustand und :focus-visible vor jeder Mausbewegung prüfen.
        await page.keyboard.press('Shift');
        for (const group of groups) {
          const items = page.locator(group.selector);
          await expect(items.first(), `${route} [${group.label}] nicht gefunden`).toBeVisible({
            timeout: 15_000,
          });
          const count = await items.count();
          const visibleItems: import('@playwright/test').Locator[] = [];

          for (let i = 0; i < count; i += 1) {
            const item = items.nth(i);
            if (!(await item.isVisible().catch(() => false))) continue;
            visibleItems.push(item);

            const base = await measureBorderAndFocus(item, group.borderTargetSelector);
            if (base.borderWidth <= 0 || !base.borderColor) {
              borderViolations.push(`${route} [${group.label} / ${base.name}]: kein sichtbarer Rahmen`);
            } else {
              const best = Math.max(
                kontrast(base.borderColor, base.bg),
                kontrast(base.borderColor, base.parentBg)
              );
              if (best < 3) {
                borderViolations.push(
                  `${route} [${group.label} / ${base.name}]: Rand ${base.borderColor} auf ${base.bg}/${base.parentBg} = ${best.toFixed(2)}:1 (< 3:1)`
                );
              }
            }

            await item.scrollIntoViewIfNeeded();
            await expect(async () => {
              await page.keyboard.press('Shift');
              await item.focus();
              const isFocusVisible = await item.evaluate((el) => el.matches(':focus-visible'));
              expect(isFocusVisible).toBe(true);
            }).toPass({ timeout: 5_000 });
            const focused = await measureBorderAndFocus(item, group.borderTargetSelector);
            if (focused.borderWidth <= 0 || !focused.borderColor) {
              focusViolations.push(
                `${route} [${group.label} / ${focused.name}]: kein sichtbarer Rahmen bei :focus-visible`
              );
            } else {
              const focusBorderRatio = Math.max(
                kontrast(focused.borderColor, focused.bg),
                kontrast(focused.borderColor, focused.parentBg)
              );
              if (focusBorderRatio < 3) {
                focusViolations.push(
                  `${route} [${group.label} / ${focused.name}]: :focus-visible-Rand ${focused.borderColor} auf ${focused.bg}/${focused.parentBg} = ${focusBorderRatio.toFixed(2)}:1 (< 3:1)`
                );
              }
            }

            const outlineRatio = focused.outlineColor
              ? Math.max(
                  kontrast(focused.outlineColor, focused.focusBg),
                  kontrast(focused.outlineColor, focused.focusParentBg)
                )
              : 0;
            const shadowRatio = focused.shadowColors.reduce(
              (best, color) =>
                Math.max(best, kontrast(color, focused.focusBg), kontrast(color, focused.focusParentBg)),
              0
            );
            if (outlineRatio < 3 && shadowRatio < 3) {
              focusViolations.push(
                `${route} [${group.label} / ${focused.name}]: kein Fokusring ≥ 3:1 (outline=${focused.outlineWidth}px ${focused.outlineColor ?? 'none'}, shadows=${focused.shadowColors.join(',') || 'none'})`
              );
            }
          }

          expect(
            visibleItems.length,
            `${route} [${group.label}] hatte keine sichtbaren Elemente`
          ).toBeGreaterThan(0);
          collected.push({
            label: group.label,
            borderTargetSelector: group.borderTargetSelector,
            items: visibleItems,
          });
        }

        // Pass 2: :hover-Zustand prüfen.
        for (const group of collected) {
          for (const item of group.items) {
            await item.scrollIntoViewIfNeeded();
            await item.hover();
            const hovered = await measureBorderAndFocus(item, group.borderTargetSelector);
            if (hovered.borderWidth <= 0 || !hovered.borderColor) {
              hoverViolations.push(
                `${route} [${group.label} / ${hovered.name}]: kein sichtbarer Rahmen bei :hover`
              );
            } else {
              const hoverRatio = Math.max(
                kontrast(hovered.borderColor, hovered.bg),
                kontrast(hovered.borderColor, hovered.parentBg)
              );
              if (hoverRatio < 3) {
                hoverViolations.push(
                  `${route} [${group.label} / ${hovered.name}]: :hover-Rand ${hovered.borderColor} auf ${hovered.bg}/${hovered.parentBg} = ${hoverRatio.toFixed(2)}:1 (< 3:1)`
                );
              }
            }
          }
        }
      }

      expect(
        borderViolations,
        `Interaktive Schalterränder unter 3:1 (${schema}):\n${borderViolations.join('\n')}`
      ).toEqual([]);
      expect(hoverViolations, `Hover-Ränder unter 3:1 (${schema}):\n${hoverViolations.join('\n')}`).toEqual(
        []
      );
      expect(focusViolations, `Fokus-Zustände unter 3:1 (${schema}):\n${focusViolations.join('\n')}`).toEqual(
        []
      );
    });
  }
});

test.describe('WCAG 1.4.11 & G195 — Planer-Assistenten, Canvas-HUD & Dachplaner-Sheet', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`Planer-Wizard-Karten, Minimap-Toggle und Dachplaner-Sheet-Schließen halten ≥ 3:1 (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({
        colorScheme: schema === 'dunkel' ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });

      const borderViolations: string[] = [];
      const hoverViolations: string[] = [];
      const focusViolations: string[] = [];

      const measureControl = async (locator: import('@playwright/test').Locator) =>
        locator.evaluate(async (el) => {
          const toHex = (value: string): string | null => {
            const m = value.match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const parts = (m[1] ?? '')
              .split(/[,\s/]+/)
              .filter(Boolean)
              .map(Number);
            if ((parts[3] ?? 1) < 0.02) return null;
            const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
            return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
          };
          const effectiveBg = (node: Element | null): string => {
            for (let cur = node; cur; cur = cur.parentElement) {
              const c = toHex(getComputedStyle(cur).backgroundColor);
              if (c) return c;
            }
            return '#ffffff';
          };
          const opaqueColors = (value: string): string[] => {
            const colors: string[] = [];
            const matches = value.matchAll(/rgba?\(([^)]+)\)/g);
            for (const m of matches) {
              const candidate = toHex(`rgba(${m[1] ?? ''})`);
              if (candidate) colors.push(candidate);
            }
            return colors;
          };
          void getComputedStyle(el).boxShadow;
          void getComputedStyle(el).borderTopColor;
          const animations = el.getAnimations();
          if (animations.length > 0) {
            await Promise.allSettled(animations.map((animation) => animation.finished));
          }
          const style = getComputedStyle(el);
          const outlineWidth = style.outlineStyle !== 'none' ? parseFloat(style.outlineWidth) || 0 : 0;
          const outlineColor = outlineWidth > 0 ? toHex(style.outlineColor) : null;
          const shadowColors = style.boxShadow !== 'none' ? opaqueColors(style.boxShadow) : [];
          return {
            name:
              el.getAttribute('aria-label') ||
              el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) ||
              el.tagName,
            borderWidth: parseFloat(style.borderTopWidth) || 0,
            borderColor: toHex(style.borderTopColor),
            bg: effectiveBg(el),
            parentBg: effectiveBg(el.parentElement),
            outlineWidth,
            outlineColor,
            shadowColors,
          };
        });

      const auditLocators = async (
        contextLabel: string,
        locator: import('@playwright/test').Locator,
        maxCount?: number
      ) => {
        const total = await locator.count();
        const limit = maxCount ? Math.min(total, maxCount) : total;
        const visibleItems: import('@playwright/test').Locator[] = [];

        await page.keyboard.press('Shift');
        for (let i = 0; i < limit; i += 1) {
          const item = locator.nth(i);
          if (!(await item.isVisible().catch(() => false))) continue;
          visibleItems.push(item);

          const base = await measureControl(item);
          if (base.borderWidth <= 0 || !base.borderColor) {
            borderViolations.push(`${contextLabel} [${base.name}]: kein sichtbarer Rahmen`);
          } else {
            const best = Math.max(
              kontrast(base.borderColor, base.bg),
              kontrast(base.borderColor, base.parentBg)
            );
            if (best < 3) {
              borderViolations.push(
                `${contextLabel} [${base.name}]: Rand ${base.borderColor} auf ${base.bg}/${base.parentBg} = ${best.toFixed(2)}:1 (< 3:1)`
              );
            }
          }

          await item.scrollIntoViewIfNeeded();
          await expect(async () => {
            await page.keyboard.press('Shift');
            await item.focus();
            const isFocusVisible = await item.evaluate((el) => el.matches(':focus-visible'));
            expect(isFocusVisible).toBe(true);
          }).toPass({ timeout: 5_000 });

          const focused = await measureControl(item);
          if (focused.borderWidth <= 0 || !focused.borderColor) {
            focusViolations.push(
              `${contextLabel} [${focused.name}]: kein sichtbarer Rahmen bei :focus-visible`
            );
          } else {
            const focusBorderRatio = Math.max(
              kontrast(focused.borderColor, focused.bg),
              kontrast(focused.borderColor, focused.parentBg)
            );
            if (focusBorderRatio < 3) {
              focusViolations.push(
                `${contextLabel} [${focused.name}]: :focus-visible-Rand ${focused.borderColor} auf ${focused.bg}/${focused.parentBg} = ${focusBorderRatio.toFixed(2)}:1 (< 3:1)`
              );
            }
          }

          const outlineRatio = focused.outlineColor
            ? Math.max(
                kontrast(focused.outlineColor, focused.bg),
                kontrast(focused.outlineColor, focused.parentBg)
              )
            : 0;
          const shadowRatio = focused.shadowColors.reduce(
            (best, color) => Math.max(best, kontrast(color, focused.bg), kontrast(color, focused.parentBg)),
            0
          );
          if (outlineRatio < 3 && shadowRatio < 3) {
            focusViolations.push(
              `${contextLabel} [${focused.name}]: kein Fokusring ≥ 3:1 (outline=${focused.outlineWidth}px ${focused.outlineColor ?? 'none'}, shadows=${focused.shadowColors.join(',') || 'none'})`
            );
          }
        }

        expect(visibleItems.length, `${contextLabel} hatte keine sichtbaren Elemente`).toBeGreaterThan(0);

        for (const item of visibleItems) {
          await item.scrollIntoViewIfNeeded();
          await item.hover();
          const hovered = await measureControl(item);
          if (hovered.borderWidth <= 0 || !hovered.borderColor) {
            hoverViolations.push(`${contextLabel} [${hovered.name}]: kein sichtbarer Rahmen bei :hover`);
          } else {
            const hoverRatio = Math.max(
              kontrast(hovered.borderColor, hovered.bg),
              kontrast(hovered.borderColor, hovered.parentBg)
            );
            if (hoverRatio < 3) {
              hoverViolations.push(
                `${contextLabel} [${hovered.name}]: :hover-Rand ${hovered.borderColor} auf ${hovered.bg}/${hovered.parentBg} = ${hoverRatio.toFixed(2)}:1 (< 3:1)`
              );
            }
          }
        }
      };

      // 1. /planer/ — OnboardingWizard (unselected RadioCardOption & vehicle toggles) + EblRetrofitWizard
      await page.goto(PLANNER_URL);
      const onboardingDialog = page.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
      await expect(onboardingDialog).toBeVisible({ timeout: 30_000 });

      await auditLocators(
        '/planer/ OnboardingWizard Spannungskarten',
        onboardingDialog.locator(
          '[data-testid="onboarding-voltage-grid"] [role="radio"][aria-checked="false"]'
        )
      );
      await auditLocators(
        '/planer/ OnboardingWizard Fahrzeugkarten',
        onboardingDialog.locator('[data-testid="onboarding-vehicle-grid"] button[aria-pressed="false"]'),
        2
      );

      await onboardingDialog.getByTestId('onboarding-open-ebl-wizard').click();
      const eblDialog = page.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
      await expect(eblDialog).toBeVisible({ timeout: 15_000 });
      await auditLocators(
        '/planer/ EblRetrofitWizard EBL-Modelle',
        eblDialog.locator('[data-testid^="ebl-model-"][aria-checked="false"]'),
        2
      );

      // 2. /planer/?template=kastenwagen — FlowCanvas minimap-toggle (auf kompakten Tablet-Viewports)
      await page.goto(`${PLANNER_URL}?template=kastenwagen`);
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.react-flow__node').first()).toBeAttached({ timeout: 30_000 });
      const minimapToggle = page.getByTestId('minimap-toggle');
      if (await minimapToggle.isVisible().catch(() => false)) {
        await auditLocators('/planer/ FlowCanvas minimap-toggle', minimapToggle);
      }

      // 3. /tools/dach/ — Mobiles Sheet Schließen-Button (auf Tablet/Mobile-Viewports)
      await page.goto('/tools/dach/');
      const bauteileTrigger = page.getByRole('button', { name: 'Bauteile' });
      if (await bauteileTrigger.isVisible().catch(() => false)) {
        await bauteileTrigger.click();
        const mobileSheet = page.getByTestId('dach-mobile-sheet');
        await expect(mobileSheet).toBeVisible({ timeout: 15_000 });
        await auditLocators(
          '/tools/dach/ Mobile-Sheet Schließen',
          mobileSheet.getByRole('button', { name: 'Unteres Panel schließen' })
        );
      }

      expect(
        borderViolations,
        `Planer-/Dachplaner-Steuerelemente unter 3:1 (${schema}):\n${borderViolations.join('\n')}`
      ).toEqual([]);
      expect(
        hoverViolations,
        `Planer-/Dachplaner-Hover-Ränder unter 3:1 (${schema}):\n${hoverViolations.join('\n')}`
      ).toEqual([]);
      expect(
        focusViolations,
        `Planer-/Dachplaner-Fokus-Zustände unter 3:1 (${schema}):\n${focusViolations.join('\n')}`
      ).toEqual([]);
    });
  }
});

test.describe('WCAG 1.4.11 & G195 — Range-Slider-Spurkontrast (/tools/heizung/)', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`.range-slider Spuren auf /tools/heizung/ halten ≥ 3:1 Kontrast und sichtbaren Fokusring (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({
        colorScheme: schema === 'dunkel' ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });

      await page.goto('/tools/heizung/');

      const advancedDisclosure = page.locator('[data-testid="heizung-advanced-disclosure"]');
      if (await advancedDisclosure.isVisible().catch(() => false)) {
        if (!(await advancedDisclosure.evaluate((el) => el.hasAttribute('open')))) {
          await advancedDisclosure.locator('> summary').click();
          await expect(advancedDisclosure).toHaveAttribute('open', '');
        }
      }

      const sliders = page.locator('input[type="range"].range-slider');
      await expect(sliders.first(), '/tools/heizung/ zeigt keinen .range-slider').toBeVisible({
        timeout: 15_000,
      });

      const count = await sliders.count();
      expect(count, '/tools/heizung/ sollte sichtbare .range-slider enthalten').toBeGreaterThan(0);

      const trackViolations: string[] = [];
      const focusViolations: string[] = [];

      await page.keyboard.press('Shift');
      for (let i = 0; i < count; i += 1) {
        const slider = sliders.nth(i);
        if (!(await slider.isVisible().catch(() => false))) continue;

        const trackInfo = await slider.evaluate((el) => {
          const toHex = (value: string): string | null => {
            const m = value.match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const parts = (m[1] ?? '')
              .split(/[,\s/]+/)
              .filter(Boolean)
              .map(Number);
            if ((parts[3] ?? 1) < 0.02) return null;
            const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
            return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
          };
          const effectiveBg = (node: Element | null): string => {
            for (let cur = node; cur; cur = cur.parentElement) {
              const c = toHex(getComputedStyle(cur).backgroundColor);
              if (c) return c;
            }
            return '#ffffff';
          };
          // Chromium gibt für UA-Shadow-Pseudoelemente (::-webkit-slider-runnable-track)
          // über getComputedStyle(el, pseudo) keinen Track-Hintergrund zurück. Deshalb
          // lesen wir die aktive CSS-Regel aus document.styleSheets (inkl. @layer) und
          // werten ihren Wert im echten Element-Kontext per Probe-Element aus.
          let trackBgDecl = '';
          const walkRules = (rules: CSSRuleList) => {
            for (const rule of Array.from(rules)) {
              if ('selectorText' in rule && typeof rule.selectorText === 'string') {
                const styleRule = rule as CSSStyleRule;
                const selectors = styleRule.selectorText.split(',').map((s) => s.trim());
                if (selectors.includes('.range-slider::-webkit-slider-runnable-track')) {
                  const candidate =
                    styleRule.style.getPropertyValue('background-color').trim() ||
                    styleRule.style.getPropertyValue('background').trim();
                  if (candidate) trackBgDecl = candidate;
                }
              }
              if ('cssRules' in rule && rule.cssRules) {
                walkRules((rule as CSSGroupingRule).cssRules);
              }
            }
          };
          for (const sheet of Array.from(document.styleSheets)) {
            try {
              if (sheet.cssRules) walkRules(sheet.cssRules);
            } catch {
              // Externe Stylesheets ohne CORS ignorieren.
            }
          }

          let trackColor: string | null = null;
          if (trackBgDecl && el.parentElement) {
            const probe = document.createElement('span');
            probe.style.background = trackBgDecl;
            el.parentElement.appendChild(probe);
            trackColor = toHex(getComputedStyle(probe).backgroundColor);
            probe.remove();
          }

          return {
            name: el.getAttribute('aria-label') || el.id || 'slider',
            trackColor,
            parentBg: effectiveBg(el.parentElement),
          };
        });

        if (!trackInfo.trackColor) {
          trackViolations.push(`/tools/heizung/ [${trackInfo.name}]: keine sichtbare Slider-Spur`);
        } else {
          const ratio = kontrast(trackInfo.trackColor, trackInfo.parentBg);
          if (ratio < 3) {
            trackViolations.push(
              `/tools/heizung/ [${trackInfo.name}]: Spur ${trackInfo.trackColor} auf ${trackInfo.parentBg} = ${ratio.toFixed(2)}:1 (< 3:1)`
            );
          }
        }

        await slider.scrollIntoViewIfNeeded();
        await expect(async () => {
          await page.keyboard.press('Shift');
          await slider.focus();
          const isFocusVisible = await slider.evaluate((el) => el.matches(':focus-visible'));
          expect(isFocusVisible).toBe(true);
        }).toPass({ timeout: 5_000 });

        const focusInfo = await slider.evaluate((el) => {
          const toHex = (value: string): string | null => {
            const m = value.match(/rgba?\(([^)]+)\)/);
            if (!m) return null;
            const parts = (m[1] ?? '')
              .split(/[,\s/]+/)
              .filter(Boolean)
              .map(Number);
            if ((parts[3] ?? 1) < 0.02) return null;
            const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
            return `#${two(parts[0] ?? 0)}${two(parts[1] ?? 0)}${two(parts[2] ?? 0)}`;
          };
          const effectiveBg = (node: Element | null): string => {
            for (let cur = node; cur; cur = cur.parentElement) {
              const c = toHex(getComputedStyle(cur).backgroundColor);
              if (c) return c;
            }
            return '#ffffff';
          };
          const style = getComputedStyle(el);
          const outlineWidth = style.outlineStyle !== 'none' ? parseFloat(style.outlineWidth) || 0 : 0;
          const outlineColor = outlineWidth > 0 ? toHex(style.outlineColor) : null;
          return {
            name: el.getAttribute('aria-label') || el.id || 'slider',
            outlineWidth,
            outlineColor,
            parentBg: effectiveBg(el.parentElement),
          };
        });

        const outlineRatio = focusInfo.outlineColor
          ? kontrast(focusInfo.outlineColor, focusInfo.parentBg)
          : 0;
        if (outlineRatio < 3) {
          focusViolations.push(
            `/tools/heizung/ [${focusInfo.name}]: kein Fokusring ≥ 3:1 (outline=${focusInfo.outlineWidth}px ${focusInfo.outlineColor ?? 'none'})`
          );
        }
      }

      expect(trackViolations, `Slider-Spuren unter 3:1 (${schema}):\n${trackViolations.join('\n')}`).toEqual(
        []
      );
      expect(
        focusViolations,
        `Slider-Fokusrings unter 3:1 (${schema}):\n${focusViolations.join('\n')}`
      ).toEqual([]);
    });
  }
});

test.describe('WCAG 1.4.3 — Dachplaner Attribution-Link Kontrast', () => {
  for (const schema of ['hell', 'dunkel'] as const) {
    test(`React-Flow-Attribution auf /tools/dach/ hält ≥ 4,5:1 Kontrast und zeigt Fokusring (${schema})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: schema === 'dunkel' ? 'dark' : 'light' });
      await page.goto('/tools/dach/', { waitUntil: 'load' });

      const link = page.locator('.react-flow-wrapper .react-flow__attribution a').first();
      await expect(link, `Attribution-Link auf /tools/dach/ fehlt (${schema})`).toBeVisible({
        timeout: 15_000,
      });

      const measured = await link.evaluate((el) => {
        const parseRgba = (value: string): [number, number, number, number] | null => {
          const m = value.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const parts = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
          return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
        };
        const toHex = (rgb: [number, number, number]): string => {
          const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${two(rgb[0])}${two(rgb[1])}${two(rgb[2])}`;
        };
        const composite = (
          fg: [number, number, number, number],
          bg: [number, number, number]
        ): [number, number, number] => {
          const a = fg[3];
          return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
        };

        const chain: Element[] = [];
        for (let cur: Element | null = el; cur; cur = cur.parentElement) {
          chain.push(cur);
        }
        let bg: [number, number, number] = [255, 255, 255];
        for (let i = chain.length - 1; i >= 0; i -= 1) {
          const parsed = parseRgba(getComputedStyle(chain[i]!).backgroundColor);
          if (parsed && parsed[3] > 0) {
            bg = composite(parsed, bg);
          }
        }

        const style = getComputedStyle(el);
        const textRgba = parseRgba(style.color);
        const textRgb = textRgba ? composite(textRgba, bg) : null;
        const container = el.closest('.react-flow__attribution');
        const containerBg = container ? parseRgba(getComputedStyle(container).backgroundColor) : null;

        return {
          textHex: textRgb ? toHex(textRgb) : null,
          bgHex: toHex(bg),
          containerBgAlpha: containerBg ? containerBg[3] : 0,
        };
      });

      expect(measured.textHex, `unbekannte Schriftfarbe (${schema})`).not.toBeNull();
      expect(
        measured.containerBgAlpha,
        `Attribution-Container hat unerwartete Hintergrundfläche (${schema})`
      ).toBe(0);

      const ratio = kontrast(measured.textHex!, measured.bgHex);
      expect(
        ratio,
        `/tools/dach/ Attribution (${schema}): ${measured.textHex} auf ${measured.bgHex} = ${ratio.toFixed(2)}:1 (< 4,5:1)`
      ).toBeGreaterThanOrEqual(4.5);

      await link.scrollIntoViewIfNeeded();
      await expect(async () => {
        await page.keyboard.press('Shift');
        await link.focus();
        const isFocusVisible = await link.evaluate((el) => el.matches(':focus-visible'));
        expect(isFocusVisible).toBe(true);
      }).toPass({ timeout: 5_000 });

      const focusInfo = await link.evaluate((el) => {
        const parseRgba = (value: string): [number, number, number, number] | null => {
          const m = value.match(/rgba?\(([^)]+)\)/);
          if (!m) return null;
          const parts = (m[1] ?? '')
            .split(/[,\s/]+/)
            .filter(Boolean)
            .map(Number);
          if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
          return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
        };
        const toHex = (rgb: [number, number, number]): string => {
          const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
          return `#${two(rgb[0])}${two(rgb[1])}${two(rgb[2])}`;
        };
        const style = getComputedStyle(el);
        const outlineWidth = style.outlineStyle !== 'none' ? parseFloat(style.outlineWidth) || 0 : 0;
        const outlineRgba = outlineWidth > 0 ? parseRgba(style.outlineColor) : null;
        return {
          outlineWidth,
          outlineHex: outlineRgba ? toHex([outlineRgba[0], outlineRgba[1], outlineRgba[2]]) : null,
        };
      });

      expect(
        focusInfo.outlineWidth,
        `Fokusring fehlt auf Attribution-Link (${schema})`
      ).toBeGreaterThanOrEqual(2);
      expect(focusInfo.outlineHex, `Fokusring-Farbe fehlt (${schema})`).not.toBeNull();
      const focusRatio = kontrast(focusInfo.outlineHex!, measured.bgHex);
      expect(
        focusRatio,
        `/tools/dach/ Attribution Fokusring (${schema}): ${focusInfo.outlineHex} auf ${measured.bgHex} = ${focusRatio.toFixed(2)}:1 (< 3:1)`
      ).toBeGreaterThanOrEqual(3);
    });
  }
});
