'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Search, X } from 'lucide-react';

import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { cn } from '@/lib/utils';
import {
  PALETTE_ENTRIES,
  PALETTE_GROUP_LABEL,
  filterPaletteEntries,
  type PaletteEntry,
  type PaletteGroup,
} from './paletteCatalog';
import { openCommandPalette, subscribeCommandPalette } from './paletteBus';

/**
 * components/brand/CommandPalette.tsx — die Befehlspalette der Website.
 *
 * Ein Suchfeld, das Werkzeuge, Rechner, Planer-Vorlagen und Wissen in EINEM
 * Feld findet. Auslöser: die Taste ⌘K (Windows: Strg+K), der Knopf in der
 * Kopfzeile und das Suchfeld auf der Startseite.
 *
 * Zwei Teile, bewusst getrennt:
 *   - `CommandPalette` — der Dialog. Er wird GENAU EINMAL gerendert (in der
 *     Kopfzeile) und hört auf ⌘K und auf den Bus.
 *   - `CommandPaletteTrigger` — nur der Knopf. Er darf beliebig oft auf der
 *     Seite stehen; er meldet den Öffnungswunsch über den Bus.
 *
 * Warum getrennt: Zwei Dialog-Instanzen an einem Dokument ergaben zwei
 * offene Paletten bei einem Tastendruck — der Escape-Stack schloss nur die
 * obere, die untere blieb liegen.
 *
 * Warum ein Dialog und kein Aufklapp-Menü: Das Feld soll die Aufmerksamkeit
 * bekommen, und die Palette liegt über allem — deshalb `AccessibleDialog`
 * (Fokusfalle, Escape, Fokusrückgabe). Die Liste selbst folgt dem
 * Combobox-Muster (WAI-APG): Der Fokus bleibt im Eingabefeld, die Auswahl
 * läuft über `aria-activedescendant` — Tastatur und Screenreader arbeiten
 * damit gleich, ohne die Liste in den Tab-Fokus zu ziehen.
 *
 * Die Einträge selbst kommen aus `paletteCatalog` (siehe dort). Hier steht
 * nur das Verhalten.
 */

const GROUP_ORDER: readonly PaletteGroup[] = ['werkzeug', 'rechner', 'vorlage', 'wissen'];

/** Tippt der Nutzer gerade in ein Textfeld? Dann gehört die Taste ihm. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
}

/** Kein Abonniert: die Plattform ändert sich während der Sitzung nicht. */
const ohneAbonnement = () => () => undefined;

/**
 * ⌘ auf dem Mac, Strg sonst.
 *
 * `useSyncExternalStore` statt `useState` + Effekt: Der Server kennt die
 * Plattform nicht und liefert „Strg"; der Browser liefert nach der
 * Hydration den echten Wert. So entsteht kein Hydration-Mismatch und kein
 * zweiter Render-Durchlauf.
 */
function useModifierSymbol(): string {
  return useSyncExternalStore(
    ohneAbonnement,
    () => (/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent) ? '⌘' : 'Strg'),
    () => 'Strg'
  );
}

/**
 * Der Dialog der Palette. Render-Regel: genau einmal je Dokument — in der
 * Kopfzeile (`SiteHeader`).
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const listId = useId();
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());

  const results = useMemo(() => filterPaletteEntries(PALETTE_ENTRIES, query), [query]);

  /** Abschnitte mit laufender Treffernummer — die Auswahl zählt über alle Gruppen. */
  const sections = useMemo(() => {
    let index = 0;
    return GROUP_ORDER.map((group) => ({
      group,
      items: results.filter((entry) => entry.group === group).map((entry) => ({ entry, index: index++ })),
    })).filter((section) => section.items.length > 0);
  }, [results]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  // ⌘K / Strg+K öffnet und schließt die Palette — global, auf jeder Seite.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLocaleLowerCase('de-DE') !== 'k') return;
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.altKey) return;
      if (!open && isTextEntry(event.target)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Auslöser von anderen Stellen der Seite (z. B. das Suchfeld im Hero).
  useEffect(() => subscribeCommandPalette(() => setOpen(true)), []);

  /** Der aktive Treffer wird geklickt — derselbe Weg wie ein Mausklick. */
  const activate = useCallback((entry: PaletteEntry | undefined) => {
    if (!entry) return;
    linkRefs.current.get(entry.id)?.click();
  }, []);

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(results.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      activate(results[activeIndex]);
    }
  };

  // Der aktive Treffer bleibt sichtbar, wenn die Auswahl wandert.
  useEffect(() => {
    const entry = results[activeIndex];
    if (!entry) return;
    const link = linkRefs.current.get(entry.id);
    if (link && typeof link.scrollIntoView === 'function') {
      link.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, results]);

  const activeId = results[activeIndex] ? `palette-option-${results[activeIndex].id}` : undefined;

  return (
    <AccessibleDialog
      open={open}
      onClose={close}
      title="Befehlspalette"
      description="Werkzeug, Rechner, Vorlage oder Wissen suchen und direkt öffnen."
      showClose={false}
      className="max-w-2xl"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={results.length > 0 ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-label="Suche nach Werkzeug, Rechner, Vorlage oder Wissen"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            // Neue Suche → Auswahl zurück auf den ersten Treffer.
            setActiveIndex(0);
          }}
          onKeyDown={onInputKeyDown}
          placeholder="Werkzeug, Rechner oder Guide suchen …"
          className="h-11 min-w-0 flex-1 bg-transparent text-md text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="button"
          onClick={close}
          aria-label="Palette schließen"
          className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {results.length === 0 ? (
        <p className="px-4 py-6 text-md text-muted-foreground">
          Nichts gefunden. „Batterie“, „Dach“ oder „Fahrplan“ sind gute Stichwörter.
        </p>
      ) : (
        /* Combobox-Muster (WAI-APG): Die Liste ist eine Listbox, ihre Gruppen
           sind `group`, die Treffer sind `option`. Der Fokus bleibt im
           Eingabefeld; die Auswahl läuft über `aria-activedescendant`. Die
           Optionen sind Verweise (echte Ziele, mit der Maus erreichbar), aber
           nicht im Tab-Fokus — die Tastatur führt über das Feld. */
        <ul id={listId} role="listbox" aria-label="Treffer" className="max-h-[60vh] overflow-y-auto p-2">
          {sections.map((section) => {
            const groupId = `palette-group-${section.group}`;
            return (
              <li key={section.group} role="group" aria-labelledby={groupId}>
                <p id={groupId} className="panel-title px-3 py-2">
                  {PALETTE_GROUP_LABEL[section.group]}
                </p>
                {section.items.map(({ entry, index }) => {
                  const selected = index === activeIndex;
                  return (
                    <Link
                      key={entry.id}
                      id={`palette-option-${entry.id}`}
                      href={entry.href}
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      onClick={close}
                      ref={(node) => {
                        if (node) linkRefs.current.set(entry.id, node);
                        else linkRefs.current.delete(entry.id);
                      }}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={cn(
                        'flex min-h-11 items-baseline gap-3 rounded px-3 py-2 transition-colors',
                        selected ? 'bg-surface-hover text-ink' : 'text-ink hover:bg-surface-hover',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide'
                      )}
                    >
                      <span className="shrink-0 text-sm font-medium">{entry.label}</span>
                      {/* Der Zusatz ist visuell, nicht Teil des Optionsnamens. */}
                      <span aria-hidden="true" className="min-w-0 flex-1 truncate text-xs text-ink-soft">
                        {entry.detail}
                      </span>
                    </Link>
                  );
                })}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-xs text-muted-foreground">
        <span>
          <kbd className="shortcut-key">↑</kbd> <kbd className="shortcut-key">↓</kbd> blättern
        </span>
        <span>
          <kbd className="shortcut-key">↵</kbd> öffnen
        </span>
        <span>
          <kbd className="shortcut-key">Esc</kbd> schließen
        </span>
      </div>
    </AccessibleDialog>
  );
}

/**
 * Der Auslöser der Palette — nur ein Knopf. Er darf an mehreren Stellen
 * stehen (Kopfzeile, Hero der Startseite); der Dialog selbst bleibt
 * einzigartig.
 */
export function CommandPaletteTrigger({ variant = 'header' }: { variant?: 'header' | 'hero' }) {
  const modifier = useModifierSymbol();

  if (variant === 'hero') {
    return (
      <button
        type="button"
        onClick={openCommandPalette}
        className={cn(
          'flex h-14 w-full items-center gap-3 rounded border border-rule bg-surface-panel px-4 text-left',
          'transition-colors hover:border-control-border hover:bg-surface-hover',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide'
        )}
      >
        <Search className="h-5 w-5 shrink-0 text-ink-soft" aria-hidden="true" />
        <span className="flex-1 truncate text-md text-ink-soft">Werkzeug, Rechner oder Guide suchen …</span>
        {/* Der sichtbare Text steht im zugänglichen Namen (WCAG 2.5.3); das
            Kürzel ist eine zusätzliche, rein visuelle Information. */}
        <span className="sr-only"> – Befehlspalette öffnen ({modifier} K)</span>
        <kbd className="shortcut-key shrink-0" aria-hidden="true">
          {modifier} K
        </kbd>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openCommandPalette}
      className={cn(
        'inline-flex h-11 min-w-11 items-center gap-2 rounded border border-control-border bg-surface-raised px-2',
        'text-sm text-ink-soft transition-colors hover:bg-surface-hover hover:text-ink',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide'
      )}
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      {/* „Suche" ist ab md sichtbar, bleibt aber immer im Namen — sonst
          hätte der Knopf auf dem Handy keinen zugänglichen Namen. */}
      <span className="sr-only md:not-sr-only">Suche</span>
      <span className="sr-only"> – Befehlspalette öffnen ({modifier} K)</span>
      <kbd className="shortcut-key hidden shrink-0 sm:inline" aria-hidden="true">
        {modifier} K
      </kbd>
    </button>
  );
}
