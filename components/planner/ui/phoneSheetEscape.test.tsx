import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerFlowNode } from '../../nodes/types';
import Inspector from '../../Inspector';
import { ComponentTile } from '../../sidebar/ComponentTile';
import { SidebarSearch } from '../../sidebar/SidebarSearch';
import type { Comp } from '../../sidebar/catalog';
import { usePhoneSheetFocus } from './usePhoneSheetFocus';

const customBatteryComp = {
  type: 'battery',
  label: 'Mein Custom Akku',
  description: 'Akku',
  icon: () => null,
  isCustomPreset: true,
  presetId: 'custom:akku-1',
} as unknown as Comp;

function MobileKatalogSheetHost({ onRename }: { onRename?: (presetId: string, nextLabel: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  usePhoneSheetFocus({
    open,
    sheetRef,
    initialFocusTarget: '#component-search',
    escapeCapture: false,
    onClose: () => setOpen(false),
    returnFocusTo: triggerRef,
  });

  return (
    <div>
      <button ref={triggerRef} type="button" data-testid="catalog-trigger" onClick={() => setOpen(true)}>
        Katalog öffnen
      </button>
      {open && (
        <div ref={sheetRef} role="region" aria-label="Katalog" tabIndex={-1} data-testid="katalog-sheet">
          <SidebarSearch value={search} onChange={setSearch} />
          <ComponentTile
            comp={customBatteryComp}
            accent="preset"
            onRenameCustomPreset={onRename ?? vi.fn()}
            onDeleteCustomPreset={vi.fn()}
          />
        </div>
      )}
    </div>
  );
}

function MobileDetailSheetHost() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const batteryNode: PlannerFlowNode = {
    id: 'bat-mobile-detail',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: {
      label: 'Aufbaubatterie',
      capacity: 100,
      chemistry: 'AGM',
      role: 'house',
    },
  };

  usePhoneSheetFocus({
    open,
    sheetRef,
    escapeCapture: false,
    onClose: () => setOpen(false),
    returnFocusTo: triggerRef,
  });

  return (
    <div>
      <button ref={triggerRef} type="button" data-testid="inspector-trigger" onClick={() => setOpen(true)}>
        Detail öffnen
      </button>
      {open && (
        <div ref={sheetRef} role="region" aria-label="Detail" tabIndex={-1} data-testid="detail-sheet">
          <Inspector selectedNode={batteryNode} onUpdateNodeData={vi.fn()} />
        </div>
      )}
    </div>
  );
}

describe('Mobile Katalog and Detail sheet layered Escape handling', () => {
  it('closes mobile Katalog immediately on Escape when #component-search is empty and restores focus', () => {
    render(<MobileKatalogSheetHost />);

    const trigger = screen.getByTestId('catalog-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const searchInput = document.getElementById('component-search');
    expect(searchInput).not.toBeNull();
    expect(document.activeElement).toBe(searchInput);

    fireEvent.keyDown(searchInput!, { key: 'Escape', bubbles: true });

    expect(screen.queryByTestId('katalog-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('clears a non-empty #component-search on first Escape and closes mobile Katalog on second Escape', () => {
    render(<MobileKatalogSheetHost />);

    const trigger = screen.getByTestId('catalog-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const searchInput = screen.getByTestId('sidebar-search') as HTMLInputElement;
    expect(document.activeElement).toBe(searchInput);

    fireEvent.change(searchInput, { target: { value: 'Solar' } });
    expect(searchInput.value).toBe('Solar');

    // First Escape clears only the search query and keeps focus in #component-search
    fireEvent.keyDown(searchInput, { key: 'Escape', bubbles: true });
    expect(screen.getByTestId('katalog-sheet')).toBeInTheDocument();
    expect(searchInput.value).toBe('');
    expect(document.activeElement).toBe(searchInput);

    // Second Escape (now empty) closes the Katalog sheet and restores trigger focus
    fireEvent.keyDown(searchInput, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId('katalog-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('cancels custom-preset inline rename on first Escape and closes mobile Katalog on second Escape', () => {
    const onRename = vi.fn();
    render(<MobileKatalogSheetHost onRename={onRename} />);

    const trigger = screen.getByTestId('catalog-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    fireEvent.click(screen.getByTestId('custom-preset-rename'));
    const renameInput = screen.getByLabelText(/Neuer Name für Mein Custom Akku/) as HTMLInputElement;
    fireEvent.change(renameInput, { target: { value: 'Entwurf Name' } });
    expect(renameInput.value).toBe('Entwurf Name');

    // First Escape cancels inline rename, restores previous label & focus to rename button, keeps sheet open
    fireEvent.keyDown(renameInput, { key: 'Escape', bubbles: true });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByTestId('custom-preset-rename-form')).not.toBeInTheDocument();
    expect(screen.getByTestId('katalog-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-item')).toHaveAttribute('data-component-label', 'Mein Custom Akku');
    const renameTrigger = screen.getByTestId('custom-preset-rename');
    expect(document.activeElement).toBe(renameTrigger);

    // Second Escape closes the Katalog sheet and restores focus to the catalog button
    fireEvent.keyDown(renameTrigger, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId('katalog-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes HardwarePresetPicker on first Escape and closes mobile Detail sheet on second Escape', () => {
    render(<MobileDetailSheetHost />);

    const trigger = screen.getByTestId('inspector-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByTestId('detail-sheet')).toBeInTheDocument();

    const pickerToggle = screen.getByTestId('hardware-preset-picker-toggle');
    fireEvent.click(pickerToggle);

    const presetSearch = screen.getByTestId('hardware-preset-search');
    expect(presetSearch).toBeInTheDocument();
    presetSearch.focus();

    // First Escape closes only the inline HardwarePresetPicker and returns focus to its toggle button
    fireEvent.keyDown(presetSearch, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId('hardware-preset-search')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail-sheet')).toBeInTheDocument();
    expect(document.activeElement).toBe(pickerToggle);

    // Second Escape closes the Detail sheet and restores focus to the inspector trigger
    fireEvent.keyDown(pickerToggle, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId('detail-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });
});
