'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { listHardwarePresets, listPresetManufacturers } from './registry';
import { formatLiveRegionMessage } from './planner/utils/editCommands';
import {
  DEFAULT_OPEN_CATEGORY,
  deviceAssistant,
  groupByCategory,
  isPresetCompatibleWithVoltage,
  matchesCatalogSearch,
  useComponentCatalog,
  useCustomPresetCatalog,
  useHardwarePresetCatalog,
} from './sidebar/catalog';
import { deleteCustomPreset, renameCustomPreset } from '../lib/domain/customPresets';
import { CategorySection } from './sidebar/CategorySection';
import { SidebarSearch } from './sidebar/SidebarSearch';
import { usePlannerStore } from '../store/usePlannerStore';
import { getDisplaySystemVoltage } from './planner/utils/systemVoltageLabel';

interface SidebarProps {
  mode?: 'electric' | 'water';
  onMobileAdd?: () => void;
  /**
   * Schließt das Blatt auf dem Handy. Der Knopf erscheint nur dort
   * (`md:hidden`): Ab Tablet ist der Katalog eine Spalte mit eigenem
   * Einklapp-Griff an der Panelkante.
   */
  onCloseMobile?: () => void;
}

/**
 * Komponentenpalette — Werkzeugkasten des Planers, keine Kartenfläche.
 *
 * Aufbau wie in technischer Software: Kopfzeile, feste Suchzeile, darunter die
 * kategorisierte Liste mit kompakten Zeilen. Die Suche ist zentral („wechsel…“
 * → „Wechselrichter“), Tastatur inklusive: Pfeiltasten laufen durch alle
 * Treffer, Enter fügt hinzu, Escape leert den Filter. Ziehen mit der Maus ist
 * der zweite Weg, Antippen der dritte.
 *
 * Diese Datei hält nur die Schale — Suchbegriff, Kategorien-Zustand und
 * Komposition. Daten und reine Funktionen liegen in `sidebar/catalog.ts`,
 * Hinzufügen und Ghost-Drag in `sidebar/drag.ts`.
 */
export function Sidebar({ mode = 'electric', onMobileAdd, onCloseMobile }: SidebarProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [filterStatusMessage, setFilterStatusMessage] = useState('');
  const [showIncompatiblePresets, setShowIncompatiblePresets] = useState(false);
  const [manualOpen, setManualOpen] = useState<Record<string, boolean>>({});
  // Die Kategorien sind einzelne listbox-Gruppen, teilen sich aber genau eine
  // aktive Katalogoption. So bleibt die zuletzt fokussierte/aktivierte Zeile
  // auch nach dem Hinzufügen sichtbar ausgewählt.
  const [selectedComponent, setSelectedComponent] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchAnnounceTimerRef = useRef<number | null>(null);
  const planNodes = usePlannerStore((state) => state.nodes ?? []);
  const systemVoltage = useMemo(
    () => (mode === 'electric' ? getDisplaySystemVoltage(planNodes) : 12),
    [mode, planNodes]
  );
  const incompatiblePresetCount = useMemo(() => {
    if (mode !== 'electric') return 0;
    return listHardwarePresets(mode).filter(
      (preset) => !isPresetCompatibleWithVoltage(preset.supportedVoltages, systemVoltage)
    ).length;
  }, [mode, systemVoltage]);
  const activeComponents = useComponentCatalog(mode);
  const customPresets = useCustomPresetCatalog(mode);
  const hardwarePresets = useHardwarePresetCatalog(mode, {
    systemVoltage,
    includeIncompatible: showIncompatiblePresets,
  });
  const manufacturers = useMemo(() => {
    const base = listPresetManufacturers(mode);
    const seen = new Set(base);
    const extras: string[] = [];
    for (const preset of customPresets) {
      if (preset.manufacturer && preset.manufacturer !== 'Eigenes Modell' && !seen.has(preset.manufacturer)) {
        seen.add(preset.manufacturer);
        extras.push(preset.manufacturer);
      }
    }
    return [...base, ...extras];
  }, [mode, customPresets]);
  const effectiveBrand = selectedBrand && manufacturers.includes(selectedBrand) ? selectedBrand : null;
  const isSearching = searchTerm.trim().length > 0;
  const isBrandFiltered = effectiveBrand !== null;

  useEffect(() => {
    return () => {
      if (searchAnnounceTimerRef.current !== null) {
        window.clearTimeout(searchAnnounceTimerRef.current);
      }
    };
  }, []);

  const filteredComponents = isBrandFiltered
    ? []
    : activeComponents.filter((item) => matchesCatalogSearch(item, searchTerm));
  const filteredDevices =
    mode === 'electric' && !isBrandFiltered
      ? deviceAssistant.filter((item) => matchesCatalogSearch(item, searchTerm))
      : [];
  const filteredCustomPresets = customPresets.filter((item) => {
    if (effectiveBrand && item.manufacturer !== effectiveBrand) return false;
    return matchesCatalogSearch(item, searchTerm);
  });
  const filteredPresets = hardwarePresets.filter((item) => {
    if (effectiveBrand && item.manufacturer !== effectiveBrand) return false;
    return matchesCatalogSearch(item, searchTerm);
  });

  const { categories, byCategory } = groupByCategory(filteredComponents);
  const { categories: presetCategories, byCategory: presetsByCategory } = groupByCategory(filteredPresets);

  const defaultOpen = DEFAULT_OPEN_CATEGORY[mode];
  const isCatOpen = (category: string) =>
    isSearching || (category in manualOpen ? manualOpen[category] === true : category === defaultOpen);
  const toggleCat = (category: string) =>
    setManualOpen((previous) => ({
      ...previous,
      [category]: !(category in previous ? previous[category] : category === defaultOpen),
    }));
  const isPresetCatOpen = (category: string) =>
    isSearching || isBrandFiltered || manualOpen[`__preset:${category}`] === true;
  const togglePresetCat = (category: string) =>
    setManualOpen((previous) => ({
      ...previous,
      [`__preset:${category}`]: !(previous[`__preset:${category}`] ?? false),
    }));
  const customPresetsOpen =
    isSearching || isBrandFiltered || ('__custom' in manualOpen ? manualOpen.__custom === true : true);
  const devicesOpen = isSearching || (manualOpen.__devices ?? false);
  const hasAnyResult =
    filteredComponents.length > 0 ||
    filteredDevices.length > 0 ||
    filteredCustomPresets.length > 0 ||
    filteredPresets.length > 0;
  const resultCount =
    filteredComponents.length +
    filteredDevices.length +
    filteredCustomPresets.length +
    filteredPresets.length;
  const totalCatalogCount =
    activeComponents.length +
    (mode === 'electric' ? deviceAssistant.length : 0) +
    customPresets.length +
    hardwarePresets.length;

  const countMatchesFor = useCallback(
    (nextBrand: string | null, nextSearch: string): number => {
      const brandActive = nextBrand !== null;
      const componentsCount = brandActive
        ? 0
        : activeComponents.filter((item) => matchesCatalogSearch(item, nextSearch)).length;
      const devicesCount =
        mode === 'electric' && !brandActive
          ? deviceAssistant.filter((item) => matchesCatalogSearch(item, nextSearch)).length
          : 0;
      const customCount = customPresets.filter((item) => {
        if (nextBrand && item.manufacturer !== nextBrand) return false;
        return matchesCatalogSearch(item, nextSearch);
      }).length;
      const presetsCount = hardwarePresets.filter((item) => {
        if (nextBrand && item.manufacturer !== nextBrand) return false;
        return matchesCatalogSearch(item, nextSearch);
      }).length;
      return componentsCount + devicesCount + customCount + presetsCount;
    },
    [activeComponents, customPresets, hardwarePresets, mode]
  );

  const brandDisplayName = (brand: string) =>
    brand === 'Victron Energy' ? 'Victron' : brand === 'Blue Sea Systems' ? 'Blue Sea' : brand;

  const cancelPendingSearchAnnouncement = useCallback(() => {
    if (searchAnnounceTimerRef.current !== null) {
      window.clearTimeout(searchAnnounceTimerRef.current);
      searchAnnounceTimerRef.current = null;
    }
  }, []);

  const handleBrandSelect = useCallback(
    (nextBrand: string | null) => {
      if (nextBrand === effectiveBrand) return;
      cancelPendingSearchAnnouncement();
      setSelectedBrand(nextBrand);
      const nextCount = countMatchesFor(nextBrand, searchTerm);
      const trimmedSearch = searchTerm.trim();
      const baseMessage =
        nextBrand !== null
          ? `Filter ${brandDisplayName(nextBrand)}: ${nextCount} Treffer.`
          : trimmedSearch.length > 0
            ? `Alle Hersteller: ${nextCount} Treffer.`
            : `Alle Hersteller: ${totalCatalogCount} im Katalog.`;
      setFilterStatusMessage((previous) => formatLiveRegionMessage(baseMessage, previous));
    },
    [cancelPendingSearchAnnouncement, countMatchesFor, effectiveBrand, searchTerm, totalCatalogCount]
  );

  const handleSearchChange = useCallback(
    (nextSearch: string) => {
      cancelPendingSearchAnnouncement();
      setSearchTerm(nextSearch);
      const trimmed = nextSearch.trim();
      const nextCount = countMatchesFor(effectiveBrand, nextSearch);
      const baseMessage =
        trimmed.length > 0
          ? effectiveBrand !== null
            ? `Suche „${trimmed}“ (${brandDisplayName(effectiveBrand)}): ${nextCount} Treffer.`
            : `Suche „${trimmed}“: ${nextCount} Treffer.`
          : effectiveBrand !== null
            ? `Filter ${brandDisplayName(effectiveBrand)}: ${nextCount} Treffer.`
            : `Suche geleert: ${totalCatalogCount} im Katalog.`;
      searchAnnounceTimerRef.current = window.setTimeout(() => {
        searchAnnounceTimerRef.current = null;
        setFilterStatusMessage((previous) => formatLiveRegionMessage(baseMessage, previous));
      }, 300);
    },
    [cancelPendingSearchAnnouncement, countMatchesFor, effectiveBrand, totalCatalogCount]
  );

  const handleResetFilters = useCallback(() => {
    cancelPendingSearchAnnouncement();
    setSearchTerm('');
    setSelectedBrand(null);
    setFilterStatusMessage((previous) =>
      formatLiveRegionMessage(`Filter zurückgesetzt: ${totalCatalogCount} im Katalog.`, previous)
    );
  }, [cancelPendingSearchAnnouncement, totalCatalogCount]);

  /**
   * Pfeiltasten laufen durch die Zeilen quer über die Gruppen hinweg (wie in
   * einer Liste, nicht wie in getrennten Listen) — inklusive Fokuswechsel,
   * damit der nächste Schritt ohne Maus erreichbar ist.
   */
  const navigateRows = useCallback((direction: 1 | -1) => {
    const rows = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[data-testid="sidebar-item"]') ?? []
    );
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[index + direction];
    (next ?? rows[0])?.focus();
  }, []);

  const focusFirstRow = useCallback(() => {
    listRef.current?.querySelector<HTMLButtonElement>('[data-testid="sidebar-item"]')?.focus();
  }, []);

  return (
    <aside
      data-testid="sidebar"
      className="cad-panel w-full border-r border-border"
      aria-label={mode === 'water' ? 'Wasser-Komponenten' : 'Elektrik-Komponenten'}
    >
      <div className="cad-panel__head">
        <h2 className="panel-title">Komponenten</h2>
        <span className="flex items-center gap-2">
          <span
            className="text-xs text-muted-foreground tabular-nums"
            title="So viele Bauteile und Hardware-Modelle stehen im Katalog zur Auswahl — nicht die Anzahl im Plan"
          >
            {/* Die Zahl muss die Liste zählen, die darunter steht (Bauteile,
                Geräte-Vorlagen und Hardware-Modelle). Der Zähler ist die einzige
                Aussage darüber, ob man alles sieht. */}
            {isSearching || isBrandFiltered ? `${resultCount} Treffer` : `${totalCatalogCount} im Katalog`}
          </span>
          {onCloseMobile && (
            <button
              type="button"
              data-testid="sidebar-close"
              onClick={onCloseMobile}
              className="cad-btn h-11 w-11 justify-center md:hidden"
              aria-label="Bauteilkatalog schließen"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>

      <div className="border-b border-border p-2">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="sidebar-filter-status"
          className="sr-only"
        >
          {filterStatusMessage}
        </div>
        <SidebarSearch value={searchTerm} onChange={handleSearchChange} onEnter={focusFirstRow} />
        {manufacturers.length > 0 && (
          <div
            role="group"
            aria-label="Hersteller filtern"
            className="mt-2 flex flex-wrap gap-1"
            data-testid="sidebar-brand-filters"
            onKeyDown={(event) => {
              if (
                event.key !== 'ArrowRight' &&
                event.key !== 'ArrowLeft' &&
                event.key !== 'Home' &&
                event.key !== 'End'
              ) {
                return;
              }
              const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
              const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
              if (currentIndex === -1 || buttons.length === 0) return;
              event.preventDefault();
              let nextIndex = currentIndex;
              if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
              else if (event.key === 'ArrowLeft')
                nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
              else if (event.key === 'Home') nextIndex = 0;
              else if (event.key === 'End') nextIndex = buttons.length - 1;
              buttons[nextIndex]?.focus();
            }}
          >
            <button
              type="button"
              tabIndex={!isBrandFiltered ? 0 : -1}
              aria-pressed={!isBrandFiltered}
              onClick={() => handleBrandSelect(null)}
              className={cn(
                'rounded border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                !isBrandFiltered
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-surface-raised text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              Alle
            </button>
            {manufacturers.map((brand) => {
              const active = effectiveBrand === brand;
              return (
                <button
                  key={brand}
                  type="button"
                  tabIndex={active ? 0 : -1}
                  aria-pressed={active}
                  onClick={() => handleBrandSelect(active ? null : brand)}
                  className={cn(
                    'rounded border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface-raised text-muted-foreground hover:bg-accent hover:text-foreground'
                  )}
                >
                  {brandDisplayName(brand)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div
        ref={listRef}
        /* Scroll-Körper des Katalogs: E2E-Vertrag für „das Panel scrollt nur
           sich selbst" (tests/e2e/scroll-architecture.spec.ts). */
        data-testid="sidebar-scroll"
        className="cad-panel__body cad-scroll"
      >
        {hasAnyResult ? (
          <>
            {categories.map((category) => (
              <CategorySection
                key={category}
                title={category}
                items={byCategory[category] ?? []}
                open={isCatOpen(category)}
                onToggle={() => toggleCat(category)}
                onMobileAdd={onMobileAdd}
                accent="default"
                selectedKey={selectedComponent}
                onSelect={setSelectedComponent}
                onNavigate={navigateRows}
              />
            ))}
            {mode === 'electric' && filteredDevices.length > 0 && (
              <CategorySection
                title="Geräte-Vorlagen"
                items={filteredDevices}
                open={devicesOpen}
                onToggle={() =>
                  setManualOpen((previous) => ({ ...previous, __devices: !(previous.__devices ?? false) }))
                }
                onMobileAdd={onMobileAdd}
                accent="device"
                selectedKey={selectedComponent}
                onSelect={setSelectedComponent}
                onNavigate={navigateRows}
              />
            )}
            {mode === 'electric' && incompatiblePresetCount > 0 && (
              <div
                data-testid="sidebar-voltage-preset-notice"
                className="mx-2 my-2 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-xs text-foreground"
              >
                <p className="leading-snug">
                  {showIncompatiblePresets
                    ? `${incompatiblePresetCount} ${incompatiblePresetCount === 1 ? 'Modell' : 'Modelle'} anderer Spannung für ${systemVoltage}-V-Plan eingeblendet`
                    : `${incompatiblePresetCount} ${incompatiblePresetCount === 1 ? 'Modell' : 'Modelle'} anderer Spannung für ${systemVoltage}-V-Plan ausgeblendet`}
                </p>
                <button
                  type="button"
                  data-testid="sidebar-toggle-incompatible-presets"
                  aria-pressed={showIncompatiblePresets}
                  onClick={() => setShowIncompatiblePresets((previous) => !previous)}
                  className="mt-1 font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {showIncompatiblePresets ? 'Andere Spannungen ausblenden' : 'Andere Spannungen einblenden'}
                </button>
              </div>
            )}
            {filteredCustomPresets.length > 0 && (
              <CategorySection
                title="Eigene Modelle"
                items={filteredCustomPresets}
                open={customPresetsOpen}
                onToggle={() =>
                  setManualOpen((previous) => ({
                    ...previous,
                    __custom: !('__custom' in previous ? previous.__custom : true),
                  }))
                }
                onMobileAdd={onMobileAdd}
                accent="preset"
                selectedKey={selectedComponent}
                onSelect={setSelectedComponent}
                onNavigate={navigateRows}
                onRenameCustomPreset={(id, nextLabel) => renameCustomPreset(id, nextLabel)}
                onDeleteCustomPreset={(id) => deleteCustomPreset(id)}
              />
            )}
            {presetCategories.map((category) => (
              <CategorySection
                key={`preset:${category}`}
                title={category}
                items={presetsByCategory[category] ?? []}
                open={isPresetCatOpen(category)}
                onToggle={() => togglePresetCat(category)}
                onMobileAdd={onMobileAdd}
                accent="preset"
                selectedKey={selectedComponent}
                onSelect={setSelectedComponent}
                onNavigate={navigateRows}
              />
            ))}
          </>
        ) : (
          <div className="cad-empty">
            {mode === 'electric' && incompatiblePresetCount > 0 && !showIncompatiblePresets && (
              <div
                data-testid="sidebar-voltage-preset-notice"
                className="mb-2 w-full rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-left text-xs text-foreground"
              >
                <p className="leading-snug">
                  {incompatiblePresetCount} {incompatiblePresetCount === 1 ? 'Modell' : 'Modelle'} anderer
                  Spannung für {systemVoltage}
                  -V-Plan ausgeblendet
                </p>
                <button
                  type="button"
                  data-testid="sidebar-toggle-incompatible-presets"
                  aria-pressed={false}
                  onClick={() => setShowIncompatiblePresets(true)}
                  className="mt-1 font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Andere Spannungen einblenden
                </button>
              </div>
            )}
            <SearchX className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <p className="cad-empty__title">Keine Treffer für „{searchTerm}“</p>
            <p>Prüfe die Schreibweise oder setze den Filter zurück.</p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="cad-btn cad-btn--line mt-1 min-h-11 self-start"
            >
              Filter zurücksetzen
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
