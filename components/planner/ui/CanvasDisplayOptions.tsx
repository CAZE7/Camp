import { useRef, useState, type CSSProperties } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useMediaQuery } from '../hooks/useMediaCapabilities';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerDetailLevel } from '../../../store/slices/types';
import { DOMAINS, DOMAIN_COLORS, DOMAIN_LABELS, type Domain } from '../utils/domainFilter';
import { useDismissableLayer } from './useDismissableLayer';

/**
 * Breite, ab der die offene Chip-Reihe neben dem Modus-Umschalter Platz hat.
 *
 * Gemessen 2026-11-06 (Sidebar 248 px, Chip-Reihe 698 px, Moduszeile 306 px,
 * Canvas-Abstand 15 px): Der Abstand zwischen rechter Kante der mittigen
 * Moduszeile und linker Kante der rechtsbündigen Chip-Reihe beträgt
 * `Breite/2 - 990` px — bei 1440 px also -270 px, bei 1920 px -30 px, erst ab
 * 1980 px nicht mehr negativ. 2048 px lässt ~34 px Luft.
 *
 * Vorher kaschierte `guidedMode` (Standard `true`) das: Die Reihe blieb immer
 * hinter dem „Ansicht"-Auslöser. Mit dem Entfernen der Schrittleiste fiel der
 * Schutz weg und die Reihe überdeckte die Modusknöpfe (Nachweis:
 * `elementFromPoint` traf einen Chip statt „Physisch"). Die Schwelle richtet
 * sich jetzt nach der gemessenen Geometrie statt nach einem Modus-Flag.
 */
const COMPACT_CANVAS_CONTROLS_QUERY = '(max-width: 2047.98px)';
/** Ab hier dockt der Inspector an und entzieht dem Canvas 288–320 px —
 *  die Chip-Reihe hätte dann trotz breitem Fenster keinen Platz mehr. */
const INSPECTOR_DOCK_QUERY = '(min-width: 1280px)';

type CanvasDisplayOptionsProps = {
  activeDomains: Set<Domain>;
  onToggleDomain: (domain: Domain) => void;
  trunkMode: boolean;
  onToggleTrunkMode: () => void;
  backboneGrouping: boolean;
  onToggleBackboneGrouping: () => void;
  /** Sperrt den Hauptstromkreis-Umschalter (z. B. in der Einlinien-Übersicht). */
  backboneGroupingDisabled?: boolean;
  /** Begründung für den gesperrten Hauptstromkreis-Umschalter (Tooltip & Hinweis). */
  backboneGroupingDisabledReason?: string;
  /** Detailgrad der Bauteilkarten (`overview` = Symbol + Name). */
  detailLevel: PlannerDetailLevel;
  onSelectDetailLevel: (level: PlannerDetailLevel) => void;
  /**
   * `inline` (Standard): die schwebende Chip-Reihe bzw. der „Ansicht“-Auslöser
   * am Canvas. `flow`: die Schalter liegen als aufgeklappter Bereich IM Fluss
   * (Handy-Werkzeugzone, Spezifikation §6.2) — kein `fixed`-Popover, kein
   * zweiter Ebenenstapel über dem Plan.
   */
  variant?: 'inline' | 'flow';
};

/**
 * Detailgrad der Karten.
 *
 * Die Übersichtsstufe blendet die Messwerte aus, lässt die Kartenbox aber
 * unverändert (siehe `app/globals.css`): Die Box ist Routing-Input — eine
 * kleinere Karte verschiebt die Anschlüsse, und der Status-Chip
 * „Routing: n Zwänge“ würde mit der Ansichtsstufe kippen. Der Titel sagt
 * deshalb, was der Schalter wirklich tut, statt eine kleinere Karte zu
 * versprechen (die es aus Routing-Gründen nicht gibt).
 */
const DETAIL_OPTIONS: { level: PlannerDetailLevel; label: string; title: string }[] = [
  {
    level: 'overview',
    label: 'Übersichtlich',
    title: 'Messwerte ausblenden — Kartengröße bleibt (Routing-Stabilität)',
  },
  { level: 'detail', label: 'Mit Werten', title: 'Volle Karte mit Messwerten' },
];

type ToggleButtonProps = {
  pressed: boolean;
  onClick: () => void;
  children: string;
  /** Leitungs-/Akzentfarbe des Chips als CSS-Ton (Token-Variable). */
  tint: string;
  title?: string;
  disabled?: boolean;
  ariaLabel?: string;
};

/**
 * Filter-Chip im 12V-Planer-Stil: flache Panel-Fläche, Status über getönte
 * Fläche + Rand in Leitungsfarbe — nicht über gesättigte Volltonflächen
 * (die dominierten das Canvas und standen im Widerspruch zur Text-Regel
 * „ein Akzent, Ruhe zuerst“). Die Volltonfarbe bleibt als Punkt erhalten.
 */
function ToggleButton({
  pressed,
  onClick,
  children,
  tint,
  title,
  disabled = false,
  ariaLabel,
}: ToggleButtonProps) {
  const style: CSSProperties =
    pressed && !disabled
      ? {
          backgroundColor: `color-mix(in srgb, ${tint} 14%, var(--surface-panel))`,
          borderColor: tint,
          color: 'var(--text-high)',
        }
      : { borderColor: 'var(--rule)', color: 'var(--text-med)' };
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      title={title}
      style={style}
      className="cad-btn min-h-11 gap-1.5 px-3"
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tint }} />
      {children}
    </button>
  );
}

function DisplayToggles({
  activeDomains,
  onToggleDomain,
  trunkMode,
  onToggleTrunkMode,
  backboneGrouping,
  onToggleBackboneGrouping,
  backboneGroupingDisabled = false,
  backboneGroupingDisabledReason,
  detailLevel,
  onSelectDetailLevel,
  compact = false,
}: CanvasDisplayOptionsProps & { compact?: boolean }) {
  const layoutClass = compact ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-1.5';
  const backboneTitle = backboneGroupingDisabled
    ? (backboneGroupingDisabledReason ?? 'Nur im Detailplan verfügbar')
    : 'Rahmen und Label für den Hauptstromkreis ein- oder ausblenden';

  // Im Popover trägt bereits das Panel (id="canvas-display-options-panel")
  // Rolle und Namen — eine zweite benannte Gruppe darin wäre ein duplizierter
  // Accessibility-Name (strict-mode-Verstoß im E2E). Kompakt bleibt die
  // Chips-Gruppe daher ohne eigenes Label.
  return (
    <div className={layoutClass} {...(compact ? {} : { role: 'group', 'aria-label': 'Anzeige und Filter' })}>
      {DOMAINS.map((domain) => (
        <ToggleButton
          key={domain}
          pressed={activeDomains.has(domain)}
          onClick={() => onToggleDomain(domain)}
          tint={DOMAIN_COLORS[domain]}
          title={`Domäne ${DOMAIN_LABELS[domain]} ein- oder ausblenden`}
        >
          {DOMAIN_LABELS[domain]}
        </ToggleButton>
      ))}
      <ToggleButton
        pressed={trunkMode}
        onClick={onToggleTrunkMode}
        tint="var(--wire-ac)"
        title="Hauptrouten (Batterie → Sicherungskasten → Verteilung) hervorheben"
      >
        Trassen
      </ToggleButton>
      <ToggleButton
        pressed={backboneGrouping}
        disabled={backboneGroupingDisabled}
        onClick={onToggleBackboneGrouping}
        tint="var(--oxide)"
        title={backboneTitle}
        ariaLabel={backboneGroupingDisabled ? `Hauptstromkreis — ${backboneTitle}` : undefined}
      >
        Hauptstromkreis
      </ToggleButton>
      {compact && backboneGroupingDisabled && (
        <p data-testid="backbone-grouping-disabled-note" className="col-span-2 text-xs text-muted-foreground">
          Hauptstromkreis: {backboneTitle}
        </p>
      )}

      {/* Detailgrad (UX-Reset 2026-09 / RECHERCHE C1): Bei 30–50 Bauteilen ist
          die volle Karte das größte Lesbarkeitsproblem. Der Schalter ist
          bewusst NUTZERGESTEUERT — M8-1 hat zoom-automatische Stufen entfernt,
          weil beim Zoomen umschlagende Karten desorientieren. */}
      <div
        role="group"
        aria-label="Detailgrad der Bauteile"
        className={compact ? 'col-span-2 flex gap-2' : 'flex w-full gap-1.5'}
      >
        {DETAIL_OPTIONS.map((option) => (
          <button
            key={option.level}
            type="button"
            data-testid={`detail-level-${option.level}`}
            aria-pressed={detailLevel === option.level}
            onClick={() => onSelectDetailLevel(option.level)}
            title={option.title}
            className={`cad-btn min-h-11 flex-1 justify-center ${detailLevel === option.level ? 'cad-btn--active' : ''}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Keeps five persistent display toggles out of the way on a phone or a narrow
 * tablet canvas. The former always-visible chip row covered the canvas hint at
 * 768 px and offered 28 px targets. A labelled 44 px trigger now opens the
 * same controls as an intentional, thumb-friendly popover.
 */
export function CanvasDisplayOptions(props: CanvasDisplayOptionsProps) {
  if (props.variant === 'flow') {
    return (
      <div className="border border-rule-strong bg-surface-panel p-2">
        <DisplayToggles {...props} compact />
      </div>
    );
  }
  return <CanvasDisplayOptionsInline {...props} />;
}

function CanvasDisplayOptionsInline(props: CanvasDisplayOptionsProps) {
  const compactViewport = useMediaQuery(COMPACT_CANVAS_CONTROLS_QUERY);
  const inspectorDocked = usePlannerStore((state) => state.isInspectorOpen);
  const dockBreakpoint = useMediaQuery(INSPECTOR_DOCK_QUERY);
  /**
   * Domänen-Filter, Trassen und Hauptstromkreis liegen hinter dem
   * „Ansicht"-Auslöser, solange die offene Reihe die mittige Moduszeile
   * überdecken würde oder der angedockte Inspector den Canvas verengt —
   * dieselben Schalter, ein bewusster Klick. Auf breitem Canvas bleibt die
   * Chip-Reihe direkt erreichbar.
   */
  const compact = compactViewport || (dockBreakpoint && inspectorDocked);
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeAndRestoreFocus = () => {
    setOpen(false);
    const trigger = triggerRef.current;
    if (trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  };

  // AUDIT T1 (react-hooks/set-state-in-effect): „Kein Kompakt-Modus -> kein
  // Popover“ zur Render-Zeit statt in einem zweiten Commit.
  const [syncedCompact, setSyncedCompact] = useState(compact);
  if (syncedCompact !== compact) {
    setSyncedCompact(compact);
    if (!compact) setOpen(false);
  }

  useDismissableLayer({
    open,
    refs: [popoverRef],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    returnFocusTo: triggerRef,
    ignoreWhenModalOpen: true,
    onDismiss: () => setOpen(false),
  });

  if (!compact) {
    return (
      <div className="border border-rule-strong bg-surface-panel p-1">
        <DisplayToggles {...props} />
      </div>
    );
  }

  return (
    <div ref={popoverRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="canvas-display-options"
        aria-expanded={open}
        aria-controls="canvas-display-options-panel"
        onClick={() => setOpen((value) => !value)}
        className="cad-btn cad-btn--line min-h-11 gap-2 px-3 text-sm"
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        Darstellung
      </button>

      {open && (
        <div
          id="canvas-display-options-panel"
          role="group"
          aria-label="Anzeige und Filter"
          // Nachtest Handy-Audit: Im Querformat (375 px hoch) lief das
          // Popover bis y=552 aus dem Bild — als Dropdown unter dem Knopf
          // ist nach unten schlicht kein Platz. Unterhalb von lg hängt es
          // deshalb wie Warnzentrale/Prüfbericht als Blatt am Fenster
          // (über der unteren Navigation, Höhe fenstergebunden); ab lg
          // bleibt es das Dropdown am Knopf.
          // Unterkante 9.5rem wie bei der Warnzentrale: Darunter schwebt
          // mobil die Undo-Leiste (bottom-20, `z-chrome` in eigenem Kontext) und
          // fing sonst die Klicks auf die untersten Optionen ab — im
          // E2E-Audit als „intercepts pointer events“ gemessen.
          className="fixed inset-x-2 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-popover max-h-[min(62dvh,calc(100dvh-13rem))] overflow-y-auto overscroll-contain border border-rule-strong bg-surface-raised p-3 lg:absolute lg:inset-x-auto lg:top-full lg:right-0 lg:bottom-auto lg:mt-2 lg:max-h-[calc(100dvh-7.5rem)] lg:w-[min(20rem,calc(100vw-1rem))]"
        >
          <div className="mb-2 flex min-h-11 items-center justify-between gap-3 border-b border-border pb-2">
            <div>
              <p className="panel-title">Planansicht</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Filter und Hervorhebungen</p>
            </div>
            <button
              type="button"
              onClick={closeAndRestoreFocus}
              className="cad-btn h-11 w-11 shrink-0 justify-center"
              aria-label="Ansichtsoptionen schließen"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          {/* Nachtest N8: Nach der Detail-Wahl blieb das Popover offen und
              verdeckte den Prüfung-Tab. Auswahl schließt das Popover. */}
          <DisplayToggles
            {...props}
            compact
            onSelectDetailLevel={(level) => {
              props.onSelectDetailLevel(level);
              closeAndRestoreFocus();
            }}
          />
        </div>
      )}
    </div>
  );
}
