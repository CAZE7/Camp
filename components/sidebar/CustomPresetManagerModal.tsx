'use client';

import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Copy, Download, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AccessibleDialog } from '../ui/AccessibleDialog';
import { requestConfirm } from '../ui/ConfirmDialog';
import { Button } from '../ui/button';
import { DecimalInput } from '../ui/DecimalInput';
import { isPendingDecimalText } from '../ui/ValidatingInput';
import {
  CUSTOM_PRESET_NODE_TYPES,
  deriveSpecsSummary,
  formatNumericBoundsError,
  getDefaultCustomPresetData,
  isNumericValueWithinBounds,
  modeForCustomPresetType,
  normalizeCustomPresetFormData,
  validateCustomPresetData,
  type CustomHardwarePreset,
  type CustomPresetDraft,
  type CustomPresetNodeType,
} from '../../lib/domain/customPresets';
import {
  FUSED_BUSBAR_SLOTS,
  readFusedBusbarSlot,
  type FusedBusbarSlotNumber,
} from '../../lib/domain/fusedBusbar';
import { BATTERY_CHEMISTRIES, getNumericFieldBounds, type NumericFieldBounds } from '../../lib/nodeSchema';
import { FUSE_TYPE_LABELS, FUSE_TYPES, isFuseType } from '../../lib/shortCircuit';
import type { NodeDataPatch } from '../nodes/types';
import { useCustomPresets } from './useCustomPresets';

const TYPE_LABELS: Record<CustomPresetNodeType, string> = {
  battery: 'Batterie',
  mpptController: 'Solar-Laderegler (MPPT)',
  dcdcCharger: 'Ladebooster (DC-DC)',
  acBatteryCharger: '230-V-Ladegerät',
  solar: 'Solarmodul',
  inverter: 'Wechselrichter',
  electroblock: 'Elektroblock (EBL)',
  fusedBusbar: 'Sicherungsverteiler',
  busbar: 'Sammelschiene',
  shunt: 'Batteriemonitor (Shunt)',
  fuse: 'Sicherung / Sicherungskasten',
  mainSwitch: 'Batterie-Hauptschalter',
  transferSwitch: 'Netzvorrangschaltung (ATS)',
  shorePower: 'Landstromeinspeisung',
  powerstation: 'Powerstation',
  pump: 'Wasserpumpe',
};

const VOLTAGE_OPTIONS = [12, 24, 48] as const;

interface FormState {
  type: CustomPresetNodeType;
  label: string;
  manufacturer: string;
  model: string;
  description: string;
  supportedVoltages: Array<12 | 24 | 48>;
  data: Record<string, unknown>;
}

function createEmptyForm(type: CustomPresetNodeType = 'battery'): FormState {
  return {
    type,
    label: '',
    manufacturer: '',
    model: '',
    description: '',
    supportedVoltages: modeForCustomPresetType(type) === 'electric' ? [12] : [],
    data: getDefaultCustomPresetData(type),
  };
}

function formFromRecord(record: CustomHardwarePreset): FormState {
  return {
    type: record.type,
    label: record.label,
    manufacturer: record.manufacturer,
    model: record.model,
    description: record.description,
    supportedVoltages: record.supportedVoltages ? [...record.supportedVoltages] : [12],
    data: normalizeCustomPresetFormData(record.type, { ...record.data }),
  };
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function numValue(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
}

function strValue(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === 'string' ? val : '';
}

export interface CustomPresetManagerModalProps {
  open: boolean;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function CustomPresetManagerModal({ open, onClose, returnFocusRef }: CustomPresetManagerModalProps) {
  if (!open) return null;
  return <CustomPresetManagerModalContent onClose={onClose} returnFocusRef={returnFocusRef} />;
}

function CustomPresetManagerModalContent({
  onClose,
  returnFocusRef,
}: Omit<CustomPresetManagerModalProps, 'open'>) {
  const { presets, createPreset, updatePreset, duplicatePreset, removePreset, exportJson, importJson } =
    useCustomPresets();

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedPresetId, setFocusedPresetId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'editor'>(() =>
    presets.length > 0 ? 'list' : 'editor'
  );
  const [form, setForm] = useState<FormState>(() => createEmptyForm('battery'));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const mobileListTabRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingDeleteFocusRef = useRef<{ type: 'option'; id: string } | { type: 'new' } | null>(null);

  const selectedRecord = useMemo(
    () => (selectedId ? (presets.find((p) => p.id === selectedId) ?? null) : null),
    [presets, selectedId]
  );

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter((preset) =>
      [preset.label, preset.manufacturer, preset.model, preset.specsSummary, TYPE_LABELS[preset.type]]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [presets, search]);

  const activeTabbableId = useMemo(() => {
    if (filteredPresets.length === 0) return null;
    if (focusedPresetId && filteredPresets.some((p) => p.id === focusedPresetId)) {
      return focusedPresetId;
    }
    if (selectedId && filteredPresets.some((p) => p.id === selectedId)) {
      return selectedId;
    }
    return filteredPresets[0]?.id ?? null;
  }, [filteredPresets, focusedPresetId, selectedId]);

  const selectRecord = (record: CustomHardwarePreset) => {
    setSelectedId(record.id);
    setFocusedPresetId(record.id);
    setForm(formFromRecord(record));
    setFieldErrors({});
    setFeedback(null);
    setMobileView('editor');
  };

  const handleOptionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = filteredPresets.length;
    if (count === 0) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextPreset = filteredPresets[nextIndex];
    if (!nextPreset) return;
    setFocusedPresetId(nextPreset.id);
    optionRefs.current.get(nextPreset.id)?.focus();
  };

  const startNew = () => {
    setSelectedId(null);
    setFocusedPresetId(null);
    setForm(createEmptyForm('battery'));
    setFieldErrors({});
    setFeedback(null);
    setMobileView('editor');
  };

  const updateDataFields = (patch: Record<string, unknown>) => {
    setForm((prev) => ({
      ...prev,
      data: {
        ...prev.data,
        ...patch,
      },
    }));
    setFieldErrors((prev) => {
      const patchKeys = Object.keys(patch);
      if (!patchKeys.some((key) => key in prev)) return prev;
      const next = { ...prev };
      for (const key of patchKeys) {
        delete next[key];
      }
      return next;
    });
  };

  const updateDataField = (key: string, value: unknown) => {
    updateDataFields({ [key]: value });
  };

  const handleTypeChange = (nextType: CustomPresetNodeType) => {
    if (selectedRecord) return;
    setForm((prev) => ({
      ...prev,
      type: nextType,
      supportedVoltages:
        modeForCustomPresetType(nextType) === 'electric'
          ? prev.supportedVoltages.length > 0
            ? prev.supportedVoltages
            : [12]
          : [],
      data: getDefaultCustomPresetData(nextType),
    }));
    setFieldErrors({});
    setFeedback(null);
  };

  const toggleVoltage = (voltage: 12 | 24 | 48) => {
    setForm((prev) => {
      const exists = prev.supportedVoltages.includes(voltage);
      const next = exists
        ? prev.supportedVoltages.filter((v) => v !== voltage)
        : [...prev.supportedVoltages, voltage].sort((a, b) => a - b);
      return {
        ...prev,
        supportedVoltages: next.length > 0 ? next : [12],
      };
    });
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    const label = form.label.trim();
    if (!label) {
      setFeedback({ tone: 'error', text: 'Bitte eine Bezeichnung für das Modell angeben.' });
      return;
    }

    const mode = modeForCustomPresetType(form.type);
    const cleanData: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(form.data)) {
      if (v !== undefined && v !== '') {
        cleanData[k] = v;
      }
    }

    if (form.type === 'inverter') {
      delete cleanData.systemVoltageV;
      if (cleanData.continuousPower !== undefined) {
        delete cleanData.watts;
      }
    }

    const validation = validateCustomPresetData(form.type, cleanData);
    if (!validation.ok) {
      const nextErrors: Record<string, string> = {};
      for (const err of validation.errors) {
        nextErrors[err.field] = err.message;
      }
      setFieldErrors(nextErrors);
      setFeedback({ tone: 'error', text: validation.summary });
      return;
    }

    setFieldErrors({});

    if (form.type === 'inverter') {
      if (typeof cleanData.continuousPower === 'number') {
        cleanData.watts = cleanData.continuousPower;
      }
      if (
        typeof cleanData.nominalVoltage === 'number' &&
        Number.isFinite(cleanData.nominalVoltage) &&
        cleanData.nominalVoltage > 0
      ) {
        cleanData.systemVoltageV = cleanData.nominalVoltage;
      }
    }

    const draft: CustomPresetDraft = {
      type: form.type,
      label,
      manufacturer: form.manufacturer.trim() || 'Eigenes Modell',
      model: form.model.trim() || label,
      description: form.description.trim() || `Eigenes Hardware-Modell (${TYPE_LABELS[form.type]}).`,
      ...(mode === 'electric' ? { supportedVoltages: form.supportedVoltages } : {}),
      data: cleanData as NodeDataPatch,
    };

    if (selectedRecord) {
      if (selectedRecord.type !== form.type) {
        setFeedback({
          tone: 'error',
          text: 'Der Komponententyp eines gespeicherten Modells kann nicht geändert werden. Bitte ein neues Modell anlegen.',
        });
        return;
      }
      const updated = updatePreset(selectedRecord.id, draft);
      if (updated) {
        setSelectedId(updated.id);
        setForm(formFromRecord(updated));
        setFeedback({ tone: 'info', text: `„${updated.label}“ aktualisiert.` });
      }
    } else {
      const created = createPreset(draft);
      setSelectedId(created.id);
      setForm(formFromRecord(created));
      setFeedback({ tone: 'info', text: `„${created.label}“ gespeichert.` });
    }
  };

  const handleDuplicate = () => {
    if (!selectedRecord) return;
    const copy = duplicatePreset(selectedRecord.id);
    if (copy) {
      setSelectedId(copy.id);
      setForm(formFromRecord(copy));
      setFeedback({ tone: 'info', text: `Kopie „${copy.label}“ erstellt.` });
    }
  };

  const handleDelete = async () => {
    if (!selectedRecord) return;
    const targetId = selectedRecord.id;
    const removedLabel = selectedRecord.label;
    const confirmed = await requestConfirm(
      `Eigenes Modell „${removedLabel}“ wirklich unwiderruflich löschen?`
    );
    if (!confirmed) return;

    const deletedIndex = filteredPresets.findIndex((preset) => preset.id === targetId);
    const remaining = filteredPresets.filter((preset) => preset.id !== targetId);
    const nextPreset =
      remaining.length > 0
        ? remaining[deletedIndex >= 0 ? Math.min(deletedIndex, remaining.length - 1) : 0]
        : undefined;

    if (nextPreset) {
      pendingDeleteFocusRef.current = { type: 'option', id: nextPreset.id };
      setMobileView('list');
    } else {
      pendingDeleteFocusRef.current = { type: 'new' };
      if (presets.length > 1) {
        setMobileView('list');
      }
    }

    removePreset(targetId);
    setSelectedId(null);
    setFocusedPresetId(nextPreset?.id ?? null);
    setForm(createEmptyForm('battery'));
    setFeedback({ tone: 'info', text: `„${removedLabel}“ gelöscht.` });
  };

  useEffect(() => {
    const pending = pendingDeleteFocusRef.current;
    if (!pending) return;
    pendingDeleteFocusRef.current = null;

    const rafId = window.requestAnimationFrame(() => {
      if (pending.type === 'option') {
        const optionNode = optionRefs.current.get(pending.id);
        if (optionNode) {
          optionNode.focus();
          return;
        }
      }
      newButtonRef.current?.focus();
      if (document.activeElement !== newButtonRef.current) {
        mobileListTabRef.current?.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [filteredPresets]);

  const handleExport = () => {
    if (presets.length === 0) return;
    const json = exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'eigene-modelle.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback({
      tone: 'info',
      text: `${presets.length} ${presets.length === 1 ? 'Modell' : 'Modelle'} als JSON exportiert.`,
    });
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = importJson(text);
      if (!result.ok) {
        setFeedback({ tone: 'error', text: result.error });
        return;
      }
      setFeedback({
        tone: 'info',
        text: `Import erfolgreich: ${result.importedCount} ${result.importedCount === 1 ? 'Modell' : 'Modelle'} übernommen.`,
      });
    } catch {
      setFeedback({ tone: 'error', text: 'Datei konnte nicht gelesen werden.' });
    }
  };

  const previewSummary = deriveSpecsSummary(form.type, form.data);

  return (
    <AccessibleDialog
      open
      onClose={onClose}
      hideHeader
      title="Eigene Modelle verwalten"
      ariaLabel="Eigene Modelle verwalten"
      data-testid="custom-preset-manager-modal"
      returnFocusRef={returnFocusRef}
      className="w-full max-w-5xl"
    >
      {/* Header */}
      <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-2.5 border-b border-border px-4 py-3.5 sm:px-5 sm:py-4 md:grid-cols-[1fr_auto_auto] md:items-center">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">Eigene Modelle verwalten</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Eigene Hardware-Datenblätter anlegen, bearbeiten oder als JSON-Bibliothek austauschen.
          </p>
        </div>
        <div className="col-span-2 flex flex-wrap items-center gap-2 md:col-span-1 md:col-start-2 md:row-start-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            data-testid="custom-preset-import-input"
            hidden
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              void handleImportFile(event);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="custom-preset-import-btn"
            onClick={() => fileInputRef.current?.click()}
            className="gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            JSON importieren
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="custom-preset-export-btn"
            disabled={presets.length === 0}
            title={
              presets.length === 0 ? 'Noch keine eigenen Modelle zum Exportieren gespeichert' : undefined
            }
            onClick={handleExport}
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            JSON exportieren
          </Button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dialog schließen"
          data-testid="custom-preset-close-btn"
          className="col-start-2 row-start-1 flex h-9 w-9 shrink-0 items-center justify-center rounded border border-control-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:col-start-3"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Feedback Live Regions (persistent mount for reliable screen reader announcements) */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid={feedback?.tone === 'info' ? 'custom-preset-feedback' : undefined}
        className={
          feedback?.tone === 'info'
            ? 'border-b border-border bg-muted/50 px-5 py-2 text-xs font-medium text-foreground'
            : 'sr-only'
        }
      >
        {feedback?.tone === 'info' ? feedback.text : ''}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid={feedback?.tone === 'error' ? 'custom-preset-feedback' : undefined}
        className={
          feedback?.tone === 'error'
            ? 'border-b border-destructive/30 bg-destructive/10 px-5 py-2 text-xs font-medium text-destructive'
            : 'sr-only'
        }
      >
        {feedback?.tone === 'error' ? feedback.text : ''}
      </div>

      {/* Mobile Master-Detail Navigation Bar (< md only) */}
      <nav
        aria-label="Ansicht wechseln"
        data-testid="custom-preset-mobile-nav"
        className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2 md:hidden"
      >
        {mobileView === 'editor' ? (
          <button
            type="button"
            data-testid="custom-preset-mobile-back"
            onClick={() => {
              setMobileView('list');
              window.requestAnimationFrame(() => {
                mobileListTabRef.current?.focus();
              });
            }}
            className="inline-flex items-center gap-1 rounded py-1 pr-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Zurück zur Liste</span>
          </button>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">Gespeicherte Modelle</span>
        )}
        <div
          role="group"
          aria-label="Ansicht umschalten"
          className="inline-flex items-center rounded border border-border bg-muted p-0.5"
        >
          <button
            ref={mobileListTabRef}
            type="button"
            aria-pressed={mobileView === 'list'}
            data-testid="custom-preset-mobile-tab-list"
            onClick={() => setMobileView('list')}
            className={cn(
              'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              mobileView === 'list'
                ? 'border border-control-border bg-card text-foreground'
                : 'border border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            Liste ({presets.length})
          </button>
          <button
            type="button"
            aria-pressed={mobileView === 'editor'}
            data-testid="custom-preset-mobile-tab-editor"
            onClick={() => setMobileView('editor')}
            className={cn(
              'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              mobileView === 'editor'
                ? 'border border-control-border bg-card text-foreground'
                : 'border border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            Bearbeiten
          </button>
        </div>
      </nav>

      {/* Two-Column Body (single active pane below md, two columns at md+) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[280px_1fr]">
        {/* Left List */}
        <div
          data-testid="custom-preset-list-pane"
          className={cn(
            'min-h-0 flex-col bg-muted/20 md:flex md:border-r md:border-border',
            mobileView === 'list' ? 'flex' : 'hidden'
          )}
        >
          <div className="flex flex-col gap-2 border-b border-border p-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="custom-preset-search"
                placeholder="Eigene Modelle suchen..."
                aria-label="Eigene Modelle suchen"
                className="h-9 w-full rounded border border-control-border bg-card pr-2.5 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none"
              />
            </div>
            <Button
              ref={newButtonRef}
              type="button"
              size="sm"
              data-testid="custom-preset-new"
              onClick={startNew}
              className="w-full gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Neues Modell
            </Button>
          </div>

          <div data-testid="custom-preset-list" className="flex-1 overflow-y-auto p-2">
            {filteredPresets.length === 0 ? (
              <p className="p-3 text-center text-xs text-muted-foreground">
                {presets.length === 0
                  ? 'Noch keine eigenen Modelle gespeichert. Nutze „Neues Modell“ oder das Formular.'
                  : 'Keine eigenen Modelle für diesen Suchbegriff.'}
              </p>
            ) : (
              <div role="listbox" aria-label="Gespeicherte eigene Modelle" className="flex flex-col gap-1">
                {filteredPresets.map((preset, index) => {
                  const active = preset.id === selectedId;
                  const isTabbable = preset.id === activeTabbableId;
                  return (
                    <button
                      key={preset.id}
                      ref={(node) => {
                        if (node) {
                          optionRefs.current.set(preset.id, node);
                        } else {
                          optionRefs.current.delete(preset.id);
                        }
                      }}
                      type="button"
                      role="option"
                      aria-selected={active}
                      tabIndex={isTabbable ? 0 : -1}
                      data-testid={`custom-preset-item-${preset.id}`}
                      onClick={() => selectRecord(preset)}
                      onFocus={() => setFocusedPresetId(preset.id)}
                      onKeyDown={(event) => handleOptionKeyDown(event, index)}
                      className={cn(
                        'flex w-full flex-col gap-0.5 rounded border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        active
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-transparent bg-card text-foreground hover:border-control-border hover:bg-accent/50'
                      )}
                    >
                      <span className="truncate text-xs font-semibold">{preset.label}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {preset.manufacturer} · {TYPE_LABELS[preset.type]}
                      </span>
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {preset.specsSummary}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Form */}
        <form
          onSubmit={handleSave}
          noValidate
          data-testid="custom-preset-editor-pane"
          className={cn('min-h-0 flex-col md:flex', mobileView === 'editor' ? 'flex' : 'hidden')}
        >
          <div
            data-testid="custom-preset-editor-scroll"
            className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                {selectedRecord ? `Modell bearbeiten: ${selectedRecord.label}` : 'Neues Modell anlegen'}
              </h3>
              <span className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {previewSummary}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col">
                <label htmlFor="cpm-type" className="mb-1 text-xs font-medium text-foreground">
                  Komponententyp
                </label>
                <select
                  id="cpm-type"
                  data-testid="custom-preset-type"
                  value={form.type}
                  disabled={Boolean(selectedRecord)}
                  aria-describedby={selectedRecord ? 'cpm-type-locked-hint' : undefined}
                  onChange={(e) => handleTypeChange(e.target.value as CustomPresetNodeType)}
                  className="h-10 rounded border border-control-border bg-card px-2.5 text-sm text-foreground focus:ring-2 focus:ring-ring focus:outline-none disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-muted-foreground"
                >
                  {CUSTOM_PRESET_NODE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
                {selectedRecord && (
                  <p
                    id="cpm-type-locked-hint"
                    data-testid="custom-preset-type-locked-hint"
                    className="mt-1 text-xs leading-snug text-muted-foreground"
                  >
                    Komponententyp ist für gespeicherte Modelle gesperrt. Für einen anderen Typ bitte „Neues
                    Modell“ anlegen.
                  </p>
                )}
              </div>

              <div className="flex flex-col">
                <label htmlFor="cpm-label" className="mb-1 text-xs font-medium text-foreground">
                  Bezeichnung *
                </label>
                <input
                  id="cpm-label"
                  type="text"
                  required
                  data-testid="custom-preset-label"
                  value={form.label}
                  onChange={(e) => setForm((prev) => ({ ...prev, label: e.target.value }))}
                  placeholder="z. B. Meine 280Ah LiFePO4"
                  className="h-10 rounded border border-control-border bg-card px-2.5 text-sm text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                />
              </div>

              <div className="flex flex-col">
                <label htmlFor="cpm-manufacturer" className="mb-1 text-xs font-medium text-foreground">
                  Hersteller
                </label>
                <input
                  id="cpm-manufacturer"
                  type="text"
                  data-testid="custom-preset-manufacturer"
                  value={form.manufacturer}
                  onChange={(e) => setForm((prev) => ({ ...prev, manufacturer: e.target.value }))}
                  placeholder="z. B. Liontron, Votronic, Eigenbau"
                  className="h-10 rounded border border-control-border bg-card px-2.5 text-sm text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                />
              </div>

              <div className="flex flex-col">
                <label htmlFor="cpm-model" className="mb-1 text-xs font-medium text-foreground">
                  Modellbezeichnung
                </label>
                <input
                  id="cpm-model"
                  type="text"
                  data-testid="custom-preset-model"
                  value={form.model}
                  onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
                  placeholder="z. B. EVE LF280K + JK BMS"
                  className="h-10 rounded border border-control-border bg-card px-2.5 text-sm text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                />
              </div>
            </div>

            {modeForCustomPresetType(form.type) === 'electric' && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 text-xs font-medium text-foreground">
                  Unterstützte Systemspannungen
                </legend>
                <div className="flex flex-wrap gap-2">
                  {VOLTAGE_OPTIONS.map((v) => {
                    const checked = form.supportedVoltages.includes(v);
                    return (
                      <label
                        key={v}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleVoltage(v)}
                          className="h-3.5 w-3.5 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        />
                        <span>{v} V</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <div className="flex flex-col">
              <label htmlFor="cpm-description" className="mb-1 text-xs font-medium text-foreground">
                Kurzbeschreibung
              </label>
              <input
                id="cpm-description"
                type="text"
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Optionale Notiz zum Einsatzbereich"
                className="h-10 rounded border border-control-border bg-card px-2.5 text-sm text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
              />
            </div>

            {/* Type-specific datasheet fields */}
            <div className="space-y-3 rounded border border-border bg-muted/20 p-3.5">
              <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Technische Daten ({TYPE_LABELS[form.type]})
              </h4>

              {form.type === 'battery' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <NumberField
                    id="cpm-capacity"
                    label="Kapazität (Ah)"
                    value={numValue(form.data, 'capacity')}
                    bounds={getNumericFieldBounds('battery', 'capacity')}
                    error={fieldErrors.capacity}
                    onChange={(v) => updateDataField('capacity', v)}
                  />
                  <div className="flex flex-col">
                    <label htmlFor="cpm-chemistry" className="mb-1 text-xs font-medium text-foreground">
                      Zellchemie
                    </label>
                    <select
                      id="cpm-chemistry"
                      value={strValue(form.data, 'chemistry') || 'LiFePO4'}
                      onChange={(e) => updateDataField('chemistry', e.target.value)}
                      className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {BATTERY_CHEMISTRIES.map((chem) => (
                        <option key={chem} value={chem}>
                          {chem}
                        </option>
                      ))}
                    </select>
                  </div>
                  <NumberField
                    id="cpm-nominalVoltage"
                    label="Nennspannung (V)"
                    value={numValue(form.data, 'nominalVoltage')}
                    bounds={getNumericFieldBounds('battery', 'nominalVoltage')}
                    error={fieldErrors.nominalVoltage}
                    onChange={(v) => updateDataField('nominalVoltage', v)}
                  />
                  <NumberField
                    id="cpm-bmsContDis"
                    label="BMS Dauerentladung (A)"
                    value={numValue(form.data, 'bmsContinuousDischarge')}
                    bounds={getNumericFieldBounds('battery', 'bmsContinuousDischarge')}
                    error={fieldErrors.bmsContinuousDischarge}
                    onChange={(v) => updateDataField('bmsContinuousDischarge', v)}
                  />
                  <NumberField
                    id="cpm-bmsPeakDis"
                    label="BMS Peak-Entladung (A)"
                    value={numValue(form.data, 'bmsPeakDischarge')}
                    bounds={getNumericFieldBounds('battery', 'bmsPeakDischarge')}
                    error={fieldErrors.bmsPeakDischarge}
                    onChange={(v) => updateDataField('bmsPeakDischarge', v)}
                  />
                  <NumberField
                    id="cpm-bmsContChg"
                    label="BMS Dauer-Ladestrom (A)"
                    value={numValue(form.data, 'bmsContinuousCharge')}
                    bounds={getNumericFieldBounds('battery', 'bmsContinuousCharge')}
                    error={fieldErrors.bmsContinuousCharge}
                    onChange={(v) => updateDataField('bmsContinuousCharge', v)}
                  />
                </div>
              )}

              {form.type === 'mpptController' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <NumberField
                    id="cpm-amps"
                    label="Ladestrom (A)"
                    value={numValue(form.data, 'amps')}
                    bounds={getNumericFieldBounds('mpptController', 'amps')}
                    error={fieldErrors.amps}
                    onChange={(v) => updateDataField('amps', v)}
                  />
                  <NumberField
                    id="cpm-maxPvVoltage"
                    label="Max. PV-Spannung (V)"
                    value={numValue(form.data, 'maxPvVoltage')}
                    bounds={getNumericFieldBounds('mpptController', 'maxPvVoltage')}
                    error={fieldErrors.maxPvVoltage}
                    onChange={(v) => updateDataField('maxPvVoltage', v)}
                  />
                  <NumberField
                    id="cpm-maxPvIsc"
                    label="Max. PV-Isc (A)"
                    value={numValue(form.data, 'maxPvIsc')}
                    bounds={getNumericFieldBounds('mpptController', 'maxPvIsc')}
                    error={fieldErrors.maxPvIsc}
                    onChange={(v) => updateDataField('maxPvIsc', v)}
                  />
                  <NumberField
                    id="cpm-efficiency"
                    label="Wirkungsgrad (%)"
                    value={numValue(form.data, 'efficiency')}
                    bounds={getNumericFieldBounds('mpptController', 'efficiency')}
                    error={fieldErrors.efficiency}
                    onChange={(v) => updateDataField('efficiency', v)}
                  />
                  <NumberField
                    id="cpm-startupOffset"
                    label="Startspannungs-Offset (V)"
                    value={numValue(form.data, 'startupVoltageOffset')}
                    bounds={getNumericFieldBounds('mpptController', 'startupVoltageOffset')}
                    error={fieldErrors.startupVoltageOffset}
                    onChange={(v) => updateDataField('startupVoltageOffset', v)}
                  />
                </div>
              )}

              {form.type === 'dcdcCharger' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-dcdc-amps"
                    label="Ladestrom (A)"
                    value={numValue(form.data, 'amps')}
                    bounds={getNumericFieldBounds('dcdcCharger', 'amps')}
                    error={fieldErrors.amps}
                    onChange={(v) => updateDataField('amps', v)}
                  />
                  <NumberField
                    id="cpm-dcdc-outputVoltageV"
                    label="Ausgangsspannung (V)"
                    value={numValue(form.data, 'outputVoltageV')}
                    bounds={getNumericFieldBounds('dcdcCharger', 'outputVoltageV')}
                    error={fieldErrors.outputVoltageV}
                    onChange={(v) => updateDataField('outputVoltageV', v)}
                  />
                  <NumberField
                    id="cpm-dcdc-eff"
                    label="Wirkungsgrad (%)"
                    value={numValue(form.data, 'efficiency')}
                    bounds={getNumericFieldBounds('dcdcCharger', 'efficiency')}
                    error={fieldErrors.efficiency}
                    onChange={(v) => updateDataField('efficiency', v)}
                  />
                  <div className="flex flex-col">
                    <label htmlFor="cpm-controlSignal" className="mb-1 text-xs font-medium text-foreground">
                      Steuersignal
                    </label>
                    <select
                      id="cpm-controlSignal"
                      value={strValue(form.data, 'controlSignal') || 'dplus'}
                      onChange={(e) => updateDataField('controlSignal', e.target.value)}
                      className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <option value="dplus">D+ Signal</option>
                      <option value="ign">Zündplus (IGN)</option>
                      <option value="voltage">Spannungserkennung</option>
                      <option value="none">Kein Steuersignal</option>
                    </select>
                  </div>
                </div>
              )}

              {form.type === 'acBatteryCharger' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-acchg-amps"
                    label="Ladestrom (A)"
                    value={numValue(form.data, 'amps')}
                    bounds={getNumericFieldBounds('acBatteryCharger', 'amps')}
                    error={fieldErrors.amps}
                    onChange={(v) => updateDataField('amps', v)}
                  />
                  <NumberField
                    id="cpm-acchg-eff"
                    label="Wirkungsgrad (%)"
                    value={numValue(form.data, 'efficiency')}
                    bounds={getNumericFieldBounds('acBatteryCharger', 'efficiency')}
                    error={fieldErrors.efficiency}
                    onChange={(v) => updateDataField('efficiency', v)}
                  />
                </div>
              )}

              {form.type === 'solar' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <NumberField
                    id="cpm-solar-watts"
                    label="Leistung (Wp)"
                    value={numValue(form.data, 'watts')}
                    bounds={getNumericFieldBounds('solar', 'watts')}
                    error={fieldErrors.watts}
                    onChange={(v) => updateDataField('watts', v)}
                  />
                  <NumberField
                    id="cpm-solar-vmp"
                    label="Vmp (V)"
                    value={numValue(form.data, 'vmp')}
                    bounds={getNumericFieldBounds('solar', 'vmp')}
                    error={fieldErrors.vmp}
                    onChange={(v) => updateDataField('vmp', v)}
                  />
                  <NumberField
                    id="cpm-solar-amps"
                    label="Imp (A)"
                    value={numValue(form.data, 'amps')}
                    bounds={getNumericFieldBounds('solar', 'amps')}
                    error={fieldErrors.amps}
                    onChange={(v) => updateDataField('amps', v)}
                  />
                  <NumberField
                    id="cpm-solar-voc"
                    label="Voc (V)"
                    value={numValue(form.data, 'voc')}
                    bounds={getNumericFieldBounds('solar', 'voc')}
                    error={fieldErrors.voc}
                    onChange={(v) => updateDataField('voc', v)}
                  />
                  <NumberField
                    id="cpm-solar-isc"
                    label="Isc (A)"
                    value={numValue(form.data, 'isc')}
                    bounds={getNumericFieldBounds('solar', 'isc')}
                    error={fieldErrors.isc}
                    onChange={(v) => updateDataField('isc', v)}
                  />
                </div>
              )}

              {form.type === 'inverter' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <NumberField
                    id="cpm-inv-cont"
                    label="Dauerleistung (W)"
                    value={numValue(form.data, 'continuousPower')}
                    bounds={getNumericFieldBounds('inverter', 'continuousPower')}
                    error={fieldErrors.continuousPower}
                    onChange={(v) => updateDataField('continuousPower', v)}
                  />
                  <NumberField
                    id="cpm-inv-nominalVoltage"
                    label="Nennspannung (V)"
                    value={numValue(form.data, 'nominalVoltage')}
                    bounds={getNumericFieldBounds('inverter', 'nominalVoltage')}
                    error={fieldErrors.nominalVoltage}
                    onChange={(v) => updateDataField('nominalVoltage', v)}
                  />
                  <NumberField
                    id="cpm-inv-surge"
                    label="Spitzenleistung (W)"
                    value={numValue(form.data, 'surgePower')}
                    bounds={getNumericFieldBounds('inverter', 'surgePower')}
                    error={fieldErrors.surgePower}
                    onChange={(v) => updateDataField('surgePower', v)}
                  />
                  <NumberField
                    id="cpm-inv-idle"
                    label="Leerlaufverbrauch (W)"
                    value={numValue(form.data, 'idleWatts')}
                    bounds={getNumericFieldBounds('inverter', 'idleWatts')}
                    error={fieldErrors.idleWatts}
                    onChange={(v) => updateDataField('idleWatts', v)}
                  />
                  <NumberField
                    id="cpm-inv-eff"
                    label="Wirkungsgrad (%)"
                    value={numValue(form.data, 'efficiency')}
                    bounds={getNumericFieldBounds('inverter', 'efficiency')}
                    error={fieldErrors.efficiency}
                    onChange={(v) => updateDataField('efficiency', v)}
                  />
                  <NumberField
                    id="cpm-inv-chg"
                    label="Integrierter Lader (A)"
                    value={numValue(form.data, 'chargerAmps')}
                    bounds={getNumericFieldBounds('inverter', 'chargerAmps')}
                    error={fieldErrors.chargerAmps}
                    onChange={(v) => updateDataField('chargerAmps', v)}
                  />
                  <NumberField
                    id="cpm-inv-ats"
                    label="Transferschalter (A)"
                    value={numValue(form.data, 'transferSwitchAmps')}
                    bounds={getNumericFieldBounds('inverter', 'transferSwitchAmps')}
                    error={fieldErrors.transferSwitchAmps}
                    onChange={(v) =>
                      updateDataFields({
                        transferSwitchAmps: v,
                        hasTransferSwitch: v !== undefined && v > 0,
                      })
                    }
                  />
                </div>
              )}

              {form.type === 'fusedBusbar' && (
                <div className="space-y-3">
                  <NumberField
                    id="cpm-fb-rating"
                    label="Sammelschienen-Dauerstrom (A)"
                    value={numValue(form.data, 'rating')}
                    bounds={getNumericFieldBounds('fusedBusbar', 'rating')}
                    error={fieldErrors.rating}
                    onChange={(v) => updateDataField('rating', v)}
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {FUSED_BUSBAR_SLOTS.map((slotNum: FusedBusbarSlotNumber) => {
                      const slot = readFusedBusbarSlot(form.data, slotNum);
                      const slotField = `slot${slotNum}Rating`;
                      const slotBounds = getNumericFieldBounds('fusedBusbar', slotField);
                      const rawSlotRating = form.data[slotField];
                      const slotInlineError =
                        slotBounds &&
                        typeof rawSlotRating === 'number' &&
                        !isNumericValueWithinBounds(rawSlotRating, slotBounds)
                          ? formatNumericBoundsError(slotBounds)
                          : undefined;
                      const slotError = fieldErrors[slotField] ?? slotInlineError;
                      const slotErrorId = `cpm-fb-slot-${slotNum}-error`;
                      return (
                        <div key={slotNum} className="space-y-2 rounded border border-border bg-card p-2.5">
                          <div className="font-mono text-xs font-semibold text-foreground">
                            Abgang F{slotNum}
                          </div>
                          <input
                            type="text"
                            aria-label={`Abgang F${slotNum} Bezeichnung`}
                            value={slot.label}
                            onChange={(e) => updateDataField(`slot${slotNum}Label`, e.target.value)}
                            placeholder={`Abgang ${slotNum}`}
                            className="h-8 w-full rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <DraftDecimalInput
                              min="1"
                              max={slotBounds?.max}
                              aria-label={`Abgang F${slotNum} Strom in A`}
                              aria-invalid={slotError ? 'true' : undefined}
                              aria-describedby={slotError ? slotErrorId : undefined}
                              value={
                                typeof rawSlotRating === 'number'
                                  ? String(rawSlotRating)
                                  : slot.rating !== undefined
                                    ? String(slot.rating)
                                    : ''
                              }
                              onValueChange={(v) => updateDataField(slotField, v)}
                              className={cn(
                                'h-8 w-full rounded border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:outline-none md:text-xs',
                                slotError
                                  ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive'
                                  : 'border-control-border focus-visible:border-ring focus-visible:ring-ring'
                              )}
                            />
                            <select
                              aria-label={`Abgang F${slotNum} Sicherungsbauform`}
                              value={slot.fuseType ?? 'mega'}
                              onChange={(e) => {
                                if (isFuseType(e.target.value)) {
                                  updateDataField(`slot${slotNum}FuseType`, e.target.value);
                                }
                              }}
                              className="h-8 w-full rounded border border-control-border bg-card px-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              {FUSE_TYPES.map((ft) => (
                                <option key={ft} value={ft}>
                                  {FUSE_TYPE_LABELS[ft]}
                                </option>
                              ))}
                            </select>
                          </div>
                          {slotError && (
                            <p id={slotErrorId} className="text-xs font-medium text-destructive">
                              {slotError}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {form.type === 'busbar' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-busbar-rating"
                    label="Maximaler Dauerstrom (A)"
                    value={numValue(form.data, 'rating')}
                    bounds={getNumericFieldBounds('busbar', 'rating')}
                    error={fieldErrors.rating}
                    onChange={(v) => updateDataField('rating', v)}
                  />
                  <div className="flex flex-col">
                    <label htmlFor="cpm-busbar-role" className="mb-1 text-xs font-medium text-foreground">
                      Polarität / Rolle
                    </label>
                    <select
                      id="cpm-busbar-role"
                      value={strValue(form.data, 'role') || 'positive'}
                      onChange={(e) => updateDataField('role', e.target.value)}
                      className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <option value="positive">Plus (+)</option>
                      <option value="negative">Minus (−)</option>
                      <option value="dual">Zweipolig (+/-)</option>
                    </select>
                  </div>
                </div>
              )}

              {(form.type === 'shunt' || form.type === 'mainSwitch') && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-rating"
                    label="Maximaler Dauerstrom (A)"
                    value={numValue(form.data, 'rating')}
                    bounds={getNumericFieldBounds(form.type, 'rating')}
                    error={fieldErrors.rating}
                    onChange={(v) => updateDataField('rating', v)}
                  />
                </div>
              )}

              {form.type === 'fuse' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-fuse-rating"
                    label="Nennstrom (A)"
                    value={numValue(form.data, 'rating')}
                    bounds={getNumericFieldBounds('fuse', 'rating')}
                    error={fieldErrors.rating}
                    onChange={(v) => updateDataField('rating', v)}
                  />
                  <div className="flex flex-col">
                    <label htmlFor="cpm-fuse-type" className="mb-1 text-xs font-medium text-foreground">
                      Bauform
                    </label>
                    <select
                      id="cpm-fuse-type"
                      value={strValue(form.data, 'fuseType') || 'midi'}
                      onChange={(e) => {
                        if (isFuseType(e.target.value)) {
                          updateDataField('fuseType', e.target.value);
                        }
                      }}
                      className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {FUSE_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {FUSE_TYPE_LABELS[ft]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {form.type === 'transferSwitch' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-ats-amps"
                    label="Nennstrom (A)"
                    value={numValue(form.data, 'transferSwitchAmps')}
                    bounds={getNumericFieldBounds('transferSwitch', 'transferSwitchAmps')}
                    error={fieldErrors.transferSwitchAmps}
                    onChange={(v) => updateDataField('transferSwitchAmps', v)}
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground sm:mt-5">
                    <input
                      type="checkbox"
                      checked={form.data.interlocked !== false}
                      onChange={(e) => updateDataField('interlocked', e.target.checked)}
                      className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                    <span>Gegenseitig verriegelt</span>
                  </label>
                </div>
              )}

              {form.type === 'electroblock' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-ebl-amps"
                    label="Ladestrom (A)"
                    value={numValue(form.data, 'amps')}
                    bounds={getNumericFieldBounds('electroblock', 'amps')}
                    error={fieldErrors.amps}
                    onChange={(v) => updateDataField('amps', v)}
                  />
                  <NumberField
                    id="cpm-ebl-eff"
                    label="Wirkungsgrad (%)"
                    value={numValue(form.data, 'efficiency')}
                    bounds={getNumericFieldBounds('electroblock', 'efficiency')}
                    error={fieldErrors.efficiency}
                    onChange={(v) => updateDataField('efficiency', v)}
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={Boolean(form.data.hasInternalTrennrelais)}
                      onChange={(e) => updateDataField('hasInternalTrennrelais', e.target.checked)}
                      className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                    <span>Internes Trennrelais</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={Boolean(form.data.hasInternalShunt)}
                      onChange={(e) => updateDataField('hasInternalShunt', e.target.checked)}
                      className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                    <span>Interner Shunt</span>
                  </label>
                </div>
              )}

              {form.type === 'shorePower' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-shore-rating"
                    label="Nennstrom (A)"
                    value={numValue(form.data, 'rating')}
                    bounds={getNumericFieldBounds('shorePower', 'rating')}
                    error={fieldErrors.rating}
                    onChange={(v) => updateDataField('rating', v)}
                  />
                  <div className="flex flex-col">
                    <label htmlFor="cpm-shore-system" className="insp-field__label">
                      Netzform
                    </label>
                    <select
                      id="cpm-shore-system"
                      value={strValue(form.data, 'systemForm') || 'TN-S'}
                      onChange={(e) => updateDataField('systemForm', e.target.value)}
                      className="insp-field__input min-h-9 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {(['TN-S', 'TN-C', 'TT', 'IT'] as const).map((formValue) => (
                        <option key={formValue} value={formValue}>
                          {formValue}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={form.data.hasRcd !== false}
                      onChange={(e) => updateDataField('hasRcd', e.target.checked)}
                      className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                    <span>Mit FI/LS (RCD)</span>
                  </label>
                </div>
              )}

              {form.type === 'powerstation' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <NumberField
                      id="cpm-ps-capacityWh"
                      label="Kapazität (Wh)"
                      value={numValue(form.data, 'capacityWh')}
                      bounds={getNumericFieldBounds('powerstation', 'capacityWh')}
                      error={fieldErrors.capacityWh}
                      onChange={(v) => updateDataField('capacityWh', v)}
                    />
                    <div className="flex flex-col">
                      <label htmlFor="cpm-ps-chemistry" className="mb-1 text-xs font-medium text-foreground">
                        Zellchemie
                      </label>
                      <select
                        id="cpm-ps-chemistry"
                        value={strValue(form.data, 'chemistry') || 'LiFePO4'}
                        onChange={(e) => updateDataField('chemistry', e.target.value)}
                        className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {BATTERY_CHEMISTRIES.map((chem) => (
                          <option key={chem} value={chem}>
                            {chem}
                          </option>
                        ))}
                      </select>
                    </div>
                    <NumberField
                      id="cpm-ps-nominalVoltage"
                      label="Nennspannung (V)"
                      value={numValue(form.data, 'nominalVoltage')}
                      bounds={getNumericFieldBounds('powerstation', 'nominalVoltage')}
                      error={fieldErrors.nominalVoltage}
                      onChange={(v) => updateDataField('nominalVoltage', v)}
                    />
                    <NumberField
                      id="cpm-ps-continuousPower"
                      label="230-V-Dauerleistung (W)"
                      value={numValue(form.data, 'continuousPower')}
                      bounds={getNumericFieldBounds('powerstation', 'continuousPower')}
                      error={fieldErrors.continuousPower}
                      onChange={(v) => updateDataField('continuousPower', v)}
                    />
                    <NumberField
                      id="cpm-ps-surgePower"
                      label="Spitzenleistung (W)"
                      value={numValue(form.data, 'surgePower')}
                      bounds={getNumericFieldBounds('powerstation', 'surgePower')}
                      error={fieldErrors.surgePower}
                      onChange={(v) => updateDataField('surgePower', v)}
                    />
                    <NumberField
                      id="cpm-ps-idleWatts"
                      label="Eigenverbrauch AC (W)"
                      value={numValue(form.data, 'idleWatts')}
                      bounds={getNumericFieldBounds('powerstation', 'idleWatts')}
                      error={fieldErrors.idleWatts}
                      onChange={(v) => updateDataField('idleWatts', v)}
                    />
                    <NumberField
                      id="cpm-ps-efficiency"
                      label="WR-Wirkungsgrad (%)"
                      value={numValue(form.data, 'efficiency')}
                      bounds={getNumericFieldBounds('powerstation', 'efficiency')}
                      error={fieldErrors.efficiency}
                      onChange={(v) => updateDataField('efficiency', v)}
                    />
                    <NumberField
                      id="cpm-ps-maxPvVoltage"
                      label="Max. PV-Spannung (V)"
                      value={numValue(form.data, 'maxPvVoltage')}
                      bounds={getNumericFieldBounds('powerstation', 'maxPvVoltage')}
                      error={fieldErrors.maxPvVoltage}
                      onChange={(v) => updateDataField('maxPvVoltage', v)}
                    />
                    <NumberField
                      id="cpm-ps-maxPvIsc"
                      label="Max. PV-Isc (A)"
                      value={numValue(form.data, 'maxPvIsc')}
                      bounds={getNumericFieldBounds('powerstation', 'maxPvIsc')}
                      error={fieldErrors.maxPvIsc}
                      onChange={(v) => updateDataField('maxPvIsc', v)}
                    />
                    <NumberField
                      id="cpm-ps-maxDcInAmps"
                      label="Max. DC-Eingang (A)"
                      value={numValue(form.data, 'maxDcInAmps')}
                      bounds={getNumericFieldBounds('powerstation', 'maxDcInAmps')}
                      error={fieldErrors.maxDcInAmps}
                      onChange={(v) => updateDataField('maxDcInAmps', v)}
                    />
                    <NumberField
                      id="cpm-ps-maxDcOutAmps"
                      label="Max. DC-Ausgang (A)"
                      value={numValue(form.data, 'maxDcOutAmps')}
                      bounds={getNumericFieldBounds('powerstation', 'maxDcOutAmps')}
                      error={fieldErrors.maxDcOutAmps}
                      onChange={(v) => updateDataField('maxDcOutAmps', v)}
                    />
                    <div className="flex flex-col">
                      <label
                        htmlFor="cpm-ps-neutralEarthBond"
                        className="mb-1 text-xs font-medium text-foreground"
                      >
                        Netzform / N-PE
                      </label>
                      <select
                        id="cpm-ps-neutralEarthBond"
                        value={strValue(form.data, 'neutralEarthBond')}
                        onChange={(e) =>
                          updateDataField(
                            'neutralEarthBond',
                            e.target.value === '' ? undefined : e.target.value
                          )
                        }
                        className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <option value="">Unbekannt / nicht angegeben</option>
                        <option value="never">IT-Netz (isoliert)</option>
                        <option value="dynamic">Umschaltrelais (TN-Insel)</option>
                        <option value="always">Feste N-PE-Brücke (TN)</option>
                      </select>
                    </div>
                    <NumberField
                      id="cpm-ps-transferSwitchAmps"
                      label="Transferschalter (A)"
                      value={numValue(form.data, 'transferSwitchAmps')}
                      bounds={getNumericFieldBounds('powerstation', 'transferSwitchAmps')}
                      error={fieldErrors.transferSwitchAmps}
                      onChange={(v) => updateDataField('transferSwitchAmps', v)}
                    />
                    <NumberField
                      id="cpm-ps-acInputLimitAmps"
                      label="AC-Eingangslimit (A)"
                      value={numValue(form.data, 'acInputLimitAmps')}
                      bounds={getNumericFieldBounds('powerstation', 'acInputLimitAmps')}
                      error={fieldErrors.acInputLimitAmps}
                      onChange={(v) => updateDataField('acInputLimitAmps', v)}
                    />
                    <NumberField
                      id="cpm-ps-chargerAmps"
                      label="Integrierter Ladestrom (A)"
                      value={numValue(form.data, 'chargerAmps')}
                      bounds={getNumericFieldBounds('powerstation', 'chargerAmps')}
                      error={fieldErrors.chargerAmps}
                      onChange={(v) => updateDataField('chargerAmps', v)}
                    />
                    <NumberField
                      id="cpm-ps-chargerEfficiency"
                      label="Lade-Wirkungsgrad (%)"
                      value={numValue(form.data, 'chargerEfficiency')}
                      bounds={getNumericFieldBounds('powerstation', 'chargerEfficiency')}
                      error={fieldErrors.chargerEfficiency}
                      onChange={(v) => updateDataField('chargerEfficiency', v)}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={Boolean(form.data.hasTransferSwitch)}
                        onChange={(e) => updateDataField('hasTransferSwitch', e.target.checked)}
                        className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      />
                      <span>Integrierter AC-Bypass / USV</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={Boolean(form.data.hasRcd)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          updateDataFields({
                            hasRcd: checked,
                            rcdType: checked ? strValue(form.data, 'rcdType') || 'A' : undefined,
                          });
                        }}
                        className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      />
                      <span>Integrierter FI-Schutzschalter (RCD)</span>
                    </label>
                  </div>
                  {Boolean(form.data.hasRcd) && (
                    <div className="grid grid-cols-1 gap-3 rounded border border-border bg-card p-3 sm:grid-cols-2">
                      <div className="flex flex-col">
                        <label htmlFor="cpm-ps-rcdType" className="mb-1 text-xs font-medium text-foreground">
                          FI-Typ
                        </label>
                        <select
                          id="cpm-ps-rcdType"
                          value={strValue(form.data, 'rcdType') || 'A'}
                          onChange={(e) => updateDataField('rcdType', e.target.value)}
                          className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <option value="A">Typ A</option>
                          <option value="F">Typ F</option>
                          <option value="B">Typ B</option>
                          <option value="AC">Typ AC</option>
                        </select>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground sm:mt-5">
                        <input
                          type="checkbox"
                          checked={Boolean(form.data.rcdProofNoSmoothDc)}
                          onChange={(e) => updateDataField('rcdProofNoSmoothDc', e.target.checked)}
                          className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        />
                        <span>Herstellernachweis: keine glatten Gleichfehlerströme</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {form.type === 'pump' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <NumberField
                    id="cpm-pump-watts"
                    label="Leistung (W)"
                    value={numValue(form.data, 'watts')}
                    bounds={getNumericFieldBounds('pump', 'watts')}
                    error={fieldErrors.watts}
                    onChange={(v) => updateDataField('watts', v)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="custom-preset-duplicate"
                disabled={!selectedRecord}
                onClick={handleDuplicate}
                className="flex-1 gap-1.5 sm:flex-none"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Duplizieren
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="custom-preset-delete"
                disabled={!selectedRecord}
                onClick={() => {
                  void handleDelete();
                }}
                className="flex-1 gap-1.5 border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive sm:flex-none"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Löschen
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="flex-1 sm:flex-none"
              >
                Schließen
              </Button>
              <Button
                type="submit"
                size="sm"
                data-testid="custom-preset-save"
                className="flex-1 sm:flex-none"
              >
                Speichern
              </Button>
            </div>
          </div>
        </form>
      </div>
    </AccessibleDialog>
  );
}

function DraftDecimalInput({
  value,
  onValueChange,
  onFocus,
  onBlur,
  ...props
}: Omit<React.ComponentProps<typeof DecimalInput>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: number | undefined) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [prevValue, setPrevValue] = useState(value);

  if (prevValue !== value) {
    setPrevValue(value);
    if (!focused) {
      setDraft(value);
    }
  }

  return (
    <DecimalInput
      {...props}
      value={draft}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onChange={(event) => {
        const nextText = event.target.value;
        setDraft(nextText);
        if (nextText.trim() === '') {
          onValueChange(undefined);
          return;
        }
        if (isPendingDecimalText(nextText)) {
          return;
        }
        const parsed = parseOptionalNumber(nextText);
        if (parsed !== undefined) {
          onValueChange(parsed);
        }
      }}
      onBlur={(event) => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          setDraft('');
          if (value !== '') {
            onValueChange(undefined);
          }
        } else {
          const parsed = parseOptionalNumber(trimmed);
          if (parsed !== undefined) {
            onValueChange(parsed);
            setDraft(String(parsed));
          } else {
            setDraft(value);
          }
        }
        onBlur?.(event);
      }}
    />
  );
}

function NumberField({
  id,
  label,
  value,
  bounds,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  bounds?: NumericFieldBounds | null;
  error?: string;
  onChange: (value: number | undefined) => void;
}) {
  const parsed = parseOptionalNumber(value);
  const boundsError =
    bounds && parsed !== undefined && !isNumericValueWithinBounds(parsed, bounds)
      ? formatNumericBoundsError(bounds)
      : undefined;
  const activeError = error ?? boundsError;
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="mb-1 text-xs font-medium text-foreground">
        {label}
      </label>
      <DraftDecimalInput
        id={id}
        min={bounds?.min}
        max={bounds?.max}
        aria-invalid={activeError ? 'true' : undefined}
        aria-describedby={activeError ? errorId : undefined}
        value={value}
        onValueChange={onChange}
        className={cn(
          'h-9 rounded border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:outline-none md:text-xs',
          activeError
            ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive'
            : 'border-control-border focus-visible:border-ring focus-visible:ring-ring'
        )}
      />
      {activeError && (
        <p id={errorId} className="mt-1 text-xs font-medium text-destructive">
          {activeError}
        </p>
      )}
    </div>
  );
}
