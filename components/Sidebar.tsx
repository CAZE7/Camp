'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, SearchX, SlidersHorizontal, X } from 'lucide-react';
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
import { CategorySection } from './sidebar/CategorySection';
import { ComponentTile } from './sidebar/ComponentTile';
import { CustomPresetManagerModal } from './sidebar/CustomPresetManagerModal';
import { SidebarSearch } from './sidebar/SidebarSearch';
import { useCustomPresets } from './sidebar/useCustomPresets';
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
  const [presetManagerOpen, setPresetManagerOpen] = useState(false);
  const managePresetsBtnRef = useRef<HTMLButtonElement>(null);
  const brandFiltersRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchAnnounceTimerRef = useRef<number | null>(null);
  const planNodes = usePlannerStore((state) => state.nodes ?? []);
  const { presets: customPresetRecords, removePreset, renamePreset } = useCustomPresets();
  const systemVoltage = useMemo(
    () => (mode === 'electric' ? getDisplaySystemVoltage(planNodes) : 12),
    [mode, planNodes]
  );
  const incompatiblePresetCount = useMemo(() => {
    if (mode !== 'electric') return 0;
    const builtinIncompat = listHardwarePresets(mode).filter(
      (preset) => !isPresetCompatibleWithVoltage(preset.supportedVoltages, systemVoltage)
    ).length;
    const customIncompat = customPresetRecords.filter(
      (preset) =>
        preset.mode === mode && !isPresetCompatibleWithVoltage(preset.supportedVoltages, systemVoltage)
    ).length;
    return builtinIncompat + customIncompat;
  }, [mode, systemVoltage, customPresetRecords]);
  const activeComponents = useComponentCatalog(mode);
  const hardwarePresets = useHardwarePresetCatalog(mode, {
    systemVoltage,
    includeIncompatible: showIncompatiblePresets,
  });
  const customPresets = useCustomPresetCatalog(mode, customPresetRecords, {
    systemVoltage,
    includeIncompatible: showIncompatiblePresets,
  });
  const manufacturers = useMemo(() => {
    const base = listPresetManufacturers(mode);
    const seen = new Set(base);
    const merged = [...base];
    for (const preset of customPresetRecords) {
      if (preset.mode !== mode) continue;
      const m = preset.manufacturer.trim();
      if (m && m !== 'Eigenes Modell' && !seen.has(m)) {
        seen.add(m);
        merged.push(m);
      }
    }
    return merged;
  }, [mode, customPresetRecords]);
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
  const filteredPresets = hardwarePresets.filter((item) => {
    if (effectiveBrand && item.manufacturer !== effectiveBrand) return false;
    return matchesCatalogSearch(item, searchTerm);
  });
  const filteredCustomPresets = customPresets.filter((item) => {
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
  const devicesOpen = isSearching || (manualOpen.__devices ?? false);
  const customPresetsOpen =
    isSearching || isBrandFiltered || ('__custom' in manualOpen ? manualOpen.__custom === true : true);
  const hasAnyResult =
    filteredComponents.length > 0 ||
    filteredDevices.length > 0 ||
    filteredPresets.length > 0 ||
    filteredCustomPresets.length > 0;
  const resultCount =
    filteredComponents.length +
    filteredDevices.length +
    filteredPresets.length +
    filteredCustomPresets.length;
  const totalCatalogCount =
    activeComponents.length +
    (mode === 'electric' ? deviceAssistant.length : 0) +
    hardwarePresets.length +
    customPresets.length;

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
      const presetsCount = hardwarePresets.filter((item) => {
        if (nextBrand && item.manufacturer !== nextBrand) return false;
        return matchesCatalogSearch(item, nextSearch);
      }).length;
      const customCount = customPresets.filter((item) => {
        if (nextBrand && item.manufacturer !== nextBrand) return false;
        return matchesCatalogSearch(item, nextSearch);
      }).length;
      return componentsCount + devicesCount + presetsCount + customCount;
    },
    [activeComponents, hardwarePresets, customPresets, mode]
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

  /**
   * Roving-Tabindex für die Hersteller-Filterleiste: Die gesamte Leiste bildet
   * genau einen Tab-Stopp (auf dem aktiven Filter), während Pfeiltasten sowie
   * Pos1/Ende zwischen den Herstellern wechseln. So bleibt der Rückweg per
   * Shift+Tab von den Bauteilzeilen zur Suche unabhängig von der Anzahl der
   * Hersteller kurz und konstant.
   */
  const handleBrandFilterKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(brandFiltersRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIndex < 0) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      buttons[nextIndex]?.focus();
    }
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
            ref={brandFiltersRef}
            role="group"
            aria-label="Hersteller filtern"
            className="mt-2 flex flex-wrap gap-1"
            data-testid="sidebar-brand-filters"
            onKeyDown={handleBrandFilterKeyDown}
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
            <section className="cad-section" data-testid="sidebar-custom-presets-section">
              <div className="flex items-center gap-1 pr-2">
                <button
                  type="button"
                  onClick={() =>
                    setManualOpen((previous) => ({
                      ...previous,
                      __custom: !('__custom' in previous ? previous.__custom : true),
                    }))
                  }
                  aria-expanded={customPresetsOpen}
                  className="cad-section__head flex-1"
                >
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform',
                      customPresetsOpen ? '' : '-rotate-90'
                    )}
                    aria-hidden="true"
                  />
                  <span className="flex-1 truncate text-left">Eigene Modelle</span>
                  <span className="text-muted-foreground tabular-nums">{filteredCustomPresets.length}</span>
                </button>
                <button
                  ref={managePresetsBtnRef}
                  type="button"
                  data-testid="sidebar-manage-custom-presets"
                  onClick={() => setPresetManagerOpen(true)}
                  className="inline-flex h-7 items-center gap-1 rounded border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                  Verwalten
                </button>
              </div>
              {customPresetsOpen && filteredCustomPresets.length > 0 && (
                <div role="listbox" aria-label="Eigene Modelle" className="pb-1">
                  {filteredCustomPresets.map((comp) => {
                    const key = `custom:${comp.presetId ?? ''}:${comp.type}:${comp.label}`;
                    return (
                      <ComponentTile
                        key={key}
                        comp={comp}
                        onMobileAdd={onMobileAdd}
                        accent="preset"
                        selected={selectedComponent === key}
                        onSelect={() => setSelectedComponent(key)}
                        onNavigate={navigateRows}
                        onRenameCustomPreset={renamePreset}
                        onDeleteCustomPreset={removePreset}
                      />
                    );
                  })}
                </div>
              )}
            </section>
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
      <CustomPresetManagerModal
        open={presetManagerOpen}
        onClose={() => setPresetManagerOpen(false)}
        returnFocusRef={managePresetsBtnRef}
      />
    </aside>
  );
}
