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
  Undo2,
  Wand2,
  Zap,
  Droplets,
  LayoutTemplate,
  Share2,
  ChevronDown,
} from 'lucide-react';
import type { PlannerBusy, PlannerMenuGroup } from '../hooks/usePlannerActions';
import type { PlannerMenuId } from '../hooks/usePlannerActions';
import { getDomainCapabilities } from '../../../store/plannerCapabilities';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';
import { PLANNER_TEMPLATES } from '../templates';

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
  onCheck: () => void;
  onBom: () => void;
  isKabelplanOpen?: boolean;
  onToggleKabelplan?: () => void;
  onExport: () => void;
  /** Plan enthält keine Bauteile in der aktiven Ansicht — sperrt den Bildexport. */
  isEmpty?: boolean;
  /** Kopiert den teilbaren Plan-Link in die Zwischenablage. */
  onShare?: () => void;
  /** Lädt eine Vorlage aus `PLANNER_TEMPLATES`. */
  onLoadTemplate?: (templateId: string) => void;
  /** Schreibgeschützte Ansicht (`#plan=...&view=ro`): sperrt verändernde Werkzeuge. */
  readOnly?: boolean;
  viewMode: 'electric' | 'water';
  onSelectViewMode: (mode: 'electric' | 'water') => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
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
    const onPointerDown = (event: MouseEvent) => {
      const menuRegion = ref.current?.parentElement;
      if (menuRegion && !menuRegion.contains(event.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose]);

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
      {groups
        .filter((group) => group.items.length > 0)
        .map((group, index) => (
          <React.Fragment key={group.label ?? `g${index}`}>
            {index > 0 && <div className="cad-menu__sep" role="separator" />}
            {group.label && (
              <p className="cad-menu__label" role="presentation">
                {group.label}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const checkable = item.checked !== undefined;
              return (
                <button
                  key={item.label}
                  type="button"
                  role={checkable ? 'menuitemcheckbox' : 'menuitem'}
                  aria-checked={checkable ? item.checked : undefined}
                  {...(item.testId ? { 'data-testid': item.testId } : {})}
                  disabled={item.disabled}
                  onClick={() => {
                    item.run();
                    onClose(true);
                  }}
                  className={`cad-menu__item ${item.danger ? 'text-destructive' : ''}`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-left whitespace-normal">{item.label}</span>
                  {item.checked && (
                    <span className="cad-menu__check" aria-hidden="true">
                      ◆
                    </span>
                  )}
                  {item.hint && <span className="cad-menu__hint">{item.hint}</span>}
                </button>
              );
            })}
          </React.Fragment>
        ))}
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
  disabled = false,
  electricOnlyHint = false,
}: {
  onLoadTemplate: (templateId: string) => void;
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
  React.useLayoutEffect(() => {
    if (!isOpen) return;
    const place = () => {
      const trigger = buttonRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const rect = trigger.getBoundingClientRect();
      const margin = 8;
      const maxLeft = Math.max(margin, window.innerWidth - menu.offsetWidth - margin);
      menu.style.setProperty('--planner-template-top', `${Math.round(rect.bottom + 4)}px`);
      menu.style.setProperty(
        '--planner-template-left',
        `${Math.round(Math.min(Math.max(rect.left, margin), maxLeft))}px`
      );
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    focusFirstMenuItem(menuRef.current);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [isOpen]);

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
  onAutoWire,
  disabled = false,
  className = '',
}: {
  busy: PlannerBusy;
  viewMode: 'electric' | 'water';
  onAutoWire: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const water = viewMode === 'water';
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
      aria-label={water ? 'Automatisch verbinden — nur im Elektrikplan verfügbar' : 'Automatisch verbinden'}
      className={`cad-btn cad-btn--primary min-h-11 shrink-0 whitespace-nowrap ${className}`}
      data-tooltip={
        water
          ? 'Nur im Elektrikplan — Wasserleitungen verbindest du von Hand'
          : 'Vorschlag berechnen, prüfen und erst nach Bestätigung übernehmen'
      }
      title={
        water
          ? 'Nur im Elektrikplan — Wasserleitungen verbindest du von Hand'
          : 'Vorschlag berechnen, prüfen und erst nach Bestätigung übernehmen'
      }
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
  onCheck,
  onBom,
  isKabelplanOpen = false,
  onToggleKabelplan,
  onExport,
  isEmpty = false,
  onShare,
  onLoadTemplate,
  readOnly = false,
  viewMode,
  onSelectViewMode,
  focusMode,
  onToggleFocusMode,
  overflow,
  openMenu,
  onOpenMenu,
  statusArea,
  leading,
}: PlannerToolbarProps) {
  const domainCapabilities = getDomainCapabilities(viewMode);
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
          <AutoWireButton busy={busy} viewMode={viewMode} onAutoWire={onAutoWire} disabled={readOnly} />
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
            label="Plan als Bild exportieren"
            visibleLabel="Export"
            showLabel
            icon={busy === 'export' ? Loader2 : Camera}
            iconClassName={busy === 'export' ? 'animate-spin motion-reduce:animate-none' : undefined}
            disabled={busy === 'export' || isEmpty}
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
