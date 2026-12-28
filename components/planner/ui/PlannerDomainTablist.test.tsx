import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  PlannerDomainTablist,
  type PlannerDomain,
  type PlannerDomainTablistVariant,
} from './PlannerDomainTablist';

function ControlledTablist({
  variant,
  initialMode = 'electric',
  panelId = 'test-domain-panel',
  onSelectSpy,
  onActiveTabIdChange,
}: {
  variant: PlannerDomainTablistVariant;
  initialMode?: PlannerDomain;
  panelId?: string;
  onSelectSpy?: (mode: PlannerDomain) => void;
  onActiveTabIdChange?: (tabId: string | null) => void;
}) {
  const [viewMode, setViewMode] = useState<PlannerDomain>(initialMode);
  return (
    <PlannerDomainTablist
      variant={variant}
      viewMode={viewMode}
      onSelectViewMode={(mode) => {
        setViewMode(mode);
        onSelectSpy?.(mode);
      }}
      panelId={panelId}
      onActiveTabIdChange={onActiveTabIdChange}
    />
  );
}

describe('PlannerDomainTablist', () => {
  it.each([
    {
      variant: 'toolbar' as const,
      tablistName: 'Planbereich wählen',
      electricTestId: 'viewmode-electric',
      waterTestId: 'viewmode-water',
    },
    {
      variant: 'phone-parts' as const,
      tablistName: 'Planbereich',
      electricTestId: 'phone-parts-viewmode-electric',
      waterTestId: 'phone-parts-viewmode-water',
    },
    {
      variant: 'phone-canvas' as const,
      tablistName: 'Bereich',
      electricTestId: 'phone-viewmode-electric',
      waterTestId: 'phone-viewmode-water',
    },
  ])(
    'Variante $variant setzt roving tabIndex, aria-selected, aria-controls und unterstützt ArrowRight/ArrowLeft/Home/End',
    ({ variant, tablistName, electricTestId, waterTestId }) => {
      const onSelectSpy = vi.fn();
      render(<ControlledTablist variant={variant} onSelectSpy={onSelectSpy} panelId="panel-42" />);

      const tablist = screen.getByRole('tablist', { name: tablistName });
      expect(tablist).toBeInTheDocument();

      const electricTab = screen.getByTestId(electricTestId);
      const waterTab = screen.getByTestId(waterTestId);

      expect(electricTab).toHaveAttribute('role', 'tab');
      expect(waterTab).toHaveAttribute('role', 'tab');
      expect(electricTab).toHaveAttribute('aria-selected', 'true');
      expect(waterTab).toHaveAttribute('aria-selected', 'false');
      expect(electricTab).toHaveAttribute('tabindex', '0');
      expect(waterTab).toHaveAttribute('tabindex', '-1');
      expect(electricTab).toHaveAttribute('aria-controls', 'panel-42');
      expect(waterTab).toHaveAttribute('aria-controls', 'panel-42');
      expect(electricTab.id).not.toBe('');
      expect(waterTab.id).not.toBe('');
      expect(electricTab.id).not.toBe(waterTab.id);

      electricTab.focus();
      expect(electricTab).toHaveFocus();

      fireEvent.keyDown(electricTab, { key: 'ArrowRight' });
      expect(onSelectSpy).toHaveBeenLastCalledWith('water');
      expect(waterTab).toHaveFocus();
      expect(waterTab).toHaveAttribute('aria-selected', 'true');
      expect(waterTab).toHaveAttribute('tabindex', '0');
      expect(electricTab).toHaveAttribute('aria-selected', 'false');
      expect(electricTab).toHaveAttribute('tabindex', '-1');

      fireEvent.keyDown(waterTab, { key: 'ArrowRight' });
      expect(onSelectSpy).toHaveBeenLastCalledWith('electric');
      expect(electricTab).toHaveFocus();
      expect(electricTab).toHaveAttribute('aria-selected', 'true');
      expect(electricTab).toHaveAttribute('tabindex', '0');

      fireEvent.keyDown(electricTab, { key: 'ArrowLeft' });
      expect(onSelectSpy).toHaveBeenLastCalledWith('water');
      expect(waterTab).toHaveFocus();

      fireEvent.keyDown(waterTab, { key: 'Home' });
      expect(onSelectSpy).toHaveBeenLastCalledWith('electric');
      expect(electricTab).toHaveFocus();

      fireEvent.keyDown(electricTab, { key: 'End' });
      expect(onSelectSpy).toHaveBeenLastCalledWith('water');
      expect(waterTab).toHaveFocus();
    }
  );

  it('erzeugt mit useId() eindeutige Tab-IDs für mehrere Instanzen', () => {
    render(
      <div>
        <PlannerDomainTablist variant="phone-canvas" viewMode="electric" onSelectViewMode={vi.fn()} />
        <PlannerDomainTablist variant="phone-canvas" viewMode="electric" onSelectViewMode={vi.fn()} />
      </div>
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    const ids = new Set(tabs.map((tab) => tab.id));
    expect(ids.size).toBe(4);
  });

  it('meldet aktive Tab-ID bei Mount, Wechsel und null beim Unmount', () => {
    const onActiveTabIdChange = vi.fn();
    const { unmount } = render(
      <ControlledTablist variant="toolbar" onActiveTabIdChange={onActiveTabIdChange} />
    );

    const electricTab = screen.getByTestId('viewmode-electric');
    const waterTab = screen.getByTestId('viewmode-water');
    expect(onActiveTabIdChange).toHaveBeenLastCalledWith(electricTab.id);

    fireEvent.click(waterTab);
    expect(onActiveTabIdChange).toHaveBeenLastCalledWith(waterTab.id);

    unmount();
    expect(onActiveTabIdChange).toHaveBeenLastCalledWith(null);
  });
});
