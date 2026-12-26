import { useRef } from 'react';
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

  return (
    <button
      ref={rowRef}
      type="button"
      // Stabile Selektoren für die E2E-Tests (docs/E2E-TESTS.md).
      // Der Typ steht als eigenes Attribut, weil dieselbe Komponente auch
      // als Geräte-Vorlage mehrfach vorkommt (z. B. mehrere consumer230v).
      data-testid="sidebar-item"
      data-component-type={comp.type}
      data-component-label={comp.label}
      data-preset-id={comp.presetId}
      data-accent={accent}
      role="option"
      aria-selected={selected}
      className={cn(
        'cad-item touch-manipulation',
        accent === 'device' ? 'text-foreground' : 'text-foreground',
        comp.voltageMismatch && 'opacity-75',
        'lg:cursor-grab'
      )}
      onFocus={onSelect}
      onPointerDown={(event) => {
        // Ein Desktop-Drag verhindert den nativen Fokus. Die Zeile wird
        // deshalb schon am Druckpunkt zur ausgewählten Option; Klick, Touch
        // und Tastatur landen über Fokus bzw. onClick im selben Zustand.
        onSelect?.();
        pressPoint.current = { x: event.clientX, y: event.clientY };
        desktopDragStarted.current = handlePointerDown(event, comp);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          keyboardAddHandled.current = true;
          addAtVisibleCenter(comp, onMobileAdd);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          onNavigate?.(event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
      onClick={(event) => {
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
      }}
      // WCAG 2.5.3: Der Name enthält den sichtbaren Text zusammenhängend und in
      // Lesereihenfolge — „Batterie hinzufügen. …“ riss ihn auseinander.
      aria-label={`Hinzufügen: ${comp.label}. ${meta}`}
      title={`${comp.label}: ${comp.description}`}
    >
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
    </button>
  );
}
