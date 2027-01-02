import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const yOverlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return xOverlap > 0.5 && yOverlap > 0.5;
}

const POWERSTATION_HANDLE_IDS = [
  'pv_plus',
  'pv_minus',
  'dc_in_plus',
  'dc_in_minus',
  'ac_in',
  'dc_out_plus',
  'dc_out_minus',
  'ac_out',
] as const;

async function assertPowerstationHandleGeometry(
  page: Page,
  options: { checkHandleOverlap?: boolean } = {}
): Promise<void> {
  const { checkHandleOverlap = false } = options;
  const psNode = page.locator('.react-flow__node[data-id="ps-1"]');
  await expect(psNode).toBeVisible({ timeout: 20_000 });

  const portBand = psNode.locator('[data-port-band="true"]');
  await expect(portBand).toBeVisible();

  const metrics = await psNode.evaluate(
    (nodeEl, handleIds) => {
      const bandEl = nodeEl.querySelector<HTMLElement>('[data-port-band="true"]');
      if (!bandEl) throw new Error('Port band not found');
      const bandRect = bandEl.getBoundingClientRect();

      const rfEl = document.querySelector<HTMLElement>('.react-flow');
      const zoom =
        Number.parseFloat(rfEl ? getComputedStyle(rfEl).getPropertyValue('--planner-viewport-zoom') : '1') ||
        1;

      const handles = handleIds.map((id) => {
        const handleEl = nodeEl.querySelector<HTMLElement>(`.react-flow__handle[data-handleid="${id}"]`);
        const labelEl = nodeEl.querySelector<HTMLElement>(`[data-port-label="${id}"]`);
        const pinEl = handleEl?.querySelector<HTMLElement>('.electric-terminal__pin');
        if (!handleEl || !labelEl || !pinEl) {
          throw new Error(`Missing handle/label/pin for ${id}`);
        }
        const hr = handleEl.getBoundingClientRect();
        const lr = labelEl.getBoundingClientRect();
        const pr = pinEl.getBoundingClientRect();
        const beforeStyle = getComputedStyle(handleEl, '::before');
        const beforeHeightScreen = (Number.parseFloat(beforeStyle.height) || 0) * zoom;
        const offsetYScreen =
          (Number.parseFloat(handleEl.style.getPropertyValue('--planner-hit-offset-y')) || 0) * zoom;
        const handleCenterY = hr.top + hr.height / 2;
        const beforeCenterY = handleCenterY + offsetYScreen;
        return {
          id,
          side: handleEl.classList.contains('react-flow__handle-left') ? 'left' : 'right',
          handleCenterY,
          labelCenterY: lr.top + lr.height / 2,
          deltaY: Math.abs(handleCenterY - (lr.top + lr.height / 2)),
          handleTop: hr.top,
          handleBottom: hr.bottom,
          beforeTop: beforeCenterY - beforeHeightScreen / 2,
          beforeBottom: beforeCenterY + beforeHeightScreen / 2,
          pinRect: { x: pr.x, y: pr.y, width: pr.width, height: pr.height },
        };
      });

      return {
        bandTop: bandRect.top,
        bandBottom: bandRect.bottom,
        handles,
      };
    },
    [...POWERSTATION_HANDLE_IDS]
  );

  for (const h of metrics.handles) {
    expect(h.handleCenterY, `${h.id} above port band`).toBeGreaterThanOrEqual(metrics.bandTop - 1);
    expect(h.handleCenterY, `${h.id} below port band`).toBeLessThanOrEqual(metrics.bandBottom + 1);
    expect(h.deltaY, `${h.id} misaligned with label row`).toBeLessThanOrEqual(6);
  }

  for (const side of ['left', 'right'] as const) {
    const sideHandles = metrics.handles
      .filter((h) => h.side === side)
      .sort((a, b) => a.handleCenterY - b.handleCenterY);
    for (let i = 0; i < sideHandles.length; i += 1) {
      for (let j = i + 1; j < sideHandles.length; j += 1) {
        const a = sideHandles[i]!;
        const b = sideHandles[j]!;
        expect(
          rectsOverlap(a.pinRect, b.pinRect),
          `Overlapping pin badges on ${side}: ${a.id} vs ${b.id}`
        ).toBe(false);
      }
      if (checkHandleOverlap && i > 0) {
        const prev = sideHandles[i - 1]!;
        const curr = sideHandles[i]!;
        expect(
          prev.handleBottom - curr.handleTop,
          `Overlapping handle boxes on ${side}: ${prev.id} vs ${curr.id}`
        ).toBeLessThanOrEqual(0.5);
        expect(
          prev.beforeBottom - curr.beforeTop,
          `Overlapping ::before hit targets on ${side}: ${prev.id} vs ${curr.id}`
        ).toBeLessThanOrEqual(0.5);
      }
    }
  }
}

test.describe('Powerstation: Handle-Geometrie, Rechner-Übergabe & Beispiele-Filter', () => {
  test('PowerstationNode richtet alle 8 Anschlüsse im Port-Band ohne Überlappung aus', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
      'Geometrie wird auf Desktop (1440/1280) und Mobil (375) geprüft'
    );

    const templates =
      testInfo.project.name === 'desktop-1440'
        ? (['powerstation', 'powerstation-hybrid'] as const)
        : (['powerstation-hybrid'] as const);

    for (const template of templates) {
      await page.goto(`/planer/?template=${template}`);
      await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
        timeout: 30_000,
      });

      // Bei Template-Fit-View-Zoom (Standard-Viewport)
      const isDesktop = testInfo.project.name === 'desktop-1440';
      await assertPowerstationHandleGeometry(page, { checkHandleOverlap: isDesktop });

      // Auf Desktop zusätzlich bei 1280x800 und 100-%-Zoom prüfen
      if (isDesktop) {
        const zoomReset = page.locator('.planner-zoom-reset');
        if (await zoomReset.isVisible()) {
          await zoomReset.click();
        }
        await assertPowerstationHandleGeometry(page, { checkHandleOverlap: true });

        await page.evaluate(() => localStorage.clear());
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(`/planer/?template=${template}`);
        await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
          timeout: 30_000,
        });
        await assertPowerstationHandleGeometry(page, { checkHandleOverlap: true });
        await page.evaluate(() => localStorage.clear());
        await page.setViewportSize({ width: 1440, height: 900 });
      }
    }
  });

  test('Rechner-Übergabe auf powerstation-hybrid aktualisiert ps-1 ohne Duplikate und erlaubt Umschalten auf getrennte Bauteile', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Desktop-Handoff-Prüfung');

    // 1. Powerstation-Hybrid-Vorlage im Planer laden, damit sie im Speicher aktiv ist
    await page.goto('/planer/?template=powerstation-hybrid');
    await expect(page.getByTestId('planner-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });
    const initialNodeCount = await page.locator('.react-flow__node[data-id]').count();
    expect(initialNodeCount).toBeGreaterThanOrEqual(8);

    // 2. Batterierechner und Wechselrichterrechner durchlaufen und jeweils übernehmen
    await page.goto('/rechner/batteriekapazitaet/');
    await expect(page.locator('#batterie-spannung')).toBeVisible();
    await expect(async () => {
      await page.locator('#batterie-spannung').selectOption('12');
      await expect(page).toHaveURL(/systemVoltageV=12/, { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole('link', { name: /In den Schaltplan übernehmen/i }).click();
    await expect(page).toHaveURL(/\/planer\/?$/);
    await expect(page.getByTestId('sizing-handoff-bar')).toBeVisible({ timeout: 20_000 });

    await page.goto('/rechner/wechselrichter/');
    const invLink = page.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    await expect(invLink).toBeVisible();
    await page.waitForLoadState('networkidle');
    await invLink.click();

    await expect(page).toHaveURL(/\/planer\/?$/);
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });

    const handoffBar = page.getByTestId('sizing-handoff-bar');
    await expect(handoffBar).toBeVisible();
    await expect(handoffBar).toContainText('Powerstation (EcoFlow DELTA 2 Max)');

    const updateBtn = page.getByTestId('powerstation-target-update');
    const discreteBtn = page.getByTestId('powerstation-target-discrete');
    await expect(updateBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(discreteBtn).toHaveAttribute('aria-pressed', 'false');

    // 44-px-Mindestzielhöhe auf dem Toggle prüfen
    const updateBox = await updateBtn.boundingBox();
    const discreteBox = await discreteBtn.boundingBox();
    expect(updateBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(discreteBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // 3. Standardmäßig Powerstation aktualisieren -> Knotenanzahl bleibt unverändert
    await page.getByTestId('sizing-handoff-apply').click();
    await expect(handoffBar).toHaveCount(0);
    await expect(page.locator('.react-flow__node[data-id]')).toHaveCount(initialNodeCount);

    // 4. Zweiter Durchlauf: Umschalten auf "Getrennte Bauteile ergänzen" legt diskreten Knoten an
    await page.goto('/rechner/batteriekapazitaet/');
    await expect(page.locator('#batterie-spannung')).toBeVisible();
    await expect(async () => {
      await page.locator('#batterie-spannung').selectOption('12');
      await expect(page).toHaveURL(/systemVoltageV=12/, { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole('link', { name: /In den Schaltplan übernehmen/i }).click();

    await expect(page).toHaveURL(/\/planer\/?$/);
    await expect(page.getByTestId('planner-shell')).toHaveAttribute('data-plan-settled', 'true', {
      timeout: 30_000,
    });
    await expect(handoffBar).toBeVisible();
    const countBeforeDiscrete = await page.locator('.react-flow__node[data-id]').count();
    await page.getByTestId('powerstation-target-discrete').click();
    await expect(page.getByTestId('powerstation-target-discrete')).toHaveAttribute('aria-pressed', 'true');
    await expect(handoffBar).toContainText('neu:');
    await page.getByTestId('sizing-handoff-apply').click();
    await expect(handoffBar).toHaveCount(0);
    await expect(page.locator('.react-flow__node[data-id]')).toHaveCount(countBeforeDiscrete + 1);
  });

  test('/beispiele/ bietet Powerstation-Filterchip und besteht axe in Hell- und Dunkelmodus', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
      'Beispiele-Filter & a11y werden auf Desktop und Mobil geprüft'
    );

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/beispiele/');
    await page.waitForLoadState('networkidle');

    const chip = page.getByRole('button', { name: 'Powerstation', exact: true });
    await expect(chip).toBeVisible();
    const chipBox = await chip.boundingBox();
    expect(chipBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    const cards = page.locator('article');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Powerstation Hybrid');

    // Axe im Hellmodus
    const lightResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const lightSerious = lightResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(lightSerious, JSON.stringify(lightSerious, null, 2)).toEqual([]);

    // Axe im Dunkelmodus
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    const darkResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const darkSerious = darkResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(darkSerious, JSON.stringify(darkSerious, null, 2)).toEqual([]);
  });
});
