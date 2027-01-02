import { expect, test } from '@playwright/test';

const PRINT_ROUTES = [
  '/guides/ausbau-fahrplan/',
  '/wohnmobilzulassung/',
  '/beispiele/autarker-kastenwagen/',
  '/tools/heizung/',
  '/rechner/',
] as const;

function parseRgb(color: string): [number, number, number] {
  const match = color.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/);
  if (!match) {
    throw new Error(`Unexpected computed color format: "${color}"`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c8: number) => {
    const c = c8 / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const [l1, l2] = [relativeLuminance(fg), relativeLuminance(bg)].sort((a, b) => b - a);
  return ((l1 ?? 0) + 0.05) / ((l2 ?? 0) + 0.05);
}

test.describe('Gemeinsame Druckstile & Light-Paper-Tokens', () => {
  for (const route of PRINT_ROUTES) {
    test(`blendet Site-Chrome aus und druckt helles Papier auf ${route}`, async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
        'Druckprüfung läuft einmal auf Desktop und Mobil.'
      );

      await page.goto(route, { waitUntil: 'load' });

      // Dunkles Theme aktivieren + Druckmedium emulieren
      await page.evaluate(() => {
        document.documentElement.classList.add('dark');
        // Synthetisches Consent-Banner prüfen, da es lokal nicht auf 12v-planer.de mountet
        if (!document.querySelector('.analytics-consent')) {
          const banner = document.createElement('div');
          banner.className = 'analytics-consent';
          banner.textContent = 'Cookie-Hinweis';
          document.body.appendChild(banner);
        }
      });
      await page.emulateMedia({ media: 'print', colorScheme: 'dark' });

      // Globale Navigation, Breadcrumbs, Footer, Mobile-Nav, Consent-Banner ausblenden
      await expect(page.locator('header').first()).toBeHidden();
      await expect(page.locator('footer[role="contentinfo"]')).toBeHidden();
      await expect(page.locator('[data-mobile-bottom-nav]')).toBeHidden();
      await expect(page.locator('nav[aria-label="Brotkrumen"]')).toBeHidden();
      await expect(page.locator('.analytics-consent')).toBeHidden();

      // Optionale Werbe- und Querverweis-Module ausblenden, falls vorhanden
      const pinSections = page.locator('section[aria-labelledby="merkkarte-titel"]');
      if ((await pinSections.count()) > 0) {
        await expect(pinSections.first()).toBeHidden();
      }
      const rechnerLeisten = page.locator('section[aria-labelledby="rechner-leiste-titel"]');
      if ((await rechnerLeisten.count()) > 0) {
        await expect(rechnerLeisten.first()).toBeHidden();
      }

      // Helles Papier (#ffffff oder #fafafa) und dunkle Tinte (≥ 7:1 Kontrast)
      const colors = await page.evaluate(() => {
        const shell = document.querySelector('main')?.parentElement ?? document.body;
        const bodyStyle = getComputedStyle(document.body);
        const shellStyle = getComputedStyle(shell);
        const h1 = document.querySelector('h1');
        const h1Style = h1 ? getComputedStyle(h1) : null;
        return {
          bodyBg: bodyStyle.backgroundColor,
          bodyColor: bodyStyle.color,
          shellBg: shellStyle.backgroundColor,
          shellPaddingBottom: shellStyle.paddingBottom,
          h1BreakAfter: h1Style?.breakAfter ?? '',
        };
      });

      const allowedPaper = new Set(['rgb(255, 255, 255)', 'rgb(250, 250, 250)']);
      expect(allowedPaper.has(colors.bodyBg), `body background was ${colors.bodyBg}`).toBe(true);
      expect(allowedPaper.has(colors.shellBg), `shell background was ${colors.shellBg}`).toBe(true);
      expect(colors.shellPaddingBottom).toBe('0px');

      const ratio = contrastRatio(parseRgb(colors.bodyColor), parseRgb(colors.bodyBg));
      expect(ratio, `Text contrast ${colors.bodyColor} on ${colors.bodyBg}`).toBeGreaterThanOrEqual(7);

      expect(colors.h1BreakAfter).toBe('avoid');
    });
  }

  test('blendet Kapitel-Sidebar auf /guides/ausbau-fahrplan/ im Druck aus', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Desktop-Sidebar-Prüfung');

    await page.goto('/guides/ausbau-fahrplan/', { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });

    await expect(page.locator('aside[aria-label="Kapitel"]')).toBeHidden();
    await expect(page.locator('main h1')).toBeVisible();
  });

  test('setzt Seitenumbruchregeln für Tabellen und Karten auf Ratgeberseiten', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'Einmalige Desktop-Prüfung');

    await page.goto('/wohnmobilzulassung/', { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });

    const breaks = await page.evaluate(() => {
      const h2 = document.querySelector('main h2');
      const table = document.querySelector('main table');
      const card = document.querySelector('main .node-card, main .warn-card');
      return {
        h2BreakAfter: h2 ? getComputedStyle(h2).breakAfter : null,
        tableBreakInside: table ? getComputedStyle(table).breakInside : null,
        cardBreakInside: card ? getComputedStyle(card).breakInside : null,
      };
    });

    expect(breaks.h2BreakAfter).toBe('avoid');
    if (breaks.tableBreakInside !== null) {
      expect(breaks.tableBreakInside).toBe('avoid');
    }
    if (breaks.cardBreakInside !== null) {
      expect(breaks.cardBreakInside).toBe('avoid');
    }
  });

  test('druckt /tools/heizung/ im normalen Dokumentfluss ohne Sticky-Leisten oder Clipping', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440' && testInfo.project.name !== 'mobile-375',
      'Heizlast-Druckprüfung auf Desktop und Mobil'
    );

    await page.goto('/tools/heizung/', { waitUntil: 'load' });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });

    // Sprungleiste und feste Zusammenfassungsleiste sind im Druck ausgeblendet
    await expect(page.locator('nav[aria-label="Abschnitte"]')).toBeHidden();
    const mobileSummaryBar = page.getByTestId('heizung-mobile-summary-bar');
    if ((await mobileSummaryBar.count()) > 0) {
      await expect(mobileSummaryBar).toBeHidden();
    }

    // Ergebnis-Aside fließt ohne sticky-Positionierung und ohne overflow-y: auto
    const asideStyles = await page.evaluate(() => {
      const aside = document.querySelector('main aside');
      if (!aside) return null;
      const style = getComputedStyle(aside);
      const card = document.querySelector('main [data-slot="card"]');
      return {
        position: style.position,
        overflowY: style.overflowY,
        maxHeight: style.maxHeight,
        cardBreakInside: card ? getComputedStyle(card).breakInside : null,
      };
    });

    expect(asideStyles).not.toBeNull();
    expect(asideStyles?.position).toBe('static');
    expect(asideStyles?.overflowY).toBe('visible');
    expect(asideStyles?.maxHeight).toBe('none');
    expect(asideStyles?.cardBreakInside).toBe('avoid');
  });
});
