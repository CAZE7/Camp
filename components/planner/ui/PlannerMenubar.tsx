'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import type { PlannerMenuGroup, PlannerMenuId, PlannerMenus } from '../hooks/usePlannerActions';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';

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
  /** Rechts: Speicherzustand als Text (kein Farb-Badge). */
  status: React.ReactNode;
  /**
   * Unter 768 px übernimmt `PlannerPhoneMenu` die Auslöser. Die Leiste bleibt
   * im DOM (Messung, Status-Text), zeigt aber keine zweite Zeile.
   */
  showMenus?: boolean;
}

const MENU_ORDER: PlannerMenuId[] = ['datei', 'bearbeiten', 'ansicht', 'werkzeuge', 'planung', 'hilfe'];

const MENU_LABELS: Record<PlannerMenuId, string> = {
  datei: 'Datei',
  bearbeiten: 'Bearbeiten',
  ansicht: 'Ansicht',
  werkzeuge: 'Werkzeuge',
  planung: 'Planung',
  hilfe: 'Hilfe',
};

function MenuGroupList({
  groups,
  onClose,
}: {
  groups: PlannerMenuGroup[];
  onClose: (restoreFocus?: boolean) => void;
}) {
  const visibleGroups = groups.filter((group) => group.items.length > 0);
  return (
    <>
      {visibleGroups.map((group, index) => (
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
    </>
  );
}

function MenuDropdown({
  id,
  groups,
  onClose,
}: {
  id: string;
  groups: PlannerMenuGroup[];
  onClose: (restoreFocus?: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Fokus in den ersten Eintrag: Tastaturbedienung ist der Normalfall in
  // technischen Anwendungen (Alt-unabhängig über die Menüleiste erreichbar).
  useEffect(() => {
    focusFirstMenuItem(ref.current);
  }, []);

  // Die Menüs folgen mit ihrer Breite dem Inhalt (globals.css: `width:
  // max-content`), damit lange Hinweise die Beschriftung nicht auf mehrere
  // Zeilen quetschen. Ein Menü am rechten Rand („Werkzeuge“ bei 768 px:
  // 385–918 px) ragt dadurch aus dem Fenster. Es wird nach dem Öffnen so
  // weit nach links geschoben, dass seine rechte Kante im Bild bleibt.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 8;
    const place = () => {
      el.style.transform = '';
      const rect = el.getBoundingClientRect();
      const overflowRight = rect.right - (window.innerWidth - margin);
      if (overflowRight > 0) el.style.transform = `translateX(-${Math.ceil(overflowRight)}px)`;
      const shifted = el.getBoundingClientRect();
      const overflowLeft = margin - shifted.left;
      if (overflowLeft > 0) el.style.transform = `translateX(${Math.ceil(overflowLeft)}px)`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);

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
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
    >
      <MenuGroupList groups={groups} onClose={onClose} />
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
}: {
  menus: PlannerMenus;
  onOpenProjects?: () => void;
  projectsDisabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<PlannerMenuId | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setSection(null);
  }, []);

  useEffect(() => {
    if (!open || !section) return;
    const block = sheetRef.current?.querySelector(`[data-testid="menubar-${section}"]`)?.parentElement;
    block?.scrollIntoView({ block: 'start', inline: 'nearest' });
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
            return (
              <div key={menu} className="planner-phone-menu-sheet__block">
                <button
                  type="button"
                  data-testid={`menubar-${menu}`}
                  aria-expanded={expanded}
                  className="planner-phone-menu-sheet__section"
                  onClick={() => setSection(expanded ? null : menu)}
                >
                  {MENU_LABELS[menu]}
                </button>
                {expanded && (
                  <div role="menu" aria-label={MENU_LABELS[menu]} className="planner-phone-menu-sheet__menu">
                    <MenuGroupList groups={menus[menu]} onClose={close} />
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
  status,
  showMenus = true,
}: PlannerMenubarProps) {
  const baseId = useId();
  const barRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef(new Map<PlannerMenuId, HTMLButtonElement>());
  const closeMenu = useCallback(
    (restoreFocus = false) => {
      const activeMenu = openMenu;
      onOpenMenu(null);
      if (restoreFocus && activeMenu) triggerRefs.current.get(activeMenu)?.focus();
    },
    [openMenu, onOpenMenu]
  );

  // Klick außerhalb schließt, Escape schließt und stellt den Fokus wieder her.
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(event.target as Node)) closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) closeMenu(true);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, closeMenu]);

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
        <div className="cad-menubar__menus" role="menubar" aria-label="Hauptmenü des Planers">
          {onOpenProjects && (
            <button
              type="button"
              role="menuitem"
              aria-haspopup="dialog"
              disabled={projectsDisabled}
              aria-disabled={projectsDisabled || undefined}
              data-testid="menubar-projekte"
              onClick={() => {
                if (projectsDisabled) return;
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
              <div
                key={menu}
                className="relative"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeMenu();
                }}
              >
                <button
                  ref={(element) => {
                    if (element) triggerRefs.current.set(menu, element);
                    else triggerRefs.current.delete(menu);
                  }}
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  aria-controls={`${baseId}-${menu}`}
                  data-open={open ? 'true' : 'false'}
                  data-testid={`menubar-${menu}`}
                  onClick={() => onOpenMenu(open ? null : menu)}
                  className="cad-menubar__item"
                >
                  {MENU_LABELS[menu]}
                </button>
                {open && <MenuDropdown id={`${baseId}-${menu}`} groups={menus[menu]} onClose={closeMenu} />}
              </div>
            );
          })}
        </div>
      )}

      <div className="cad-menubar__status">{status}</div>
    </div>
  );
}
