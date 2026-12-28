import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Cable, Workflow } from 'lucide-react';
import {
  PlannerSegmentedSwitch,
  resolveSegmentedSwitchNextIndex,
  type PlannerSegmentedSwitchOption,
} from './PlannerSegmentedSwitch';

type DemoOption = 'alpha' | 'beta';

const DEMO_OPTIONS: readonly PlannerSegmentedSwitchOption<DemoOption>[] = [
  {
    value: 'alpha',
    label: 'Alpha-Ansicht',
    short: 'Alpha',
    title: 'Beschreibung Alpha',
    testId: 'demo-alpha',
    Icon: Cable,
  },
  {
    value: 'beta',
    label: 'Beta-Ansicht',
    short: 'Beta',
    title: 'Beschreibung Beta',
    testId: 'demo-beta',
    Icon: Workflow,
  },
];

describe('PlannerSegmentedSwitch', () => {
  it('setzt data-testid am Gruppencontainer nur bei angegebenem groupTestId', () => {
    const { rerender } = render(
      <PlannerSegmentedSwitch
        groupLabel="Demo-Umschalter"
        options={DEMO_OPTIONS}
        value="alpha"
        onSelect={vi.fn()}
      />
    );

    const groupWithoutTestId = screen.getByRole('group', { name: 'Demo-Umschalter' });
    expect(groupWithoutTestId).not.toHaveAttribute('data-testid');

    rerender(
      <PlannerSegmentedSwitch
        groupLabel="Demo-Umschalter"
        groupTestId="demo-switch"
        options={DEMO_OPTIONS}
        value="alpha"
        onSelect={vi.fn()}
      />
    );

    expect(screen.getByTestId('demo-switch')).toBe(groupWithoutTestId);
  });

  it('formatiert WCAG-2.5.3-aria-label mit Lang- und Kurzbezeichnung', () => {
    render(
      <PlannerSegmentedSwitch
        groupLabel="Demo-Umschalter"
        options={DEMO_OPTIONS}
        value="alpha"
        onSelect={vi.fn()}
      />
    );

    const alphaBtn = screen.getByTestId('demo-alpha');
    const betaBtn = screen.getByTestId('demo-beta');

    expect(alphaBtn).toHaveAttribute('aria-label', 'Alpha-Ansicht, Alpha');
    expect(betaBtn).toHaveAttribute('aria-label', 'Beta-Ansicht, Beta');
    expect(alphaBtn).toHaveAttribute('aria-pressed', 'true');
    expect(betaBtn).toHaveAttribute('aria-pressed', 'false');
    expect(alphaBtn.querySelector('.planner-mode-label')).toHaveTextContent('Alpha-Ansicht');
    expect(alphaBtn.querySelector('.planner-mode-short')).toHaveTextContent('Alpha');
    expect(alphaBtn.querySelector('.planner-mode-icon')).toBeInTheDocument();
  });

  it('behandelt leere options sicher ohne Modulo-durch-Null-Fehler', () => {
    render(
      <PlannerSegmentedSwitch
        groupLabel="Leere Gruppe"
        groupTestId="empty-switch"
        options={[]}
        value=""
        onSelect={vi.fn()}
      />
    );

    const group = screen.getByTestId('empty-switch');
    expect(group.querySelectorAll('button')).toHaveLength(0);

    expect(resolveSegmentedSwitchNextIndex('ArrowRight', 0, 0)).toBeNull();
    expect(resolveSegmentedSwitchNextIndex('ArrowLeft', 0, 0)).toBeNull();
    expect(resolveSegmentedSwitchNextIndex('Home', 0, 0)).toBeNull();
    expect(resolveSegmentedSwitchNextIndex('End', 0, 0)).toBeNull();
    expect(resolveSegmentedSwitchNextIndex('Enter', 0, 2)).toBeNull();
  });

  it('begrenzt Fokuswechsel per Tastatur auf Buttons innerhalb der eigenen Gruppe', () => {
    const onSelect = vi.fn();
    render(
      <div>
        <button type="button" data-testid="outside-before">
          Davor
        </button>
        <PlannerSegmentedSwitch
          groupLabel="Demo-Umschalter"
          groupTestId="demo-switch"
          options={DEMO_OPTIONS}
          value="alpha"
          onSelect={onSelect}
        />
        <button type="button" data-testid="outside-after">
          Danach
        </button>
      </div>
    );

    const alphaBtn = screen.getByTestId('demo-alpha');
    const betaBtn = screen.getByTestId('demo-beta');

    alphaBtn.focus();
    fireEvent.keyDown(alphaBtn, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('beta');
    expect(betaBtn).toHaveFocus();

    fireEvent.keyDown(betaBtn, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('alpha');
    expect(alphaBtn).toHaveFocus();

    fireEvent.keyDown(alphaBtn, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('beta');
    expect(betaBtn).toHaveFocus();

    fireEvent.keyDown(betaBtn, { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('alpha');
    expect(alphaBtn).toHaveFocus();

    fireEvent.keyDown(alphaBtn, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('beta');
    expect(betaBtn).toHaveFocus();
  });
});
