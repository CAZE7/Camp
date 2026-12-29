'use client';

import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { resolvePlannerDisabledReasons } from '../../../store/plannerCapabilities';
import type { PlannerMenuGroup, PlannerMenuId, PlannerMenus } from '../hooks/usePlannerActions';
import {
  focusFirstMenuItem,
  focusLastMenuItem,
  getAdjacentMenubarItem,
  handleMenubarKeyDown,
  handleMenuKeyDown,
} from './menuKeyboard';
import { PlannerMenuGroupList } from './PlannerMenuGroupList';
import { computeHorizontalOverflowShift, useClampedPopoverPosition } from './useClampedPopoverPosition';
import { useDismissableLayer } from './useDismissableLayer';

/**
 * Menüleiste der Planer-Anwendung (klassische Anwendungsstruktur).
 *
 * Sie ist bewusst keine Navigationsleiste einer Webseite: links der Werkzeug-
 * name und das offene Projekt, dann Menüs mit Textlabels, rechts der
 * Speicherzustand. Primäre Aktionen liegen in der Werkzeugleiste darunter,
 * sekundäre in genau diesen Menüs — nicht als Knopfreihe nebeneinander.
 */

export interface PlannerMenubarProps {
  menus: PlannerMenus;
  /** Name des offenen Plans (Kopfzeile zeigt ihn wie ein Dateiname). */
  projectName: string;
  openMenu: PlannerMenuId | null;
  onOpenMenu: (menu: PlannerMenuId | null) => void;
  /** Öffnet das „Projekte“-Modal (Projektbibliothek / Wechsler). */
  onOpenProjects?: () => void;
  /** Deaktiviert den „Projekte“-Einstieg (z. B. im schreibgeschützten Teilen-Modus). */
  projectsDisabled?: boolean;
  /** Deutsche Sperrbegründung für den deaktivierten „Projekte“-Einstieg. */
  projectsDisabledReason?: string;
  /** Rechts: Speicherzustand als Text (kein Farb-Badge). */
  status: React.ReactNode;
  /**
   * Unter 768 px übernimmt `PlannerPhoneMenu` die Auslöser. Die Leiste bleibt
   * im DOM (Messung, Status-Text), zeigt aber keine zweite Zeile.
   */
  showMenus?: boolean;
}

type MenubarTriggerId = 'projekte' | PlannerMenuId;

const MENU_ORDER: PlannerMenuId[] = ['datei', 'bearbeiten', 'ansicht', 'werkzeuge', 'planung', 'hilfe'];

const MENU_LABELS: Record<PlannerMenuId, string> = {
  datei: 'Datei',
  bearbeiten: 'Bearbeiten',
  ansicht: 'Ansicht',
  werkzeuge: 'Werkzeuge',
  planung: 'Planung',
  hilfe: 'Hilfe',
};

function MenuDropdown({
  id,
  groups,
  initialFocus = 'first',
  onClose,
  onNavigateHorizontal,
}: {
  id: string;
  groups: PlannerMenuGroup[];
  initialFocus?: 'first' | 'last';
  onClose: (restoreFocus?: boolean) => void;
  onNavigateHorizontal?: (direction: 'prev' | 'next') => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Fokus in den ersten bzw. letzten Eintrag: Tastaturbedienung ist der Normalfall in
  // technischen Anwendungen (Alt-unabhängig über die Menüleiste erreichbar).
  useEffect(() => {
    if (initialFocus === 'last') {
      focusLastMenuItem(ref.current);
    } else {
      focusFirstMenuItem(ref.current);
    }
  }, [initialFocus]);

  // Die Menüs folgen mit ihrer Breite dem Inhalt (globals.css: `width:
  // max-content`), damit lange Hinweise die Beschriftung nicht auf mehrere
  // Zeilen quetschen. Ein Menü am rechten Rand („Werkzeuge“ bei 768 px:
  // 385–918 px) ragt dadurch aus dem Fenster. Es wird nach dem Öffnen so
  // weit nach links geschoben, dass seine rechte Kante im Bild bleibt.
  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = '';
    const shift = computeHorizontalOverflowShift(el.getBoundingClientRect(), window.innerWidth);
    if (shift !== 0) el.style.transform = `translateX(${shift}px)`;
  }, []);

  useClampedPopoverPosition({ open: true, onPosition: place });

  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label="Menü"
      /* Auf dem Handy als Blatt über der Fußleiste (`planner-menubar-sheet`):
         Der Auslöser steht dort in einer waagerecht scrollenden Reihe, ein
         Dropdown an seinem Rand läge außerhalb des Fensters. */
      className="cad-menu planner-menubar-sheet left-0"
      onKeyDown={(event) =>
        handleMenuKeyDown(
          event,
          onClose,
          onNavigateHorizontal
            ? {
                onArrowLeft: () => onNavigateHorizontal('prev'),
                onArrowRight: () => onNavigateHorizontal('next'),
              }
            : undefined
        )
      }
    >
      <PlannerMenuGroupList groups={groups} onClose={onClose} />
    </div>
  );
}

/**
 * Unter 768 px ersetzt dieser Knopf die Menüleiste. Die sechs Menüs liegen
 * in einem Blatt, nicht in einer zweiten Kopfzeile.
 */
export function PlannerPhoneMenu({
  menus,
  onOpenProjects,
  projectsDisabled = false,
  projectsDisabledReason,
}: {
  menus: PlannerMenus;
  onOpenProjects?: () => void;
  projectsDisabled?: boolean;
  projectsDisabledReason?: string;
}) {
  const projectsTitle = projectsDisabled
    ? (projectsDisabledReason ?? resolvePlannerDisabledReasons({ readOnlyShare: true }).projects)
    : undefined;
  const baseId = useId();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<PlannerMenuId | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sectionTriggerRefs = useRef(new Map<PlannerMenuId, HTMLButtonElement>());
  const sectionMenuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setSection(null);
  }, []);

  const closeSection = useCallback(
    (restoreFocus = false) => {
      const activeSection = section;
      setSection(null);
      if (restoreFocus && activeSection) {
        sectionTriggerRefs.current.get(activeSection)?.focus();
      }
    },
    [section]
  );

  useEffect(() => {
    if (!open || !section) return;
    const block = sheetRef.current?.querySelector(`[data-testid="menubar-${section}"]`)?.parentElement;
    if (typeof block?.scrollIntoView === 'function') {
      block.scrollIntoView({ block: 'start', inline: 'nearest' });
    }
    focusFirstMenuItem(sectionMenuRef.current);
  }, [open, section]);

  return (
    <div className="cad-phone-menu">
      <button
        ref={triggerRef}
        type="button"
        data-testid="phone-menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="phone-menu-sheet"
        className="cad-btn cad-phone-menu__button"
        onClick={() => {
          setOpen((value) => !value);
          setSection(null);
        }}
      >
        <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="cad-phone-menu__label">Menü</span>
      </button>
      <AccessibleDialog
        open={open}
        onClose={close}
        ariaLabel="Menü"
        dialogId="phone-menu-sheet"
        data-testid="phone-menu-sheet"
        unstyledPanel
        hideHeader
        preventScroll
        lockBodyScroll={false}
        backdropClassName="planner-phone-menu-layer"
        backdropButtonClassName="planner-phone-menu-backdrop"
        backdropLabel="Menü zuklappen"
        returnFocusRef={triggerRef}
        panelRef={sheetRef}
        className="planner-phone-menu-sheet focus:outline-none"
      >
        <div className="planner-phone-menu-sheet__header">
          <h2 className="planner-phone-menu-sheet__title">Menü</h2>
          <button
            type="button"
            data-testid="phone-menu-close"
            className="planner-phone-menu-sheet__close"
            aria-label="Menü schließen"
            onClick={close}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="planner-phone-menu-sheet__body">
          {onOpenProjects && (
            <div className="planner-phone-menu-sheet__block">
              <button
                type="button"
                data-testid="phone-menu-projects"
                aria-haspopup="dialog"
                disabled={projectsDisabled}
                aria-disabled={projectsDisabled || undefined}
                title={projectsTitle}
                className="planner-phone-menu-sheet__section"
                onClick={() => {
                  if (projectsDisabled) return;
                  close();
                  onOpenProjects();
                }}
              >
                Projekte
              </button>
            </div>
          )}
          {MENU_ORDER.map((menu) => {
            const expanded = section === menu;
            const sectionMenuId = `${baseId}-phone-${menu}`;
            return (
              <div key={menu} className="planner-phone-menu-sheet__block">
                <button
                  ref={(element) => {
                    if (element) sectionTriggerRefs.current.set(menu, element);
                    else sectionTriggerRefs.current.delete(menu);
                  }}
                  type="button"
                  data-testid={`menubar-${menu}`}
                  aria-expanded={expanded}
                  aria-controls={sectionMenuId}
                  className="planner-phone-menu-sheet__section"
                  onClick={() => setSection(expanded ? null : menu)}
                >
                  {MENU_LABELS[menu]}
                </button>
                {expanded && (
                  <div
                    ref={sectionMenuRef}
                    id={sectionMenuId}
                    role="menu"
                    aria-label={MENU_LABELS[menu]}
                    className="planner-phone-menu-sheet__menu"
                    onKeyDown={(event) => handleMenuKeyDown(event, closeSection)}
                  >
                    <PlannerMenuGroupList groups={menus[menu]} onClose={close} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </AccessibleDialog>
    </div>
  );
}

export function PlannerMenubar({
  menus,
  projectName,
  openMenu,
  onOpenMenu,
  onOpenProjects,
  projectsDisabled = false,
  projectsDisabledReason,
  status,
  showMenus = true,
}: PlannerMenubarProps) {
  const projectsTitle = projectsDisabled
    ? (projectsDisabledReason ?? resolvePlannerDisabledReasons({ readOnlyShare: true }).projects)
    : undefined;
  const baseId = useId();
  const barRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef(new Map<MenubarTriggerId, HTMLButtonElement>());
  const enabledTriggers = useMemo<MenubarTriggerId[]>(
    () => (onOpenProjects && !projectsDisabled ? ['projekte', ...MENU_ORDER] : [...MENU_ORDER]),
    [onOpenProjects, projectsDisabled]
  );
  const [activeTrigger, setActiveTrigger] = useState<MenubarTriggerId>(
    () => openMenu ?? enabledTriggers[0] ?? 'datei'
  );
  const [dropdownInitialFocus, setDropdownInitialFocus] = useState<'first' | 'last'>('first');

  const rovingTrigger: MenubarTriggerId =
    openMenu ?? (enabledTriggers.includes(activeTrigger) ? activeTrigger : (enabledTriggers[0] ?? 'datei'));

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      const activeMenu = openMenu;
      onOpenMenu(null);
      if (restoreFocus && activeMenu) triggerRefs.current.get(activeMenu)?.focus();
    },
    [openMenu, onOpenMenu]
  );

  const openSubmenu = useCallback(
    (menu: PlannerMenuId, initialFocus: 'first' | 'last' = 'first') => {
      setActiveTrigger(menu);
      setDropdownInitialFocus(initialFocus);
      onOpenMenu(menu);
    },
    [onOpenMenu]
  );

  const selectTrigger = useCallback(
    (nextId: MenubarTriggerId, openIfSubmenu: boolean) => {
      setActiveTrigger(nextId);
      if (openIfSubmenu) {
        if (nextId === 'projekte') {
          onOpenMenu(null);
          triggerRefs.current.get('projekte')?.focus();
        } else {
          setDropdownInitialFocus('first');
          onOpenMenu(nextId);
        }
        return;
      }
      triggerRefs.current.get(nextId)?.focus();
    },
    [onOpenMenu]
  );

  const navigateFromDropdown = useCallback(
    (currentMenu: PlannerMenuId, direction: 'prev' | 'next') => {
      const nextId = getAdjacentMenubarItem(enabledTriggers, currentMenu, direction);
      if (!nextId) return;
      selectTrigger(nextId, true);
    },
    [enabledTriggers, selectTrigger]
  );

  const handleTriggerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, triggerId: MenubarTriggerId) => {
      if (
        handleMenubarKeyDown(event, enabledTriggers, triggerId, (nextId) => {
          selectTrigger(nextId, openMenu !== null);
        })
      ) {
        return;
      }

      if (triggerId === 'projekte') return;

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const initialFocus = event.key === 'ArrowUp' ? 'last' : 'first';
        if (openMenu === triggerId) {
          const dropdown = document.getElementById(`${baseId}-${triggerId}`);
          if (initialFocus === 'last') focusLastMenuItem(dropdown);
          else focusFirstMenuItem(dropdown);
          return;
        }
        openSubmenu(triggerId, initialFocus);
      }
    },
    [baseId, enabledTriggers, openMenu, openSubmenu, selectTrigger]
  );

  // Klick außerhalb schließt, Escape schließt und stellt den Fokus wieder her.
  useDismissableLayer({
    open: Boolean(openMenu),
    refs: [barRef],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    respectDefaultPrevented: true,
    ignoreWhenModalOpen: true,
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  });

  return (
    /* `barRef` bleibt auf der Titelleiste: Sie ist der Bezug für „Klick
       außerhalb schließt das Menü" und muss die Dropdowns einschließen. */
    <div ref={barRef} className="cad-menubar">
      {showMenus && (
        <span className="cad-menubar__brand">
          {/* Wortmarke als Weg zurück auf die Website: Die Anwendungsroute
            (`/planer/`) trägt bewusst keine Kopfleiste der Website, weil sie
            der Zeichenfläche Fensterhöhe kosten würde. Der Ausgang liegt dafür
            dort, wo ihn jede Anwendung hat — auf der Marke in der Titelleiste. */}
          <Link href="/" className="cad-menubar__home" title="12V-Planer — zur Startseite">
            12V-Planer
          </Link>
          <span className="cad-menubar__project-name" data-testid="menubar-project-name" title={projectName}>
            {projectName}
          </span>
        </span>
      )}

      {/*
        `role="menubar"` sitzt auf der Menüreihe, nicht auf der ganzen Leiste.
        Eine Menubar darf nur `menuitem` (bzw. `group`) besitzen — Marke und
        Speicherzustand gehören nicht dazu. Lag die Rolle auf dem Rahmen, war
        der Home-Link ein `link`-Kind einer `menubar`: axe meldet das als
        `aria-required-children` mit Impact `critical` (gemessen auf `/planer/`,
        WCAG 1.3.1, alle vier Viewports). Rollen ändern nichts am Layout, die
        CSS-Klassen bleiben dieselben.
      */}
      {showMenus && (
        <div
          className="cad-menubar__menus"
          role="menubar"
          aria-label="Hauptmenü des Planers"
          onBlur={(event) => {
            if (openMenu && !event.currentTarget.contains(event.relatedTarget as Node | null)) closeMenu();
          }}
        >
          {onOpenProjects && (
            <button
              ref={(element) => {
                if (element) triggerRefs.current.set('projekte', element);
                else triggerRefs.current.delete('projekte');
              }}
              type="button"
              role="menuitem"
              tabIndex={rovingTrigger === 'projekte' ? 0 : -1}
              aria-haspopup="dialog"
              disabled={projectsDisabled}
              aria-disabled={projectsDisabled || undefined}
              title={projectsTitle}
              data-testid="menubar-projekte"
              onFocus={() => {
                if (!projectsDisabled) setActiveTrigger('projekte');
              }}
              onKeyDown={(event) => handleTriggerKeyDown(event, 'projekte')}
              onClick={() => {
                if (projectsDisabled) return;
                setActiveTrigger('projekte');
                onOpenMenu(null);
                onOpenProjects();
              }}
              className="cad-menubar__item"
            >
              Projekte
            </button>
          )}
          {MENU_ORDER.map((menu) => {
            const open = openMenu === menu;
            return (
              <div key={menu} className="relative">
                <button
                  ref={(element) => {
                    if (element) triggerRefs.current.set(menu, element);
                    else triggerRefs.current.delete(menu);
                  }}
                  type="button"
                  role="menuitem"
                  tabIndex={rovingTrigger === menu ? 0 : -1}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  aria-controls={`${baseId}-${menu}`}
                  data-open={open ? 'true' : 'false'}
                  data-testid={`menubar-${menu}`}
                  onFocus={() => setActiveTrigger(menu)}
                  onKeyDown={(event) => handleTriggerKeyDown(event, menu)}
                  onClick={() => {
                    if (open) {
                      onOpenMenu(null);
                    } else {
                      openSubmenu(menu, 'first');
                    }
                  }}
                  className="cad-menubar__item"
                >
                  {MENU_LABELS[menu]}
                </button>
                {open && (
                  <MenuDropdown
                    id={`${baseId}-${menu}`}
                    groups={menus[menu]}
                    initialFocus={dropdownInitialFocus}
                    onClose={closeMenu}
                    onNavigateHorizontal={(direction) => navigateFromDropdown(menu, direction)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="cad-menubar__status">{status}</div>
    </div>
  );
}
