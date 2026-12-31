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
    window.localStorage.clear();
    useAppStore.getState().clearSizingHandoff();
  });

  afterEach(() => {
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
});
