import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const HAS_VISUAL_LAB_EXPORT = existsSync(join(process.cwd(), 'out', 'visual-lab', 'index.html'));

const VARIANTS = ['a', 'b', 'c'] as const;
const SCREENS = ['start', 'ratgeber', 'rechner', 'planer'] as const;
const REVIEW_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;
const CONTENT_SELECTORS = {
  start: '.cp-home',
  ratgeber: '.cp-article-page',
  rechner: '.cp-calculator-page',
  planer: '.cp-planner-page',
} as const;

function runOnceOnDesktopProject(): void {
  test.skip(test.info().project.name !== 'desktop-1440', 'Die Vergleichsmatrix läuft einmal pro E2E-Lauf.');
}

test.describe('VIS-PR-01 · isolierte Designexploration', () => {
  test.beforeEach(() => {
    test.skip(
      !HAS_VISUAL_LAB_EXPORT && !process.env.E2E_BASE_URL,
      '/visual-lab/ ist im Produktions-Export ausgeschlossen.'
    );
  });

  test('alle zwölf Routen bleiben an den vier Vergleichs-Viewports bedienbar', async ({ page }) => {
    runOnceOnDesktopProject();
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const viewport of REVIEW_VIEWPORTS) {
      await page.setViewportSize(viewport);

      for (const screen of SCREENS) {
        const comparableContent: string[] = [];

        for (const variant of VARIANTS) {
          const route = `/visual-lab/${variant}/${screen}/`;
          const response = await page.goto(route, { waitUntil: 'load' });

          expect(response?.status(), `${route} muss erreichbar sein`).toBe(200);
          await expect(page.locator('[data-prototype-screen]')).toHaveAttribute(
            'data-prototype-screen',
            screen
          );
          await expect(page.locator('[data-prototype-variant]')).toHaveAttribute(
            'data-prototype-variant',
            variant
          );
          await expect(page.locator('h1')).toHaveCount(1);
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

          const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(
            documentWidth,
            `${route} darf bei ${viewport.width}px nicht horizontal überlaufen`
          ).toBeLessThanOrEqual(viewport.width);
          const content = await page
            .locator(CONTENT_SELECTORS[screen])
            .evaluate((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '');
          comparableContent.push(content);
        }

        expect(comparableContent[1], `${screen}: Inhalt A/B muss gleich sein`).toBe(comparableContent[0]);
        expect(comparableContent[2], `${screen}: Inhalt A/C muss gleich sein`).toBe(comparableContent[0]);
      }
    }

    expect(pageErrors, 'Prototyp-Routen sollen keine Laufzeitfehler werfen').toEqual([]);
  });

  test('Ratgeber teilt in A/B/C Formel, Tabelle, Warnung, Quellen und FAQ', async ({ page }) => {
    runOnceOnDesktopProject();

    let referenceContent: string | undefined;
    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/ratgeber/`);
      await expect(page.locator('.cp-formula-block')).not.toHaveCount(0);
      await expect(page.locator('.cp-article-table-figure table')).not.toHaveCount(0);
      await expect(page.locator('.cp-callout--warning')).not.toHaveCount(0);
      await expect(page.locator('#quellen')).toHaveCount(1);
      await expect(page.locator('.cp-article-faq details')).not.toHaveCount(0);

      const content = await page
        .locator('.cp-article-page')
        .evaluate((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '');
      if (referenceContent === undefined) referenceContent = content;
      else
        expect(content, `Ratgeber-Inhalt ${variant} muss dem Referenzinhalt entsprechen`).toBe(
          referenceContent
        );
    }
  });

  test('Ratgeber-Spalten und Inhaltsverzeichnis überlagern in A/B/C bei keiner Prüfbreite Text', async ({
    page,
  }) => {
    runOnceOnDesktopProject();
    test.setTimeout(120_000);

    for (const viewport of REVIEW_VIEWPORTS) {
      await page.setViewportSize(viewport);

      for (const variant of VARIANTS) {
        await page.goto(`/visual-lab/${variant}/ratgeber/`, { waitUntil: 'load' });
        await page.evaluate(async () => document.fonts.ready);

        const problems = await page.evaluate(() => {
          type Box = { left: number; right: number; top: number; bottom: number };
          const readBox = (element: Element): Box => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return { left, right, top, bottom };
          };
          const intersects = (a: Box, b: Box) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          const columns: Array<{ name: string; element: HTMLElement; box: Box }> = [];
          const candidates = [
            ['Inhaltsverzeichnis', '.cp-article-toc'],
            ['Artikel', '.cp-article-body'],
            ['Randnotiz', '.cp-article-margin-note'],
          ] as const;

          for (const [name, selector] of candidates) {
            const element = document.querySelector(selector);
            if (!(element instanceof HTMLElement)) continue;
            const style = getComputedStyle(element);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            columns.push({ name, element, box: readBox(element) });
          }

          const issues: string[] = [];
          const layoutElement = document.querySelector('.cp-article-layout');
          const layoutBox = layoutElement instanceof HTMLElement ? readBox(layoutElement) : null;
          if (!layoutBox) issues.push('Ratgeber-Layout fehlt');

          for (const column of columns) {
            if (
              layoutBox &&
              (column.box.left < layoutBox.left - 1 || column.box.right > layoutBox.right + 1)
            ) {
              issues.push(`${column.name} liegt außerhalb der Layout-Bounding-Box`);
            }
          }

          if (layoutBox && (layoutBox.left < -1 || layoutBox.right > window.innerWidth + 1)) {
            issues.push('Ratgeber-Layout reicht über den Viewport hinaus');
          }

          for (let first = 0; first < columns.length; first += 1) {
            for (let second = first + 1; second < columns.length; second += 1) {
              const a = columns[first]!;
              const b = columns[second]!;
              if (intersects(a.box, b.box)) issues.push(`${a.name} überlappt ${b.name}`);
            }
          }

          for (const column of columns) {
            const walker = document.createTreeWalker(column.element, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode();
            while (node) {
              const text = node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
              const parent = node.parentElement;
              if (text && parent) {
                const style = getComputedStyle(parent);
                if (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0) {
                  const range = document.createRange();
                  range.selectNodeContents(node);
                  for (const rect of Array.from(range.getClientRects())) {
                    if (rect.width < 1 || rect.height < 1) continue;
                    const fragment = {
                      left: rect.left,
                      right: rect.right,
                      top: rect.top,
                      bottom: rect.bottom,
                    };
                    const anchor = parent.closest('a');
                    if (anchor) {
                      const anchorBox = readBox(anchor);
                      if (
                        fragment.left < anchorBox.left - 1 ||
                        fragment.right > anchorBox.right + 1 ||
                        fragment.top < anchorBox.top - 1 ||
                        fragment.bottom > anchorBox.bottom + 1
                      ) {
                        issues.push(`Linktext wird abgeschnitten: ${text.slice(0, 45)}`);
                      }
                    }
                    if (
                      !parent.closest('.cp-table-scroll') &&
                      (fragment.left < column.box.left - 1 ||
                        fragment.right > column.box.right + 1 ||
                        fragment.top < column.box.top - 1 ||
                        fragment.bottom > column.box.bottom + 1)
                    ) {
                      issues.push(`${column.name} enthält nicht vollständig: ${text.slice(0, 45)}`);
                    }
                    for (const neighbor of columns) {
                      if (neighbor.name !== column.name && intersects(fragment, neighbor.box)) {
                        issues.push(`${column.name}-Text überlagert ${neighbor.name}: ${text.slice(0, 45)}`);
                      }
                    }
                  }
                }
              }
              node = walker.nextNode();
            }
          }

          if (window.innerWidth <= 620) {
            const mobileLabelSelectors = [
              '.cp-variant-switcher__item > span:last-child',
              '.cp-screen-switcher__item',
              '.cp-context-label',
              '.cp-preview-context > span:last-child',
              '.cp-preview-disclaimer > span',
            ];
            for (const selector of mobileLabelSelectors) {
              for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
                const box = readBox(element);
                const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                let node = walker.nextNode();
                while (node) {
                  const labelText = node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
                  if (labelText) {
                    const range = document.createRange();
                    range.selectNodeContents(node);
                    for (const rect of Array.from(range.getClientRects())) {
                      if (
                        rect.left < box.left - 1 ||
                        rect.right > box.right + 1 ||
                        rect.top < box.top - 1 ||
                        rect.bottom > box.bottom + 1
                      ) {
                        issues.push(`Mobiler Text abgeschnitten (${selector}): ${labelText.slice(0, 45)}`);
                      }
                    }
                  }
                  node = walker.nextNode();
                }
              }
            }
          }

          return [...new Set(issues)].slice(0, 12);
        });

        expect(
          problems,
          `${variant}/ratgeber bei ${viewport.width}×${viewport.height}: Text muss innerhalb seiner Bounding-Box bleiben`
        ).toEqual([]);
      }
    }
  });

  test('Textkontrast bleibt in A/B/C an allen Prüfbreiten lesbar', async ({ page }) => {
    runOnceOnDesktopProject();
    test.setTimeout(120_000);

    for (const viewport of REVIEW_VIEWPORTS) {
      await page.setViewportSize(viewport);

      for (const screen of SCREENS) {
        for (const variant of VARIANTS) {
          await page.goto(`/visual-lab/${variant}/${screen}/`, { waitUntil: 'load' });
          await page.evaluate(async () => document.fonts.ready);

          const lowContrast = await page.evaluate(() => {
            type Color = { r: number; g: number; b: number; a: number };
            const parseColor = (value: string): Color | null => {
              const match = value.match(/rgba?\(([^)]+)\)/);
              if (!match) return null;
              const values = match[1]!.split(',').map((part) => Number(part.trim()));
              return { r: values[0]!, g: values[1]!, b: values[2]!, a: values[3] ?? 1 };
            };
            const composite = (foreground: Color, background: Color): Color => ({
              r: foreground.r * foreground.a + background.r * (1 - foreground.a),
              g: foreground.g * foreground.a + background.g * (1 - foreground.a),
              b: foreground.b * foreground.a + background.b * (1 - foreground.a),
              a: 1,
            });
            const backgroundFor = (element: HTMLElement): Color => {
              let background: Color = { r: 255, g: 255, b: 255, a: 1 };
              const ancestors: HTMLElement[] = [];
              for (let current: HTMLElement | null = element; current; current = current.parentElement) {
                ancestors.push(current);
              }
              for (const ancestor of ancestors.reverse()) {
                const color = parseColor(getComputedStyle(ancestor).backgroundColor);
                if (color && color.a > 0) background = composite(color, background);
              }
              return background;
            };
            const luminance = (color: Color) => {
              const channel = (value: number) => {
                const normalized = value / 255;
                return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
              };
              return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
            };
            const contrast = (foreground: Color, background: Color) => {
              const lighter = Math.max(luminance(foreground), luminance(background));
              const darker = Math.min(luminance(foreground), luminance(background));
              return (lighter + 0.05) / (darker + 0.05);
            };
            const failures: string[] = [];
            const root = document.querySelector('.cp-lab-shell');
            if (!root) return ['Visual-Lab-Shell fehlt'];

            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode();
            while (node) {
              const text = node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
              const element = node.parentElement;
              if (text && element && !element.closest('script,style,svg')) {
                let opacity = 1;
                let visible = true;
                for (let current: HTMLElement | null = element; current; current = current.parentElement) {
                  const style = getComputedStyle(current);
                  if (style.display === 'none' || style.visibility === 'hidden') visible = false;
                  opacity *= Number(style.opacity);
                }
                if (visible && opacity > 0) {
                  const style = getComputedStyle(element);
                  const foreground = parseColor(style.color);
                  if (foreground) {
                    foreground.a *= opacity;
                    const size = Number.parseFloat(style.fontSize);
                    const weight = Number.parseInt(style.fontWeight, 10) || 400;
                    const required = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
                    if (
                      contrast(composite(foreground, backgroundFor(element)), backgroundFor(element)) + 0.01 <
                      required
                    ) {
                      failures.push(`${element.className || element.tagName}: ${text.slice(0, 55)}`);
                    }
                  }
                }
              }
              node = walker.nextNode();
            }

            for (const input of Array.from(root.querySelectorAll<HTMLInputElement>('input[placeholder]'))) {
              const style = getComputedStyle(input, '::placeholder');
              const foreground = parseColor(style.color);
              if (!foreground) continue;
              foreground.a *= Number(style.opacity);
              const background = backgroundFor(input);
              if (contrast(composite(foreground, background), background) + 0.01 < 4.5) {
                failures.push(`Placeholder: ${input.placeholder}`);
              }
            }

            return [...new Set(failures)].slice(0, 12);
          });

          expect(
            lowContrast,
            `${variant}/${screen} bei ${viewport.width}×${viewport.height}: sichtbare Texte sollen mindestens WCAG-AA-Kontrast erreichen`
          ).toEqual([]);
        }
      }
    }
  });

  test('Rechner zeigt in A/B/C dieselben Beispiel-, Fehler- und Leerzustände', async ({ page }) => {
    runOnceOnDesktopProject();

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/rechner/`);
      await expect(page.getByTestId('calculator-filled')).toContainText('0,44');
      await expect(page.getByTestId('calculator-filled')).toContainText('3,68');

      const current = page.locator('#cp-current');
      await current.fill('501');
      await expect(current).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByTestId('calculator-error')).toBeVisible();

      await page.getByRole('button', { name: 'Leeren', exact: true }).click();
      await expect(page.getByTestId('calculator-empty')).toBeVisible();
      await expect(page.getByTestId('calculator-filled')).toHaveCount(0);
    }
  });

  test('Planer-Kopf und Rahmen laufen auf Tablet und Mobil nicht horizontal über', async ({ page }) => {
    runOnceOnDesktopProject();

    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);

      for (const variant of VARIANTS) {
        await page.goto(`/visual-lab/${variant}/planer/`);
        const geometry = await page.evaluate(() => {
          const planner = document.querySelector('.cp-planner-page');
          const header = document.querySelector('.cp-planner-app-header');
          const project = document.querySelector('.cp-planner-project');
          const actions = document.querySelector('.cp-planner-header-actions');
          const toolbar = document.querySelector('.cp-planner-toolbar');
          if (
            !(planner instanceof HTMLElement) ||
            !(header instanceof HTMLElement) ||
            !(project instanceof HTMLElement) ||
            !(actions instanceof HTMLElement) ||
            !(toolbar instanceof HTMLElement)
          ) {
            return null;
          }
          const rect = (element: HTMLElement) => {
            const box = element.getBoundingClientRect();
            return { left: box.left, right: box.right };
          };
          return {
            plannerClientWidth: planner.clientWidth,
            plannerScrollWidth: planner.scrollWidth,
            header: rect(header),
            project: rect(project),
            actions: rect(actions),
            toolbarOverflowX: getComputedStyle(toolbar).overflowX,
            toolbarClientWidth: toolbar.clientWidth,
            toolbarScrollWidth: toolbar.scrollWidth,
          };
        });

        expect(geometry, `${variant}: Planer-Kopf muss im Layout stehen`).not.toBeNull();
        if (!geometry) continue;
        expect(
          geometry.plannerScrollWidth,
          `${variant} bei ${viewport.width}px: kein horizontaler Überlauf im Planer-Rahmen`
        ).toBeLessThanOrEqual(geometry.plannerClientWidth + 1);
        expect(geometry.project.left).toBeGreaterThanOrEqual(geometry.header.left - 1);
        expect(geometry.project.right).toBeLessThanOrEqual(geometry.actions.left + 1);
        expect(geometry.actions.right).toBeLessThanOrEqual(geometry.header.right + 1);
        if (viewport.width === 768) {
          expect(geometry.toolbarScrollWidth).toBeLessThanOrEqual(geometry.toolbarClientWidth + 1);
        } else {
          expect(geometry.toolbarOverflowX).toBe('auto');
        }
      }
    }
  });

  test('mobiler Planer wechselt zwischen Bauteilen, Plan, Inspector und Prüfung', async ({ page }) => {
    runOnceOnDesktopProject();
    await page.setViewportSize({ width: 390, height: 844 });

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/planer/`);
      const workspace = page.locator('.cp-planner-workspace');
      const tabs = page.locator('.cp-planner-phone-nav');
      await expect(tabs).toBeVisible();

      await tabs.getByRole('button', { name: 'Bauteile' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'parts');
      await expect(page.locator('.cp-mobile-parts')).toBeVisible();

      await tabs.getByRole('button', { name: 'Plan', exact: true }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'canvas');
      await expect(page.locator('.cp-mobile-schematic')).toBeVisible();

      await tabs.getByRole('button', { name: 'Inspector' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'details');

      await tabs.getByRole('button', { name: 'Prüfung' }).click();
      await expect(workspace).toHaveAttribute('data-mobile-pane', 'checks');
      await expect(page.locator('.cp-mobile-checks')).toBeVisible();
    }
  });

  test('Planer bleibt Read-only und teilt Auswahl, Hinweis und Leerzustand in A/B/C', async ({ page }) => {
    runOnceOnDesktopProject();

    for (const variant of VARIANTS) {
      await page.goto(`/visual-lab/${variant}/planer/`);
      await expect(page.getByText('Lesemodus', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();

      const solarNode = page.getByTestId('plan-node-solar-1');
      await solarNode.click();
      await expect(solarNode).toHaveAttribute('aria-pressed', 'true');

      await page.getByRole('button', { name: '1 Modellhinweis', exact: true }).click();
      await expect(page.getByTestId('planner-warning')).toBeVisible();

      await page.getByRole('button', { name: 'Leeren', exact: true }).click();
      await expect(page.getByTestId('planner-empty')).toBeVisible();
      await page.getByRole('button', { name: 'Plan laden', exact: true }).click();
      await expect(page.getByTestId('planner-empty')).toHaveCount(0);
    }
  });
});
