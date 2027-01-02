'use client';

import type React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, RotateCcw, Search, Unlink, X } from 'lucide-react';
import type { PresetComparisonResult, ResolvableHardwarePreset } from '../registry';
import type { VoltageAwareHardwarePreset } from '../sidebar/catalog';
import { cn } from '@/lib/utils';

export interface HardwarePresetPickerProps {
  nodeId: string;
  presets: readonly VoltageAwareHardwarePreset[];
  activePresetId?: string;
  manufacturer?: string;
  model?: string;
  presetComparison: PresetComparisonResult;
  /** Aktive Systemspannung für elektrische Modelle (z. B. 12, 24 oder 48 V). */
  systemVoltage?: number;
  /** Anzahl ausgeblendeter/abweichender Modelle anderer Spannung. */
  incompatibleCount?: number;
  /** Sortierte abweichende Spannungen (z. B. `[24, 48]`). */
  incompatibleVoltages?: readonly number[];
  /** Zeigt Modelle anderer Spannung im Picker an. */
  showIncompatible?: boolean;
  /** Schaltet die Sichtbarkeit inkompatibler Spannungen um. */
  onToggleIncompatible?: () => void;
  readOnly?: boolean;
  onSelectPreset?: (preset: ResolvableHardwarePreset) => void;
  onResetPreset?: () => void;
  onDetachPreset?: () => void;
}

function matchesPresetQuery(preset: ResolvableHardwarePreset, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return (
    preset.label.toLowerCase().includes(normalizedQuery) ||
    preset.manufacturer.toLowerCase().includes(normalizedQuery) ||
    preset.model.toLowerCase().includes(normalizedQuery) ||
    preset.specsSummary.toLowerCase().includes(normalizedQuery)
  );
}

/**
 * Inline-Auswahl für reale Hardware-Modelle im NodeInspector.
 *
 * Ermöglicht das Zuweisen, Wechseln und Lösen eines Hardware-Presets direkt am
 * platzierten Knoten — alle Kabel, Längen, Sicherungen und Nutzerfelder bleiben
 * erhalten. Passt responsiv in 288 px, 320 px, 375 px und 768 px ohne
 * horizontalen Überlauf.
 */
export function HardwarePresetPicker({
  nodeId,
  presets,
  activePresetId,
  manufacturer,
  model,
  presetComparison,
  systemVoltage,
  incompatibleCount = 0,
  incompatibleVoltages,
  showIncompatible = false,
  onToggleIncompatible,
  readOnly = false,
  onSelectPreset,
  onResetPreset,
  onDetachPreset,
}: HardwarePresetPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  // Render-time sync bei Knotenwechsel (analog NodeInspector, vermeidet setState in useEffect).
  const [syncedNodeId, setSyncedNodeId] = useState(nodeId);
  if (syncedNodeId !== nodeId) {
    setSyncedNodeId(nodeId);
    setIsOpen(false);
    setQuery('');
    setActiveIndex(0);
  }

  const panelId = useId();
  const listboxId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const activePreset = useMemo(() => {
    if (presetComparison.preset) return presetComparison.preset;
    if (!activePresetId) return null;
    return presets.find((preset) => preset.id === activePresetId) ?? null;
  }, [activePresetId, presetComparison.preset, presets]);

  const normalizedQuery = query.trim().toLowerCase();
  const { customPresets, standardPresets, orderedPresets } = useMemo(() => {
    const custom: VoltageAwareHardwarePreset[] = [];
    const standard: VoltageAwareHardwarePreset[] = [];
    for (const preset of presets) {
      if (!matchesPresetQuery(preset, normalizedQuery)) continue;
      if (preset.isCustom) {
        custom.push(preset);
      } else {
        standard.push(preset);
      }
    }
    return {
      customPresets: custom,
      standardPresets: standard,
      orderedPresets: [...custom, ...standard],
    };
  }, [normalizedQuery, presets]);

  const effectiveActiveIndex =
    orderedPresets.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), orderedPresets.length - 1);
  const activeOption = effectiveActiveIndex >= 0 ? orderedPresets[effectiveActiveIndex] : undefined;
  const activeOptionId = activeOption ? `${listboxId}-option-${activeOption.id}` : undefined;

  useEffect(() => {
    if (!isOpen || !activeOptionId) return;
    const activeEl = optionRefs.current.get(activeOptionId);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeOptionId]);

  const presetMetaText = [manufacturer, model].filter(Boolean).join(' · ');
  const hasPresetId = Boolean(activePresetId?.trim());
  const isTypeMismatch = presetComparison.isTypeMismatch;
  const isCustomActive = Boolean((activePreset ?? presetComparison.mismatchedPreset)?.isCustom);
  const isModified = !isTypeMismatch && presetComparison.isModified && Boolean(presetComparison.preset);
  const canEdit = !readOnly && Boolean(onSelectPreset);

  const openPicker = () => {
    if (!canEdit) return;
    const allOrdered = [
      ...presets.filter((preset) => preset.isCustom),
      ...presets.filter((preset) => !preset.isCustom),
    ];
    const currentIdx = activePresetId ? allOrdered.findIndex((preset) => preset.id === activePresetId) : -1;
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
    setIsOpen(true);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  };

  const closePicker = (restoreFocus = false) => {
    setIsOpen(false);
    setQuery('');
    setActiveIndex(0);
    if (restoreFocus) {
      toggleButtonRef.current?.focus();
    }
  };

  const handleToggle = () => {
    if (!canEdit) return;
    if (isOpen) {
      closePicker(false);
    } else {
      openPicker();
    }
  };

  const handleSelect = (preset: ResolvableHardwarePreset) => {
    if (!canEdit) return;
    onSelectPreset?.(preset);
    closePicker(true);
  };

  const handlePickerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (orderedPresets.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((effectiveActiveIndex + 1) % orderedPresets.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((effectiveActiveIndex - 1 + orderedPresets.length) % orderedPresets.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(orderedPresets.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeOption) {
        handleSelect(activeOption);
      }
    }
  };

  const renderPresetOption = (preset: VoltageAwareHardwarePreset, index: number) => {
    const isSelected = preset.id === activePresetId;
    const isHighlighted = index === effectiveActiveIndex;
    const optionId = `${listboxId}-option-${preset.id}`;
    const supportedLabel = preset.supportedVoltages?.map((v) => `${v} V`).join('/') ?? 'andere Spannung';
    const mismatchExplanation = `Dieses Hardware-Modell ist für ${supportedLabel} ausgelegt und weicht von der aktuellen Systemspannung${systemVoltage ? ` (${systemVoltage} V)` : ''} ab.`;
    return (
      <button
        key={preset.id}
        ref={(el) => {
          if (el) {
            optionRefs.current.set(optionId, el);
          } else {
            optionRefs.current.delete(optionId);
          }
        }}
        id={optionId}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        data-testid={`hardware-preset-option-${preset.id}`}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => handleSelect(preset)}
        className={cn(
          'flex min-h-11 w-full min-w-0 flex-col items-start justify-center border-b border-border/60 px-2.5 py-2 text-left transition-colors last:border-b-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
          isHighlighted || isSelected ? 'bg-primary/10 text-foreground' : 'text-foreground hover:bg-muted/50'
        )}
      >
        <span className="flex w-full min-w-0 items-center justify-between gap-1.5">
          <span
            className={cn(
              'min-w-0 flex-1 text-xs leading-snug font-semibold break-words',
              isSelected || isHighlighted ? 'text-primary' : 'text-foreground'
            )}
          >
            {preset.label}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {preset.voltageMismatch && (
              <>
                <span
                  data-testid="hardware-preset-voltage-mismatch-badge"
                  aria-hidden="true"
                  className="rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warn-warning tabular-nums"
                >
                  {supportedLabel}
                </span>
                <span className="sr-only">{mismatchExplanation}</span>
              </>
            )}
            {preset.isCustom && (
              <span
                data-testid={`hardware-preset-option-custom-badge-${preset.id}`}
                className="inline-flex shrink-0 items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              >
                Eigenes Modell
              </span>
            )}
            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
          </span>
        </span>
        <span className="mt-0.5 block w-full font-mono text-[11px] leading-snug break-words text-muted-foreground tabular-nums">
          {preset.specsSummary}
        </span>
      </button>
    );
  };

  return (
    <div
      className="min-w-0 rounded border border-border bg-muted/25 p-2.5"
      data-testid="hardware-preset-picker"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        {canEdit ? (
          <button
            ref={toggleButtonRef}
            type="button"
            data-testid="hardware-preset-picker-toggle"
            aria-expanded={isOpen}
            aria-controls={isOpen ? panelId : undefined}
            onClick={handleToggle}
            className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded px-1 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-foreground">Hardware-Modell</span>
              {isCustomActive && (
                <span
                  data-testid="hardware-preset-custom-badge"
                  className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                >
                  Eigenes Modell
                </span>
              )}
              {isTypeMismatch && (
                <span
                  data-testid="hardware-preset-type-mismatch-badge"
                  className="inline-flex items-center rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                >
                  Typabweichung
                </span>
              )}
              {isModified && (
                <span
                  data-testid="hardware-preset-adapted-badge"
                  className="inline-flex items-center rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                >
                  Angepasst
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              {!isOpen && !hasPresetId && <span className="truncate">Wählen</span>}
              {isOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </span>
          </button>
        ) : (
          <div className="flex min-h-9 w-full min-w-0 flex-wrap items-center justify-between gap-2 px-1">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-foreground">Hardware-Modell</span>
              {isCustomActive && (
                <span
                  data-testid="hardware-preset-custom-badge"
                  className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                >
                  Eigenes Modell
                </span>
              )}
            </span>
            {isTypeMismatch && (
              <span
                data-testid="hardware-preset-type-mismatch-badge"
                className="inline-flex items-center rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
              >
                Typabweichung
              </span>
            )}
            {isModified && (
              <span
                data-testid="hardware-preset-adapted-badge"
                className="inline-flex items-center rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
              >
                Angepasst
              </span>
            )}
          </div>
        )}
      </div>

      {isTypeMismatch ? (
        <div
          data-testid="inspector-preset-type-mismatch"
          className="mt-2 min-w-0 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-xs text-foreground"
        >
          <p className="leading-snug font-medium">
            Modelltyp passt nicht zu diesem Bauteil
            {presetMetaText || presetComparison.mismatchedPreset?.label ? (
              <span className="mt-0.5 block font-mono text-[11px] font-normal break-words text-muted-foreground">
                {presetMetaText || presetComparison.mismatchedPreset?.label}
              </span>
            ) : null}
          </p>
          <p className="mt-1 leading-snug text-muted-foreground">
            Das verknüpfte Modell gehört zu einem anderen Komponententyp und kann hier nicht zurückgesetzt
            werden. Bitte vom Modell lösen oder oben ein passendes Modell wählen.
          </p>
          {!readOnly && onDetachPreset && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="inspector-preset-detach"
                onClick={onDetachPreset}
                className="inline-flex min-h-11 items-center gap-1.5 rounded border border-control-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Vom Modell lösen</span>
              </button>
            </div>
          )}
        </div>
      ) : isModified && presetComparison.preset ? (
        <div
          data-testid="inspector-preset-modified"
          className="mt-2 min-w-0 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-xs text-foreground"
        >
          <p className="leading-snug font-medium">
            Abweichend vom Modell
            {presetMetaText ? (
              <span className="mt-0.5 block font-mono text-[11px] font-normal break-words text-muted-foreground">
                {presetMetaText}
              </span>
            ) : null}
          </p>
          {activePreset?.specsSummary && (
            <p className="mt-0.5 font-mono text-[11px] break-words text-muted-foreground tabular-nums">
              {activePreset.specsSummary}
            </p>
          )}
          <p className="mt-1 leading-snug text-muted-foreground">
            Elektrische Werte wurden angepasst — in der Stückliste als angepasste Komponente geführt.
          </p>
          {!readOnly && (onResetPreset || onDetachPreset) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {onResetPreset && (
                <button
                  type="button"
                  data-testid="inspector-preset-reset"
                  onClick={onResetPreset}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded border border-control-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Auf Modellwerte zurücksetzen</span>
                </button>
              )}
              {onDetachPreset && (
                <button
                  type="button"
                  data-testid="inspector-preset-detach"
                  onClick={onDetachPreset}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded border border-control-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Vom Modell lösen</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : presetMetaText || activePreset ? (
        <div className="mt-1.5 min-w-0 px-1">
          <div data-testid="inspector-preset-meta" className="min-w-0">
            <p className="font-mono text-xs break-words text-foreground">
              {presetMetaText || activePreset?.label}
            </p>
            {activePreset?.specsSummary && (
              <p
                data-testid="hardware-preset-specs-summary"
                className="mt-0.5 font-mono text-[11px] break-words text-muted-foreground tabular-nums"
              >
                {activePreset.specsSummary}
              </p>
            )}
          </div>
          {!readOnly && hasPresetId && onDetachPreset && (
            <button
              type="button"
              data-testid="inspector-preset-detach"
              onClick={onDetachPreset}
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded border border-control-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Unlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Vom Modell lösen</span>
            </button>
          )}
        </div>
      ) : (
        !isOpen && (
          <p className="mt-1 px-1 text-xs text-muted-foreground">
            Manuelle Werte — optional reales Modell zuweisen.
          </p>
        )
      )}

      {isOpen && canEdit && (
        <div id={panelId} className="mt-2 min-w-0" onKeyDown={handlePickerKeyDown}>
          <div className="relative flex min-w-0 items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              role="combobox"
              data-testid="hardware-preset-search"
              aria-label="Hardware-Modell suchen"
              aria-expanded={orderedPresets.length > 0}
              aria-controls={orderedPresets.length > 0 ? listboxId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Modell oder Marke suchen…"
              className="min-h-11 w-full min-w-0 rounded border border-control-border bg-surface-raised py-2 pr-8 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Suche leeren"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  searchInputRef.current?.focus();
                }}
                className="absolute right-1 flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="mt-1.5 overflow-hidden rounded border border-border bg-surface-raised">
            {orderedPresets.length > 0 && (
              <div
                id={listboxId}
                role="listbox"
                aria-label="Verfügbare Hardware-Modelle"
                data-testid="hardware-preset-listbox"
                className="max-h-60 overflow-y-auto"
              >
                {customPresets.length > 0 && (
                  <div
                    role="group"
                    aria-labelledby={`${listboxId}-group-custom`}
                    data-testid="hardware-preset-group-custom"
                  >
                    <div
                      id={`${listboxId}-group-custom`}
                      className="border-b border-border/60 bg-muted/40 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
                    >
                      Eigene Modelle
                    </div>
                    {customPresets.map((preset, index) => renderPresetOption(preset, index))}
                  </div>
                )}
                {standardPresets.length > 0 && (
                  <div
                    role="group"
                    aria-labelledby={`${listboxId}-group-standard`}
                    data-testid="hardware-preset-group-standard"
                    className={customPresets.length > 0 ? 'border-t border-border' : undefined}
                  >
                    <div
                      id={`${listboxId}-group-standard`}
                      className="border-b border-border/60 bg-muted/40 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
                    >
                      {systemVoltage && !showIncompatible
                        ? `Katalog-Modelle (${systemVoltage} V)`
                        : 'Katalog-Modelle'}
                    </div>
                    {standardPresets.map((preset, index) =>
                      renderPresetOption(preset, customPresets.length + index)
                    )}
                  </div>
                )}
              </div>
            )}

            <div role="status" aria-live="polite" aria-atomic="true" data-testid="hardware-preset-status">
              {orderedPresets.length === 0 ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">Kein passendes Modell gefunden.</p>
              ) : normalizedQuery ? (
                <span className="sr-only">
                  {orderedPresets.length === 1
                    ? '1 passendes Modell gefunden.'
                    : `${orderedPresets.length} passende Modelle gefunden.`}
                </span>
              ) : null}
            </div>

            {incompatibleCount > 0 && onToggleIncompatible && (
              <div
                data-testid="hardware-preset-voltage-notice"
                className="m-2 flex items-center justify-between gap-2 rounded border border-warn-warning/35 bg-warn-warning/10 px-2.5 py-2 text-[11px] text-foreground"
              >
                <span className="leading-snug">
                  {incompatibleCount} {incompatibleCount === 1 ? 'Modell' : 'Modelle'} anderer Spannung
                  {incompatibleVoltages && incompatibleVoltages.length > 0
                    ? ` (${incompatibleVoltages.map((v) => `${v} V`).join(' / ')})`
                    : ''}{' '}
                  {showIncompatible ? 'eingeblendet' : 'ausgeblendet'}
                </span>
                <button
                  type="button"
                  data-testid="hardware-preset-toggle-incompatible"
                  aria-label="Modelle anderer Spannung anzeigen"
                  aria-pressed={showIncompatible}
                  onClick={onToggleIncompatible}
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    showIncompatible
                      ? 'border border-primary bg-surface-raised text-foreground no-underline'
                      : 'text-primary underline underline-offset-2'
                  )}
                >
                  Anzeigen
                </button>
              </div>
            )}

            <div className="border-t border-border bg-muted/30">
              <button
                type="button"
                data-testid="hardware-preset-keep-current"
                onClick={() => closePicker(true)}
                className="flex min-h-11 w-full items-center justify-center px-2.5 py-2 text-xs font-medium text-primary transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                {hasPresetId ? 'Aktuelles Modell beibehalten' : 'Manuelle Werte beibehalten'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
