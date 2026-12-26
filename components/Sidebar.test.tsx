import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Sidebar } from './Sidebar';
import { usePlannerStore } from '../store/usePlannerStore';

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
      expect(screen.getAllByRole('option', { selected: true })).toEqual([shunt]);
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

    it('filtert über die Hersteller-Buttons und klappt Treffer automatisch auf', () => {
      render(<Sidebar mode="water" />);
      const seafloBtn = screen.getByRole('button', { name: 'Seaflo' });
      expect(seafloBtn).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(seafloBtn);
      expect(seafloBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('Seaflo 33-Series 12V')).toBeInTheDocument();
      expect(screen.queryByText('Shurflo Trail King 7 12V')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Alle' }));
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

      const victronBtn = screen.getByRole('button', { name: 'Victron' });
      victronBtn.focus();
      fireEvent.click(victronBtn);

      expect(victronBtn).toHaveAttribute('aria-pressed', 'true');
      expect(document.activeElement).toBe(victronBtn);
      expect(status.textContent).toMatch(/^Filter Victron: \d+ Treffer\.$/);
      expect(usePlannerStore.getState().plannerMessage).toBeNull();

      const allBtn = screen.getByRole('button', { name: 'Alle' });
      allBtn.focus();
      fireEvent.click(allBtn);

      expect(allBtn).toHaveAttribute('aria-pressed', 'true');
      expect(document.activeElement).toBe(allBtn);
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

    it('zeigt Eigene Modelle an und erlaubt Umbenennen und Löschen ohne verschachtelte Buttons', () => {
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
        expect(screen.getByRole('button', { name: /Eigene Modelle/i })).toBeInTheDocument();
        expect(screen.getByText('Mein Lynx Custom')).toBeInTheDocument();

        // Rename custom preset
        fireEvent.click(screen.getByTestId('custom-preset-rename'));
        const renameInput = screen.getByLabelText(/Neuer Name für Mein Lynx Custom/i);
        fireEvent.change(renameInput, { target: { value: 'Mein Lynx 1000A' } });
        fireEvent.click(screen.getByTestId('custom-preset-rename-confirm'));
        expect(screen.getByText('Mein Lynx 1000A')).toBeInTheDocument();

        // Delete custom preset
        fireEvent.click(screen.getByTestId('custom-preset-delete'));
        expect(screen.queryByText('Mein Lynx 1000A')).not.toBeInTheDocument();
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

    it('hält die Hersteller-Filterleiste über Roving-Tabindex bei genau einem Tab-Stopp und navigiert per Pfeiltasten', () => {
      render(<Sidebar />);
      const group = screen.getByTestId('sidebar-brand-filters');
      const buttons = Array.from(group.querySelectorAll('button'));
      expect(buttons.length).toBeGreaterThan(2);

      // Standardmäßig ist nur „Alle“ im Tab-Fokusfluss
      expect(buttons[0]).toHaveAttribute('tabindex', '0');
      for (const btn of buttons.slice(1)) {
        expect(btn).toHaveAttribute('tabindex', '-1');
      }

      // Pfeiltasten + Home/End verschieben den Fokus zyklisch
      buttons[0]!.focus();
      fireEvent.keyDown(group, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(buttons[1]);

      fireEvent.keyDown(group, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(buttons[0]);

      fireEvent.keyDown(group, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(buttons[buttons.length - 1]);

      fireEvent.keyDown(group, { key: 'Home' });
      expect(document.activeElement).toBe(buttons[0]);

      fireEvent.keyDown(group, { key: 'End' });
      expect(document.activeElement).toBe(buttons[buttons.length - 1]);

      // Aktiver Hersteller übernimmt den einzelnen Tab-Stopp
      fireEvent.click(buttons[1]!);
      expect(buttons[0]).toHaveAttribute('tabindex', '-1');
      expect(buttons[1]).toHaveAttribute('tabindex', '0');
    });
  });
});
