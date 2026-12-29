import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerMenuId, PlannerMenus } from '../hooks/usePlannerActions';
import { PLANNER_DISABLED_COPY } from '../../../store/plannerCapabilities';
import { PlannerMenubar, PlannerPhoneMenu } from './PlannerMenubar';

const DummyIcon = ({ className }: { className?: string }) => <span className={className} />;

const menus: PlannerMenus = {
  datei: [
    {
      items: [
        { label: 'Neu', icon: DummyIcon, run: vi.fn() },
        { label: 'Exportieren', icon: DummyIcon, run: vi.fn() },
      ],
    },
  ],
  bearbeiten: [
    {
      items: [
        { label: 'Rückgängig', icon: DummyIcon, run: vi.fn() },
        { label: 'Wiederherstellen', icon: DummyIcon, run: vi.fn() },
      ],
    },
  ],
  ansicht: [
    {
      label: 'Darstellung',
      items: [
        { label: 'Fokusmodus', icon: DummyIcon, run: vi.fn(), checked: true },
        { label: 'Bauteilkatalog', icon: DummyIcon, run: vi.fn(), checked: false },
        { label: 'Ganzen Plan einpassen', icon: DummyIcon, run: vi.fn() },
      ],
    },
  ],
  werkzeuge: [{ items: [{ label: 'Prüfen', icon: DummyIcon, run: vi.fn() }] }],
  planung: [{ items: [{ label: 'Sommer', icon: DummyIcon, run: vi.fn(), checked: true }] }],
  hilfe: [{ items: [{ label: 'Tastaturkürzel', icon: DummyIcon, run: vi.fn() }] }],
};

function StatefulMenubar({
  initialOpenMenu = null,
  onOpenProjects,
  projectsDisabled = false,
}: {
  initialOpenMenu?: PlannerMenuId | null;
  onOpenProjects?: () => void;
  projectsDisabled?: boolean;
}) {
  const [openMenu, setOpenMenu] = useState<PlannerMenuId | null>(initialOpenMenu);
  return (
    <div>
      <PlannerMenubar
        menus={menus}
        projectName="Testplan"
        openMenu={openMenu}
        onOpenMenu={setOpenMenu}
        onOpenProjects={onOpenProjects}
        projectsDisabled={projectsDisabled}
        status={<span>Gespeichert</span>}
      />
      <button type="button" data-testid="outside-button">
        Außerhalb
      </button>
    </div>
  );
}

describe('PlannerMenubar', () => {
  it('exposes menuitemcheckbox with aria-checked, marks group headings as presentation, and navigates all items with arrow keys', () => {
    const onOpenMenu = vi.fn();
    render(
      <PlannerMenubar
        menus={menus}
        projectName="Testplan"
        openMenu="ansicht"
        onOpenMenu={onOpenMenu}
        status={<span>Gespeichert</span>}
      />
    );

    const dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(within(dropdown).getByText('Darstellung')).toHaveAttribute('role', 'presentation');

    const focusMode = within(dropdown).getByRole('menuitemcheckbox', { name: 'Fokusmodus' });
    const catalog = within(dropdown).getByRole('menuitemcheckbox', { name: 'Bauteilkatalog' });
    const fitAll = within(dropdown).getByRole('menuitem', { name: 'Ganzen Plan einpassen' });

    expect(focusMode).toHaveAttribute('aria-checked', 'true');
    expect(catalog).toHaveAttribute('aria-checked', 'false');
    expect(focusMode).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'ArrowDown' });
    expect(catalog).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'ArrowDown' });
    expect(fitAll).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'Escape' });
    expect(onOpenMenu).toHaveBeenCalledWith(null);
    expect(screen.getByTestId('menubar-ansicht')).toHaveFocus();
  });

  it('uses roving tabIndex across all 7 triggers and navigates with ArrowRight, ArrowLeft, Home, and End', () => {
    render(<StatefulMenubar onOpenProjects={vi.fn()} />);

    const menubar = screen.getByRole('menubar', { name: 'Hauptmenü des Planers' });
    const triggers = within(menubar).getAllByRole('menuitem');
    expect(triggers).toHaveLength(7);
    expect(triggers.filter((trigger) => trigger.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(screen.getByTestId('menubar-projekte')).toHaveAttribute('tabindex', '0');

    const projekte = screen.getByTestId('menubar-projekte');
    const datei = screen.getByTestId('menubar-datei');
    const hilfe = screen.getByTestId('menubar-hilfe');

    projekte.focus();
    fireEvent.keyDown(projekte, { key: 'ArrowRight' });
    expect(datei).toHaveFocus();
    expect(datei).toHaveAttribute('tabindex', '0');
    expect(projekte).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(datei, { key: 'End' });
    expect(hilfe).toHaveFocus();
    expect(hilfe).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(hilfe, { key: 'ArrowRight' });
    expect(projekte).toHaveFocus();
    expect(projekte).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(projekte, { key: 'ArrowLeft' });
    expect(hilfe).toHaveFocus();

    fireEvent.keyDown(hilfe, { key: 'Home' });
    expect(projekte).toHaveFocus();
  });

  it('skips disabled Projekte in roving tabIndex and horizontal arrow navigation', () => {
    render(<StatefulMenubar onOpenProjects={vi.fn()} projectsDisabled />);

    const projekte = screen.getByTestId('menubar-projekte');
    const datei = screen.getByTestId('menubar-datei');
    const hilfe = screen.getByTestId('menubar-hilfe');

    expect(projekte).toHaveAttribute('tabindex', '-1');
    expect(datei).toHaveAttribute('tabindex', '0');

    datei.focus();
    fireEvent.keyDown(datei, { key: 'ArrowLeft' });
    expect(hilfe).toHaveFocus();

    fireEvent.keyDown(hilfe, { key: 'ArrowRight' });
    expect(datei).toHaveFocus();

    fireEvent.keyDown(hilfe, { key: 'Home' });
    expect(datei).toHaveFocus();
  });

  it('opens submenus with ArrowDown (first item) and ArrowUp (last item), switches adjacent menus with ArrowLeft/ArrowRight, and closes on blur outside menubar', () => {
    render(<StatefulMenubar onOpenProjects={vi.fn()} />);

    const projekte = screen.getByTestId('menubar-projekte');
    const datei = screen.getByTestId('menubar-datei');
    const ansicht = screen.getByTestId('menubar-ansicht');

    act(() => {
      ansicht.focus();
    });
    fireEvent.keyDown(ansicht, { key: 'ArrowUp' });
    let dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(within(dropdown).getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();

    // Switch right inside open dropdown -> Werkzeuge opens and focuses its first item
    fireEvent.keyDown(dropdown, { key: 'ArrowRight' });
    dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(screen.getByTestId('menubar-werkzeuge')).toHaveAttribute('aria-expanded', 'true');
    expect(within(dropdown).getByRole('menuitem', { name: 'Prüfen' })).toHaveFocus();

    // Switch left from Datei -> closes dropdown and focuses Projekte
    fireEvent.keyDown(dropdown, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();

    act(() => {
      datei.focus();
    });
    fireEvent.keyDown(datei, { key: 'ArrowDown' });
    dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(within(dropdown).getByRole('menuitem', { name: 'Neu' })).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'ArrowRight' });
    dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(screen.getByTestId('menubar-bearbeiten')).toHaveAttribute('aria-expanded', 'true');
    expect(within(dropdown).getByRole('menuitem', { name: 'Rückgängig' })).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'ArrowLeft' });
    dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(screen.getByTestId('menubar-datei')).toHaveAttribute('aria-expanded', 'true');
    expect(within(dropdown).getByRole('menuitem', { name: 'Neu' })).toHaveFocus();

    fireEvent.keyDown(dropdown, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
    expect(projekte).toHaveFocus();

    // Blur outside the menubar closes an open menu
    act(() => {
      datei.focus();
    });
    fireEvent.keyDown(datei, { key: 'ArrowDown' });
    expect(screen.getByRole('menu', { name: 'Menü' })).toBeInTheDocument();
    fireEvent.blur(screen.getByRole('menubar', { name: 'Hauptmenü des Planers' }), {
      relatedTarget: screen.getByTestId('outside-button'),
    });
    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
  });

  it('wires aria-controls, arrow navigation, and Escape section dismissal in PlannerPhoneMenu without closing the sheet', () => {
    render(<PlannerPhoneMenu menus={menus} onOpenProjects={vi.fn()} />);

    fireEvent.click(screen.getByTestId('phone-menu'));
    const sheet = screen.getByTestId('phone-menu-sheet');
    const ansichtSection = within(sheet).getByTestId('menubar-ansicht');
    const controlsId = ansichtSection.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(ansichtSection).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(ansichtSection);
    expect(ansichtSection).toHaveAttribute('aria-expanded', 'true');

    const sectionMenu = within(sheet).getByRole('menu', { name: 'Ansicht' });
    expect(sectionMenu).toHaveAttribute('id', controlsId!);

    const focusMode = within(sectionMenu).getByRole('menuitemcheckbox', { name: 'Fokusmodus' });
    const catalog = within(sectionMenu).getByRole('menuitemcheckbox', { name: 'Bauteilkatalog' });
    const fitAll = within(sectionMenu).getByRole('menuitem', { name: 'Ganzen Plan einpassen' });

    expect(focusMode).toHaveFocus();

    fireEvent.keyDown(sectionMenu, { key: 'ArrowDown' });
    expect(catalog).toHaveFocus();

    fireEvent.keyDown(sectionMenu, { key: 'End' });
    expect(fitAll).toHaveFocus();

    fireEvent.keyDown(sectionMenu, { key: 'Home' });
    expect(focusMode).toHaveFocus();

    fireEvent.keyDown(sectionMenu, { key: 'Escape' });
    expect(within(sheet).queryByRole('menu', { name: 'Ansicht' })).not.toBeInTheDocument();
    expect(screen.getByTestId('phone-menu-sheet')).toBeInTheDocument();
    expect(ansichtSection).toHaveAttribute('aria-expanded', 'false');
    expect(ansichtSection).toHaveFocus();
  });

  it('disables the Projekte trigger in PlannerMenubar and PlannerPhoneMenu when projectsDisabled is true', () => {
    const onOpenProjects = vi.fn();
    render(
      <>
        <PlannerMenubar
          menus={menus}
          projectName="Testplan"
          openMenu={null}
          onOpenMenu={vi.fn()}
          onOpenProjects={onOpenProjects}
          projectsDisabled
          status={<span>Gespeichert</span>}
        />
        <PlannerPhoneMenu menus={menus} onOpenProjects={onOpenProjects} projectsDisabled />
      </>
    );

    const desktopProjects = screen.getByTestId('menubar-projekte');
    expect(desktopProjects).toBeDisabled();
    expect(desktopProjects).toHaveAttribute('aria-disabled', 'true');
    expect(desktopProjects).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
    fireEvent.click(desktopProjects);
    expect(onOpenProjects).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('phone-menu'));
    const phoneProjects = screen.getByTestId('phone-menu-projects');
    expect(phoneProjects).toBeDisabled();
    expect(phoneProjects).toHaveAttribute('aria-disabled', 'true');
    expect(phoneProjects).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
    fireEvent.click(phoneProjects);
    expect(onOpenProjects).not.toHaveBeenCalled();
  });

  it('uses an explicit projectsDisabledReason when provided and omits title when Projekte is enabled', () => {
    const customReason = 'Schreibgeschützt — eigene Kopie erforderlich';
    const { rerender } = render(
      <>
        <PlannerMenubar
          menus={menus}
          projectName="Testplan"
          openMenu={null}
          onOpenMenu={vi.fn()}
          onOpenProjects={vi.fn()}
          projectsDisabled
          projectsDisabledReason={customReason}
          status={<span>Gespeichert</span>}
        />
        <PlannerPhoneMenu
          menus={menus}
          onOpenProjects={vi.fn()}
          projectsDisabled
          projectsDisabledReason={customReason}
        />
      </>
    );

    expect(screen.getByTestId('menubar-projekte')).toHaveAttribute('title', customReason);
    fireEvent.click(screen.getByTestId('phone-menu'));
    expect(screen.getByTestId('phone-menu-projects')).toHaveAttribute('title', customReason);

    rerender(
      <>
        <PlannerMenubar
          menus={menus}
          projectName="Testplan"
          openMenu={null}
          onOpenMenu={vi.fn()}
          onOpenProjects={vi.fn()}
          projectsDisabled={false}
          projectsDisabledReason={customReason}
          status={<span>Gespeichert</span>}
        />
        <PlannerPhoneMenu
          menus={menus}
          onOpenProjects={vi.fn()}
          projectsDisabled={false}
          projectsDisabledReason={customReason}
        />
      </>
    );

    expect(screen.getByTestId('menubar-projekte')).not.toHaveAttribute('title');
    expect(screen.getByTestId('phone-menu-projects')).not.toHaveAttribute('title');
  });

  it('omits empty menu groups without rendering dangling separators', () => {
    const menusWithEmptyGroup: PlannerMenus = {
      ...menus,
      planung: [
        { items: [{ label: 'Prüfung öffnen', icon: DummyIcon, run: vi.fn() }] },
        { label: 'Vorlage laden', items: [] },
        { label: 'Jahreszeit', items: [] },
      ],
    };
    render(
      <PlannerMenubar
        menus={menusWithEmptyGroup}
        projectName="Wasserplan"
        openMenu="planung"
        onOpenMenu={vi.fn()}
        status={<span>Gespeichert</span>}
      />
    );

    const dropdown = screen.getByRole('menu', { name: 'Menü' });
    expect(within(dropdown).getByRole('menuitem', { name: 'Prüfung öffnen' })).toBeInTheDocument();
    expect(within(dropdown).queryByText('Vorlage laden')).not.toBeInTheDocument();
    expect(within(dropdown).queryByText('Jahreszeit')).not.toBeInTheDocument();
    expect(within(dropdown).queryByRole('separator')).not.toBeInTheDocument();
  });

  it('sets tabIndex=-1 on popup menu items and dismisses open menus on Tab and Shift+Tab', () => {
    render(<StatefulMenubar initialOpenMenu="ansicht" onOpenProjects={vi.fn()} />);

    const dropdown = screen.getByRole('menu', { name: 'Menü' });
    const items = Array.from(
      dropdown.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]'
      )
    );
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item).toHaveAttribute('tabindex', '-1');
    }

    const tabNotCanceled = fireEvent.keyDown(dropdown, { key: 'Tab' });
    expect(tabNotCanceled).toBe(true);
    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();

    const datei = screen.getByTestId('menubar-datei');
    fireEvent.click(datei);
    const dateiDropdown = screen.getByRole('menu', { name: 'Menü' });
    const shiftTabNotCanceled = fireEvent.keyDown(dateiDropdown, { key: 'Tab', shiftKey: true });
    expect(shiftTabNotCanceled).toBe(true);
    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
  });

  it('preempts a mount-time document bubble Escape listener when focus is on the trigger or inside the dropdown, and yields to an open modal', () => {
    const bubbleEscapeSpy = vi.fn();
    const bubbleListener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        bubbleEscapeSpy(event.defaultPrevented);
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', bubbleListener);

    try {
      render(<StatefulMenubar onOpenProjects={vi.fn()} />);

      // 1. Focus on menubar trigger while dropdown is open: capture-phase Escape closes menu without reaching bubble listener.
      const dateiTrigger = screen.getByTestId('menubar-datei');
      fireEvent.click(dateiTrigger);
      expect(screen.getByRole('menu', { name: 'Menü' })).toBeInTheDocument();
      act(() => {
        dateiTrigger.focus();
      });

      const triggerEscapeEvent = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      fireEvent(dateiTrigger, triggerEscapeEvent);

      expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
      expect(triggerEscapeEvent.defaultPrevented).toBe(true);
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
      expect(dateiTrigger).toHaveFocus();

      // 2. Focus inside MenuDropdown: capture-phase Escape closes menu once, stops propagation, and restores focus to trigger.
      const ansichtTrigger = screen.getByTestId('menubar-ansicht');
      fireEvent.click(ansichtTrigger);
      const dropdown = screen.getByRole('menu', { name: 'Menü' });
      const firstItem = within(dropdown).getByRole('menuitemcheckbox', { name: 'Fokusmodus' });
      expect(firstItem).toHaveFocus();

      const dropdownEscapeEvent = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      fireEvent(firstItem, dropdownEscapeEvent);

      expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
      expect(dropdownEscapeEvent.defaultPrevented).toBe(true);
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
      expect(ansichtTrigger).toHaveFocus();

      // 3. Open modal dialog: menubar yields completely so the modal's bubble Escape handler runs.
      fireEvent.click(dateiTrigger);
      expect(screen.getByRole('menu', { name: 'Menü' })).toBeInTheDocument();
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        const modalEscapeEvent = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        fireEvent(modal, modalEscapeEvent);

        expect(screen.getByRole('menu', { name: 'Menü' })).toBeInTheDocument();
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
        expect(modalEscapeEvent.defaultPrevented).toBe(true);
      } finally {
        modal.remove();
      }
    } finally {
      document.removeEventListener('keydown', bubbleListener);
    }
  });
});
