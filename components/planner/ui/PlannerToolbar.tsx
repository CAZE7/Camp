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
  PlugZap,
  Redo2,
  ScanSearch,
  Search,
  Undo2,
  LayoutTemplate,
  Share2,
  ChevronDown,
  Cpu,
} from 'lucide-react';
import type { PlannerBusy, PlannerMenuGroup } from '../hooks/usePlannerActions';
import type { PlannerMenuId } from '../hooks/usePlannerActions';
import {
  getDomainCapabilities,
  resolvePlannerDisabledReasons,
  selectPlannerCapabilities,
  type PlannerDisabledReasons,
} from '../../../store/plannerCapabilities';
import type { PlanView } from '../../../store/slices/types';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';
import { PlannerDomainTablist } from './PlannerDomainTablist';
import { PlannerMenuGroupList } from './PlannerMenuGroupList';
import { computeTriggerAnchoredPosition, useClampedPopoverPosition } from './useClampedPopoverPosition';
import { useDismissableLayer } from './useDismissableLayer';
import { PLANNER_TEMPLATES } from '../templates';
import { openEblRetrofitWizard } from '../utils/modalEvents';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
import { Tooltip, TooltipProvider } from '../../ui/Tooltip';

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
  /** Aufgelöste deutsche Sperrbegründungen aus dem gemeinsamen Fähigkeitsvertrag. */
  disabledReasons?: PlannerDisabledReasons;
  viewMode: 'electric' | 'water';
  onSelectViewMode: (mode: 'electric' | 'water') => void;
  /** ID des zugehörigen `role="tabpanel"`-Containers der Zeichenfläche. */
  domainPanelId?: string;
  /** Meldet die DOM-ID des aktiven Bereichs-Tabs für `aria-labelledby`. */
  onActiveDomainTabIdChange?: (tabId: string | null) => void;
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

function formatDisabledAriaLabel(baseLabel: string, reason: string): string {
  if (reason.startsWith('Nur im Elektrikplan')) {
    return `${baseLabel} — nur im Elektrikplan verfügbar`;
  }
  if (reason === 'Nur im Detailplan verfügbar') {
    return `${baseLabel} — nur im Detailplan verfügbar`;
  }
  return `${baseLabel} — ${reason}`;
}

function ToolButton({
  label,
  hint,
  tooltip: customTooltip,
  icon: Icon,
  iconClassName,
  onClick,
  disabled,
  ariaDisabled = false,
  ariaBusy = false,
  testId,
  active,
  visibleLabel,
  showLabel = false,
  className = '',
}: {
  label: string;
  hint?: string;
  tooltip?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  onClick: () => void;
  disabled?: boolean;
  ariaDisabled?: boolean;
  ariaBusy?: boolean;
  testId?: string;
  active?: boolean;
  visibleLabel?: string;
  showLabel?: boolean;
  className?: string;
}) {
  const resolvedTooltip = customTooltip ?? (hint ? `${label} (${hint})` : label);
  const isAriaDisabled = !disabled && ariaDisabled;
  const isAriaBusy = !disabled && ariaBusy;
  const handleClick = () => {
    if (disabled || isAriaDisabled) return;
    onClick();
  };
  return (
    <Tooltip content={resolvedTooltip} triggerWrapperClassName={className}>
      <button
        type="button"
        {...(testId ? { 'data-testid': testId } : {})}
        onClick={handleClick}
        disabled={disabled}
        aria-disabled={isAriaDisabled ? 'true' : undefined}
        aria-busy={isAriaBusy ? 'true' : undefined}
        aria-label={label}
        aria-pressed={active}
        className={`cad-btn tool-btn ${active ? 'cad-btn--active' : ''} ${showLabel ? 'tool-btn--labeled' : ''} ${className}`}
      >
        <Icon
          className={iconClassName ? `h-4 w-4 shrink-0 ${iconClassName}` : 'h-4 w-4 shrink-0'}
          aria-hidden="true"
        />
        {showLabel && <span className="tool-btn__label">{visibleLabel ?? label}</span>}
      </button>
    </Tooltip>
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
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    ignoreWhenModalOpen: true,
    onDismiss: (reason) => onClose(reason === 'escape'),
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
  disabledReason,
}: {
  onLoadTemplate: (templateId: string) => void;
  onOpenEblWizard?: () => void;
  disabled?: boolean;
  disabledReason?: string;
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
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    ignoreWhenModalOpen: true,
    onDismiss: (reason) => close(reason === 'escape'),
  });

  const tooltip = disabled && disabledReason ? disabledReason : 'Fertiges Setup laden und anpassen';
  const ariaLabel =
    disabled && disabledReason ? formatDisabledAriaLabel('Vorlage laden', disabledReason) : 'Vorlage laden';

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    const nextTarget = event.relatedTarget as Node | null;
    if (menuRef.current?.contains(nextTarget) || buttonRef.current?.contains(nextTarget)) {
      return;
    }
    close();
  };

  return (
    <div className="relative" onBlur={handleBlur}>
      {/* Nur EIN gefüllter Akzentknopf pro Ansicht (Designkonzept 2026-12,
          §2.2): Der steht auf „Automatisch verbinden“ — der Aktion, die den
          Plan verändert. „Vorlage laden“ ist ein Einstieg, kein Eingriff und
          trägt deshalb die Umriss-Variante. Der Name des Knopfes, das Menü und
          die Testkennung bleiben unverändert. */}
      <Tooltip content={tooltip} disabled={isOpen}>
        <button
          ref={buttonRef}
          type="button"
          data-testid="action-templates"
          aria-label={ariaLabel}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-controls={isOpen ? 'planner-template-menu' : undefined}
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setOpen((value) => !value);
          }}
          className="cad-btn cad-btn--line"
        >
          <LayoutTemplate className="h-4 w-4" aria-hidden="true" />
          <span className="tb-label tb-label--kurz">Vorlage</span>
          <span className="tb-label tb-label--mittel">Vorlage laden</span>
          <ChevronDown className="cad-template-chevron h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Tooltip>
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id="planner-template-menu"
            className="cad-menu planner-toolbar-sheet planner-template-sheet right-auto left-0"
            role="menu"
            aria-label="Vorlage laden"
            onKeyDown={(event) => handleMenuKeyDown(event, close)}
          >
            <p className="cad-menu__label" role="presentation">
              Fertiges Setup als Startpunkt
            </p>
            {PLANNER_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                role="menuitem"
                tabIndex={-1}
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
              tabIndex={-1}
              data-testid="toolbar-template-ebl-wizard"
              onClick={() => {
                close(true);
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
              tabIndex={-1}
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
  onAutoWire,
  disabled = false,
  ariaDisabled = false,
  ariaBusy = false,
  disabledReason,
  className = '',
}: {
  busy: PlannerBusy;
  onAutoWire: () => void;
  disabled?: boolean;
  ariaDisabled?: boolean;
  ariaBusy?: boolean;
  disabledReason?: string;
  className?: string;
}) {
  const isAriaDisabled = !disabled && (ariaDisabled || busy !== null);
  const isAriaBusy = !disabled && (ariaBusy || busy !== null);
  const tooltip = disabledReason ?? 'Vorschlag berechnen, prüfen und erst nach Bestätigung übernehmen';
  const ariaLabel = disabledReason
    ? formatDisabledAriaLabel('Automatisch verbinden', disabledReason)
    : 'Automatisch verbinden';
  const handleClick = () => {
    if (disabled || isAriaDisabled) return;
    onAutoWire();
  };
  return (
    <Tooltip content={tooltip} triggerWrapperClassName={`shrink-0 ${className}`}>
      <button
        type="button"
        data-testid="action-autowire"
        onClick={handleClick}
        disabled={disabled}
        aria-disabled={isAriaDisabled ? 'true' : undefined}
        aria-busy={isAriaBusy ? 'true' : undefined}
        // WCAG 2.5.3 („Label in Name"): Der zugängliche Name enthält die
        // sichtbare Beschriftung als ganzes Wort (Technik G208). Kanonischer
        // Name ist „Automatisch verbinden" (Spezifikation §16.2); die kompakte
        // Kurzstufe nutzt „Verbinden" statt „Auto", weil ein bloßes Wortpräfix
        // gegen WCAG 2.5.3 (F96) verstößt. Der Review-Dialog erklärt den
        // Vorschlag selbst, der Knopf muss ihn nicht vorwegnehmen.
        aria-label={ariaLabel}
        className={`cad-btn cad-btn--primary min-h-11 shrink-0 whitespace-nowrap ${className}`}
      >
        {busy === 'wire' ? (
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <PlugZap className="h-4 w-4" aria-hidden="true" />
        )}
        <span className="tb-label tb-label--kurz">Verbinden</span>
        <span className="tb-label tb-label--mittel">Automatisch verbinden</span>
        <span className="tb-label tb-label--lang">Automatisch verbinden</span>
      </button>
    </Tooltip>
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
  disabledReasons,
  viewMode,
  onSelectViewMode,
  domainPanelId,
  onActiveDomainTabIdChange,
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
  const resolvedReasons =
    disabledReasons ??
    resolvePlannerDisabledReasons({
      readOnlyShare: readOnly,
      viewMode,
      planView,
      busy,
      canUndo,
      canRedo,
      hasActiveNodes: !(
        (exportDisabled && busy !== 'export' && !(viewMode === 'electric' && planView === 'circuits')) ||
        (autoWireDisabled && !readOnly && viewMode !== 'water' && planView === 'detail' && busy === null)
      ),
    });
  const isUndoDisabled = readOnly || !canUndo;
  const isRedoDisabled = readOnly || !canRedo;
  const isTemplatesDisabled = readOnly || !domainCapabilities.canLoadTemplates;
  const isAutoWireDisabled = autoWireDisabled || !capabilities.canEditDetailTopology;
  const isAutoWireBusy = !isAutoWireDisabled && busy !== null;
  const isKabelplanDisabled = !domainCapabilities.hasKabelplan;
  const isExportDisabled = exportDisabled || (viewMode === 'electric' && planView === 'circuits');
  const isExportBusy = !isExportDisabled && busy === 'export';
  const isExportUnavailable = isExportDisabled || isExportBusy;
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
    <TooltipProvider>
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
              tooltip={isUndoDisabled ? resolvedReasons.undo : undefined}
              icon={Undo2}
              onClick={onUndo}
              disabled={isUndoDisabled}
              testId="toolbar-undo"
              className="cad-toolbar__desktop-tool hidden md:inline-flex"
            />
            <ToolButton
              label="Wiederholen"
              hint="Strg+Y"
              tooltip={isRedoDisabled ? resolvedReasons.redo : undefined}
              icon={Redo2}
              onClick={onRedo}
              disabled={isRedoDisabled}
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
                    disabled={isTemplatesDisabled}
                    disabledReason={resolvedReasons.templates}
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
              onAutoWire={onAutoWire}
              disabled={isAutoWireDisabled}
              ariaDisabled={isAutoWireBusy}
              ariaBusy={isAutoWireBusy}
              disabledReason={resolvedReasons.autoWire}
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
                  isKabelplanDisabled && resolvedReasons.kabelplan
                    ? formatDisabledAriaLabel('Kabelplan', resolvedReasons.kabelplan)
                    : 'Kabelplan'
                }
                visibleLabel="Kabelplan"
                showLabel
                hint="Leitungsliste, Querschnitte und Kabelschuhe"
                tooltip={isKabelplanDisabled ? resolvedReasons.kabelplan : undefined}
                icon={Cable}
                active={isKabelplanOpen && domainCapabilities.hasKabelplan && planView !== 'circuits'}
                disabled={isKabelplanDisabled}
                onClick={onToggleKabelplan}
                testId="action-kabelplan"
              />
            )}
            <ToolButton
              label={
                isExportUnavailable && resolvedReasons.exportPlan
                  ? formatDisabledAriaLabel('Export', resolvedReasons.exportPlan)
                  : 'Export: Plan als Bild exportieren'
              }
              visibleLabel="Export"
              showLabel
              tooltip={isExportUnavailable ? resolvedReasons.exportPlan : undefined}
              icon={busy === 'export' ? Loader2 : Camera}
              iconClassName={busy === 'export' ? 'animate-spin motion-reduce:animate-none' : undefined}
              disabled={isExportDisabled}
              ariaDisabled={isExportBusy}
              ariaBusy={isExportBusy}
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
          {/* Symbole plus Beschriftung ab 1024 px (`lg`): Die Beschriftung
            bleibt im DOM auf jeder Breite, wie der Komponententest
            (`getByText('Elektrik')`) sie verlangt. */}
          <PlannerDomainTablist
            variant="toolbar"
            viewMode={viewMode}
            onSelectViewMode={onSelectViewMode}
            panelId={domainPanelId}
            onActiveTabIdChange={onActiveDomainTabIdChange}
          />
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
            <Tooltip content="Weitere Aktionen" disabled={openMenu === 'more'}>
              <button
                ref={moreButtonRef}
                type="button"
                data-testid="action-more"
                aria-label="Weitere Aktionen"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'more'}
                onClick={() => onOpenMenu(openMenu === 'more' ? null : 'more')}
                className={`cad-btn tool-btn min-h-11 min-w-11 shrink-0 justify-center ${openMenu === 'more' ? 'cad-btn--active' : ''}`}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
            {openMenu === 'more' && <OverflowMenu groups={overflow} onClose={closeMore} />}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
