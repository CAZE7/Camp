import { expect, test } from '@playwright/test';
import { openPlanner } from './helpers';

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
] as const;

test.describe('Werkzeugleiste — Barrierefreie Tooltips (WCAG 2.2 SC 1.4.13)', () => {
  for (const { width, height } of VIEWPORTS) {
    test(`Dismissible, Hoverable, Portal-Positionierung und keine doppelten title-Attribute bei ${width}x${height}`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440',
        'Tooltip-Prüfung läuft im Desktop-Projekt mit feinem Zeiger für Desktop- und Tablet-Breite.'
      );

      await page.setViewportSize({ width, height });
      await openPlanner(page);

      const toolbar = page.getByTestId('planner-toolbar');
      await expect(toolbar).toBeVisible();

      // 1. Keine doppelten nativen Browser-Tooltips (`title`) oder Legacy-`data-tooltip` auf Toolbar-Knöpfen.
      const legacyAttrs = await toolbar.evaluate((el) => {
        const offending: string[] = [];
        for (const btn of el.querySelectorAll<HTMLButtonElement>(
          'button.tool-btn, [data-testid="action-templates"], [data-testid="action-autowire"]'
        )) {
          if (btn.hasAttribute('title') || btn.hasAttribute('data-tooltip')) {
            offending.push(btn.dataset.testid ?? btn.getAttribute('aria-label') ?? 'button');
          }
        }
        return offending;
      });
      expect(legacyAttrs).toEqual([]);

      // 2. Tastaturfokus via Tab öffnet Portal-Tooltip mit role="tooltip"; Escape schließt ihn ohne Fokusverlust.
      const templatesBtn = page.getByTestId('action-templates');
      const shareBtn = page.getByTestId('action-share');
      await expect(templatesBtn).toBeVisible();
      await expect(shareBtn).toBeVisible();
      await templatesBtn.focus();
      await page.keyboard.press('Tab');
      await expect(shareBtn).toBeFocused();

      const tooltip = page.getByRole('tooltip');
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Teilen');

      const shareTooltipId = await tooltip.getAttribute('id');
      expect(shareTooltipId).toBeTruthy();
      await expect(shareBtn).toHaveAttribute('aria-describedby', shareTooltipId!);

      const portalMetrics = await page.evaluate(() => {
        const tb = document.querySelector<HTMLElement>('[data-testid="planner-toolbar"]');
        const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
        if (!tb || !tip) return null;
        const tbRect = tb.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const positioner = tip.parentElement;
        const zIndex = positioner ? window.getComputedStyle(positioner).zIndex : '';
        return {
          insideToolbar: tb.contains(tip),
          insideBody: document.body.contains(tip),
          tipTop: tipRect.top,
          tipBottom: tipRect.bottom,
          tipLeft: tipRect.left,
          tipRight: tipRect.right,
          tipHeight: tipRect.height,
          tbBottom: tbRect.bottom,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          zIndex,
        };
      });

      expect(portalMetrics).not.toBeNull();
      expect(portalMetrics!.insideToolbar).toBe(false);
      expect(portalMetrics!.insideBody).toBe(true);
      expect(portalMetrics!.tipTop).toBeGreaterThanOrEqual(portalMetrics!.tbBottom - 2);
      expect(portalMetrics!.tipLeft).toBeGreaterThanOrEqual(0);
      expect(portalMetrics!.tipRight).toBeLessThanOrEqual(portalMetrics!.viewportWidth);
      expect(portalMetrics!.tipBottom).toBeLessThanOrEqual(portalMetrics!.viewportHeight);
      expect(portalMetrics!.tipHeight).toBeGreaterThan(16);
      expect(Number(portalMetrics!.zIndex)).toBeGreaterThanOrEqual(30);

      await page.keyboard.press('Escape');
      await expect(tooltip).toBeHidden();
      await expect(shareBtn).not.toHaveAttribute('aria-describedby');
      await expect(shareBtn).toBeFocused();

      // Fokus wegbewegen (Blur) räumt aria-describedby ebenfalls sauber ab.
      await templatesBtn.focus();
      await expect(tooltip).toBeVisible();
      const templatesTooltipId = await tooltip.getAttribute('id');
      expect(templatesTooltipId).toBeTruthy();
      await expect(templatesBtn).toHaveAttribute('aria-describedby', templatesTooltipId!);
      await templatesBtn.blur();
      await expect(tooltip).toBeHidden();
      await expect(templatesBtn).not.toHaveAttribute('aria-describedby');

      // 3. Hoverable (WCAG F95): Zeiger darf vom Knopf in das Tooltip-Popup wandern, ohne dass es schließt.
      const moreBtn = page.getByTestId('action-more');
      await expect(moreBtn).toBeVisible();
      const moreBox = await moreBtn.boundingBox();
      expect(moreBox).not.toBeNull();

      await page.mouse.move(moreBox!.x + moreBox!.width / 2, moreBox!.y + moreBox!.height / 2);
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Weitere Aktionen');

      const tipBox = await tooltip.boundingBox();
      expect(tipBox).not.toBeNull();
      expect(tipBox!.x).toBeGreaterThanOrEqual(0);
      expect(tipBox!.x + tipBox!.width).toBeLessThanOrEqual(width);

      // Zeiger direkt nach unten in das Tooltip-Popup bewegen (innerhalb des geclampten Popups) — Popup muss sichtbar bleiben.
      const targetTipX = Math.min(
        Math.max(moreBox!.x + moreBox!.width / 2, tipBox!.x + 6),
        tipBox!.x + tipBox!.width - 6
      );
      await page.mouse.move(targetTipX, tipBox!.y + tipBox!.height / 2, { steps: 4 });
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Weitere Aktionen');

      // Zeiger wegbewegen — Popup schließt.
      await page.mouse.move(10, height - 10);
      await expect(tooltip).toBeHidden();

      // 4. Deaktivierter Knopf (toolbar-redo beim Start) zeigt deutsche Sperrbegründung bei Hover.
      const redoBtn = page.getByTestId('toolbar-redo');
      await expect(redoBtn).toBeVisible();
      await expect(redoBtn).toBeDisabled();
      const redoBox = await redoBtn.boundingBox();
      expect(redoBox).not.toBeNull();

      await page.mouse.move(redoBox!.x + redoBox!.width / 2, redoBox!.y + redoBox!.height / 2);
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Keine Änderung');
      expect(await tooltip.getAttribute('id')).toBeTruthy();

      const redoTipBox = await tooltip.boundingBox();
      expect(redoTipBox).not.toBeNull();
      expect(redoTipBox!.x).toBeGreaterThanOrEqual(0);
      expect(redoTipBox!.x + redoTipBox!.width).toBeLessThanOrEqual(width);

      await page.keyboard.press('Escape');
      await expect(tooltip).toBeHidden();

      // 5. Im Wasserplan zeigt das deaktivierte action-autowire seine Sperrbegründung ohne Clipping.
      await page.getByTestId('viewmode-water').click();
      const autoWireBtn = page.getByTestId('action-autowire');
      await expect(autoWireBtn).toBeDisabled();
      const autoWireBox = await autoWireBtn.boundingBox();
      expect(autoWireBox).not.toBeNull();

      await page.mouse.move(
        autoWireBox!.x + autoWireBox!.width / 2,
        autoWireBox!.y + autoWireBox!.height / 2
      );
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Elektrikplan');
      expect(await tooltip.getAttribute('id')).toBeTruthy();

      const autoWireTipBox = await tooltip.boundingBox();
      expect(autoWireTipBox).not.toBeNull();
      expect(autoWireTipBox!.x).toBeGreaterThanOrEqual(0);
      expect(autoWireTipBox!.x + autoWireTipBox!.width).toBeLessThanOrEqual(width);

      await page.keyboard.press('Escape');
      await expect(tooltip).toBeHidden();
    });
  }
});
