import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerMenus } from '../hooks/usePlannerActions';
import { PlannerMenubar, PlannerPhoneMenu } from './PlannerMenubar';

const DummyIcon = ({ className }: { className?: string }) => <span className={className} />;

const menus: PlannerMenus = {
  datei: [{ items: [{ label: 'Neu', icon: DummyIcon, run: vi.fn() }] }],
  bearbeiten: [{ items: [{ label: 'Rückgängig', icon: DummyIcon, run: vi.fn() }] }],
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
    fireEvent.click(desktopProjects);
    expect(onOpenProjects).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('phone-menu'));
    const phoneProjects = screen.getByTestId('phone-menu-projects');
    expect(phoneProjects).toBeDisabled();
    expect(phoneProjects).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(phoneProjects);
    expect(onOpenProjects).not.toHaveBeenCalled();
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
});
