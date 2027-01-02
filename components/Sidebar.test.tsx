import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Sidebar } from './Sidebar';
import { usePlannerStore } from '../store/usePlannerStore';
import { resetCustomPresetsCacheForTests } from './sidebar/useCustomPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../lib/storageKeys';

describe('Sidebar Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    usePlannerStore.setState({ nodes: [], edges: [] });
  });

  describe('Rendering', () => {
    it('renders electric components by default', () => {
      render(<Sidebar />);
      expect(screen.getByText('Batterie')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Strom verteilen/ }));
      expect(screen.getByText('Batteriemonitor (Shunt)')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Strom laden/ }));
      expect(screen.getByText('Solarmodul')).toBeInTheDocument();
      expect(screen.queryByText('Frischwassertank')).not.toBeInTheDocument();
    });

    it('renders water components when mode is water', () => {
      render(<Sidebar mode="water" />);
      expect(screen.getByText('Frischwassertank')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Fördern & filtern/ }));
      expect(screen.getByText('Wasserpumpe')).toBeInTheDocument();
      expect(screen.queryByText('Batterie')).not.toBeInTheDocument();
    });
  });

  describe('Katalogauswahl (B5)', () => {
    it('setzt genau die fokussierte Option auf aria-selected=true', () => {
      render(<Sidebar />);
      const battery = screen.getByRole('option', { name: /Hinzufügen: Batterie\./ });

      expect(battery).toHaveAttribute('aria-selected', 'false');
      expect(battery.closest('[role="listbox"]')).toHaveAttribute('aria-label', 'Strom speichern');
      fireEvent.focus(battery);
      expect(battery).toHaveAttribute('aria-selected', 'true');

      fireEvent.click(screen.getByRole('button', { name: /Strom verteilen/ }));
      const shunt = screen.getByRole('option', { name: /Hinzufügen: .*Batteriemonitor/ });
      fireEvent.focus(shunt);

      expect(shunt).toHaveAttribute('aria-selected', 'true');
      expect(battery).toHaveAttribute('aria-selected', 'false');
      expect(within(screen.getByTestId('sidebar-scroll')).getAllByRole('option', { selected: true })).toEqual(
        [shunt]
      );
    });
  });

  describe('Search and Filtering', () => {
    it('filters components based on search term', () => {
      render(<Sidebar />);
      const searchInput = screen.getByPlaceholderText('Komponente suchen…');

      fireEvent.change(searchInput, { target: { value: 'Solar' } });

      expect(screen.getByText('Solarmodul')).toBeInTheDocument();
      expect(screen.queryByText('Batterie')).not.toBeInTheDocument();
    });

    it('shows empty state when no components match search', () => {
      render(<Sidebar />);
      const searchInput = screen.getByPlaceholderText('Komponente suchen…');

      fireEvent.change(searchInput, { target: { value: 'XYZ123' } });

      expect(screen.getByText(/Keine Treffer für/)).toBeInTheDocument();
      // Using getAllByRole because both the clear search icon and the empty state button have the same aria-label/text
      const resetButtons = screen.getAllByRole('button', { name: 'Filter zurücksetzen' });
      expect(resetButtons.length).toBeGreaterThan(0);

      fireEvent.click(resetButtons[resetButtons.length - 1]!);
      expect((searchInput as HTMLInputElement).value).toBe('');
    });
  });

  describe('Drag and Drop', () => {
    it('handles pointer drag and drop over react-flow pane', () => {
      render(<Sidebar />);

      // Mock document.elementsFromPoint to simulate dropping over the canvas
      const mockElementsFromPoint = vi
        .fn()
        .mockReturnValue([{ classList: { contains: (cls: string) => cls === 'react-flow__pane' } }]);
      document.elementsFromPoint = mockElementsFromPoint;

      // Spy on window.dispatchEvent
      const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

      const batteryItem = screen.getByText('Batterie');

      // Simulate pointer down to start drag
      fireEvent.pointerDown(batteryItem, { clientX: 10, clientY: 10 });

      // Simulate pointer move
      const pointerMoveEvent = new Event('pointermove');
      Object.assign(pointerMoveEvent, { clientX: 100, clientY: 100 });
      document.dispatchEvent(pointerMoveEvent);

      // Simulate pointer up to drop
      const pointerUpEvent = new Event('pointerup');
      Object.assign(pointerUpEvent, { clientX: 100, clientY: 100 });
      document.dispatchEvent(pointerUpEvent);

      expect(mockElementsFromPoint).toHaveBeenCalledWith(100, 100);

      expect(dispatchEventSpy).toHaveBeenCalled();
      const dispatchedEvent = dispatchEventSpy.mock.calls[0]![0] as CustomEvent;
      expect(dispatchedEvent.type).toBe('custom-node-drop');
      expect(dispatchedEvent.detail).toEqual({
        clientX: 100,
        clientY: 100,
        type: 'battery',
        label: 'Batterie',
      });
    });

    it('does not dispatch event if not dropped over react-flow pane', () => {
      render(<Sidebar />);

      // Mock document.elementsFromPoint to simulate dropping outside the canvas
      const mockElementsFromPoint = vi.fn().mockReturnValue([{ classList: { contains: () => false } }]);
      document.elementsFromPoint = mockElementsFromPoint;

      // Spy on window.dispatchEvent
      const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

      const batteryItem = screen.getByText('Batterie');

      // Simulate pointer down to start drag
      fireEvent.pointerDown(batteryItem, { clientX: 10, clientY: 10 });

      // Simulate pointer up to drop
      const pointerUpEvent = new Event('pointerup');
      Object.assign(pointerUpEvent, { clientX: 100, clientY: 100 });
      document.dispatchEvent(pointerUpEvent);

      expect(dispatchEventSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'custom-node-drop' })
      );
    });
  });

  describe('Hardware-Presets & Markenfilter', () => {
    it('klappt Preset-Gruppen bei leerer Suche standardmäßig ein', () => {
      render(<Sidebar />);
      const presetToggle = screen.getByRole('button', { name: /Modelle: Ladetechnik/ });
      expect(presetToggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Victron SmartSolar MPPT 100/30')).not.toBeInTheDocument();
    });

    it('findet Hardware-Modelle über Hersteller- und Modellsuche', () => {
      render(<Sidebar />);
      const searchInput = screen.getByPlaceholderText('Komponente suchen…');

      fireEvent.change(searchInput, { target: { value: 'MPPT 100/30' } });
      expect(screen.getByText('Victron SmartSolar MPPT 100/30')).toBeInTheDocument();
      expect(screen.queryByText('Victron SmartSolar MPPT 75/15')).not.toBeInTheDocument();

      fireEvent.change(searchInput, { target: { value: 'Victron' } });
      expect(screen.getByText('Victron LiFePO4 12,8V 200Ah Smart')).toBeInTheDocument();
      expect(screen.getByText('Victron MultiPlus 12/1600/70')).toBeInTheDocument();
    });

    it('filtert über das Hersteller-Dropdown, zeigt Inline-Reset-Button und klappt Treffer automatisch auf', () => {
      render(<Sidebar mode="water" />);
      const brandSelect = screen.getByTestId('sidebar-brand-select') as HTMLSelectElement;
      expect(brandSelect.value).toBe('');
      expect(screen.queryByTestId('sidebar-brand-clear')).not.toBeInTheDocument();

      fireEvent.change(brandSelect, { target: { value: 'Seaflo' } });
      expect(brandSelect.value).toBe('Seaflo');
      expect(screen.getByText('Seaflo 33-Series 12V')).toBeInTheDocument();
      expect(screen.queryByText('Shurflo Trail King 7 12V')).not.toBeInTheDocument();

      const clearBtn = screen.getByTestId('sidebar-brand-clear');
      fireEvent.click(clearBtn);
      expect(brandSelect.value).toBe('');
      expect(screen.queryByTestId('sidebar-brand-clear')).not.toBeInTheDocument();
      expect(screen.getByText('Frischwassertank')).toBeInTheDocument();
    });

    it('überträgt beim Ziehen eines Hardware-Presets die komplette Datenblatt-Payload', () => {
      render(<Sidebar />);
      const searchInput = screen.getByPlaceholderText('Komponente suchen…');
      fireEvent.change(searchInput, { target: { value: 'MPPT 100/30' } });

      document.elementsFromPoint = vi
        .fn()
        .mockReturnValue([{ classList: { contains: (cls: string) => cls === 'react-flow__pane' } }]);
      const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

      const presetTile = screen.getByText('Victron SmartSolar MPPT 100/30');
      fireEvent.pointerDown(presetTile, { clientX: 10, clientY: 10 });
      const pointerUpEvent = new Event('pointerup');
      Object.assign(pointerUpEvent, { clientX: 200, clientY: 150 });
      document.dispatchEvent(pointerUpEvent);

      const dropCall = dispatchEventSpy.mock.calls.find(
        (call) => (call[0] as CustomEvent).type === 'custom-node-drop'
      );
      expect(dropCall).toBeDefined();
      const detail = (
        dropCall![0] as CustomEvent<{
          type: string;
          label: string;
          data: Record<string, unknown>;
        }>
      ).detail;
      expect(detail.type).toBe('mpptController');
      expect(detail.label).toBe('Victron SmartSolar MPPT 100/30');
      expect(detail.data).toMatchObject({
        presetId: 'victron-smartsolar-mppt-100-30',
        manufacturer: 'Victron Energy',
        model: 'SmartSolar MPPT 100/30',
        amps: 30,
        maxPvVoltage: 100,
        efficiency: 98,
      });
    });

    it('kündigt Markenfilter sofort über eine persistente role="status"-Region an, ohne Fokus oder PlannerMessageSlot zu verändern', () => {
      usePlannerStore.setState({ plannerMessage: null });
      render(<Sidebar />);

      const status = screen.getByTestId('sidebar-filter-status');
      expect(status).toHaveAttribute('role', 'status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveAttribute('aria-atomic', 'true');
      expect(status.textContent).toBe('');

      const brandSelect = screen.getByTestId('sidebar-brand-select') as HTMLSelectElement;
      brandSelect.focus();
      fireEvent.change(brandSelect, { target: { value: 'Victron Energy' } });

      expect(brandSelect.value).toBe('Victron Energy');
      expect(document.activeElement).toBe(brandSelect);
      expect(status.textContent).toMatch(/^Filter Victron: \d+ Treffer\.$/);
      expect(usePlannerStore.getState().plannerMessage).toBeNull();

      fireEvent.change(brandSelect, { target: { value: '' } });

      expect(brandSelect.value).toBe('');
      expect(document.activeElement).toBe(brandSelect);
      expect(status.textContent).toMatch(/^Alle Hersteller: \d+ im Katalog\.$/);
      expect(usePlannerStore.getState().plannerMessage).toBeNull();
    });

    it('bricht lange Katalog-Kategorien wie „Modelle: Wechselrichter“ mehrzeilig um statt mit Ellipsis abzuschneiden', () => {
      render(<Sidebar />);
      const heading = screen.getByText('Modelle: Wechselrichter');
      expect(heading.className).not.toContain('truncate');
      expect(heading.className).toContain('whitespace-normal');
      expect(heading.className).toContain('break-words');
    });

    it('entprellt Suchergebnis-Ankündigungen um 300 ms', () => {
      vi.useFakeTimers();
      try {
        render(<Sidebar />);
        const status = screen.getByTestId('sidebar-filter-status');
        const searchInput = screen.getByPlaceholderText('Komponente suchen…');

        fireEvent.change(searchInput, { target: { value: 'Sol' } });
        act(() => {
          vi.advanceTimersByTime(150);
        });
        expect(status.textContent).toBe('');

        fireEvent.change(searchInput, { target: { value: 'Solar' } });
        act(() => {
          vi.advanceTimersByTime(299);
        });
        expect(status.textContent).toBe('');

        act(() => {
          vi.advanceTimersByTime(1);
        });
        expect(status.textContent).toMatch(/^Suche „Solar“: \d+ Treffer\.$/);
      } finally {
        vi.useRealTimers();
      }
    });

    it('zeigt passende Multi-Volt- und 24-/48-V-Presets standardmäßig an und blendet Modelle anderer Spannung mit dynamischem Hinweis aus', () => {
      // 12V default: compatible 12V presets visible, native 24V/48V models hidden behind dynamic notice
      const { unmount } = render(<Sidebar />);
      const notice12 = screen.getByTestId('sidebar-voltage-preset-notice');
      expect(notice12).toHaveTextContent(/Modelle anderer Spannung für 12-V-Plan ausgeblendet/);
      const toggle12 = screen.getByTestId('sidebar-toggle-incompatible-presets');
      expect(toggle12).toHaveTextContent('Andere Spannungen einblenden');
      unmount();

      // 24V plan (25.6V LiFePO4): native 24V batteries & multi-voltage MPPTs visible by default
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bat-24',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: '24V LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
          },
        ] as never,
      });

      const { unmount: unmount24 } = render(<Sidebar />);
      expect(screen.getByTestId('sidebar-voltage-preset-notice')).toHaveTextContent(
        /Modelle anderer Spannung für 24-V-Plan ausgeblendet/
      );
      // Native 24V batteries & multi-voltage MPPTs appear without toggling
      fireEvent.click(screen.getByRole('button', { name: /Modelle: Batterien/ }));
      expect(screen.getByText('Victron LiFePO4 25,6V 200Ah Smart')).toBeInTheDocument();
      expect(screen.queryByText('Victron LiFePO4 12,8V 100Ah Smart')).not.toBeInTheDocument();

      // Toggle visible -> incompatible 12V/48V presets appear with dynamic voltage mismatch badges
      const toggleBtn = screen.getByTestId('sidebar-toggle-incompatible-presets');
      expect(toggleBtn).toHaveTextContent('Andere Spannungen einblenden');
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveTextContent('Andere Spannungen ausblenden');

      expect(screen.getByText('Victron LiFePO4 12,8V 100Ah Smart')).toBeInTheDocument();
      expect(screen.getByText('Renogy Core 48V 100Ah LiFePO4')).toBeInTheDocument();
      const badges = screen.getAllByTestId('preset-voltage-mismatch-badge');
      expect(badges.length).toBeGreaterThan(0);
      expect(badges.some((b) => b.textContent === '12 V')).toBe(true);
      const badge48 = badges.find((b) => b.textContent === '48 V');
      expect(badge48).toBeDefined();
      expect(badge48).toHaveAttribute(
        'title',
        'Dieses Hardware-Modell ist für 48 V ausgelegt und weicht von der aktuellen Systemspannung ab.'
      );
      unmount24();

      // 48V plan (51.2V LiFePO4): native 48V batteries, inverters & multi-voltage presets visible by default
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bat-48',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: '48V LiFePO4', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 },
          },
        ] as never,
      });

      render(<Sidebar />);
      expect(screen.getByTestId('sidebar-voltage-preset-notice')).toHaveTextContent(
        /Modelle anderer Spannung für 48-V-Plan ausgeblendet/
      );
      fireEvent.click(screen.getByRole('button', { name: /Modelle: Batterien/ }));
      expect(screen.getByText('Renogy Core 48V 100Ah LiFePO4')).toBeInTheDocument();
      expect(screen.queryByText('Victron LiFePO4 12,8V 100Ah Smart')).not.toBeInTheDocument();
    });

    it('zeigt Eigene Modelle als semantische Liste an und erlaubt Pfeilnavigation, Umbenennen und Löschen ohne Listbox-Verstoß', () => {
      window.localStorage.setItem(
        'elektroplaner-custom-presets-v1',
        JSON.stringify([
          {
            id: 'custom:mein-lynx',
            type: 'busbar',
            mode: 'electric',
            label: 'Mein Lynx Custom',
            manufacturer: 'Victron Energy',
            model: 'Lynx Custom',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: 'Zweipolig (+/-) · 1000 A',
            supportedVoltages: [12, 24, 48],
            data: {
              role: 'dual',
              rating: 1000,
              fused: true,
              fuseSlots: 4,
              branchFuseRating: 100,
              fuseType: 'mega',
            },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ])
      );
      try {
        render(<Sidebar />);
        const customSection = screen.getByTestId('sidebar-custom-presets-section');
        expect(screen.getByRole('button', { name: /Eigene Modelle/i })).toBeInTheDocument();

        // Semantische Liste statt role="listbox" mit unzulässigen Kind-Buttons
        const customList = within(customSection).getByRole('list', { name: 'Eigene Modelle' });
        const customItems = within(customList).getAllByRole('listitem');
        expect(customItems).toHaveLength(1);
        expect(within(customSection).queryByRole('listbox')).not.toBeInTheDocument();
        expect(within(customSection).queryByRole('option')).not.toBeInTheDocument();

        const customTileButton = within(customItems[0]!).getByRole('button', {
          name: /Hinzufügen: Mein Lynx Custom\./,
        });
        expect(customTileButton).not.toHaveAttribute('role');
        expect(customTileButton).not.toHaveAttribute('aria-selected');

        // Fokus markiert die Zeile per data-selected und Pfeilnavigation funktioniert
        act(() => {
          customTileButton.focus();
        });
        expect(customTileButton).toHaveAttribute('data-selected', 'true');
        fireEvent.keyDown(customTileButton, { key: 'ArrowUp' });
        expect(document.activeElement).not.toBe(customTileButton);
        expect(document.activeElement).toHaveAttribute('data-testid', 'sidebar-item');
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(customTileButton);

        // Rename custom preset (Formular sitzt gültig im <li>)
        fireEvent.click(screen.getByTestId('custom-preset-rename'));
        const renameForm = within(customList).getByTestId('custom-preset-rename-form');
        expect(renameForm.closest('li')).toBeInTheDocument();
        const renameInput = screen.getByLabelText(/Neuer Name für Mein Lynx Custom/i);
        fireEvent.change(renameInput, { target: { value: 'Mein Lynx 1000A' } });
        fireEvent.click(screen.getByTestId('custom-preset-rename-confirm'));
        expect(screen.getByText('Mein Lynx 1000A')).toBeInTheDocument();
        expect(screen.getByTestId('custom-preset-rename')).toHaveFocus();

        // Delete custom preset — leere Liste wird nicht mehr gerendert
        fireEvent.click(screen.getByTestId('custom-preset-delete'));
        expect(screen.queryByText('Mein Lynx 1000A')).not.toBeInTheDocument();
        expect(within(customSection).queryByRole('list', { name: 'Eigene Modelle' })).not.toBeInTheDocument();
      } finally {
        window.localStorage.removeItem('elektroplaner-custom-presets-v1');
      }
    });

    it('zeigt DACH- und Verteilungs-Markenfilter wie Blue Sea, Votronic und Liontron an', () => {
      render(<Sidebar />);
      const brandGroup = screen.getByTestId('sidebar-brand-filters');
      expect(brandGroup).toHaveTextContent('Victron');
      expect(brandGroup).toHaveTextContent('Votronic');
      expect(brandGroup).toHaveTextContent('Blue Sea');
      expect(brandGroup).toHaveTextContent('Liontron');
    });

    it('listet Blue Sea genau einmal im kompakten Hersteller-Dropdown und zeigt alle Blue-Sea-Modelle an', () => {
      render(<Sidebar />);
      const brandSelect = screen.getByTestId('sidebar-brand-select') as HTMLSelectElement;
      const options = Array.from(brandSelect.options);
      expect(options[0]?.textContent).toMatch(/^Alle Hersteller \(\d+\)$/);
      expect(options.filter((opt) => opt.textContent === 'Blue Sea')).toHaveLength(1);

      fireEvent.change(brandSelect, { target: { value: 'Blue Sea Systems' } });
      expect(screen.getByText('Blue Sea SafetyHub 150')).toBeInTheDocument();
      expect(screen.getByText('Blue Sea MiniBus 100 A')).toBeInTheDocument();
      expect(screen.getByTestId('sidebar-brand-clear')).toBeInTheDocument();
    });

    it('stellt den Abschnittskopf „Eigene Modelle“ ohne Ellipsis-Abschnitt neben Verwalten dar', () => {
      render(<Sidebar />);
      const customSection = screen.getByTestId('sidebar-custom-presets-section');
      const headingText = screen.getByText('Eigene Modelle');
      expect(headingText.className).not.toContain('truncate');
      expect(headingText.className).toContain('whitespace-nowrap');
      expect(customSection).toHaveTextContent('Verwalten');
    });

    it('bewegt den Fokus nach dem Löschen eines eigenen Modells auf die benachbarte Zeile', () => {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'custom:alpha',
            type: 'battery',
            mode: 'electric',
            label: 'Eigenes Modell Alpha',
            manufacturer: 'Eigenbau',
            model: 'Alpha',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'custom:beta',
            type: 'battery',
            mode: 'electric',
            label: 'Eigenes Modell Beta',
            manufacturer: 'Eigenbau',
            model: 'Beta',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '200 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:01.000Z',
            updatedAt: '2026-01-01T00:00:01.000Z',
          },
        ])
      );
      resetCustomPresetsCacheForTests();
      try {
        render(<Sidebar />);
        const customSection = screen.getByTestId('sidebar-custom-presets-section');
        const deleteButtons = within(customSection).getAllByTestId('custom-preset-delete');
        expect(deleteButtons).toHaveLength(2);

        act(() => {
          deleteButtons[0]!.focus();
        });
        fireEvent.click(deleteButtons[0]!);

        const remainingRows = within(customSection).getAllByTestId('sidebar-item');
        expect(remainingRows).toHaveLength(1);
        expect(remainingRows[0]).toHaveTextContent('Eigenes Modell Beta');
        expect(remainingRows[0]).toHaveFocus();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('bewegt den Fokus nach dem Löschen des letzten eigenen Modells auf „Verwalten“', () => {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'custom:solo',
            type: 'battery',
            mode: 'electric',
            label: 'Letztes Eigenes Modell',
            manufacturer: 'Eigenbau',
            model: 'Solo',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ])
      );
      resetCustomPresetsCacheForTests();
      try {
        render(<Sidebar />);
        const deleteBtn = screen.getByTestId('custom-preset-delete');
        act(() => {
          deleteBtn.focus();
        });
        fireEvent.click(deleteBtn);

        expect(screen.queryByText('Letztes Eigenes Modell')).not.toBeInTheDocument();
        expect(screen.getByTestId('sidebar-manage-custom-presets')).toHaveFocus();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('bewegt den Fokus auf „Filter zurücksetzen“, wenn das Löschen des einzigen Suchtreffers den Leerzustand zeigt', () => {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'custom:unikat',
            type: 'battery',
            mode: 'electric',
            label: 'UnikatZ999Akku',
            manufacturer: 'Eigenbau',
            model: 'Z999',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ])
      );
      resetCustomPresetsCacheForTests();
      try {
        render(<Sidebar />);
        const searchInput = screen.getByPlaceholderText('Komponente suchen…');
        fireEvent.change(searchInput, { target: { value: 'UnikatZ999Akku' } });

        const deleteBtn = screen.getByTestId('custom-preset-delete');
        act(() => {
          deleteBtn.focus();
        });
        fireEvent.click(deleteBtn);

        expect(screen.getByText(/Keine Treffer für/)).toBeInTheDocument();
        const resetButtons = screen.getAllByRole('button', { name: 'Filter zurücksetzen' });
        const emptyStateResetBtn = resetButtons[resetButtons.length - 1]!;
        expect(emptyStateResetBtn).toHaveFocus();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('bewegt den Fokus auf die benachbarte Zeile, wenn ein umbenanntes eigenes Modell aus dem aktiven Suchfilter fällt', () => {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'custom:filter-a',
            type: 'battery',
            mode: 'electric',
            label: 'FilterMatch Alpha',
            manufacturer: 'Eigenbau',
            model: 'Alpha',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'custom:filter-b',
            type: 'battery',
            mode: 'electric',
            label: 'FilterMatch Beta',
            manufacturer: 'Eigenbau',
            model: 'Beta',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '200 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:01.000Z',
            updatedAt: '2026-01-01T00:00:01.000Z',
          },
        ])
      );
      resetCustomPresetsCacheForTests();
      try {
        render(<Sidebar />);
        const searchInput = screen.getByPlaceholderText('Komponente suchen…');
        fireEvent.change(searchInput, { target: { value: 'FilterMatch' } });

        const customSection = screen.getByTestId('sidebar-custom-presets-section');
        const renameButtons = within(customSection).getAllByTestId('custom-preset-rename');
        expect(renameButtons).toHaveLength(2);

        fireEvent.click(renameButtons[0]!);
        const renameInput = screen.getByLabelText(/Neuer Name für FilterMatch Alpha/i);
        fireEvent.change(renameInput, { target: { value: 'Anderer Name' } });
        fireEvent.click(screen.getByTestId('custom-preset-rename-confirm'));

        const remainingRows = within(customSection).getAllByTestId('sidebar-item');
        expect(remainingRows).toHaveLength(1);
        expect(remainingRows[0]).toHaveTextContent('FilterMatch Beta');
        expect(remainingRows[0]).toHaveFocus();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('bewegt den Fokus auf „Verwalten“ oder „Filter zurücksetzen“, wenn das letzte gefilterte eigene Modell beim Umbenennen verschwindet', () => {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'custom:filter-solar',
            type: 'battery',
            mode: 'electric',
            label: 'SolarSpeicher Eigenbau',
            manufacturer: 'Eigenbau',
            model: 'S1',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'custom:filter-only',
            type: 'battery',
            mode: 'electric',
            label: 'UnikatRenameZ888',
            manufacturer: 'Eigenbau',
            model: 'Z888',
            category: 'Eigene Modelle',
            description: 'Eigenes Modell',
            specsSummary: '100 Ah · LiFePO4',
            supportedVoltages: [12],
            data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            createdAt: '2026-01-01T00:00:01.000Z',
            updatedAt: '2026-01-01T00:00:01.000Z',
          },
        ])
      );
      resetCustomPresetsCacheForTests();
      try {
        // Fall 1: Andere Katalogtreffer ("Solar") bleiben sichtbar -> Fokus auf „Verwalten“
        const { unmount } = render(<Sidebar />);
        const searchInput = screen.getByPlaceholderText('Komponente suchen…');
        fireEvent.change(searchInput, { target: { value: 'Solar' } });

        fireEvent.click(screen.getByTestId('custom-preset-rename'));
        const renameInput = screen.getByLabelText(/Neuer Name für SolarSpeicher Eigenbau/i);
        fireEvent.change(renameInput, { target: { value: 'Heck-Batterie' } });
        fireEvent.click(screen.getByTestId('custom-preset-rename-confirm'));

        expect(screen.getByTestId('sidebar-manage-custom-presets')).toHaveFocus();
        unmount();

        // Fall 2: Einziger Suchtreffer verschwindet -> Fokus auf „Filter zurücksetzen“
        render(<Sidebar />);
        const searchInput2 = screen.getByPlaceholderText('Komponente suchen…');
        fireEvent.change(searchInput2, { target: { value: 'UnikatRenameZ888' } });

        fireEvent.click(screen.getByTestId('custom-preset-rename'));
        const renameInput2 = screen.getByLabelText(/Neuer Name für UnikatRenameZ888/i);
        fireEvent.change(renameInput2, { target: { value: 'OhneTrefferAkku' } });
        fireEvent.click(screen.getByTestId('custom-preset-rename-confirm'));

        expect(screen.getByText(/Keine Treffer für/)).toBeInTheDocument();
        const resetButtons = screen.getAllByRole('button', { name: 'Filter zurücksetzen' });
        const emptyStateResetBtn = resetButtons[resetButtons.length - 1]!;
        expect(emptyStateResetBtn).toHaveFocus();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });
  });
});
