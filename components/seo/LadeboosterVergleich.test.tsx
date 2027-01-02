import { readFileSync } from 'node:fs';

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_DEFAULTS,
  calculateLadeboosterSizing,
  classifyLadeboosterDeviceClass,
} from '@/lib/ladeboosterSizing';
import { GERAETE, geraetAnker } from '@/lib/seo/ladeboosterGeraete';
import { useAppStore } from '@/lib/store';

import { LadeboosterVergleich } from './LadeboosterVergleich';

function setUrlSearch(search: string): void {
  window.history.replaceState(null, '', search ? `/camper-elektrik/ladebooster/${search}` : '/');
}

afterEach(() => {
  cleanup();
  setUrlSearch('');
  useAppStore.getState().clearSizingHandoff();
});

describe('LadeboosterVergleich', () => {
  it('rendert Geräte, Tabelle und den Standardfall des Rechners', async () => {
    render(<LadeboosterVergleich />);

    expect(
      screen.getByRole('heading', { name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?' })
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /Geräteüberblick/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Orion-Tr Smart 12/12-30' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'VCC 1212-90' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('90-A-Klasse', { exact: true })).toBeInTheDocument();
    });
    expect(screen.getByText('79 A · 0,24 C', { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/130 A · 72 %/)).toBeInTheDocument();
  });

  it('filtert die Gerätekarten nach Klasse', () => {
    render(<LadeboosterVergleich />);

    fireEvent.click(screen.getByRole('button', { name: '60–70 A' }));

    const orion = screen.getByRole('heading', { name: 'Orion-Tr Smart 12/12-30' }).closest('article');
    const ective = screen.getByRole('heading', { name: 'BB 60' }).closest('article');

    expect(orion).toHaveClass('is-hidden');
    expect(ective).not.toHaveClass('is-hidden');
  });

  /**
   * Regressionstest Audit 2026-11-02: alle 54 externen Links der Seite —
   * „Handbuch", „Preis / Händler", „Datenblatt", Forum-Beiträge — öffneten im
   * selben Tab. Wer mitten in der Vergleichstabelle einen Beleg anklickte,
   * verließ die Seite und stand danach vor einem leeren Browserverlauf.
   */
  it('öffnet jeden externen Beleg in einem neuen Tab und verschluckt die Seite nicht', () => {
    render(<LadeboosterVergleich />);

    const external = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[href^="http"], a[href^="https"]')
    ).filter((a) => !a.href.startsWith(window.location.origin));

    expect(external.length).toBeGreaterThan(0);
    for (const anchor of external) {
      expect(anchor.target).toBe('_blank');
      expect(anchor.rel).toContain('noopener');
      expect(anchor.rel).toContain('noreferrer');
    }
  });
});

/**
 * Befund der Agenten-Sitzung „Ladebooster Vergleichsplan": zwei Kacheln mit
 * „Eigenes Foto folgt" standen sichtbar auf der Live-Seite. Sichtbare
 * Unfertigkeit kostet Vertrauen; echte Bilder kommen erst mit den eigenen
 * Aufnahmen (BILDRECHTE.md Regel 5). Der Text bleibt, das Versprechen nicht.
 */
describe('LadeboosterVergleich — keine Foto-Platzhalter', () => {
  it('zeigt keine „Foto folgt"-Kacheln und keinen Foto-Slot mehr', () => {
    const { container } = render(<LadeboosterVergleich />);

    expect(container.textContent).not.toContain('Eigenes Foto folgt');
    expect(container.querySelectorAll('[data-photo-slot]')).toHaveLength(0);
    expect(container.querySelectorAll('.lb-photo-slot')).toHaveLength(0);
  });

  it('hält die Aussage als Text mit einem internen Verweis fest', () => {
    render(<LadeboosterVergleich />);
    expect(screen.getByRole('link', { name: 'Kabelquerschnitt-Rechner' })).toBeInTheDocument();
  });
});

/**
 * Fertige Vergleichsseite (2026-11-03): Filter wirkt auf Tabelle UND Karten,
 * Sortierung ist bedienbar, alle Karten haben dieselbe Attribut-Reihenfolge,
 * und kein langer Satz steht zweimal auf der Seite.
 */
describe('LadeboosterVergleich — fertige Scan-Schicht', () => {
  it('filtert Rangliste und Produktkarten gemeinsam', () => {
    const { container } = render(<LadeboosterVergleich />);
    const zeilen = Array.from(container.querySelectorAll<HTMLTableRowElement>('tr[data-lb-class]'));
    const karten = Array.from(container.querySelectorAll<HTMLElement>('article[data-lb-class]'));

    expect(zeilen).toHaveLength(9);
    expect(karten).toHaveLength(9);

    fireEvent.click(screen.getByRole('button', { name: '60–70 A' }));

    for (const element of [...zeilen, ...karten]) {
      const sichtbar = element.dataset.lbClass === '60';
      expect(element.classList.contains('is-hidden'), `${element.tagName} ${element.dataset.lbClass}`).toBe(
        !sichtbar
      );
    }
    expect(screen.getByRole('button', { name: '60–70 A' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Alle' }));
    expect([...zeilen, ...karten].every((element) => !element.classList.contains('is-hidden'))).toBe(true);
  });

  it('meldet die Zahl der sichtbaren Geräte zurück', () => {
    const { container } = render(<LadeboosterVergleich />);
    const zaehler = container.querySelector('[data-lb-count]');
    expect(zaehler).toHaveTextContent('9 von 9 Geräten');

    fireEvent.click(screen.getByRole('button', { name: '30 A' }));
    expect(zaehler).toHaveTextContent('1 von 9 Geräten');
  });

  it('bietet eine Sortierung mit sichtbarem Zustand', () => {
    render(<LadeboosterVergleich />);
    const preis = screen.getByRole('button', { name: 'Nach Preis' });
    expect(preis).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(preis);
    expect(preis).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Rangfolge' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('gibt jeder Karte dieselben acht Attribute und einen Deeplink-Anker', () => {
    const { container } = render(<LadeboosterVergleich />);
    const karten = Array.from(container.querySelectorAll<HTMLElement>('article[data-lb-class]'));
    const ersteLabels = Array.from(karten[0]!.querySelectorAll('dt')).map((dt) => dt.textContent);
    expect(ersteLabels).toHaveLength(8);
    for (const karte of karten) {
      expect(Array.from(karte.querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual(ersteLabels);
      expect(karte.id).toMatch(/^p-/);
      expect(karte.querySelector('h4')?.textContent?.length).toBeGreaterThan(0);
    }
  });

  it('wiederholt keinen langen Satz auf der Seite', () => {
    const { container } = render(<LadeboosterVergleich />);
    const texte = Array.from(container.querySelectorAll('p, dd, li, figcaption'))
      .map((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((text) => text.length >= 60);
    const doppelt = texte.filter((text, index) => texte.indexOf(text) !== index);
    expect(doppelt, doppelt.slice(0, 3).join('\n---\n')).toEqual([]);
  });

  it('rendert Einsatzfall-Kategorien im Klartext ohne „01 //“-Präfixe', () => {
    const { container } = render(<LadeboosterVergleich />);
    const indices = Array.from(container.querySelectorAll('.lb-verdict__index')).map((el) =>
      (el.textContent ?? '').trim()
    );
    expect(indices).toEqual(['Einstieg', 'Sweet Spot', 'Mein Setup', 'Große Bänke']);
    for (const label of indices) {
      expect(label).not.toContain('//');
    }
  });

  it('zeigt das B2B-Prinzipschaltbild sichtbar außerhalb von <details> über der Vergleichstabelle', () => {
    const { container } = render(<LadeboosterVergleich />);
    const geraeteSection = container.querySelector('#vergleich-geraete');
    expect(geraeteSection).not.toBeNull();

    const schematic = geraeteSection?.querySelector('figure.lb-schematic');
    const tableWrap = geraeteSection?.querySelector('.lb-table-wrap');
    expect(schematic).not.toBeNull();
    expect(tableWrap).not.toBeNull();
    expect(schematic?.closest('details')).toBeNull();
    expect(
      Boolean(
        schematic &&
        tableWrap &&
        schematic.compareDocumentPosition(tableWrap) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);

    const svg = schematic?.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(schematic?.querySelectorAll('[data-lb-fuse]')).toHaveLength(2);
    expect(svg?.textContent).toContain('Starterbatterie');
    expect(svg?.textContent).toContain('Ladebooster');
    expect(svg?.textContent).toContain('Bordbatterie');
    expect(svg?.textContent).toContain('Sicherung am Pol');
    expect(svg?.textContent).toContain('D+ / Klemme 15');
    expect(svg?.textContent).toContain('Masse in gleichem Querschnitt');

    // Kein verstecktes SVG mehr im eingeklappten Rechen-Abschnitt.
    expect(container.querySelector('#vergleich-rechnung svg')).toBeNull();
  });

  it('verwendet für jedes SVG-<text>-Label eine Schriftgröße von mindestens 12 px', () => {
    const { container } = render(<LadeboosterVergleich />);
    const svgTexts = Array.from(container.querySelectorAll('svg text'));
    expect(svgTexts.length).toBeGreaterThan(0);

    for (const textEl of svgTexts) {
      const rawSize = textEl.getAttribute('font-size');
      const parsed = rawSize ? Number.parseFloat(rawSize) : Number.NaN;
      expect(
        parsed,
        `SVG <text> "${textEl.textContent?.trim()}" hat font-size="${rawSize}"`
      ).toBeGreaterThanOrEqual(12);
    }
  });
});

/** Das Stylesheet gehört nur noch auf diese Route, nicht in die globale Kopfzeile. */
describe('LadeboosterVergleich — kein globales CSS', () => {
  it('importiert app/layout.tsx das Vergleichs-Stylesheet nicht mehr', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    expect(layout).not.toContain('ladebooster-vergleich.css');
  });

  it('erlaubt Zeilenumbruch in .lb-device__head/.lb-pill und vermeidet nackte 1fr-Spalten (WCAG 1.4.10)', () => {
    const css = readFileSync('app/ladebooster-vergleich.css', 'utf8');

    const headRule = css.match(/\.lb-device__head\s*\{[^}]*\}/);
    expect(headRule?.[0]).toContain('flex-wrap: wrap;');
    expect(headRule?.[0]).toContain('min-width: 0;');

    const pillRule = css.match(/\.lb-pill\s*\{[^}]*\}/);
    expect(pillRule?.[0]).toContain('max-width: 100%;');
    expect(pillRule?.[0]).toContain('white-space: normal;');
    expect(pillRule?.[0]).not.toContain('white-space: nowrap');

    expect(css).not.toMatch(/grid-template-columns:\s*1fr\s*;/);
    expect(css).toMatch(/\.lb-table-wrap\s*\{[^}]*overflow-x:\s*auto;/);
  });

  it('alle externen Belege bleiben in einem neuen Tab', () => {
    const { container } = render(<LadeboosterVergleich />);
    const external = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="https://"]'));
    expect(external.length).toBeGreaterThan(0);
    for (const anchor of external) {
      expect(anchor.target).toBe('_blank');
      expect(anchor.rel).toContain('noopener');
      expect(anchor.rel).toContain('noreferrer');
    }
  });
});

describe('LadeboosterVergleich — URL-Query-Hydration', () => {
  it('hydriert gültige Query-Parameter inkl. Dezimalkomma, case-insensitiver Chemie und Auto-Scroll', async () => {
    setUrlSearch('?batteryAh=200&chemistry=LEAD&driveHours=4&alternatorA=150');
    const scrollIntoViewMock = vi.fn();
    const originalDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoViewMock,
    });

    try {
      render(<LadeboosterVergleich />);

      const ahInput = await screen.findByLabelText('Batteriekapazität (Ah)', {}, { timeout: 5000 });
      expect(ahInput).toHaveValue('200');
      expect(screen.getByLabelText('Batteriechemie')).toHaveValue('lead');
      expect(screen.getByLabelText('Gewünschte Fahrzeit (h)')).toHaveValue('4');
      expect(screen.getByLabelText('Lichtmaschine (A)')).toHaveValue('150');

      expect(screen.getByText('60 A · 0,30 C')).toBeInTheDocument();
      expect(screen.getByText('60–70-A-Klasse')).toBeInTheDocument();
      expect(screen.getByText(/87 A · 58 %/)).toBeInTheDocument();
      await waitFor(() => {
        expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
      });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalDescriptor);
      } else {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    }
  });

  it('fällt bei ungültigen oder unbekannten Query-Parametern sicher auf die Formular-Defaults zurück', async () => {
    setUrlSearch('?batteryAh=abc&chemistry=unknown&driveHours=NaN&alternatorA=');
    render(<LadeboosterVergleich />);

    const ahInput = await screen.findByLabelText('Batteriekapazität (Ah)', {}, { timeout: 5000 });
    expect(ahInput).toHaveValue('330');
    expect(screen.getByLabelText('Batteriechemie')).toHaveValue('lifepo4');
    expect(screen.getByLabelText('Gewünschte Fahrzeit (h)')).toHaveValue('5');
    expect(screen.getByLabelText('Lichtmaschine (A)')).toHaveValue('180');
    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();
    expect(screen.getByText('79 A · 0,24 C')).toBeInTheDocument();
    expect(screen.getByText(/130 A · 72 %/)).toBeInTheDocument();
  });

  it('übernimmt numerische Werte außerhalb der Grenzen, leert veraltete Ausgaben und markiert aria-invalid', async () => {
    setUrlSearch('?batteryAh=10&chemistry=lifepo4&driveHours=5&alternatorA=180');
    const { container } = render(<LadeboosterVergleich />);

    const ahInput = await screen.findByLabelText('Batteriekapazität (Ah)', {}, { timeout: 5000 });
    expect(ahInput).toHaveValue('10');
    expect(ahInput).toHaveAttribute('aria-invalid', 'true');
    expect(container.querySelector('#ladebooster-fehler')?.textContent).toContain('50 und 1.200 Ah');
    expect(screen.queryByText('90-A-Klasse')).not.toBeInTheDocument();
  });
});

describe('LadeboosterVergleich — Sprungziele & Planer-Übergabe', () => {
  it('setzt bei Klick auf eine Kurzentscheidung den aktiven Klassenfilter zurück und aktualisiert den Live-Zähler', async () => {
    const scrollIntoViewMock = vi.fn();
    const originalDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoViewMock,
    });

    try {
      const { container } = render(<LadeboosterVergleich />);
      const filter60 = screen.getByRole('button', { name: '60–70 A' });
      const filterAlle = screen.getByRole('button', { name: 'Alle' });
      const zaehler = container.querySelector('[data-lb-count]');
      const votronicCard = container.querySelector<HTMLElement>('#p-votronic-90');

      expect(votronicCard).not.toBeNull();
      fireEvent.click(filter60);
      expect(votronicCard).toHaveClass('is-hidden');
      expect(zaehler).toHaveTextContent('4 von 9 Geräten');

      const verdictLink = container.querySelector<HTMLAnchorElement>(
        '#vergleich-kurz a[href="#p-votronic-90"]'
      );
      expect(verdictLink).not.toBeNull();
      fireEvent.click(verdictLink!);

      expect(filterAlle).toHaveAttribute('aria-pressed', 'true');
      expect(filter60).toHaveAttribute('aria-pressed', 'false');
      expect(zaehler).toHaveTextContent('9 von 9 Geräten');
      expect(votronicCard).not.toHaveClass('is-hidden');

      await waitFor(() => {
        expect(scrollIntoViewMock).toHaveBeenCalled();
      });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalDescriptor);
      } else {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    }
  });

  it('setzt den Klassenfilter auch bei hashchange auf ein ausgeblendetes Gerät zurück', () => {
    const { container } = render(<LadeboosterVergleich />);
    const votronicCard = container.querySelector<HTMLElement>('#p-votronic-90');
    const zaehler = container.querySelector('[data-lb-count]');

    fireEvent.click(screen.getByRole('button', { name: '60–70 A' }));
    expect(votronicCard).toHaveClass('is-hidden');

    window.history.replaceState(null, '', '/camper-elektrik/ladebooster/#p-votronic-90');
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(screen.getByRole('button', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'true');
    expect(zaehler).toHaveTextContent('9 von 9 Geräten');
    expect(votronicCard).not.toHaveClass('is-hidden');
  });

  it('zeigt auf allen 9 Karten „Im Rechner prüfen" und „Im Schaltplan nutzen" nur bei belegtem stromA', () => {
    const { container } = render(<LadeboosterVergleich />);

    for (const geraet of GERAETE) {
      const card = container.querySelector<HTMLElement>(`#${geraetAnker(geraet.id)}`);
      expect(card, geraet.id).not.toBeNull();
      const cardScope = within(card!);

      const calcLink = cardScope.getByRole('link', { name: 'Im Rechner prüfen' });
      expect(calcLink).toHaveAttribute('href', '#vergleich-rechner');

      const plannerLink = cardScope.queryByRole('link', { name: 'Im Schaltplan nutzen' });
      if (geraet.stromA === null) {
        expect(plannerLink, `${geraet.id} darf keinen erfundenen Strom übergeben`).toBeNull();
      } else {
        expect(plannerLink, geraet.id).not.toBeNull();
        expect(plannerLink?.getAttribute('href')).toMatch(/^\/planer\/?$/);
      }
    }
  });

  it('schreibt bei Klick auf „Im Schaltplan nutzen" eine gültige Ladebooster-Übergabe in useAppStore', () => {
    const { container } = render(<LadeboosterVergleich />);

    const votronicCard = container.querySelector<HTMLElement>('#p-votronic-90');
    expect(votronicCard).not.toBeNull();
    fireEvent.click(within(votronicCard!).getByRole('link', { name: 'Im Schaltplan nutzen' }));

    const minC = LADEBOOSTER_C_RATE_WINDOWS[LADEBOOSTER_DEFAULTS.chemistry].min;
    const expected90 = calculateLadeboosterSizing({
      ...LADEBOOSTER_DEFAULTS,
      batteryAh: 90 / minC,
    });
    const state = useAppStore.getState();
    expect(state.pendingHandoffArrival).toBe(true);
    expect(state.sizingHandoff.ladebooster).toMatchObject({
      sizedCurrentA: 90,
      targetCurrentA: 90,
      deviceClass: classifyLadeboosterDeviceClass(90),
      totalAlternatorLoadA: expected90.totalAlternatorLoadA,
      alternatorUtilizationPercent: expected90.alternatorUtilizationPercent,
      alternatorA: LADEBOOSTER_DEFAULTS.alternatorA,
      batteryAh: LADEBOOSTER_DEFAULTS.batteryAh,
      chemistry: LADEBOOSTER_DEFAULTS.chemistry,
      driveHours: LADEBOOSTER_DEFAULTS.driveHours,
    });

    const orionCard = container.querySelector<HTMLElement>('#p-orion-30');
    expect(orionCard).not.toBeNull();
    fireEvent.click(within(orionCard!).getByRole('link', { name: 'Im Schaltplan nutzen' }));

    const expected30 = calculateLadeboosterSizing({
      ...LADEBOOSTER_DEFAULTS,
      batteryAh: 30 / minC,
    });
    expect(useAppStore.getState().sizingHandoff.ladebooster).toMatchObject({
      sizedCurrentA: 30,
      targetCurrentA: 30,
      deviceClass: classifyLadeboosterDeviceClass(30),
      totalAlternatorLoadA: expected30.totalAlternatorLoadA,
      alternatorUtilizationPercent: expected30.alternatorUtilizationPercent,
    });
  });

  it('verlinkt in .lb-weiter auf den Ladestrom-Rechner und den Schaltplan', () => {
    const { container } = render(<LadeboosterVergleich />);
    const weiterNav = container.querySelector<HTMLElement>('nav.lb-weiter');
    expect(weiterNav).not.toBeNull();
    const weiterScope = within(weiterNav!);

    expect(weiterScope.getByRole('link', { name: 'Ladestrom-Rechner' })).toHaveAttribute(
      'href',
      '#vergleich-rechner'
    );
    expect(weiterScope.getByRole('link', { name: 'Im Schaltplan planen' }).getAttribute('href')).toMatch(
      /^\/planer\/?$/
    );
  });
});
