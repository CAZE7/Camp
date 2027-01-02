/**
 * Regressionen zum UI-Audit 2026-10-24 (Vorlagenmenü).
 *
 * Das Menü lag im Baum der Werkzeugleiste. `.cad-toolbar` schneidet mit
 * `overflow: hidden` ab, `.cad-toolbar__actions` scrollt waagerecht —
 * der Knopf war sichtbar, das Menü im DOM, aber unsichtbar und nicht
 * anklickbar. Es hängt jetzt am `body`; diese Suite hält das fest.
 */
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlannerToolbar, type PlannerToolbarProps } from './PlannerToolbar';
import { useDismissableLayer } from './useDismissableLayer';
import { PLANNER_DISABLED_COPY, resolvePlannerDisabledReasons } from '../../../store/plannerCapabilities';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';

const baseProps: PlannerToolbarProps = {
  busy: null,
  canUndo: false,
  canRedo: false,
  onUndo: vi.fn(),
  onRedo: vi.fn(),
  onAutoWire: vi.fn(),
  onCheck: vi.fn(),
  onBom: vi.fn(),
  onExport: vi.fn(),
  onShare: vi.fn(),
  viewMode: 'electric',
  onSelectViewMode: vi.fn(),
  focusMode: false,
  onToggleFocusMode: vi.fn(),
  overflow: [],
  openMenu: null,
  onOpenMenu: vi.fn(),
};

function renderToolbar(overrides: Partial<PlannerToolbarProps> = {}) {
  const onLoadTemplate = vi.fn();
  render(<PlannerToolbar {...baseProps} onLoadTemplate={onLoadTemplate} {...overrides} />);
  return { onLoadTemplate, trigger: screen.getByTestId('action-templates') };
}

async function expectAccessibleTooltip(button: HTMLElement, expectedText: string | RegExp) {
  expect(button).not.toHaveAttribute('title');
  expect(button).not.toHaveAttribute('data-tooltip');

  const isNativeDisabled = button.hasAttribute('disabled');
  const trigger = isNativeDisabled ? (button.parentElement ?? button) : button;
  if (isNativeDisabled) {
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    fireEvent.mouseEnter(trigger);
    fireEvent.mouseMove(trigger);
  } else {
    fireEvent.focus(trigger);
  }

  const tooltip = await screen.findByRole('tooltip');
  if (typeof expectedText === 'string') {
    expect(tooltip).toHaveTextContent(expectedText);
  } else {
    expect(tooltip.textContent ?? '').toMatch(expectedText);
  }
  expect(tooltip.id).not.toBe('');
  expect(trigger.getAttribute('aria-describedby')?.split(/\s+/) ?? []).toContain(tooltip.id);
  expect(screen.getByTestId('planner-toolbar').contains(tooltip)).toBe(false);
  expect(document.body.contains(tooltip)).toBe(true);

  if (isNativeDisabled) {
    fireEvent.mouseLeave(trigger);
    fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
  } else {
    fireEvent.blur(trigger);
  }
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger.getAttribute('aria-describedby')?.split(/\s+/) ?? []).not.toContain(tooltip.id);
}

describe('Vorlagenmenü der Werkzeugleiste', () => {
  it('rendert das Menü am Body statt in der abschneidenden Leiste', () => {
    const { trigger } = renderToolbar();

    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Vorlage laden' });
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByTestId('planner-toolbar').contains(menu)).toBe(false);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('schließt mit Escape und gibt den Fokus an den Auslöser zurück', () => {
    const { trigger } = renderToolbar();
    fireEvent.click(trigger);

    const firstItem = screen.getByTestId('toolbar-template-minimalist');
    expect(firstItem).toHaveFocus();

    fireEvent.keyDown(firstItem, { key: 'Escape' });

    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('schließt bei einem Klick außerhalb', () => {
    const { trigger } = renderToolbar();
    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Vorlage laden' })).toBeInTheDocument();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
  });

  it('lädt die gewählte Vorlage, schließt das Menü und fokussiert den Auslöser', () => {
    const { onLoadTemplate, trigger } = renderToolbar();
    fireEvent.click(trigger);

    fireEvent.click(screen.getByTestId('toolbar-template-kastenwagen'));

    expect(onLoadTemplate).toHaveBeenCalledWith('kastenwagen');
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('erreicht alle Vorlagen und den Beispiele-Link per Pfeiltasten', () => {
    const { trigger } = renderToolbar();
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Vorlage laden' });
    const examplesLink = screen.getByTestId('toolbar-template-examples');
    expect(examplesLink).toHaveAttribute('role', 'menuitem');
    expect(screen.getByText('Fertiges Setup als Startpunkt')).toHaveAttribute('role', 'presentation');

    const firstItem = screen.getByTestId('toolbar-template-minimalist');
    expect(firstItem).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(examplesLink).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(firstItem).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'End' });
    expect(examplesLink).toHaveFocus();

    fireEvent.keyDown(examplesLink, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('setzt tabIndex=-1 auf allen Vorlagen-Einträgen und schließt bei Tab und Shift+Tab', () => {
    const { trigger } = renderToolbar();
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Vorlage laden' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item).toHaveAttribute('tabindex', '-1');
    }

    const tabNotCanceled = fireEvent.keyDown(menu, { key: 'Tab' });
    expect(tabNotCanceled).toBe(true);
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).not.toHaveFocus();

    fireEvent.click(trigger);
    const reopenedMenu = screen.getByRole('menu', { name: 'Vorlage laden' });
    const shiftTabNotCanceled = fireEvent.keyDown(reopenedMenu, { key: 'Tab', shiftKey: true });
    expect(shiftTabNotCanceled).toBe(true);
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
  });

  it('schließt das geöffnete Menü beim erneuten Klick auf den Auslöser ohne sofortiges Wiederöffnen', () => {
    const { trigger } = renderToolbar();

    fireEvent.click(trigger);
    const firstItem = screen.getByTestId('toolbar-template-minimalist');
    expect(screen.getByRole('menu', { name: 'Vorlage laden' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(firstItem).toHaveFocus();

    fireEvent.pointerDown(trigger);
    fireEvent.blur(firstItem, { relatedTarget: trigger });
    fireEvent.click(trigger);

    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('schließt das Menü, wenn der Fokus aus Menü oder Auslöser nach außen wandert', () => {
    const { trigger } = renderToolbar();
    const outsideButton = screen.getByTestId('action-more');

    // Fokus wandert aus dem portalierten Menü auf ein externes Element.
    fireEvent.click(trigger);
    const firstItem = screen.getByTestId('toolbar-template-minimalist');
    expect(screen.getByRole('menu', { name: 'Vorlage laden' })).toBeInTheDocument();

    fireEvent.blur(firstItem, { relatedTarget: outsideButton });
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    // Fokus wandert zuerst auf den Auslöser (z. B. Mousedown ohne Click) und dann nach außen.
    fireEvent.click(trigger);
    const reopenedFirstItem = screen.getByTestId('toolbar-template-minimalist');
    fireEvent.pointerDown(trigger);
    fireEvent.blur(reopenedFirstItem, { relatedTarget: trigger });
    expect(screen.getByRole('menu', { name: 'Vorlage laden' })).toBeInTheDocument();

    fireEvent.blur(trigger, { relatedTarget: outsideButton });
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('fokussiert den Vorlagen-Auslöser vor onOpenEblWizard und open-ebl-wizard', () => {
    let activeDuringCallback: Element | null = null;
    const onOpenEblWizard = vi.fn(() => {
      activeDuringCallback = document.activeElement;
    });
    const { trigger } = renderToolbar({ onOpenEblWizard });

    fireEvent.click(trigger);
    fireEvent.click(screen.getByTestId('toolbar-template-ebl-wizard'));

    expect(onOpenEblWizard).toHaveBeenCalledTimes(1);
    expect(activeDuringCallback).toBe(trigger);
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('fokussiert den Vorlagen-Auslöser vor dem open-ebl-wizard-Ereignis ohne Callback', () => {
    let activeDuringEvent: Element | null = null;
    const onOpenEvent = vi.fn(() => {
      activeDuringEvent = document.activeElement;
    });
    window.addEventListener('open-ebl-wizard', onOpenEvent);
    try {
      const { trigger } = renderToolbar({ onOpenEblWizard: undefined });

      fireEvent.click(trigger);
      fireEvent.click(screen.getByTestId('toolbar-template-ebl-wizard'));

      expect(onOpenEvent).toHaveBeenCalledTimes(1);
      expect(activeDuringEvent).toBe(trigger);
      expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    } finally {
      window.removeEventListener('open-ebl-wizard', onOpenEvent);
    }
  });
});

describe('Überlaufmenü der Werkzeugleiste', () => {
  it('stellt schaltbare Einträge als menuitemcheckbox mit aria-checked dar und traversiert sie per Pfeiltasten', () => {
    const Icon = ({ className }: { className?: string }) => <span className={className} />;
    const onOpenMenu = vi.fn();
    renderToolbar({
      openMenu: 'more',
      onOpenMenu,
      overflow: [
        {
          label: 'Ansicht',
          items: [
            { label: 'Sommer', icon: Icon, run: vi.fn(), checked: true },
            { label: 'Winter', icon: Icon, run: vi.fn(), checked: false },
            { label: 'Exportieren', icon: Icon, run: vi.fn() },
          ],
        },
      ],
    });

    const menu = screen.getByRole('menu', { name: 'Weitere Aktionen' });
    expect(within(menu).getByText('Ansicht')).toHaveAttribute('role', 'presentation');

    const summer = within(menu).getByRole('menuitemcheckbox', { name: 'Sommer' });
    const winter = within(menu).getByRole('menuitemcheckbox', { name: 'Winter' });
    const exportItem = within(menu).getByRole('menuitem', { name: 'Exportieren' });

    expect(summer).toHaveAttribute('aria-checked', 'true');
    expect(winter).toHaveAttribute('aria-checked', 'false');
    expect(summer).toHaveAttribute('tabindex', '-1');
    expect(winter).toHaveAttribute('tabindex', '-1');
    expect(exportItem).toHaveAttribute('tabindex', '-1');
    expect(summer).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(winter).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(exportItem).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Tab' });
    expect(onOpenMenu).toHaveBeenCalledWith(null);
  });
});

/**
 * Nutzer-Rückmeldung 2026-10-26: „Die obere Leiste ist unübersichtlich — es
 * gibt Knöpfe, die doppelt sind, wie Optimieren und dieser andere
 * Automatik-Knopf.“ Es standen drei Aktionen nebeneinander, die den Plan von
 * selbst verändern. Diese Suite hält fest, dass die Leiste genau EINE
 * Automatikaktion anbietet und die nachgelagerten Schritte nur im Menü liegen.
 *
 * Ergänzung 2026-11-06: Die Schrittleiste ist entfallen. Der Automatik-Knopf
 * steht damit in JEDER Breite direkt in der Leiste und trägt seinen Namen
 * („Automatisch verbinden") statt nur „Vorschlag prüfen".
 */
describe('Werkzeugleiste — genau eine Automatikaktion', () => {
  it('zeigt genau eine Automatikaktion, sprechend beschriftet', () => {
    renderToolbar();

    const toolbar = screen.getByTestId('planner-toolbar');
    expect(within(toolbar).getByTestId('action-autowire')).toBeInTheDocument();
    // Kein zweiter Automatikknopf in der Leiste.
    expect(
      within(toolbar).queryByRole('button', { name: /Plan automatisch ordnen/ })
    ).not.toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: 'Kabel optimieren' })).not.toBeInTheDocument();
    // Die Primäraktion bleibt sprechend beschriftet (kein nacktes Symbol).
    expect(within(toolbar).getByTestId('action-autowire')).toHaveTextContent('Automatisch verbinden');
  });

  /**
   * WCAG 2.5.3 („Label in Name"): Der zugängliche Name muss den sichtbaren
   * Text enthalten — sonst sagt ein Sprachsteuerungs-Nutzer „Automatisch
   * verbinden" und der Knopf reagiert nicht.
   *
   * Beim Umbenennen 2026-11-06 lief genau das auseinander: sichtbar wurde
   * „Automatisch verbinden", der `aria-label` blieb „Auto-verbinden: Vorschlag
   * prüfen". axe findet das nicht, weil die Regel `label-content-name-mismatch`
   * als experimentell standardmäßig abgeschaltet ist. Deshalb hier von Hand.
   *
   * Im jsdom ist keine Medienabfrage aktiv, also stehen alle Beschriftungs-
   * Stufen im DOM — geprüft wird jede einzelne gegen den Namen.
   */
  it('hält jede sichtbare Beschriftung als ganzes Wort im zugänglichen Namen (WCAG 2.5.3)', () => {
    renderToolbar();

    const expectWholeWordInName = (name: string, label: string) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(name).toMatch(new RegExp(`(^|[\\s:–—-])${escaped}($|[\\s:–—-])`, 'i'));
    };

    for (const testId of [
      'action-autowire',
      'action-templates',
      'action-share',
      'viewmode-electric',
      'viewmode-water',
    ] as const) {
      const button = screen.getByTestId(testId);
      const name = button.getAttribute('aria-label') ?? '';
      const labels = Array.from(button.querySelectorAll('span')).map((span) => span.textContent ?? '');

      expect(name).not.toBe('');
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        expect(label).not.toBe('');
        expectWholeWordInName(name, label);
      }
    }

    expect(screen.getByTestId('action-share')).toHaveAttribute(
      'aria-label',
      'Teilen: Link zum Plan kopieren'
    );
  });

  it.each([
    { label: 'Wasserplan', props: { viewMode: 'water' as const } },
    {
      label: 'Einlinien-Ansicht',
      props: { viewMode: 'electric' as const, planView: 'single-line' as const },
    },
    { label: 'Nur-Lese-Modus', props: { readOnly: true } },
  ])('erfüllt WCAG 2.5.3 für jede .tb-label-Stufe auch im gesperrten Zustand ($label)', ({ props }) => {
    renderToolbar(props);

    const expectWholeWordInName = (name: string, text: string) => {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(name).toMatch(new RegExp(`(^|[\\s:–—-])${escaped}($|[\\s:–—-])`, 'i'));
    };

    for (const testId of ['action-autowire', 'action-templates'] as const) {
      const button = screen.getByTestId(testId);
      const name = button.getAttribute('aria-label') ?? '';
      const labels = Array.from(button.querySelectorAll('.tb-label')).map((span) => span.textContent ?? '');

      expect(name).not.toBe('');
      expect(labels.length).toBeGreaterThan(0);
      for (const text of labels) {
        expect(text).not.toBe('');
        expectWholeWordInName(name, text);
      }
    }

    expect(screen.getByTestId('action-autowire').getAttribute('aria-label')).toContain(
      'Automatisch verbinden'
    );
  });

  it('nennt auch im Wasserplan die sichtbare Aktion und den Grund der Sperre', () => {
    const { trigger } = renderToolbar({ viewMode: 'water' });

    const button = screen.getByTestId('action-autowire');
    const name = button.getAttribute('aria-label') ?? '';
    expect(name).toContain('Automatisch verbinden');
    expect(name).toContain('nur im Elektrikplan verfügbar');

    expect(trigger).toBeDisabled();
    expect(trigger).toHaveAttribute('aria-label', 'Vorlage laden — nur im Elektrikplan verfügbar');
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
  });

  it('sperrt Automatisch verbinden in der Einlinien-Ansicht mit Tooltip und behält Lese-/Ausgabe-Aktionen aktiv', async () => {
    const onAutoWire = vi.fn();
    renderToolbar({
      viewMode: 'electric',
      planView: 'single-line',
      onAutoWire,
      onToggleKabelplan: vi.fn(),
    });

    const autoWireBtn = screen.getByTestId('action-autowire');
    expect(autoWireBtn).toBeDisabled();
    await expectAccessibleTooltip(autoWireBtn, 'Nur im Detailplan verfügbar');
    expect(autoWireBtn).toHaveAttribute('aria-label', 'Automatisch verbinden — nur im Detailplan verfügbar');

    fireEvent.click(autoWireBtn);
    expect(onAutoWire).not.toHaveBeenCalled();

    expect(screen.getByTestId('action-check')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stückliste' })).not.toBeDisabled();
    expect(screen.getByTestId('action-kabelplan')).not.toBeDisabled();
    expect(screen.getByTestId('action-export')).not.toBeDisabled();
    expect(screen.getByTestId('action-share')).not.toBeDisabled();
  });
});

describe('Werkzeugleiste — Export-Steuerung', () => {
  it('sperrt den Export-Knopf bei leerem Plan über exportDisabled', () => {
    const onExport = vi.fn();
    renderToolbar({ exportDisabled: true, onExport });

    const exportBtn = screen.getByTestId('action-export');
    expect(exportBtn).toBeDisabled();
    fireEvent.click(exportBtn);
    expect(onExport).not.toHaveBeenCalled();
  });

  it('sperrt Automatisch verbinden über autoWireDisabled', () => {
    const onAutoWire = vi.fn();
    renderToolbar({ autoWireDisabled: true, onAutoWire });

    const autoWireBtn = screen.getByTestId('action-autowire');
    expect(autoWireBtn).toBeDisabled();
    fireEvent.click(autoWireBtn);
    expect(onAutoWire).not.toHaveBeenCalled();
  });

  it('hält den Export-Knopf während eines laufenden Exports fokussierbar mit aria-disabled/aria-busy und blockiert Klicks', () => {
    const onExport = vi.fn();
    const { rerender } = render(<PlannerToolbar {...baseProps} busy={null} onExport={onExport} />);

    const exportBtn = screen.getByTestId('action-export');
    exportBtn.focus();
    expect(exportBtn).toHaveFocus();

    rerender(<PlannerToolbar {...baseProps} busy="export" onExport={onExport} />);

    expect(exportBtn).not.toBeDisabled();
    expect(exportBtn).toHaveAttribute('aria-disabled', 'true');
    expect(exportBtn).toHaveAttribute('aria-busy', 'true');
    expect(exportBtn).toHaveFocus();
    fireEvent.click(exportBtn);
    expect(onExport).not.toHaveBeenCalled();

    const icon = exportBtn.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('class')).toContain('animate-spin');
    expect(icon?.getAttribute('class')).toContain('motion-reduce:animate-none');
  });

  it('hält Automatisch verbinden während busy fokussierbar mit aria-disabled/aria-busy und blockiert Klicks', () => {
    const onAutoWire = vi.fn();
    const { rerender } = render(<PlannerToolbar {...baseProps} busy={null} onAutoWire={onAutoWire} />);

    const autoWireBtn = screen.getByTestId('action-autowire');
    autoWireBtn.focus();
    expect(autoWireBtn).toHaveFocus();

    rerender(<PlannerToolbar {...baseProps} busy="wire" onAutoWire={onAutoWire} />);

    expect(autoWireBtn).not.toBeDisabled();
    expect(autoWireBtn).toHaveAttribute('aria-disabled', 'true');
    expect(autoWireBtn).toHaveAttribute('aria-busy', 'true');
    expect(autoWireBtn).toHaveFocus();
    fireEvent.click(autoWireBtn);
    expect(onAutoWire).not.toHaveBeenCalled();

    const icon = autoWireBtn.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('class')).toContain('animate-spin');
    expect(icon?.getAttribute('class')).toContain('motion-reduce:animate-none');
  });

  it('sperrt den Export-Knopf in der Stromkreise-Ansicht mit Hinweis auf Schaltplan-Ansicht', async () => {
    const onExport = vi.fn();
    renderToolbar({ viewMode: 'electric', planView: 'circuits', onExport });

    const exportBtn = screen.getByTestId('action-export');
    expect(exportBtn).toBeDisabled();
    await expectAccessibleTooltip(exportBtn, /Schaltplan-Ansicht/);
    expect(exportBtn.getAttribute('aria-label') ?? '').toContain('Export');
    expect(exportBtn.getAttribute('aria-label') ?? '').toContain('Schaltplan-Ansicht');

    fireEvent.click(exportBtn);
    expect(onExport).not.toHaveBeenCalled();
  });

  it('lässt den Export-Knopf in Detailplan, Einlinien und Wasserplan aktiv', () => {
    for (const props of [
      { viewMode: 'electric' as const, planView: 'detail' as const },
      { viewMode: 'electric' as const, planView: 'single-line' as const },
      { viewMode: 'water' as const, planView: 'circuits' as const },
    ]) {
      const { unmount } = render(<PlannerToolbar {...baseProps} {...props} />);
      expect(screen.getByTestId('action-export')).not.toBeDisabled();
      unmount();
    }
  });
});

describe('Werkzeugleiste — Kabelplan-Zustand', () => {
  it('zeigt Kabelplan im Detail- und Einlinienplan als aktiv, wenn isKabelplanOpen gesetzt ist', () => {
    for (const planView of ['detail', 'single-line'] as const) {
      const { unmount } = render(
        <PlannerToolbar
          {...baseProps}
          viewMode="electric"
          planView={planView}
          isKabelplanOpen
          onToggleKabelplan={vi.fn()}
        />
      );
      const kabelplanBtn = screen.getByTestId('action-kabelplan');
      expect(kabelplanBtn).not.toBeDisabled();
      expect(kabelplanBtn).toHaveAttribute('aria-pressed', 'true');
      expect(kabelplanBtn).toHaveClass('cad-btn--active');
      unmount();
    }
  });

  it('setzt Kabelplan in der Stromkreise-Ansicht trotz isKabelplanOpen auf inaktiv und bleibt klickbar', () => {
    const onToggleKabelplan = vi.fn();
    renderToolbar({
      viewMode: 'electric',
      planView: 'circuits',
      isKabelplanOpen: true,
      onToggleKabelplan,
    });

    const kabelplanBtn = screen.getByTestId('action-kabelplan');
    expect(kabelplanBtn).not.toBeDisabled();
    expect(kabelplanBtn).toHaveAttribute('aria-pressed', 'false');
    expect(kabelplanBtn).not.toHaveClass('cad-btn--active');

    fireEvent.click(kabelplanBtn);
    expect(onToggleKabelplan).toHaveBeenCalledTimes(1);
  });

  it('hält Kabelplan im Wasserplan gesperrt und inaktiv', () => {
    const onToggleKabelplan = vi.fn();
    renderToolbar({
      viewMode: 'water',
      planView: 'detail',
      isKabelplanOpen: true,
      onToggleKabelplan,
    });

    const kabelplanBtn = screen.getByTestId('action-kabelplan');
    expect(kabelplanBtn).toBeDisabled();
    expect(kabelplanBtn).toHaveAttribute('aria-pressed', 'false');
    expect(kabelplanBtn).not.toHaveClass('cad-btn--active');

    fireEvent.click(kabelplanBtn);
    expect(onToggleKabelplan).not.toHaveBeenCalled();
  });
});

describe('Werkzeugleiste — Responsive Breakpoints & Trenner', () => {
  it('koppelt die Trenner neben der Ausgabe-Gruppe an deren Sichtbarkeitsklasse', () => {
    renderToolbar();
    const toolbar = screen.getByTestId('planner-toolbar');
    const desktopGroup = toolbar.querySelector('.cad-toolbar__desktop-group');
    expect(desktopGroup).not.toBeNull();
    expect(desktopGroup?.previousElementSibling).toHaveClass('cad-toolbar__desktop-group-sep');
    expect(desktopGroup?.nextElementSibling).toHaveClass('cad-toolbar__desktop-group-sep');
  });

  it('blendet Elektrik- und Wasser-Beschriftungen ab lg (1024 px) ein und hält sie im DOM', () => {
    renderToolbar();
    const electricLabel = screen.getByText('Elektrik');
    const waterLabel = screen.getByText('Wasser');
    expect(electricLabel).toHaveClass('hidden', 'lg:inline');
    expect(waterLabel).toHaveClass('hidden', 'lg:inline');
  });

  it('bietet einen Suchknopf (Im Plan suchen, Strg+F), der onSearch oder OPEN_CANVAS_SEARCH_EVENT auslöst', async () => {
    const onSearch = vi.fn();
    const { unmount } = render(<PlannerToolbar {...baseProps} onSearch={onSearch} isSearchOpen />);
    const button = screen.getByTestId('action-search');
    expect(button).toHaveAttribute('aria-label', 'Im Plan suchen');
    await expectAccessibleTooltip(button, 'Im Plan suchen (Strg+F)');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onSearch).toHaveBeenCalledTimes(1);
    unmount();

    const eventSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, eventSpy);
    try {
      renderToolbar();
      fireEvent.click(screen.getByTestId('action-search'));
      expect(eventSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, eventSpy);
    }
  });

  it('sendet im Fallback von action-search je nach isSearchOpen OPEN_CANVAS_SEARCH_EVENT oder CLOSE_CANVAS_SEARCH_EVENT', () => {
    const openSpy = vi.fn();
    const closeSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    try {
      const { rerender } = render(<PlannerToolbar {...baseProps} isSearchOpen={false} />);
      const button = screen.getByTestId('action-search');
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(button.className).not.toContain('cad-btn--active');

      fireEvent.click(button);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(closeSpy).toHaveBeenCalledTimes(0);

      rerender(<PlannerToolbar {...baseProps} isSearchOpen />);
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(button.className).toContain('cad-btn--active');

      fireEvent.click(button);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    }
  });
});

describe('Werkzeugleiste — Planbereich-Tablist (WCAG 4.1.2 / 2.1.1)', () => {
  it('setzt roving tabIndex, aria-controls und meldet die aktive Tab-ID', () => {
    const onActiveDomainTabIdChange = vi.fn();
    const { rerender } = render(
      <PlannerToolbar
        {...baseProps}
        viewMode="electric"
        domainPanelId="canvas-panel-1"
        onActiveDomainTabIdChange={onActiveDomainTabIdChange}
      />
    );

    const electricTab = screen.getByTestId('viewmode-electric');
    const waterTab = screen.getByTestId('viewmode-water');

    expect(electricTab).toHaveAttribute('role', 'tab');
    expect(electricTab).toHaveAttribute('aria-selected', 'true');
    expect(electricTab).toHaveAttribute('tabindex', '0');
    expect(electricTab).toHaveAttribute('aria-controls', 'canvas-panel-1');

    expect(waterTab).toHaveAttribute('role', 'tab');
    expect(waterTab).toHaveAttribute('aria-selected', 'false');
    expect(waterTab).toHaveAttribute('tabindex', '-1');
    expect(waterTab).toHaveAttribute('aria-controls', 'canvas-panel-1');
    expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(electricTab.id);

    rerender(
      <PlannerToolbar
        {...baseProps}
        viewMode="water"
        domainPanelId="canvas-panel-1"
        onActiveDomainTabIdChange={onActiveDomainTabIdChange}
      />
    );

    expect(electricTab).toHaveAttribute('tabindex', '-1');
    expect(waterTab).toHaveAttribute('tabindex', '0');
    expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(waterTab.id);
  });

  it('wechselt den Planbereich und verschiebt den Fokus per Pfeiltasten, Home und End', () => {
    const onSelectViewMode = vi.fn();
    render(<PlannerToolbar {...baseProps} viewMode="electric" onSelectViewMode={onSelectViewMode} />);

    const electricTab = screen.getByTestId('viewmode-electric');
    const waterTab = screen.getByTestId('viewmode-water');
    electricTab.focus();

    fireEvent.keyDown(electricTab, { key: 'ArrowRight' });
    expect(onSelectViewMode).toHaveBeenLastCalledWith('water');
    expect(waterTab).toHaveFocus();

    fireEvent.keyDown(waterTab, { key: 'ArrowLeft' });
    expect(onSelectViewMode).toHaveBeenLastCalledWith('electric');
    expect(electricTab).toHaveFocus();

    fireEvent.keyDown(electricTab, { key: 'End' });
    expect(onSelectViewMode).toHaveBeenLastCalledWith('water');
    expect(waterTab).toHaveFocus();

    fireEvent.keyDown(waterTab, { key: 'Home' });
    expect(onSelectViewMode).toHaveBeenLastCalledWith('electric');
    expect(electricTab).toHaveFocus();
  });
});

describe('Werkzeugleiste — Zentrale Sperrbegründungen & WCAG 2.5.3', () => {
  it('zeigt im schreibgeschützten Modus Schreibschutz-Tooltips und hält WCAG 2.5.3 auf allen beschrifteten Knöpfen ein', async () => {
    const { trigger } = renderToolbar({
      readOnly: true,
      disabledReasons: resolvePlannerDisabledReasons({ readOnlyShare: true }),
    });

    const autoWireBtn = screen.getByTestId('action-autowire');
    expect(autoWireBtn).toBeDisabled();
    await expectAccessibleTooltip(autoWireBtn, PLANNER_DISABLED_COPY.readOnlyReason);
    expect(autoWireBtn.getAttribute('aria-label')).toContain('Automatisch verbinden');
    expect(autoWireBtn.getAttribute('aria-label')).toContain(PLANNER_DISABLED_COPY.readOnlyReason);

    expect(trigger).toBeDisabled();
    await expectAccessibleTooltip(trigger, PLANNER_DISABLED_COPY.readOnlyReason);
    expect(trigger.getAttribute('aria-label')).toContain('Vorlage laden');
    expect(trigger.getAttribute('aria-label')).toContain(PLANNER_DISABLED_COPY.readOnlyReason);

    await expectAccessibleTooltip(screen.getByTestId('toolbar-undo'), PLANNER_DISABLED_COPY.readOnlyReason);
    await expectAccessibleTooltip(screen.getByTestId('toolbar-redo'), PLANNER_DISABLED_COPY.readOnlyReason);
  });

  it('zeigt in der Stromkreise-Ansicht Detailplan- bzw. Schaltplan-Tooltips auf Auto-Wire und Export', async () => {
    renderToolbar({
      viewMode: 'electric',
      planView: 'circuits',
      disabledReasons: resolvePlannerDisabledReasons({
        viewMode: 'electric',
        planView: 'circuits',
      }),
    });

    const autoWireBtn = screen.getByTestId('action-autowire');
    expect(autoWireBtn).toBeDisabled();
    await expectAccessibleTooltip(autoWireBtn, PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(autoWireBtn).toHaveAttribute('aria-label', 'Automatisch verbinden — nur im Detailplan verfügbar');

    const exportBtn = screen.getByTestId('action-export');
    expect(exportBtn).toBeDisabled();
    await expectAccessibleTooltip(exportBtn, PLANNER_DISABLED_COPY.exportCircuitsReason);
    expect(exportBtn.getAttribute('aria-label')).toContain('Export');
    expect(exportBtn.getAttribute('aria-label')).toContain(PLANNER_DISABLED_COPY.exportCircuitsReason);
  });

  it('zeigt auf leerem Plan Leerplan-Tooltips auf Auto-Wire und Export statt aktiver Beschreibung', async () => {
    renderToolbar({
      autoWireDisabled: true,
      exportDisabled: true,
    });

    const autoWireBtn = screen.getByTestId('action-autowire');
    expect(autoWireBtn).toBeDisabled();
    await expectAccessibleTooltip(autoWireBtn, PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(autoWireBtn.getAttribute('aria-label')).toContain('Automatisch verbinden');
    expect(autoWireBtn.getAttribute('aria-label')).toContain(PLANNER_DISABLED_COPY.emptyPlanReason);

    const exportBtn = screen.getByTestId('action-export');
    expect(exportBtn).toBeDisabled();
    await expectAccessibleTooltip(exportBtn, PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(exportBtn.getAttribute('aria-label')).toContain('Export');
    expect(exportBtn.getAttribute('aria-label')).toContain(PLANNER_DISABLED_COPY.emptyPlanReason);
  });

  it('zeigt im Wasserplan Elektrik-Begründungen auf Auto-Wire, Vorlagen und Kabelplan', async () => {
    const { trigger } = renderToolbar({
      viewMode: 'water',
      onToggleKabelplan: vi.fn(),
    });

    const autoWireBtn = screen.getByTestId('action-autowire');
    await expectAccessibleTooltip(autoWireBtn, PLANNER_DISABLED_COPY.waterAutoWireReason);

    expect(trigger).toBeDisabled();
    await expectAccessibleTooltip(trigger, PLANNER_DISABLED_COPY.waterTemplatesReason);

    const kabelplanBtn = screen.getByTestId('action-kabelplan');
    expect(kabelplanBtn).toBeDisabled();
    await expectAccessibleTooltip(kabelplanBtn, PLANNER_DISABLED_COPY.waterElectricOnlyReason);
    expect(kabelplanBtn.getAttribute('aria-label')).toContain('Kabelplan');
  });

  it('erfüllt WCAG 2.2 SC 1.4.13: Escape schließt den Portal-Tooltip ohne Fokusverlust und entfernt doppelte title-Attribute', async () => {
    renderToolbar({ canUndo: true });

    const toolbar = screen.getByTestId('planner-toolbar');
    const buttons = within(toolbar).getAllByRole('button');
    for (const button of buttons) {
      expect(button).not.toHaveAttribute('title');
      expect(button).not.toHaveAttribute('data-tooltip');
    }

    const undoBtn = screen.getByTestId('toolbar-undo');
    undoBtn.focus();
    fireEvent.focus(undoBtn);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Rückgängig (Strg+Z)');
    expect(tooltip.id).not.toBe('');
    expect(undoBtn).toHaveAttribute('aria-describedby', tooltip.id);
    expect(toolbar.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(undoBtn).not.toHaveAttribute('aria-describedby');
    expect(undoBtn).toHaveFocus();
  });

  it('schließt das Vorlagenmenü und fokussierte Tooltips per Escape vor einer offenen Hintergrund-Ebene (LIFO)', async () => {
    function ToolbarWithBackgroundLayer() {
      const [cardOpen, setCardOpen] = useState(true);
      const cardRef = useRef<HTMLDivElement>(null);

      useDismissableLayer({
        open: cardOpen,
        refs: [cardRef],
        escapeCapture: true,
        preventEscapeDefault: true,
        stopEscapePropagation: true,
        ignoreWhenModalOpen: true,
        onDismiss: () => setCardOpen(false),
      });

      return (
        <div>
          {cardOpen && (
            <div ref={cardRef} data-testid="background-metrics-card">
              Kennzahlen
            </div>
          )}
          <PlannerToolbar {...baseProps} canUndo onLoadTemplate={vi.fn()} />
        </div>
      );
    }

    render(<ToolbarWithBackgroundLayer />);
    expect(screen.getByTestId('background-metrics-card')).toBeInTheDocument();

    // 1) Fokussierter Tooltip über offener Hintergrund-Ebene: Escape schließt nur den Tooltip.
    const undoBtn = screen.getByTestId('toolbar-undo');
    undoBtn.focus();
    fireEvent.focus(undoBtn);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(undoBtn).toHaveFocus();
    expect(screen.getByTestId('background-metrics-card')).toBeInTheDocument();

    // 2) Vorlagenmenü über offener Hintergrund-Ebene: Escape schließt nur das Menü und fokussiert den Auslöser.
    const templateTrigger = screen.getByTestId('action-templates');
    fireEvent.click(templateTrigger);
    expect(screen.getByRole('menu', { name: 'Vorlage laden' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Vorlage laden' })).not.toBeInTheDocument();
    expect(templateTrigger).toHaveFocus();
    expect(screen.getByTestId('background-metrics-card')).toBeInTheDocument();

    // 3) Nächstes Escape schließt die Hintergrund-Ebene.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('background-metrics-card')).not.toBeInTheDocument();
  });
});
