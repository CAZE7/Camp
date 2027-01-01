import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addAtVisibleCenter, handlePointerDown } from './drag';
import type { Comp } from './catalog';

interface ComponentTileProps {
  comp: Comp;
  onMobileAdd?: () => void;
  accent: 'default' | 'device' | 'preset';
  /** Echte Einzelauswahl der umgebenden `listbox`, nicht nur CSS-Zustand. */
  selected?: boolean;
  onSelect?: () => void;
  /** Zeilen-Navigation der Palette (Pfeiltasten) — siehe `Sidebar`. */
  onNavigate?: (direction: 1 | -1) => void;
  /** Aktionen für lokal gespeicherte eigene Modelle (Eigene Modelle). */
  onRenameCustomPreset?: (presetId: string, nextLabel: string) => void;
  onDeleteCustomPreset?: (presetId: string) => void;
}

/**
 * Eine Zeile der Komponentenpalette.
 *
 * Bewusst eine kompakte Zeile statt einer Kachel: In einer Werkzeugpalette
 * zählt, wie viele Bauteile gleichzeitig sichtbar sind, nicht wie groß ein
 * einzelnes ist. Icon (funktional, monochrom) + Name + kurze technische Info.
 * Bedienung: Klick/Antippen oder Enter fügt am sichtbaren Mittelpunkt ein,
 * Ziehen mit der Maus setzt frei, Pfeiltasten laufen durch die Liste.
 */
/** Ab dieser Mausbewegung (px) war es ein Ziehen, kein Klick mehr. */
export const CLICK_DRAG_THRESHOLD_PX = 6;

export function ComponentTile({
  comp,
  onMobileAdd,
  accent,
  selected = false,
  onSelect,
  onNavigate,
  onRenameCustomPreset,
  onDeleteCustomPreset,
}: ComponentTileProps) {
  const Icon = comp.icon;
  const meta =
    comp.specsSummary ??
    (comp.watts !== undefined ? `${comp.watts} W · ${comp.description}` : comp.description);
  const desktopDragStarted = useRef(false);
  // Nachtest/B-05: Druckpunkt merken, um einen Desktop-Klick (praktisch
  // keine Bewegung) von einem echten Ziehen zu unterscheiden. Vorher
  // startete jeder Mausdruck den Ghost-Drag und schluckte den Klick —
  // auf dem Desktop ließ sich nur per Enter oder Ziehen hinzufügen.
  const pressPoint = useRef<{ x: number; y: number } | null>(null);
  const keyboardAddHandled = useRef(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const renameButtonRef = useRef<HTMLButtonElement>(null);
  const shouldRestoreFocusRef = useRef(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftLabel, setDraftLabel] = useState(comp.label);

  useEffect(() => {
    if (isRenaming || !shouldRestoreFocusRef.current) return;
    shouldRestoreFocusRef.current = false;
    (renameButtonRef.current ?? rowRef.current)?.focus();
  }, [isRenaming]);

  const exitRename = (resetDraft = false) => {
    shouldRestoreFocusRef.current = true;
    setIsRenaming(false);
    if (resetDraft) {
      setDraftLabel(comp.label);
    }
  };

  const hasCustomActions =
    Boolean(comp.isCustomPreset && comp.presetId) && Boolean(onRenameCustomPreset || onDeleteCustomPreset);

  if (hasCustomActions && isRenaming && comp.presetId) {
    return (
      <form
        data-testid="custom-preset-rename-form"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            exitRename(true);
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = draftLabel.trim();
          if (trimmed && comp.presetId) {
            onRenameCustomPreset?.(comp.presetId, trimmed);
          }
          exitRename();
        }}
        className="flex items-center gap-1 px-2 py-1"
      >
        <input
          autoFocus
          type="text"
          aria-label={`Neuer Name für ${comp.label}`}
          value={draftLabel}
          onChange={(event) => setDraftLabel(event.target.value)}
          className="h-8 min-w-0 flex-1 rounded border border-control-border bg-background px-2 text-xs text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Umbenennen speichern"
          data-testid="custom-preset-rename-confirm"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-control-border bg-surface-raised text-foreground hover:bg-accent"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Umbenennen abbrechen"
          onClick={() => exitRename(true)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-control-border bg-surface-raised text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    );
  }

  const tileButtonProps = {
    // Stabile Selektoren für die E2E-Tests (docs/E2E-TESTS.md).
    // Der Typ steht als eigenes Attribut, weil dieselbe Komponente auch
    // als Geräte-Vorlage mehrfach vorkommt (z. B. mehrere consumer230v).
    'data-testid': 'sidebar-item',
    'data-component-type': comp.type,
    'data-component-label': comp.label,
    'data-preset-id': comp.presetId,
    'data-accent': accent,
    className: cn(
      'cad-item touch-manipulation',
      hasCustomActions && 'min-w-0 flex-1',
      accent === 'device' ? 'text-foreground' : 'text-foreground',
      comp.voltageMismatch && 'opacity-75',
      'lg:cursor-grab'
    ),
    onFocus: onSelect,
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      // Ein Desktop-Drag verhindert den nativen Fokus. Die Zeile wird
      // deshalb schon am Druckpunkt zur ausgewählten Option; Klick, Touch
      // und Tastatur landen über Fokus bzw. onClick im selben Zustand.
      onSelect?.();
      pressPoint.current = { x: event.clientX, y: event.clientY };
      desktopDragStarted.current = handlePointerDown(event, comp);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        keyboardAddHandled.current = true;
        addAtVisibleCenter(comp, onMobileAdd);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        onNavigate?.(event.key === 'ArrowDown' ? 1 : -1);
      }
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      // Assistierende Technik kann click auslösen, ohne zuvor einen
      // Pointer- oder Focus-Event zu senden.
      onSelect?.();
      // A started mouse ghost drag owns this click, even if it was released
      // outside the canvas — UNLESS the pointer practically did not move
      // (B-05): then it was a click, and a click adds like a tap.
      // Every other activation (touch, pen, assistive technology) adds
      // directly at the current canvas centre.
      if (desktopDragStarted.current) {
        desktopDragStarted.current = false;
        const press = pressPoint.current;
        const isPlainClick =
          press !== null &&
          Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_DRAG_THRESHOLD_PX;
        if (!isPlainClick) return;
      }
      if (keyboardAddHandled.current) {
        keyboardAddHandled.current = false;
        return;
      }
      addAtVisibleCenter(comp, onMobileAdd);
    },
    // WCAG 2.5.3: Der Name enthält den sichtbaren Text zusammenhängend und in
    // Lesereihenfolge — „Batterie hinzufügen. …“ riss ihn auseinander.
    'aria-label': `Hinzufügen: ${comp.label}. ${meta}`,
    title: `${comp.label}: ${comp.description}`,
  };

  const tileButtonContent = (
    <>
      <span className="cad-item__icon">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="cad-item__text">
        <span className="cad-item__label">{comp.label}</span> <span className="cad-item__meta">{meta}</span>
      </span>
      {comp.voltageMismatch &&
        (() => {
          const supportedLabel = comp.supportedVoltages?.map((v) => `${v} V`).join('/') ?? 'andere Spannung';
          return (
            <span
              data-testid="preset-voltage-mismatch-badge"
              className="ml-auto shrink-0 rounded border border-warn-warning/40 bg-warn-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warn-warning tabular-nums"
              title={`Dieses Hardware-Modell ist für ${supportedLabel} ausgelegt und weicht von der aktuellen Systemspannung ab.`}
            >
              {supportedLabel}
            </span>
          );
        })()}
    </>
  );

  const tileButton = hasCustomActions ? (
    <button ref={rowRef} type="button" {...tileButtonProps} data-selected={selected ? 'true' : undefined}>
      {tileButtonContent}
    </button>
  ) : (
    <button ref={rowRef} type="button" {...tileButtonProps} role="option" aria-selected={selected}>
      {tileButtonContent}
    </button>
  );

  if (!hasCustomActions || !comp.presetId) {
    return tileButton;
  }

  const presetId = comp.presetId;

  return (
    <div className="flex items-center gap-0.5 pr-1">
      {tileButton}
      {onRenameCustomPreset && (
        <button
          ref={renameButtonRef}
          type="button"
          data-testid="custom-preset-rename"
          aria-label={`Eigenes Modell umbenennen: ${comp.label}`}
          title="Umbenennen"
          onClick={() => {
            setDraftLabel(comp.label);
            setIsRenaming(true);
          }}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {onDeleteCustomPreset && (
        <button
          type="button"
          data-testid="custom-preset-delete"
          aria-label={`Eigenes Modell löschen: ${comp.label}`}
          title="Löschen"
          onClick={() => onDeleteCustomPreset(presetId)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
