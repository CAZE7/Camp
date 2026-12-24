import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PlanViewSwitch, PLAN_VIEWS } from './PlanViewSwitch';
import { usePlannerStore } from '../../../store/usePlannerStore';

describe('PlanViewSwitch', () => {
  it('renders Detailplan, Einlinien, and Stromkreise with 44px touch targets', () => {
    render(<PlanViewSwitch view="detail" onSelect={vi.fn()} />);
    expect(PLAN_VIEWS.map((entry) => entry.view)).toEqual(['detail', 'single-line', 'circuits']);
    for (const entry of PLAN_VIEWS) {
      const btn = screen.getByTestId(`plan-view-${entry.view}`);
      expect(btn).toBeInTheDocument();
      expect(btn.className).toContain('min-h-11');
    }
  });

  it('marks only the active view with aria-pressed="true"', () => {
    render(<PlanViewSwitch view="single-line" onSelect={vi.fn()} />);
    expect(screen.getByTestId('plan-view-detail')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('plan-view-single-line')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-view-circuits')).toHaveAttribute('aria-pressed', 'false');
  });

  it('supports keyboard arrow, Home, and End navigation', () => {
    const onSelect = vi.fn();
    render(<PlanViewSwitch view="detail" onSelect={onSelect} />);
    const detailBtn = screen.getByTestId('plan-view-detail');
    fireEvent.keyDown(detailBtn, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('single-line');

    fireEvent.keyDown(detailBtn, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('circuits');

    fireEvent.keyDown(screen.getByTestId('plan-view-circuits'), { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('detail');

    fireEvent.keyDown(detailBtn, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('circuits');
  });

  it('satisfies WCAG 2.5.3 Label in Name for every button', () => {
    render(<PlanViewSwitch view="detail" onSelect={vi.fn()} />);
    for (const entry of PLAN_VIEWS) {
      const btn = screen.getByTestId(`plan-view-${entry.view}`);
      const ariaLabel = btn.getAttribute('aria-label') ?? '';
      const spans = Array.from(btn.querySelectorAll('span')).map((span) => span.textContent ?? '');
      expect(ariaLabel).not.toBe('');
      for (const text of spans) {
        expect(ariaLabel).toContain(text);
      }
    }
  });

  it('keeps planView independent of viewMode and plannerMode without mutating graph', () => {
    usePlannerStore.setState({
      viewMode: 'electric',
      plannerMode: 'physisch',
      planView: 'detail',
      nodes: [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 10, y: 20 },
          data: { label: 'Batterie', capacity: 100 },
        },
      ],
      edges: [],
    });
    const before = usePlannerStore.getState();
    before.setPlanView('single-line');
    const after = usePlannerStore.getState();
    expect(after.planView).toBe('single-line');
    expect(after.viewMode).toBe('electric');
    expect(after.plannerMode).toBe('physisch');
    expect(after.nodes).toBe(before.nodes);
    expect(after.edges).toBe(before.edges);
  });
});
