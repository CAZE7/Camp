'use client';

import { useEffect } from 'react';
import { parseLadeboosterSizingQuery } from '@/components/rechner/queryParams';
import { LADEBOOSTER_CHEMISTRIES } from '@/lib/ladeboosterSizing';

/**
 * Interaktionen des Ladebooster-Vergleichs: Klassenfilter, Sortierung,
 * Sprungnavigation (inkl. Öffnen von `<details>`) und automatisches Scrollen
 * zu `#vergleich-rechner` bei direkten Query-Parameter-Links.
 *
 * Der eigentliche Ladestrom-Rechner wird als gemeinsame Komponente
 * `LadeboosterRechner` über `CalculatorRenderer` eingebettet.
 */
export function LadeboosterVergleichBehavior() {
  useEffect(() => {
    const root = document.getElementById('vergleich');
    if (!root) return;

    const controller = new AbortController();
    const { signal } = controller;

    const filterButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lb-filter]'));
    const sortButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lb-sort]'));
    const devices = Array.from(root.querySelectorAll<HTMLElement>('[data-lb-class]'));
    const tbody = root.querySelector<HTMLTableSectionElement>('[data-lb-tbody]');
    const grid = root.querySelector<HTMLElement>('#geraete-karten');
    const rows = tbody ? Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-lb-class]')) : [];
    const cards = grid ? Array.from(grid.querySelectorAll<HTMLElement>('article[data-lb-class]')) : [];
    const originalRows = [...rows];
    const originalCards = [...cards];
    const countEl = root.querySelector<HTMLElement>('[data-lb-count]');
    const cleanups: Array<() => void> = [() => controller.abort()];

    const updateCount = () => {
      const visible = cards.filter((card) => !card.classList.contains('is-hidden')).length;
      if (countEl && cards.length > 0) countEl.textContent = `${visible} von ${cards.length} Geräten`;
    };

    /** Der Filter wirkt auf Tabelle UND Karten — nicht nur auf eine von beiden. */
    const applyFilter = (value: string) => {
      devices.forEach((element) => {
        const match = value === 'all' || element.dataset.lbClass === value;
        element.classList.toggle('is-hidden', !match);
      });
      filterButtons.forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.lbFilter === value));
      });
      updateCount();
    };

    filterButtons.forEach((button) => {
      button.addEventListener('click', () => applyFilter(button.dataset.lbFilter ?? 'all'), { signal });
    });

    /** `null` (nicht belegt) sortiert immer ans Ende, nie an den Anfang. */
    const numericSort = <T extends HTMLElement>(
      elements: readonly T[],
      attr: string,
      descending: boolean
    ): T[] =>
      [...elements].sort((a, b) => {
        const av = a.getAttribute(attr);
        const bv = b.getAttribute(attr);
        if (!av) return 1;
        if (!bv) return -1;
        return descending ? Number(bv) - Number(av) : Number(av) - Number(bv);
      });

    const applySort = (mode: string) => {
      let nextRows = originalRows;
      let nextCards = originalCards;
      if (mode === 'strom') {
        nextRows = numericSort(originalRows, 'data-lb-strom', true);
        nextCards = numericSort(originalCards, 'data-lb-strom', true);
      } else if (mode === 'preis') {
        nextRows = numericSort(originalRows, 'data-lb-preis', false);
        nextCards = numericSort(originalCards, 'data-lb-preis', false);
      }
      nextRows.forEach((row) => tbody?.appendChild(row));
      nextCards.forEach((card) => grid?.appendChild(card));
      sortButtons.forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.lbSort === mode));
      });
    };

    sortButtons.forEach((button) => {
      button.addEventListener('click', () => applySort(button.dataset.lbSort ?? 'rang'), { signal });
    });
    updateCount();

    /**
     * Ein Sprungziel innerhalb eines <details> oder hinter einem aktiven
     * Klassenfilter wird vor dem Scrollen geöffnet bzw. eingeblendet.
     * <details> ist natives HTML: Ohne JavaScript bleibt es per Klick bedienbar,
     * die Anker zeigen dann auf die sichtbare Zusammenfassung.
     */
    const navLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-lb-nav] a[href^="#"]'));
    let scrollRafId: number | null = null;
    const scheduleScrollTo = (target: HTMLElement) => {
      if (typeof target.scrollIntoView !== 'function') return;
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      });
    };
    cleanups.push(() => {
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
      }
    });

    const openTarget = (hash: string): { target: HTMLElement; wasHidden: boolean } | null => {
      if (!hash.startsWith('#') || hash.length <= 1) return null;
      let targetId = hash.slice(1);
      try {
        targetId = decodeURIComponent(targetId);
      } catch {
        // Ungültige Percent-Codierung unverändert als ID prüfen.
      }
      const target = document.getElementById(targetId);
      if (!target) return null;
      const details = target.closest<HTMLDetailsElement>('details');
      if (details) details.open = true;
      const hiddenFiltered = target.closest<HTMLElement>('[data-lb-class].is-hidden');
      const wasHidden = hiddenFiltered !== null;
      if (wasHidden) {
        applyFilter('all');
      }
      return { target, wasHidden };
    };

    root.addEventListener(
      'click',
      (event) => {
        const eventTarget = event.target;
        if (!(eventTarget instanceof Element)) return;
        const link = eventTarget.closest<HTMLAnchorElement>('a[href^="#"]');
        if (!link || !root.contains(link)) return;
        const href = link.getAttribute('href') ?? '';
        const resolved = openTarget(href);
        if (navLinks.includes(link)) {
          navLinks.forEach((other) => other.removeAttribute('aria-current'));
          link.setAttribute('aria-current', 'true');
        }
        if (resolved && (resolved.wasHidden || href.startsWith('#p-'))) {
          scheduleScrollTo(resolved.target);
        }
      },
      { signal }
    );

    const handleHashChange = () => {
      const hash = window.location.hash;
      const resolved = openTarget(hash);
      if (resolved && (resolved.wasHidden || hash.startsWith('#p-'))) {
        scheduleScrollTo(resolved.target);
      }
    };
    window.addEventListener('hashchange', handleHashChange, { signal });

    if (window.location.hash) openTarget(window.location.hash);

    const sections = navLinks
      .map((link) => document.getElementById((link.getAttribute('href') ?? '').slice(1)))
      .filter((element): element is HTMLElement => element !== null);
    if ('IntersectionObserver' in window && sections.length > 0) {
      const observer = new IntersectionObserver(
        (entries) => {
          const top = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
          if (!top) return;
          navLinks.forEach((link) => {
            const id = (link.getAttribute('href') ?? '').slice(1);
            if (id === top.target.id) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
          });
        },
        { rootMargin: '-90px 0px -70% 0px' }
      );
      sections.forEach((section) => observer.observe(section));
      cleanups.push(() => observer.disconnect());
    }

    const hydrated = parseLadeboosterSizingQuery(window.location.search, LADEBOOSTER_CHEMISTRIES);
    const hasCalculatorQuery =
      hydrated.batteryAhRaw !== undefined ||
      hydrated.chemistry !== undefined ||
      hydrated.driveHoursRaw !== undefined ||
      hydrated.alternatorARaw !== undefined;

    if (hasCalculatorQuery) {
      const calcSection = document.getElementById('vergleich-rechner');
      if (calcSection && typeof calcSection.scrollIntoView === 'function') {
        const rafId = window.requestAnimationFrame(() => {
          calcSection.scrollIntoView({ behavior: 'auto', block: 'start' });
        });
        cleanups.push(() => window.cancelAnimationFrame(rafId));
      }
    }

    return () => cleanups.forEach((fn) => fn());
  }, []);

  return null;
}
