import { expect, test } from '@playwright/test';

const ACTIVATION_KEYS = ['Enter', 'Space'] as const;

test.describe('WCAG 2.2 SC 2.4.3 — Fokus-Übergabe beim Unmount bedingter Buttons', () => {
  for (const key of ACTIVATION_KEYS) {
    test(`/rechner/solaranlage/: „Regionswert nutzen“ (${key}) übergibt Fokus an #solar-ertrag`, async ({
      page,
    }) => {
      await page.goto('/rechner/solaranlage/', { waitUntil: 'load' });
      const yieldInput = page.locator('#solar-ertrag');
      await expect(yieldInput).toBeVisible();

      await yieldInput.fill('2,5');
      const resetButton = page.getByRole('button', { name: /Regionswert nutzen/i });
      await expect(resetButton).toBeVisible();

      await resetButton.focus();
      await expect(resetButton).toBeFocused();

      await page.keyboard.press(key);

      await expect(resetButton).toBeHidden();
      await expect(yieldInput).toBeFocused();
    });

    test(`/tools/heizung/: „Empfehlung übernehmen“ (${key}) übergibt Fokus an #heater`, async ({ page }) => {
      await page.goto('/tools/heizung/', { waitUntil: 'load' });
      const heaterSelect = page.locator('#heater');
      await expect(heaterSelect).toBeVisible();

      // Wähle ein nicht-empfohlenes Modell, damit der bedingte Button erscheint.
      const alternateValue = await heaterSelect.evaluate((el: HTMLSelectElement) => {
        const other = Array.from(el.options).find((opt) => opt.value !== el.value);
        return other?.value ?? '';
      });
      expect(alternateValue).not.toBe('');
      await heaterSelect.selectOption(alternateValue);

      const applyButton = page.getByRole('button', { name: /Empfehlung übernehmen/i });
      await expect(applyButton).toBeVisible();

      await applyButton.focus();
      await expect(applyButton).toBeFocused();

      await page.keyboard.press(key);

      await expect(applyButton).toBeHidden();
      await expect(heaterSelect).toBeFocused();
    });

    test(`/tools/dach/: „Anleitung schließen“ (${key}) übergibt Fokus an #dach-vehicle-select`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.localStorage.setItem(
          'elektroplaner-dach-v1',
          JSON.stringify({ version: 1, selectedVehicleId: 'ducato-l1h1', nodes: [] })
        );
      });
      await page.goto('/tools/dach/', { waitUntil: 'load' });
      const dismissButton = page.getByRole('button', { name: 'Anleitung schließen' });
      await expect(dismissButton).toBeVisible();

      await dismissButton.focus();
      await expect(dismissButton).toBeFocused();

      await page.keyboard.press(key);

      await expect(dismissButton).toBeHidden();
      const vehicleSelect = page.locator('#dach-vehicle-select');
      await expect(vehicleSelect).toBeVisible();
      await expect(vehicleSelect).toBeFocused();
    });
  }
});
