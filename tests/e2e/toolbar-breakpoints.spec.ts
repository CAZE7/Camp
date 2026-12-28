import { expect, test } from '@playwright/test';
import { openPlanner } from './helpers';

const VIEWPORTS = [
  { width: 768, height: 800 },
  { width: 820, height: 800 },
  { width: 900, height: 800 },
  { width: 1024, height: 800 },
  { width: 1280, height: 900 },
  { width: 1440, height: 900 },
  { width: 1536, height: 900 },
  { width: 1640, height: 900 },
  { width: 1760, height: 900 },
] as const;

test.describe('Werkzeugleiste — Breakpoints & Beschriftungsstufen', () => {
  for (const { width, height } of VIEWPORTS) {
    test(`kein horizontaler Überlauf oder Abschneiden bei ${width}x${height}`, async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440',
        'Viewport-Sweep läuft einmal im Desktop-Projekt (feiner Zeiger).'
      );

      await page.setViewportSize({ width, height });
      await openPlanner(page);

      const toolbar = page.getByTestId('planner-toolbar');
      await expect(toolbar).toBeVisible();

      const metrics = await page.evaluate(() => {
        const actions = document.querySelector<HTMLElement>('.cad-toolbar__actions');
        const status = document.querySelector<HTMLElement>('.cad-toolbar__status');
        if (!actions || !status) return null;

        const actionsRect = actions.getBoundingClientRect();
        const statusRect = status.getBoundingClientRect();
        const clippedButtons: Array<{ label: string; overflowRight: number }> = [];

        for (const button of actions.querySelectorAll<HTMLButtonElement>('button')) {
          const style = window.getComputedStyle(button);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const rect = button.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const overflowRight = rect.right - actionsRect.right;
          if (overflowRight > 0.5) {
            clippedButtons.push({
              label: button.dataset.testid ?? button.getAttribute('aria-label') ?? 'button',
              overflowRight: Number(overflowRight.toFixed(1)),
            });
          }
        }

        return {
          actionsScrollWidth: actions.scrollWidth,
          actionsClientWidth: actions.clientWidth,
          actionsOverflow: actions.scrollWidth - actions.clientWidth,
          statusScrollWidth: status.scrollWidth,
          statusClientWidth: status.clientWidth,
          actionsRight: actionsRect.right,
          statusLeft: statusRect.left,
          clippedButtons,
        };
      });

      expect(metrics, 'Toolbar-Zonen müssen gerendert sein').not.toBeNull();
      expect(
        metrics!.actionsScrollWidth,
        `.cad-toolbar__actions läuft bei ${width}x${height} um ${metrics!.actionsOverflow}px über`
      ).toBeLessThanOrEqual(metrics!.actionsClientWidth);
      expect(metrics!.clippedButtons, `Abgeschnittene Knöpfe bei ${width}x${height}`).toEqual([]);
      expect(metrics!.statusScrollWidth).toBeLessThanOrEqual(metrics!.statusClientWidth);

      if (width <= 900) {
        const autowire = page.getByTestId('action-autowire');
        await expect(autowire).toBeVisible();
        await expect(autowire.locator('.tb-label--mittel')).toBeVisible();
        await expect(autowire.locator('.tb-label--kurz')).toBeHidden();

        const templates = page.getByTestId('action-templates');
        await expect(templates.locator('.tb-label--kurz')).toBeVisible();
        await expect(templates.locator('.tb-label--mittel')).toBeHidden();
      }

      const shareButton = toolbar.getByRole('button', { name: /^Teilen/ });
      const checkButton = page.getByTestId('action-check');
      const bomButton = toolbar.getByRole('button', { name: 'Stückliste' });
      const kabelplanButton = toolbar.getByRole('button', { name: /^Kabelplan/ });
      const exportButton = toolbar.getByRole('button', { name: /exportieren|Export/i });

      if (width >= 1024) {
        await expect(checkButton).toBeVisible();
        await expect(bomButton).toBeVisible();
        await expect(kabelplanButton).toBeVisible();
        await expect(exportButton).toBeVisible();
      }

      if (width === 1440 || width === 1640) {
        await expect(kabelplanButton.locator('.tool-btn__label')).toBeVisible();
        await expect(exportButton.locator('.tool-btn__label')).toBeVisible();
        await expect(shareButton.locator('.tool-btn__label')).toBeHidden();
        await expect(checkButton.locator('.tool-btn__label')).toBeHidden();
        await expect(bomButton.locator('.tool-btn__label')).toBeHidden();
      }

      if (width === 1760) {
        await expect(shareButton.locator('.tool-btn__label')).toBeVisible();
        await expect(checkButton.locator('.tool-btn__label')).toBeVisible();
        await expect(bomButton.locator('.tool-btn__label')).toBeVisible();
        await expect(kabelplanButton.locator('.tool-btn__label')).toBeVisible();
        await expect(exportButton.locator('.tool-btn__label')).toBeVisible();
      }
    });
  }
});

test.describe('Werkzeugleiste — Grober Zeiger (pointer: coarse)', () => {
  test.use({ hasTouch: true });

  test('behält 44-px-Touch-Ziele und verschiebt Ausgabe-Gruppe auf 1120 px', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Coarse-Pointer-Prüfung läuft einmal im Desktop-Projekt mit hasTouch.'
    );

    await page.setViewportSize({ width: 1024, height: 800 });
    await openPlanner(page);

    const isCoarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    test.skip(!isCoarse, 'Browser emuliert pointer: coarse nicht über hasTouch.');

    const toolbar = page.getByTestId('planner-toolbar');
    const exportButton = toolbar.getByRole('button', { name: /exportieren|Export/i });
    await expect(exportButton).toBeHidden();
    await expect(page.getByTestId('action-more')).toBeVisible();

    const metrics1024 = await page.evaluate(() => {
      const actions = document.querySelector<HTMLElement>('.cad-toolbar__actions');
      if (!actions) return null;
      const smallButtons: Array<{ label: string; width: number; height: number }> = [];
      for (const button of actions.querySelectorAll<HTMLButtonElement>('button')) {
        const style = window.getComputedStyle(button);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = button.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.width < 43.5 || rect.height < 43.5) {
          smallButtons.push({
            label: button.dataset.testid ?? button.getAttribute('aria-label') ?? 'button',
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
          });
        }
      }
      return {
        overflow: actions.scrollWidth - actions.clientWidth,
        smallButtons,
      };
    });

    expect(metrics1024).not.toBeNull();
    expect(metrics1024!.overflow).toBeLessThanOrEqual(0);
    expect(metrics1024!.smallButtons).toEqual([]);

    await page.setViewportSize({ width: 1120, height: 800 });
    await expect(exportButton).toBeVisible();

    const metrics1120 = await page.evaluate(() => {
      const actions = document.querySelector<HTMLElement>('.cad-toolbar__actions');
      if (!actions) return null;
      const smallButtons: Array<{ label: string; width: number; height: number }> = [];
      for (const button of actions.querySelectorAll<HTMLButtonElement>('button')) {
        const style = window.getComputedStyle(button);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = button.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.width < 43.5 || rect.height < 43.5) {
          smallButtons.push({
            label: button.dataset.testid ?? button.getAttribute('aria-label') ?? 'button',
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
          });
        }
      }
      return {
        overflow: actions.scrollWidth - actions.clientWidth,
        smallButtons,
      };
    });

    expect(metrics1120).not.toBeNull();
    expect(metrics1120!.overflow).toBeLessThanOrEqual(0);
    expect(metrics1120!.smallButtons).toEqual([]);
  });

  test('kompaktiert action-autowire auf schmalen Touch-Tablets (768–860 px) ohne Überlapp und mit 44-px-Zielen', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Coarse-Pointer-Tablet-Sweep läuft einmal im Desktop-Projekt mit hasTouch.'
    );

    const COARSE_TABLET_WIDTHS = [768, 800, 820, 834, 860] as const;

    await page.setViewportSize({ width: 768, height: 800 });
    await openPlanner(page);

    const isCoarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    test.skip(!isCoarse, 'Browser emuliert pointer: coarse nicht über hasTouch.');

    const measureTabletToolbar = () =>
      page.evaluate(() => {
        const actions = document.querySelector<HTMLElement>('.cad-toolbar__actions');
        const autowire = document.querySelector<HTMLElement>("[data-testid='action-autowire']");
        const electric = document.querySelector<HTMLElement>("[data-testid='viewmode-electric']");
        const water = document.querySelector<HTMLElement>("[data-testid='viewmode-water']");
        if (!actions || !autowire || !electric || !water) return null;

        const autowireRect = autowire.getBoundingClientRect();
        const electricRect = electric.getBoundingClientRect();
        const waterRect = water.getBoundingClientRect();
        const smallButtons: Array<{ label: string; width: number; height: number }> = [];

        const buttons = document.querySelectorAll<HTMLButtonElement>(
          '.cad-toolbar__actions button, .cad-toolbar__views button'
        );
        for (const button of buttons) {
          const style = window.getComputedStyle(button);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const rect = button.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if (rect.width < 43.5 || rect.height < 43.5) {
            smallButtons.push({
              label: button.dataset.testid ?? button.getAttribute('aria-label') ?? 'button',
              width: Number(rect.width.toFixed(1)),
              height: Number(rect.height.toFixed(1)),
            });
          }
        }

        return {
          overflow: actions.scrollWidth - actions.clientWidth,
          overlapElectric: Number(Math.max(0, autowireRect.right - electricRect.left).toFixed(1)),
          overlapWater: Number(Math.max(0, autowireRect.right - waterRect.left).toFixed(1)),
          smallButtons,
        };
      });

    const autowire = page.getByTestId('action-autowire');

    for (const width of COARSE_TABLET_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });

      await expect(autowire).toBeVisible();
      await expect(autowire.locator('.tb-label--kurz')).toBeVisible();
      await expect(autowire.locator('.tb-label--mittel')).toBeHidden();

      const metrics = await measureTabletToolbar();
      expect(metrics, `Toolbar-Metriken bei ${width}px fehlen`).not.toBeNull();
      expect(
        metrics!.overflow,
        `.cad-toolbar__actions läuft bei ${width}px (pointer: coarse) um ${metrics!.overflow}px über`
      ).toBeLessThanOrEqual(0);
      expect(
        metrics!.overlapElectric,
        `action-autowire überlappt viewmode-electric bei ${width}px um ${metrics!.overlapElectric}px`
      ).toBe(0);
      expect(
        metrics!.overlapWater,
        `action-autowire überlappt viewmode-water bei ${width}px um ${metrics!.overlapWater}px`
      ).toBe(0);
      expect(metrics!.smallButtons, `Zu kleine Touch-Ziele bei ${width}px`).toEqual([]);
    }

    // Wasser-Ansicht (deaktivierter action-autowire-Knopf) bei 768 px ebenfalls frei von Überlapp.
    await page.setViewportSize({ width: 768, height: 800 });
    await page.getByTestId('viewmode-water').click();
    await expect(autowire).toBeDisabled();
    await expect(autowire.locator('.tb-label--kurz')).toBeVisible();
    await expect(autowire.locator('.tb-label--mittel')).toBeHidden();

    const waterMetrics = await measureTabletToolbar();
    expect(waterMetrics).not.toBeNull();
    expect(waterMetrics!.overflow).toBeLessThanOrEqual(0);
    expect(waterMetrics!.overlapElectric).toBe(0);
    expect(waterMetrics!.overlapWater).toBe(0);
    expect(waterMetrics!.smallButtons).toEqual([]);

    // Ab 900 px bleibt auf groben Zeigern wieder das volle Label sichtbar.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(autowire.locator('.tb-label--mittel')).toBeVisible();
    await expect(autowire.locator('.tb-label--kurz')).toBeHidden();
  });
});
