'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  Camera,
  Cable,
  Frame,
  Loader2,
  Minimize2,
  MoreHorizontal,
  Package,
  Redo2,
  ScanSearch,
  Search,
  Undo2,
  Wand2,
  Zap,
  Droplets,
  LayoutTemplate,
  Share2,
  ChevronDown,
  Cpu,
} from 'lucide-react';
import type { PlannerBusy, PlannerMenuGroup } from '../hooks/usePlannerActions';
import type { PlannerMenuId } from '../hooks/usePlannerActions';
import { getDomainCapabilities, selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import type { PlanView } from '../../../store/slices/types';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';
import { PlannerMenuGroupList } from './PlannerMenuGroupList';
import { computeTriggerAnchoredPosition, useClampedPopoverPosition } from './useClampedPopoverPosition';
import { useDismissableLayer } from './useDismissableLayer';
import { PLANNER_TEMPLATES } from '../templates';
import { openEblRetrofitWizard } from '../EblRetrofitWizard';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';

/**
 * Werkzeugleiste: die primären Aktionen des Planers, dauerhaft sichtbar.
 *
 * Im Expertenmodus folgt die Reihenfolge der Arbeitsfolge (Bauen → Verdrahten →
 * Ordnen → Prüfen → Ausgeben), Trenner gruppieren die Aktionen. Im geführten
 * Modus zeigt nur die Schrittleiste die nächste Primäraktion; die Werkzeugleiste
 * bleibt auf Verlauf, Ansichtswechsel und Prüfstatus reduziert. Der Akzent bleibt
 * semantisch: Farbe steht für Fehler/Warnung/OK/Auswahl, nicht für Dekor.
 */

export interface PlannerToolbarProps {
  busy: PlannerBusy;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAutoWire: () => void;
  /** Sperrt „Automatisch verbinden“ über den gemeinsamen Fähigkeitsvertrag. */
  autoWireDisabled?: boolean;
  onCheck: () => void;
  onBom: () => void;
  isKabelplanOpen?: boolean;
  onToggleKabelplan?: () => void;
  onExport: () => void;
  /** Sperrt den Bildexport über den gemeinsamen Fähigkeitsvertrag. */
  exportDisabled?: boolean;
  /** Kopiert den teilbaren Plan-Link in die Zwischenablage. */
  onShare?: () => void;
  /** Lädt eine Vorlage aus `PLANNER_TEMPLATES`. */
  onLoadTemplate?: (templateId: string) => void;
  /** Öffnet den geführten EBL-Umrüstungs-Assistenten. */
  onOpenEblWizard?: () => void;
  /** Schreibgeschützte Ansicht (`#plan=...&view=ro`): sperrt verändernde Werkzeuge. */
  readOnly?: boolean;
  viewMode: 'electric' | 'water';
  onSelectViewMode: (mode: 'electric' | 'water') => void;
  /** Aktive Elektrik-Darstellungsart (Detailplan, Einlinien, Stromkreise). */
  planView?: PlanView;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  /** Öffnet die schwebende Suche im Plan (`Strg+F`). */
  onSearch?: () => void;
  /** Zeigt an, ob die Plan-Suche aktuell geöffnet ist. */
  isSearchOpen?: boolean;
  /** Überlauf `⋯` — sekundäre Aktionen, gleiche Quelle wie die Menüleiste. */
  overflow: PlannerMenuGroup[];
  openMenu: PlannerMenuId | 'more' | null;
  onOpenMenu: (menu: PlannerMenuId | 'more' | null) => void;
  /** Rechts: Speicherzustand und Prüf-Einstiege (Prüfsiegel, Hinweiszahl). */
  statusArea?: React.ReactNode;
  /** Unter 768 px: der Menü-Knopf am Anfang derselben Zeile. */
  leading?: React.ReactNode;
}

function ToolButton({
  label,
  hint,
  icon: Icon,
  iconClassName,
  onClick,
  disabled,
  testId,
  active,
  visibleLabel,
  showLabel = false,
  className = '',
}: {
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  active?: boolean;
  visibleLabel?: string;
  showLabel?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      {...(testId ? { 'data-testid': testId } : {})}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      data-tooltip={hint ? `${label} (${hint})` : label}
      title={hint ? `${label} (${hint})` : label}
      className={`cad-btn tool-btn ${active ? 'cad-btn--active' : ''} ${showLabel ? 'tool-btn--labeled' : ''} ${className}`}
    >
      <Icon
        className={iconClassName ? `h-4 w-4 shrink-0 ${iconClassName}` : 'h-4 w-4 shrink-0'}
        aria-hidden="true"
      />
      {showLabel && <span className="tool-btn__label">{visibleLabel ?? label}</span>}
    </button>
  );
}

function OverflowMenu({
  groups,
  onClose,
}: {
  groups: PlannerMenuGroup[];
  onClose: (restoreFocus?: boolean) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    focusFirstMenuItem(ref.current);
  }, []);

  useDismissableLayer({
    open: true,
    refs: [() => ref.current?.parentElement ?? null],
    enableEscape: false,
    onDismiss: () => onClose(),
  });

  return (
    <div
      ref={ref}
      /* `planner-toolbar-sheet`: Auf dem Handy hängt die Liste nicht mehr an
         ihrem Auslöser (sie würde bei 320 px rechts aus dem Bild laufen),
         sondern liegt als Blatt über der Fußleiste — vollständig im Bild.
         Ab 768 px bleibt sie das gewohnte Dropdown unter dem Knopf. */
      className="cad-menu planner-toolbar-sheet right-0 left-auto"
      role="menu"
      aria-label="Weitere Aktionen"
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
    >
      <PlannerMenuGroupList groups={groups} onClose={onClose} />
    </div>
  );
}

/**
 * Auffälliger Einstieg „Vorlage laden“ — auch im geführten Modus sichtbar,
 * weil eine volle Zeichenfläche der schnellste Weg aus der Ratlosigkeit
 * einer leeren ist. Die Einträge kommen aus `PLANNER_TEMPLATES` (dieselbe
 * Liste wie Onboarding und Deep-Links).
 */
function TemplateMenuButton({
  onLoadTemplate,
  onOpenEblWizard,
  disabled = false,
  electricOnlyHint = false,
}: {
  onLoadTemplate: (templateId: string) => void;
  onOpenEblWizard?: () => void;
  disabled?: boolean;
  electricOnlyHint?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const isOpen = open && !disabled;
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const close = React.useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  // Die Werkzeugleiste schneidet ihre Kinder an beiden Achsen ab
  // (`overflow: hidden`, `__actions` scrollt waagerecht). Ein Dropdown im
  // Baum war deshalb unsichtbar, obwohl es im DOM stand. Es hängt jetzt am
  // `body`; die Lage kommt aus den gemessenen Koordinaten des Auslösers.
  // Unter 768 px übernimmt `planner-toolbar-sheet` (Blatt über der Fußleiste).
  const place = React.useCallback(() => {
    const trigger = buttonRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const { top, left } = computeTriggerAnchoredPosition({
      triggerRect: trigger.getBoundingClientRect(),
      menuWidth: menu.offsetWidth,
      viewportWidth: window.innerWidth,
    });
    menu.style.setProperty('--planner-template-top', `${top}px`);
    menu.style.setProperty('--planner-template-left', `${left}px`);
  }, []);

  useClampedPopoverPosition({ open: isOpen, onPosition: place, observeScroll: true });

  React.useEffect(() => {
    if (isOpen) focusFirstMenuItem(menuRef.current);
  }, [isOpen]);

  useDismissableLayer({
    open: isOpen,
    refs: [menuRef, buttonRef],
    enableEscape: false,
    onDismiss: () => setOpen(false),
  });

  const tooltip = electricOnlyHint
    ? 'Nur im Elektrikplan verfügbar — Wasserpläne werden frei gezeichnet'
    : 'Fertiges Setup laden und anpassen';

  return (
    <div className="relative">
      {/* Nur EIN gefüllter Akzentknopf pro Ansicht (Designkonzept 2026-12,
          §2.2): Der steht auf „Automatisch verbinden“ — der Aktion, die den
          Plan verändert. „Vorlage laden“ ist ein Einstieg, kein Eingriff und
          trägt deshalb die Umriss-Variante. Der Name des Knopfes, das Menü und
          die Testkennung bleiben unverändert. */}
      <button
        ref={buttonRef}
        type="button"
        data-testid="action-templates"
        aria-label={electricOnlyHint ? 'Vorlage laden — nur im Elektrikplan verfügbar' : 'Vorlage laden'}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? 'planner-template-menu' : undefined}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((value) => !value);
        }}
        className="cad-btn cad-btn--line"
        data-tooltip={tooltip}
        title={tooltip}
      >
        <LayoutTemplate className="h-4 w-4" aria-hidden="true" />
        <span className="tb-label tb-label--kurz">Vorlage</span>
        <span className="tb-label tb-label--mittel">Vorlage laden</span>
        <ChevronDown className="cad-template-chevron h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id="planner-template-menu"
            className="cad-menu planner-toolbar-sheet planner-template-sheet right-auto left-0"
            role="menu"
            aria-label="Vorlage laden"
            onKeyDown={(event) => handleMenuKeyDown(event, close)}
            onBlur={(event) => {
              if (!menuRef.current?.contains(event.relatedTarget as Node | null)) close();
            }}
          >
            <p className="cad-menu__label" role="presentation">
              Fertiges Setup als Startpunkt
            </p>
            {PLANNER_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                role="menuitem"
                data-testid={`toolbar-template-${template.id}`}
                onClick={() => {
                  onLoadTemplate(template.id);
                  close(true);
                }}
                className="cad-menu__item"
              >
                <LayoutTemplate className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1 truncate">{template.label}</span>
              </button>
            ))}
            <div className="cad-menu__sep" role="separator" />
            <button
              type="button"
              role="menuitem"
              data-testid="toolbar-template-ebl-wizard"
              onClick={() => {
                close(false);
                if (onOpenEblWizard) {
                  onOpenEblWizard();
                } else {
                  openEblRetrofitWizard();
                }
              }}
              className="cad-menu__item"
            >
              <Cpu className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="flex-1 truncate font-medium">EBL-Umrüstung planen</span>
            </button>
            <Link
              href="/beispiele/"
              role="menuitem"
              className="cad-menu__item"
              data-testid="toolbar-template-examples"
            >
              Alle Beispiele ansehen
            </Link>
          </div>,
          document.body
        )}
    </div>
  );
}

function AutoWireButton({
  busy,
  viewMode,
  planView = 'detail',
  onAutoWire,
  disabled = false,
  className = '',
}: {
  busy: PlannerBusy;
  viewMode: 'electric' | 'water';
  planView?: PlanView;
  onAutoWire: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const water = viewMode === 'water';
  const singleLine = !water && planView === 'single-line';
  const tooltip = water
    ? 'Nur im Elektrikplan — Wasserleitungen verbindest du von Hand'
    : singleLine
      ? 'Nur im Detailplan verfügbar'
      : 'Vorschlag berechnen, prüfen und erst nach Bestätigung übernehmen';
  const ariaLabel = water
    ? 'Automatisch verbinden — nur im Elektrikplan verfügbar'
    : singleLine
      ? 'Automatisch verbinden — nur im Detailplan verfügbar'
      : 'Automatisch verbinden';
  return (
    <button
      type="button"
      data-testid="action-autowire"
      onClick={onAutoWire}
      disabled={disabled || busy !== null}
      // WCAG 2.5.3 („Label in Name"): Der zugängliche Name enthält die
      // sichtbare Beschriftung. Kanonischer Name ist „Automatisch verbinden"
      // (Spezifikation §16.2) — „Auto“, „Auto-verbinden“ und „Vorschlag
      // prüfen“ sind als sichtbare Namen verworfen. Der Review-Dialog erklärt
      // den Vorschlag selbst, der Knopf muss ihn nicht vorwegnehmen.
      aria-label={ariaLabel}
      className={`cad-btn cad-btn--primary min-h-11 shrink-0 whitespace-nowrap ${className}`}
      data-tooltip={tooltip}
      title={tooltip}
    >
      {busy === 'wire' ? (
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : (
        <Wand2 className="h-4 w-4" aria-hidden="true" />
      )}
      <span className="tb-label tb-label--kurz">Auto</span>
      <span className="tb-label tb-label--mittel">Automatisch verbinden</span>
      <span className="tb-label tb-label--lang">Automatisch verbinden</span>
    </button>
  );
}

export function PlannerToolbar({
  busy,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAutoWire,
  autoWireDisabled = false,
  onCheck,
  onBom,
  isKabelplanOpen = false,
  onToggleKabelplan,
  onExport,
  exportDisabled = false,
  onShare,
  onLoadTemplate,
  onOpenEblWizard,
  readOnly = false,
  viewMode,
  onSelectViewMode,
  planView = 'detail',
  focusMode,
  onToggleFocusMode,
  onSearch,
  isSearchOpen = false,
  overflow,
  openMenu,
  onOpenMenu,
  statusArea,
  leading,
}: PlannerToolbarProps) {
  const capabilities = selectPlannerCapabilities({
    readOnlyShare: readOnly,
    viewMode,
    planView,
  });
  const domainCapabilities = getDomainCapabilities(viewMode);
  const handleSearch = React.useCallback(() => {
    if (onSearch) {
      onSearch();
      return;
    }
    window.dispatchEvent(
      new CustomEvent(isSearchOpen ? CLOSE_CANVAS_SEARCH_EVENT : OPEN_CANVAS_SEARCH_EVENT)
    );
  }, [isSearchOpen, onSearch]);
  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const closeMore = React.useCallback(
    (restoreFocus = false) => {
      onOpenMenu(null);
      if (restoreFocus) moreButtonRef.current?.focus();
    },
    [onOpenMenu]
  );

  return (
    <div className="cad-toolbar" role="toolbar" aria-label="Werkzeuge" data-testid="planner-toolbar">
      {/*
        Zwei Zonen statt einer Scroll-Fläche (M12):
        `__actions` darf waagerecht durchlaufen, `__status` wird nie
        weggescrollt. Vorher lagen Verlauf, Ausgabe und Statuschips im selben
        Scrollbereich: Bei 320 px war der Inhalt 356 px breit, das `⋯`-Menü
        stand unsichtbar rechts außerhalb — sekundäre Aktionen waren damit
        unerreichbar, und die Leiste scrollte zusätzlich senkrecht (60 px Inhalt
        in 44 px Höhe), sodass Knöpfe abgeschnitten wirkten.
      */}
      <div className="cad-toolbar__actions">
        {leading}
        <div className="cad-toolbar__group">
          <ToolButton
            label="Rückgängig"
            hint="Strg+Z"
            icon={Undo2}
            onClick={onUndo}
            disabled={readOnly || !canUndo}
            testId="toolbar-undo"
            className="cad-toolbar__desktop-tool hidden md:inline-flex"
          />
          <ToolButton
            label="Wiederholen"
            hint="Strg+Y"
            icon={Redo2}
            onClick={onRedo}
            disabled={readOnly || !canRedo}
            testId="toolbar-redo"
            className="cad-toolbar__desktop-tool hidden md:inline-flex"
          />
        </div>

        {/* Vorlagen und Teilen: Einstieg (volle Fläche statt leerer) und
          Ausgang (Plan ins Forum). */}
        {(onLoadTemplate || onShare) && (
          <>
            <span className="cad-toolbar__sep" aria-hidden="true" />
            <div className="cad-toolbar__group">
              {onLoadTemplate && (
                <TemplateMenuButton
                  onLoadTemplate={onLoadTemplate}
                  onOpenEblWizard={onOpenEblWizard}
                  disabled={readOnly || !domainCapabilities.canLoadTemplates}
                  electricOnlyHint={!domainCapabilities.canLoadTemplates}
                />
              )}
              {onShare && (
                <ToolButton
                  label="Teilen: Link zum Plan kopieren"
                  visibleLabel="Teilen"
                  showLabel
                  hint="Nur-Lese-Link & Forum-Markdown (ohne Konto)"
                  icon={Share2}
                  onClick={onShare}
                  testId="action-share"
                />
              )}
            </div>
          </>
        )}

        {/* Nutzer-Rückmeldung 2026-11-06: Im geführten Modus war dieser Knopf
            per `.cad-autowire-phone` auf Desktop ausgeblendet, und die
            Schrittleiste war der einzige Zugang. Die Leiste ist entfallen;
            die Aktionen stehen jetzt immer direkt in der Werkzeugleiste. */}
        <span className="cad-toolbar__sep cad-toolbar__desktop-sep" aria-hidden="true" />

        <div className="cad-toolbar__group">
          {/*
                GENAU EIN Automatik-Einstieg in der Leiste (Nutzer-Rückmeldung
                2026-10-26: „Knöpfe, die doppelt sind, wie Optimieren und
                dieser andere Automatik-Knopf“).

                Vorher standen hier drei Aktionen, die den Plan von selbst
                verändern: „Vorschlag prüfen“, „Plan automatisch ordnen“ (ab
                1024 px, ab 1024–1279 px nur als Raster-Symbol ohne Text) und
                rechts im Statusfeld „Kabel optimieren“ — für den Nutzer zwei
                bis drei gleichrangige Automatiken ohne erkennbare Reihenfolge.
                Sichtbar bleibt die Primäraktion; die
                nachgelagerten Schritte (Ordnen, Kabel optimieren) stehen
                gemeinsam in der Menügruppe „Automatik“
                (`usePlannerActions.menus.werkzeuge`) und sind damit über
                Menüleiste → Werkzeuge UND `⋯` erreichbar.
              */}
          <AutoWireButton
            busy={busy}
            viewMode={viewMode}
            planView={planView}
            onAutoWire={onAutoWire}
            disabled={autoWireDisabled || !capabilities.canEditDetailTopology}
          />
        </div>

        <span className="cad-toolbar__sep cad-toolbar__desktop-group-sep" aria-hidden="true" />

        <div className="cad-toolbar__group cad-toolbar__desktop-group">
          <ToolButton
            label="Prüfung"
            visibleLabel="Prüfung"
            showLabel
            hint="Befunde und Empfehlungen"
            icon={ScanSearch}
            onClick={onCheck}
            testId="action-check"
          />
          <ToolButton
            label="Stückliste"
            visibleLabel="Stückliste"
            showLabel
            hint="Bauteile und Leitungen"
            icon={Package}
            onClick={onBom}
          />
          {onToggleKabelplan && (
            <ToolButton
              label={
                !domainCapabilities.hasKabelplan ? 'Kabelplan — nur im Elektrikplan verfügbar' : 'Kabelplan'
              }
              visibleLabel="Kabelplan"
              showLabel
              hint="Leitungsliste, Querschnitte und Kabelschuhe"
              icon={Cable}
              active={isKabelplanOpen && domainCapabilities.hasKabelplan}
              disabled={!domainCapabilities.hasKabelplan}
              onClick={onToggleKabelplan}
              testId="action-kabelplan"
            />
          )}
          <ToolButton
            label={
              viewMode === 'electric' && planView === 'circuits'
                ? 'Export — Bildexport erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien)'
                : 'Export: Plan als Bild exportieren'
            }
            visibleLabel="Export"
            showLabel
            hint={
              viewMode === 'electric' && planView === 'circuits'
                ? 'Nur in Schaltplan-Ansicht verfügbar'
                : undefined
            }
            icon={busy === 'export' ? Loader2 : Camera}
            iconClassName={busy === 'export' ? 'animate-spin motion-reduce:animate-none' : undefined}
            disabled={
              exportDisabled || busy === 'export' || (viewMode === 'electric' && planView === 'circuits')
            }
            onClick={onExport}
            testId="action-export"
          />
        </div>

        <span className="cad-toolbar__sep cad-toolbar__desktop-group-sep" aria-hidden="true" />
      </div>

      {/* Rechts festgenagelt: Status und der Zugang zu allen sekundären
          Aktionen. Dieses Feld kennt kein `overflow-x` — es bleibt sichtbar.
          Der Bereichswechsel liegt aus demselben Grund hier: Am Ende der
          scrollenden Aktionsgruppe verschwand „Wasser“ bei 768 px hinter dem
          Speicherzustand (gemessen: Tab 373–417, Statusfeld ab 280). */}
      <div className="cad-toolbar__status" data-testid="planner-toolbar-status">
        <div
          className="cad-toolbar__views hidden items-center gap-0.5 md:flex"
          role="tablist"
          aria-label="Planbereich wählen"
        >
          {/* Symbole plus Beschriftung ab 1024 px (`lg`): Die Beschriftung
              bleibt im DOM auf jeder Breite, wie der Komponententest
              (`getByText('Elektrik')`) sie verlangt. */}
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'electric'}
            aria-label="Elektrik: Elektrikplan anzeigen"
            title="Elektrikplan anzeigen"
            data-testid="viewmode-electric"
            onClick={() => onSelectViewMode('electric')}
            className={`cad-btn ${viewMode === 'electric' ? 'cad-btn--active' : ''}`}
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">Elektrik</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'water'}
            aria-label="Wasser: Wasserplan anzeigen"
            title="Wasserplan anzeigen"
            data-testid="viewmode-water"
            onClick={() => onSelectViewMode('water')}
            className={`cad-btn ${viewMode === 'water' ? 'cad-btn--active' : ''}`}
          >
            <Droplets className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">Wasser</span>
          </button>
        </div>
        {statusArea}
        <ToolButton
          label="Im Plan suchen"
          hint="Strg+F"
          icon={Search}
          onClick={handleSearch}
          active={isSearchOpen}
          testId="action-search"
          className="hidden lg:inline-flex"
        />
        <ToolButton
          label={focusMode ? 'Fokusmodus verlassen' : 'Vollbild (Fokusmodus)'}
          icon={focusMode ? Minimize2 : Frame}
          onClick={onToggleFocusMode}
          active={focusMode}
          testId="action-focus-mode"
          className="cad-toolbar__desktop-tool hidden md:inline-flex"
        />
        <div
          className="relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeMore();
          }}
        >
          <button
            ref={moreButtonRef}
            type="button"
            data-testid="action-more"
            aria-label="Weitere Aktionen"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'more'}
            onClick={() => onOpenMenu(openMenu === 'more' ? null : 'more')}
            className={`cad-btn tool-btn min-h-11 min-w-11 shrink-0 justify-center ${openMenu === 'more' ? 'cad-btn--active' : ''}`}
            data-tooltip="Weitere Aktionen"
            title="Weitere Aktionen"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          {openMenu === 'more' && <OverflowMenu groups={overflow} onClose={closeMore} />}
        </div>
      </div>
    </div>
  );
}
