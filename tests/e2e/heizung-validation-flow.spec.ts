import { expect, test, type Page } from '@playwright/test';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

const BOUNDED_FIELDS = [
  {
    id: 'temp-inside',
    sliderName: 'Innentemperatur Schieberegler',
    invalidValue: '999',
  },
  {
    id: 'temp-outside',
    sliderName: 'Außentemperatur Schieberegler',
    invalidValue: '999',
  },
  {
    id: 'window-area',
    sliderName: 'Fensterfläche Schieberegler',
    invalidValue: '99',
  },
  {
    id: 'insulation-coverage',
    sliderName: 'Abdeckungsgrad der Dämmung Schieberegler',
    invalidValue: '',
  },
] as const;

async function assertBoundedFieldsFlowWithoutOverlap(page: Page) {
  await page.goto('/tools/heizung/');
  await expect(page.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeVisible();

  const advancedDisclosure = page.getByTestId('heizung-advanced-disclosure');
  await expect(advancedDisclosure).toBeVisible();
  if (!(await advancedDisclosure.evaluate((el: HTMLDetailsElement) => el.open))) {
    await advancedDisclosure.locator('> summary').click();
    await expect(advancedDisclosure).toHaveAttribute('open', '');
  }

  for (const field of BOUNDED_FIELDS) {
    const input = page.locator(`#${field.id}`);
    await input.scrollIntoViewIfNeeded();
    await input.fill(field.invalidValue);

    const alert = page.locator(`#${field.id}-fehler`);
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(input).toHaveAttribute('aria-describedby', `${field.id}-fehler`);
    await expect(input).toHaveAttribute('aria-invalid', 'true');

    const position = await alert.evaluate((el) => getComputedStyle(el).position);
    expect(position, `#${field.id}-fehler darf nicht absolut positioniert sein`).toBe('static');

    const sliderContainer = page.getByRole('slider', { name: field.sliderName }).locator('xpath=../..');
    await expect(sliderContainer).toBeVisible();

    const alertBox = await alert.boundingBox();
    const sliderBox = await sliderContainer.boundingBox();
    expect(alertBox, `#${field.id}-fehler ohne Bounding-Box`).not.toBeNull();
    expect(sliderBox, `${field.sliderName} ohne Bounding-Box`).not.toBeNull();

    expect(
      overlaps(alertBox!, sliderBox!),
      `#${field.id}-fehler (${JSON.stringify(alertBox)}) überlappt ${field.sliderName} (${JSON.stringify(sliderBox)})`
    ).toBe(false);
    expect(
      alertBox!.y + alertBox!.height,
      `#${field.id}-fehler muss oberhalb von ${field.sliderName} enden`
    ).toBeLessThanOrEqual(sliderBox!.y + 1);
  }

  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflowPx, 'Horizontaler Überlauf bei aktiven Feld-Fehlermeldungen').toBeLessThanOrEqual(1);
}

test.describe('Heizlast-Rechner: BoundedField-Fehlermeldungen im Dokumentfluss', () => {
  test('überlappen keinen StepperSlider am Desktop (1280x800)', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      'Desktop-Viewport-Prüfung läuft gezielt unter desktop-1440'
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await assertBoundedFieldsFlowWithoutOverlap(page);
  });

  test('überlappen keinen StepperSlider am Mobilgerät (375x812)', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile-375',
      'Mobile-Viewport-Prüfung läuft gezielt unter mobile-375'
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await assertBoundedFieldsFlowWithoutOverlap(page);
  });

  test('brechen bei 320 px ohne horizontalen Überlauf um (WCAG 1.4.10 Reflow)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-375', 'Reflow-Prüfung läuft gezielt unter mobile-375');
    await page.setViewportSize({ width: 320, height: 812 });
    await assertBoundedFieldsFlowWithoutOverlap(page);
  });
});
