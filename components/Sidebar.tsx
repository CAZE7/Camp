'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronDown, SearchX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { listPresetManufacturers, normalizePresetManufacturer } from './registry';
import { formatLiveRegionMessage } from './planner/utils/editCommands';
import {
  DEFAULT_OPEN_CATEGORY,
  deviceAssistant,
  groupByCategory,
  matchesCatalogSearch,
  useComponentCatalog,
  useUnifiedPresetCatalog,
} from './sidebar/catalog';
import { CategorySection } from './sidebar/CategorySection';
import { ComponentTile } from './sidebar/ComponentTile';
import { SidebarSearch } from './sidebar/SidebarSearch';
import { getDisplaySystemVoltage } from './planner/utils/systemVoltageLabel';
import type { PlannerState } from '../store/slices/types';
import { useRevisionGatedSnapshot } from './planner/hooks/useRevisionGatedSnapshot';

const EMPTY_NODES: PlannerState['nodes'] = [];

const DynamicCustomPresetManagerModal = dynamic(
  () => import('./sidebar/CustomPresetManagerModal').then((mod) => mod.CustomPresetManagerModal),
  { ssr: false, loading: () => null }
);

function readElectricNodes(state: PlannerState) {
  return state.nodes ?? EMPTY_NODES;
}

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
  const resetFiltersBtnRef = useRef<HTMLButtonElement>(null);
  const brandSelectRef = useRef<HTMLSelectElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchAnnounceTimerRef = useRef<number | null>(null);
  const pendingDeleteFocusRef = useRef<number | null>(null);
  const pendingRenameFocusRef = useRef<{ presetId: string; index: number } | null>(null);
  const { snapshot: electricNodes } = useRevisionGatedSnapshot('electricalRevision', readElectricNodes);
  const derivedSystemVoltage = useMemo(
    () => (mode !== 'electric' ? 12 : getDisplaySystemVoltage(electricNodes)),
    [mode, electricNodes]
  );
  const activeComponents = useComponentCatalog(mode);
  const {
    systemVoltage,
    hardwarePresets,
    customPresets,
    customPresetRecords,
    incompatibleCount: incompatiblePresetCount,
    removePreset,
    renamePreset,
  } = useUnifiedPresetCatalog({
    mode,
    systemVoltage: derivedSystemVoltage,
    includeIncompatible: showIncompatiblePresets,
  });
  const manufacturers = useMemo(() => {
    const base = listPresetManufacturers(mode);
    const seen = new Set(base.map((brand) => brand.toLowerCase()));
    const merged = [...base];
    for (const preset of customPresetRecords) {
      if (preset.mode !== mode) continue;
      const canonical = normalizePresetManufacturer(preset.manufacturer);
      const key = canonical.toLowerCase();
      if (canonical && canonical !== 'Eigenes Modell' && !seen.has(key)) {
        seen.add(key);
        merged.push(canonical);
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

  const filteredComponents = useMemo(
    () => (isBrandFiltered ? [] : activeComponents.filter((item) => matchesCatalogSearch(item, searchTerm))),
    [isBrandFiltered, activeComponents, searchTerm]
  );
  const filteredDevices = useMemo(
    () =>
      mode === 'electric' && !isBrandFiltered
        ? deviceAssistant.filter((item) => matchesCatalogSearch(item, searchTerm))
        : [],
    [mode, isBrandFiltered, searchTerm]
  );
  const filteredPresets = useMemo(
    () =>
      hardwarePresets.filter((item) => {
        if (effectiveBrand && normalizePresetManufacturer(item.manufacturer ?? '') !== effectiveBrand) {
          return false;
        }
        return matchesCatalogSearch(item, searchTerm);
      }),
    [hardwarePresets, effectiveBrand, searchTerm]
  );
  const filteredCustomPresets = useMemo(
    () =>
      customPresets.filter((item) => {
        if (effectiveBrand && normalizePresetManufacturer(item.manufacturer ?? '') !== effectiveBrand) {
          return false;
        }
        return matchesCatalogSearch(item, searchTerm);
      }),
    [customPresets, effectiveBrand, searchTerm]
  );

  const { categories, byCategory } = useMemo(() => groupByCategory(filteredComponents), [filteredComponents]);
  const { categories: presetCategories, byCategory: presetsByCategory } = useMemo(
    () => groupByCategory(filteredPresets),
    [filteredPresets]
  );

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
        if (nextBrand && normalizePresetManufacturer(item.manufacturer ?? '') !== nextBrand) return false;
        return matchesCatalogSearch(item, nextSearch);
      }).length;
      const customCount = customPresets.filter((item) => {
        if (nextBrand && normalizePresetManufacturer(item.manufacturer ?? '') !== nextBrand) return false;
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
      pendingRenameFocusRef.current = null;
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
      pendingRenameFocusRef.current = null;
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
    pendingRenameFocusRef.current = null;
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

  const handleDeleteCustomPreset = useCallback(
    (presetId: string) => {
      const deletedIndex = filteredCustomPresets.findIndex((item) => item.presetId === presetId);
      pendingRenameFocusRef.current = null;
      pendingDeleteFocusRef.current = deletedIndex >= 0 ? deletedIndex : 0;
      removePreset(presetId);
    },
    [filteredCustomPresets, removePreset]
  );

  const handleRenameCustomPreset = useCallback(
    (presetId: string, nextLabel: string) => {
      const renamedIndex = filteredCustomPresets.findIndex((item) => item.presetId === presetId);
      const currentItem = renamedIndex >= 0 ? filteredCustomPresets[renamedIndex] : undefined;
      if (currentItem && currentItem.label !== nextLabel) {
        pendingRenameFocusRef.current = { presetId, index: renamedIndex };
      } else {
        pendingRenameFocusRef.current = null;
      }
      renamePreset(presetId, nextLabel);
    },
    [filteredCustomPresets, renamePreset]
  );

  const recoverCustomPresetFocus = useCallback(
    (fallbackIndex: number) => {
      if (filteredCustomPresets.length > 0) {
        const customSection = listRef.current?.querySelector<HTMLElement>(
          '[data-testid="sidebar-custom-presets-section"]'
        );
        const rows = Array.from(
          customSection?.querySelectorAll<HTMLButtonElement>('[data-testid="sidebar-item"]') ?? []
        );
        const targetRow = rows[Math.min(fallbackIndex, rows.length - 1)];
        if (targetRow) {
          targetRow.focus();
          return;
        }
      }

      if (hasAnyResult && managePresetsBtnRef.current) {
        managePresetsBtnRef.current.focus();
      } else {
        resetFiltersBtnRef.current?.focus();
      }
    },
    [filteredCustomPresets, hasAnyResult]
  );

  useEffect(() => {
    const deletedIndex = pendingDeleteFocusRef.current;
    if (deletedIndex !== null) {
      pendingDeleteFocusRef.current = null;
      pendingRenameFocusRef.current = null;
      recoverCustomPresetFocus(deletedIndex);
      return;
    }

    const pendingRename = pendingRenameFocusRef.current;
    if (pendingRename !== null) {
      pendingRenameFocusRef.current = null;
      const stillVisible = filteredCustomPresets.some((item) => item.presetId === pendingRename.presetId);
      if (!stillVisible) {
        recoverCustomPresetFocus(pendingRename.index);
      }
    }
  }, [filteredCustomPresets, hasAnyResult, recoverCustomPresetFocus]);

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
          <div className="mt-2 flex items-center gap-1.5" data-testid="sidebar-brand-filters">
            <div className="relative min-w-0 flex-1">
              <select
                ref={brandSelectRef}
                aria-label="Hersteller filtern"
                data-testid="sidebar-brand-select"
                value={effectiveBrand ?? ''}
                onChange={(event) => handleBrandSelect(event.target.value || null)}
                className="h-8 w-full min-w-0 appearance-none rounded border border-control-border bg-surface-raised py-1 pr-7 pl-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <option value="">Alle Hersteller ({manufacturers.length})</option>
                {manufacturers.map((brand) => (
                  <option key={brand} value={brand}>
                    {brandDisplayName(brand)}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
            </div>
            {isBrandFiltered && (
              <button
                type="button"
                data-testid="sidebar-brand-clear"
                aria-label="Herstellerfilter zurücksetzen"
                title="Herstellerfilter zurücksetzen"
                onClick={() => {
                  handleBrandSelect(null);
                  brandSelectRef.current?.focus();
                }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-control-border bg-surface-raised text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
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
              <div className="flex items-center justify-between gap-1.5 pr-2">
                <button
                  type="button"
                  onClick={() =>
                    setManualOpen((previous) => ({
                      ...previous,
                      __custom: !('__custom' in previous ? previous.__custom : true),
                    }))
                  }
                  aria-expanded={customPresetsOpen}
                  className="cad-section__head flex-1 gap-1.5 pr-1!"
                >
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform',
                      customPresetsOpen ? '' : '-rotate-90'
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-left whitespace-nowrap">Eigene Modelle</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {filteredCustomPresets.length}
                  </span>
                </button>
                <button
                  ref={managePresetsBtnRef}
                  type="button"
                  data-testid="sidebar-manage-custom-presets"
                  onClick={() => setPresetManagerOpen(true)}
                  className="inline-flex h-7 shrink-0 items-center rounded border border-control-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Verwalten
                </button>
              </div>
              {customPresetsOpen && filteredCustomPresets.length > 0 && (
                <ul aria-label="Eigene Modelle" className="m-0 list-none p-0 pb-1">
                  {filteredCustomPresets.map((comp) => {
                    const key = comp.presetId
                      ? `custom:${comp.presetId}`
                      : `custom:${comp.type}:${comp.label}`;
                    return (
                      <li key={key}>
                        <ComponentTile
                          comp={comp}
                          onMobileAdd={onMobileAdd}
                          accent="preset"
                          selected={selectedComponent === key}
                          onSelect={() => setSelectedComponent(key)}
                          onNavigate={navigateRows}
                          onRenameCustomPreset={handleRenameCustomPreset}
                          onDeleteCustomPreset={handleDeleteCustomPreset}
                        />
                      </li>
                    );
                  })}
                </ul>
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
              ref={resetFiltersBtnRef}
              type="button"
              onClick={handleResetFilters}
              className="cad-btn cad-btn--line mt-1 min-h-11 self-start"
            >
              Filter zurücksetzen
            </button>
          </div>
        )}
      </div>
      {presetManagerOpen && (
        <DynamicCustomPresetManagerModal
          open={presetManagerOpen}
          onClose={() => setPresetManagerOpen(false)}
          returnFocusRef={managePresetsBtnRef}
        />
      )}
    </aside>
  );
}
