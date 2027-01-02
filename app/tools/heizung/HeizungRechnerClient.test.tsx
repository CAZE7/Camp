import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEATER_CATALOG } from '@/lib/heaterCatalog';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import { useAppStore } from '@/lib/store';
import { HeizungRechnerClient } from './HeizungRechnerClient';

function mockMatchMedia(matchesDesktop: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let currentMatches = matchesDesktop;
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: currentMatches,
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener);
      },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  return {
    setMatches(next: boolean) {
      currentMatches = next;
      const event = { matches: next } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

describe('HeizungRechnerClient handoff', () => {
  const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    useAppStore.getState().clearSizingHandoff();
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    if (originalMatchMediaDescriptor) {
      Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
    } else {
      delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
    }
    globalThis.IntersectionObserver = originalIntersectionObserver;
  });

  it('transfers the selected heater model electricWatts and supportedVoltages via a single SizingHandoffFooter', () => {
    const defaultHeater = HEATER_CATALOG[0];
    render(<HeizungRechnerClient />);

    expect(screen.getByText(new RegExp(`${defaultHeater.electricWatts} W bei 12/24 V`))).toBeInTheDocument();

    // Only one /planer/ handoff link should render (duplicate Bridge card removed)
    const plannerLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.replace(/\/$/, '') === '/planer');
    expect(plannerLinks).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /Plane die Stromversorgung im Schaltplan/i })).toBeNull();

    const footerLink = screen.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    fireEvent.click(footerLink);
    const fromFooter = useAppStore.getState().sizingHandoff.heater;
    expect(fromFooter).toMatchObject({
      heaterId: defaultHeater.id,
      heaterName: defaultHeater.name,
      electricWatts: defaultHeater.electricWatts,
      supportedVoltages: [...defaultHeater.supportedVoltages],
    });
  });

  it('never exposes raw Q_total variable name in default or critical validation copy', () => {
    const { container } = render(<HeizungRechnerClient />);
    expect(container.textContent).not.toContain('Q_total');

    const tempInsideInput = screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' });
    const tempOutsideInput = screen.getByLabelText(/Außentemperatur/i, { selector: '#temp-outside' });
    fireEvent.change(tempInsideInput, { target: { value: '25' } });
    fireEvent.change(tempOutsideInput, { target: { value: '-25' } });

    expect(screen.getByText(/Die berechnete Heizlast/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('Q_total');
  });

  it('keeps details collapsed by default on desktop lg+ and expanded by default on mobile < lg', () => {
    mockMatchMedia(true);
    const { unmount } = render(<HeizungRechnerClient />);
    const desktopDetails = screen.getByTestId('heizung-details-disclosure') as HTMLDetailsElement;
    expect(desktopDetails.open).toBe(false);
    expect(within(desktopDetails).getByText(/Details & Referenzwerte einblenden/i)).toBeInTheDocument();

    // Toggling the disclosure updates label and open state
    desktopDetails.open = true;
    fireEvent(desktopDetails, new Event('toggle'));
    expect(desktopDetails.open).toBe(true);
    expect(within(desktopDetails).getByText(/Details & Referenzwerte ausblenden/i)).toBeInTheDocument();
    unmount();

    mockMatchMedia(false);
    render(<HeizungRechnerClient />);
    const mobileDetails = screen.getByTestId('heizung-details-disclosure') as HTMLDetailsElement;
    expect(mobileDetails.open).toBe(true);
  });

  it('hides the Ergebnis jump chip at lg+ while keeping the 5 input chips visible', () => {
    render(<HeizungRechnerClient />);
    const jumpNav = screen.getByRole('navigation', { name: 'Abschnitte' });
    const links = within(jumpNav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Fahrzeug',
      'Heizgerät',
      'Temperatur',
      'Dämmung',
      'Erweitert',
      'Ergebnis',
    ]);
    const ergebnisChip = within(jumpNav).getByRole('link', { name: 'Ergebnis' });
    expect(ergebnisChip.className).toContain('lg:hidden');
    for (const label of ['Fahrzeug', 'Heizgerät', 'Temperatur', 'Dämmung', 'Erweitert']) {
      expect(within(jumpNav).getByRole('link', { name: label }).className).not.toContain('lg:hidden');
    }
  });

  it('aligns left-column InfoHint popovers to left-0 and right-column popovers to right-0 with viewport width cap', () => {
    render(<HeizungRechnerClient />);

    const assertPopoverAlignment = (title: string, expectedAlignClass: 'left-0' | 'right-0') => {
      const summary = screen.getByLabelText(`Erklärung zu ${title}`);
      const popover = summary.nextElementSibling as HTMLElement | null;
      expect(popover).not.toBeNull();
      expect(popover?.className).toContain(expectedAlignClass);
      expect(popover?.className).toContain('max-w-[calc(100vw-2rem)]');
    };

    assertPopoverAlignment('Luftwechselrate', 'left-0');
    assertPopoverAlignment('Transmissionswärmeverlust', 'left-0');
    assertPopoverAlignment('U-Wert', 'right-0');
    assertPopoverAlignment('Lüftungswärmeverlust', 'right-0');
  });

  it('hides heizung-mobile-summary-bar when #section-ergebnis intersects the viewport', () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '';
      readonly thresholds = [0.05];
      constructor(callback: IntersectionObserverCallback) {
        observerCallback = callback;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      takeRecords = () => [];
    }
    globalThis.IntersectionObserver = MockIntersectionObserver;

    render(<HeizungRechnerClient />);
    expect(screen.getByTestId('heizung-mobile-summary-bar')).toBeInTheDocument();

    act(() => {
      observerCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(screen.queryByTestId('heizung-mobile-summary-bar')).toBeNull();

    act(() => {
      observerCallback?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver
      );
    });
    expect(screen.getByTestId('heizung-mobile-summary-bar')).toBeInTheDocument();
  });

  it('formats StepperSlider window area and Referenzwerte ranges with German locale separators', () => {
    render(<HeizungRechnerClient />);
    expect(screen.getByText('1,0 m²')).toBeInTheDocument();
    expect(screen.getByText('≤ 2.200 W:')).toBeInTheDocument();
    expect(screen.getByText('2.200 – 4.500 W:')).toBeInTheDocument();
    expect(screen.getByText('> 4.500 W:')).toBeInTheDocument();
  });

  it('hydrates vehicle selection from PLANNER_STORAGE_KEY after mount', async () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({
        state: {
          vehicleTemplateId: 'sprinter-l3',
        },
        version: 2,
      })
    );

    render(<HeizungRechnerClient />);

    await waitFor(() => {
      expect(screen.getByLabelText('Fahrzeug')).toHaveValue('sprinter-l3');
    });
  });

  it('exposes the full visible label as the quick-heat switch accessible name via aria-labelledby and toggles on label click', () => {
    render(<HeizungRechnerClient />);

    const quickHeatSwitch = screen.getByRole('switch', {
      name: 'Aufheizzuschlag (schnelles Warmwerden)',
    });
    expect(quickHeatSwitch).toHaveAttribute('aria-labelledby', 'quick-heat-label');
    expect(quickHeatSwitch).not.toHaveAttribute('aria-label');
    expect(quickHeatSwitch).not.toBeChecked();

    const quickHeatLabel = screen.getByText('Aufheizzuschlag (schnelles Warmwerden)');
    expect(quickHeatLabel.tagName).toBe('LABEL');
    expect(quickHeatLabel).toHaveAttribute('id', 'quick-heat-label');
    expect(quickHeatLabel).toHaveAttribute('for', 'quick-heat');

    fireEvent.click(quickHeatLabel);
    expect(quickHeatSwitch).toBeChecked();

    fireEvent.click(quickHeatLabel);
    expect(quickHeatSwitch).not.toBeChecked();
  });

  it('preserves last valid heating load, recommendation, and mobile summary bar with CalculatorStaleBanner in a persistent polite live region when invalidating a field', () => {
    render(<HeizungRechnerClient />);

    const resultsCard = document.getElementById('section-ergebnis')!;
    const initialWattMatch = resultsCard.textContent?.match(/(\d[\d.]*)\s+Watt/);
    expect(initialWattMatch).not.toBeNull();
    const initialWattText = initialWattMatch![0];

    // Persistent empty polite live region exists before invalidation
    const emptyStaleRegions = within(resultsCard)
      .getAllByRole('status')
      .filter(
        (el) =>
          el.getAttribute('aria-live') === 'polite' &&
          el.getAttribute('aria-atomic') === 'true' &&
          el.textContent?.trim() === ''
      );
    expect(emptyStaleRegions).toHaveLength(1);
    const staleLiveRegion = emptyStaleRegions[0]!;
    expect(staleLiveRegion.className).toContain('sr-only');

    const mobileBar = screen.getByTestId('heizung-mobile-summary-bar');
    expect(mobileBar.textContent).toContain(`${initialWattMatch![1]} W`);

    const tempInsideInput = screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' });
    fireEvent.change(tempInsideInput, { target: { value: '' } });

    expect(document.getElementById('temp-inside-fehler')).toHaveAttribute('role', 'alert');
    expect(tempInsideInput).toHaveAttribute('aria-describedby', 'temp-inside-fehler');
    expect(tempInsideInput).toHaveAttribute('aria-invalid', 'true');

    // Results card remains visible in stale state with banner inside the persistent live region
    expect(within(staleLiveRegion).getByText(/Letztes gültiges Ergebnis/i)).toBeInTheDocument();
    expect(staleLiveRegion.className).toContain('mb-3.5');
    expect(staleLiveRegion.className).not.toContain('sr-only');
    expect(resultsCard.textContent).toContain(initialWattText);
    expect(within(resultsCard).getByText(/Auslegung passt/i)).toBeInTheDocument();

    // Recommended heater and mobile summary bar stay populated
    expect(screen.getByText(/Empfohlen für dein Setup:/i)).toBeInTheDocument();
    expect(mobileBar.textContent).toContain(`${initialWattMatch![1]} W`);

    // Planner handoff button is disabled while stale
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();
    expect(screen.queryByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeNull();

    // Out-of-range input also renders CalculatorStaleBanner inside the same live region
    fireEvent.change(tempInsideInput, { target: { value: '99' } });
    expect(document.getElementById('temp-inside-fehler')).toHaveAttribute('role', 'alert');
    expect(within(staleLiveRegion).getByText(/Letztes gültiges Ergebnis/i)).toBeInTheDocument();
    expect(staleLiveRegion.className).toContain('mb-3.5');

    // Restoring a valid input clears the banner while keeping the live-region container mounted
    fireEvent.change(tempInsideInput, { target: { value: '20' } });
    expect(document.getElementById('temp-inside-fehler')).toBeNull();
    expect(staleLiveRegion).toBeInTheDocument();
    expect(staleLiveRegion.textContent?.trim()).toBe('');
    expect(staleLiveRegion.className).toContain('sr-only');
    expect(staleLiveRegion.className).not.toContain('mb-3.5');
    expect(screen.getByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeInTheDocument();
  });

  it('shows informational no-heating-demand notice without stale Watt load or handoff footer when tempInside <= tempOutside', () => {
    render(<HeizungRechnerClient />);

    const tempInsideInput = screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' });
    const tempOutsideInput = screen.getByLabelText(/Außentemperatur/i, { selector: '#temp-outside' });
    fireEvent.change(tempInsideInput, { target: { value: '10' } });
    fireEvent.change(tempOutsideInput, { target: { value: '15' } });

    const resultsCard = document.getElementById('section-ergebnis')!;
    expect(within(resultsCard).getByText('Kein Heizbedarf bei diesen Temperaturen')).toBeInTheDocument();
    expect(within(resultsCard).queryByText(/Letztes gültiges Ergebnis/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeNull();
    expect(screen.getByTestId('heizung-mobile-summary-bar').textContent).toContain('Kein Bedarf');
  });

  it('writes German comma decimals from StepperSliders and formats Quick-Heat helper copy with space before °C', () => {
    render(<HeizungRechnerClient />);

    fireEvent.click(screen.getByRole('button', { name: 'Innentemperatur erhöhen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Außentemperatur verringern' }));

    const tempInsideInput = screen.getByLabelText(/Innentemperatur/i, {
      selector: '#temp-inside',
    }) as HTMLInputElement;
    const tempOutsideInput = screen.getByLabelText(/Außentemperatur/i, {
      selector: '#temp-outside',
    }) as HTMLInputElement;

    expect(tempInsideInput.value).toBe('20,5');
    expect(tempOutsideInput.value).toBe('-10,5');
    expect(document.getElementById('temp-inside-fehler')).toBeNull();
    expect(document.getElementById('temp-outside-fehler')).toBeNull();

    // Open AdvancedParameters and increment windowArea
    const advancedDetails = screen.getByTestId('heizung-advanced-disclosure') as HTMLDetailsElement;
    advancedDetails.open = true;
    fireEvent(advancedDetails, new Event('toggle'));

    fireEvent.click(screen.getByRole('button', { name: 'Fensterfläche erhöhen' }));
    const windowAreaInput = screen.getByLabelText(/Fensterfläche/i, {
      selector: '#window-area',
    }) as HTMLInputElement;
    expect(windowAreaInput.value).toBe('1,1');
    expect(document.getElementById('window-area-fehler')).toBeNull();

    expect(
      screen.getByText(/um von -10,5 °C auf 20,5 °C zu kommen \(\+30 % Reserve\)\./i)
    ).toBeInTheDocument();
  });

  it('syncs edits to URL, copies share link via Link kopieren, and hydrates all fields including ?vehicle=', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { unmount } = render(<HeizungRechnerClient />);
    expect(window.location.search).toBe('');

    fireEvent.change(screen.getByLabelText('Fahrzeug'), { target: { value: 'sprinter-l3' } });
    fireEvent.change(screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' }), {
      target: { value: '22,5' },
    });

    await waitFor(() => {
      expect(window.location.search).toContain('vehicle=sprinter-l3');
      expect(window.location.search).toContain('tempInsideC=22.5');
    });

    fireEvent.click(screen.getByRole('button', { name: /Link kopieren/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copiedUrl = writeText.mock.calls[0]?.[0] as string;
    expect(copiedUrl).toContain('vehicle=sprinter-l3');
    expect(copiedUrl).toContain('tempInsideC=22.5');
    unmount();

    // Hydrate from copied query string
    const queryIndex = copiedUrl.indexOf('?');
    window.history.replaceState(null, '', `/${copiedUrl.slice(queryIndex)}`);
    render(<HeizungRechnerClient />);

    expect(screen.getByLabelText('Fahrzeug')).toHaveValue('sprinter-l3');
    expect(
      (screen.getByLabelText(/Innentemperatur/i, { selector: '#temp-inside' }) as HTMLInputElement).value
    ).toBe('22.5');
  });

  it('renders AdvancedParameters collapsed by default with summary values and auto-opens on custom URL params, errors, or section anchor click', () => {
    const { unmount } = render(<HeizungRechnerClient />);
    const advancedDetails = screen.getByTestId('heizung-advanced-disclosure') as HTMLDetailsElement;
    expect(advancedDetails.open).toBe(false);
    expect(advancedDetails.textContent).toContain('Fensterfläche: 1 m²');
    expect(advancedDetails.textContent).toContain('Abdeckungsgrad: 85 %');
    expect(advancedDetails.textContent).toContain('Aufheizzuschlag: Aus');

    // Clicking the #section-erweitert anchor opens AdvancedParameters
    fireEvent.click(screen.getByRole('link', { name: 'Erweitert' }));
    expect(advancedDetails.open).toBe(true);
    unmount();

    // Custom advanced URL parameter auto-opens AdvancedParameters
    window.history.replaceState(null, '', '/?windowAreaM2=2.5&quickHeat=true');
    const { unmount: unmountCustom } = render(<HeizungRechnerClient />);
    const customAdvanced = screen.getByTestId('heizung-advanced-disclosure') as HTMLDetailsElement;
    expect(customAdvanced.open).toBe(true);
    expect(customAdvanced.textContent).toContain('Aufheizzuschlag: Aktiv (+30 %)');
    unmountCustom();

    // Invalid advanced field auto-opens AdvancedParameters
    window.history.replaceState(null, '', '/');
    render(<HeizungRechnerClient />);
    const errorAdvanced = screen.getByTestId('heizung-advanced-disclosure') as HTMLDetailsElement;
    expect(errorAdvanced.open).toBe(false);
    fireEvent.change(screen.getByLabelText(/Fensterfläche/i, { selector: '#window-area' }), {
      target: { value: '99' },
    });
    expect(errorAdvanced.open).toBe(true);
    expect(document.getElementById('window-area-fehler')).toHaveAttribute('role', 'alert');
  });

  it('restores focus to #heater when activating Empfehlung übernehmen while focused and does not steal focus on manual select change', () => {
    render(
      <main id="main" tabIndex={-1}>
        <HeizungRechnerClient />
      </main>
    );

    const heaterSelect = document.getElementById('heater') as HTMLSelectElement;
    expect(heaterSelect).toBeInTheDocument();

    // Pick a non-recommended heater so the recommendation button mounts
    const alternateHeater = HEATER_CATALOG.find((h) => h.id !== heaterSelect.value);
    expect(alternateHeater).toBeDefined();
    fireEvent.change(heaterSelect, { target: { value: alternateHeater!.id } });

    const applyButton = screen.getByRole('button', { name: /Empfehlung übernehmen/i });
    applyButton.focus();
    expect(document.activeElement).toBe(applyButton);

    fireEvent.click(applyButton);

    expect(screen.queryByRole('button', { name: /Empfehlung übernehmen/i })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(heaterSelect);
  });

  it('renders lowercase DIN/SI mm units without uppercase/tracking-widest and uses a balanced responsive insulation group', () => {
    render(<HeizungRechnerClient />);

    const insulationGroup = screen.getByRole('group', { name: /Isolierung \(Armaflex-Stärke\)/i });
    expect(insulationGroup.className).toContain('flex');
    expect(insulationGroup.className).toContain('flex-wrap');
    expect(insulationGroup.className).toContain('md:grid');
    expect(insulationGroup.className).toContain('md:grid-cols-5');
    expect(insulationGroup.className).not.toContain('grid-cols-2');

    const buttons = within(insulationGroup).getAllByRole('button');
    expect(buttons).toHaveLength(5);

    for (const button of buttons) {
      const valueSpan = button.querySelector('span:first-child');
      const unitSpan = button.querySelector('span:last-child');
      expect(valueSpan?.className).toContain('tabular-nums');
      expect(unitSpan?.textContent).toBe('mm');
      expect(unitSpan?.className).not.toContain('uppercase');
      expect(unitSpan?.className).not.toContain('tracking-widest');
    }
  });

  it('renders the results footer tagline in plain workshop typography and flattens nested bordered boxes inside ResultsView', () => {
    mockMatchMedia(false);
    render(<HeizungRechnerClient />);

    const tagline = screen.getByText('Thermodynamik-Berechnung nach Camper-Standard');
    expect(tagline.className).toContain('caption-xs');
    expect(tagline.className).toContain('text-ink-soft');
    expect(tagline.className).not.toContain('uppercase');
    expect(tagline.className).not.toContain('tracking-widest');

    const resultsCard = document.getElementById('section-ergebnis')!;
    expect(resultsCard.className).toContain('border-rule');

    // ValidationCard uses a flat hairline-accented status band instead of a boxed .warn-card
    const statusBand = within(resultsCard).getByTestId('heizung-status-band');
    expect(statusBand).toHaveAttribute('role', 'status');
    expect(statusBand.className).not.toContain('warn-card');
    expect(statusBand.className).toContain('border-0');
    expect(statusBand.className).toContain('border-l-2');
    expect(statusBand.className).toContain('rounded-none');

    // No nested four-sided border-oxide or border-rule boxes inside the main result or expanded details disclosure
    expect(resultsCard.querySelector('.border-oxide\\/30')).toBeNull();
    const details = screen.getByTestId('heizung-details-disclosure') as HTMLDetailsElement;
    expect(details.open).toBe(true);
    const detailsSummary = details.querySelector(':scope > summary');
    expect(detailsSummary).not.toBeNull();
    expect(detailsSummary?.className).toContain('border-t');
    expect(detailsSummary?.className).toContain('border-control-border');
    const fourSidedBoxes = Array.from(details.querySelectorAll('div')).filter(
      (el) => el.closest('details') === details && el.classList.contains('border')
    );
    expect(fourSidedBoxes).toHaveLength(0);
  });

  it('renders open hairline-divided input sections without Card wrappers, limits .kicker to at most 2, and updates SVG thermal visuals live', () => {
    const { container } = render(<HeizungRechnerClient />);

    // At most 2 .kicker uppercase anchors on the page (page header + primary Watt result label)
    const kickers = container.querySelectorAll('.kicker');
    expect(kickers.length).toBeLessThanOrEqual(2);
    expect(Array.from(kickers).map((el) => el.textContent?.trim())).toEqual([
      'Werkzeug',
      'Benötigte Heizleistung',
    ]);

    // Zero data-slot="card" wrappers in the left input column
    for (const id of [
      'section-fahrzeug',
      'section-heizgeraet',
      'section-temperatur',
      'section-daemmung',
      'section-erweitert',
    ]) {
      const section = document.getElementById(id);
      expect(section).not.toBeNull();
      expect(section?.tagName).toBe('SECTION');
      expect(section?.getAttribute('data-slot')).toBeNull();
      expect(section?.querySelector('[data-slot="card"]')).toBeNull();
    }

    // Both data-driven SVG thermal visuals render inside ResultsView
    const modulationBar = screen.getByTestId('heizung-modulation-bar');
    const splitBar = screen.getByTestId('heizung-loss-split-bar');
    const modSvg = modulationBar.querySelector('svg[role="img"]');
    const splitSvg = splitBar.querySelector('svg[role="img"]');
    expect(modSvg).not.toBeNull();
    expect(splitSvg).not.toBeNull();

    const initialModLabel = modSvg?.getAttribute('aria-label');
    const initialSplitLabel = splitSvg?.getAttribute('aria-label');

    // Changing insulation thickness updates both SVG visuals live
    fireEvent.click(screen.getByRole('button', { name: /0\s*mm/i }));
    expect(modSvg?.getAttribute('aria-label')).not.toBe(initialModLabel);
    expect(splitSvg?.getAttribute('aria-label')).not.toBe(initialSplitLabel);
  });
});
