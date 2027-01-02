import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomPresetManagerModal } from './CustomPresetManagerModal';
import { ConfirmDialogHost } from '../ui/ConfirmDialog';
import { resetCustomPresetsCacheForTests } from './useCustomPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../../lib/storageKeys';
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import {
  PRESET_MANAGED_KEYS_BY_TYPE,
  type HardwarePresetNodeType,
} from '../../lib/domain/hardwarePresetMetadata';

describe('CustomPresetManagerModal', () => {
  beforeEach(() => {
    window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
    resetCustomPresetsCacheForTests();
  });

  it('supports create, update, duplicate, confirmed delete, and Escape close', async () => {
    const onClose = vi.fn();
    render(
      <>
        <CustomPresetManagerModal open onClose={onClose} />
        <ConfirmDialogHost />
      </>
    );

    expect(screen.getByRole('dialog', { name: 'Eigene Modelle verwalten' })).toBeInTheDocument();
    expect(screen.getByTestId('custom-preset-close-btn')).toBeInTheDocument();
    expect(screen.getByTestId('custom-preset-list')).toHaveTextContent(
      'Noch keine eigenen Modelle gespeichert. Nutze „Neues Modell“ oder das Formular.'
    );

    // Create new preset
    fireEvent.change(screen.getByTestId('custom-preset-label'), {
      target: { value: 'Meine 280Ah Batterie' },
    });
    fireEvent.change(screen.getByTestId('custom-preset-manufacturer'), { target: { value: 'Eigenbau' } });
    fireEvent.change(screen.getByTestId('custom-preset-model'), { target: { value: 'EVE 280K' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('gespeichert');
    expect(screen.getByTestId('custom-preset-list')).toHaveTextContent('Meine 280Ah Batterie');

    // Duplicate
    fireEvent.click(screen.getByTestId('custom-preset-duplicate'));
    expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('Kopie');

    // Delete copy (requires confirmation)
    fireEvent.click(screen.getByTestId('custom-preset-delete'));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    expect(confirmDialog).toHaveTextContent('Meine 280Ah Batterie (Kopie)');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('gelöscht');
    });

    // Escape closes modal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows an error alert when importing invalid JSON', async () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);
    const input = screen.getByTestId('custom-preset-import-input') as HTMLInputElement;
    const badFile = new File(['{invalid json'], 'bad.json', { type: 'application/json' });
    Object.defineProperty(badFile, 'text', { value: () => Promise.resolve('{invalid json') });

    fireEvent.change(input, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/JSON|Ungültig|Fehler/i);
    });
  });

  it('hides the file input from tab order/a11y tree and focuses the first visible control on open', async () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const fileInput = screen.getByTestId('custom-preset-import-input');
    expect(fileInput).toHaveAttribute('hidden');
    expect(fileInput).toHaveAttribute('tabindex', '-1');
    expect(fileInput).toHaveAttribute('aria-hidden', 'true');

    await waitFor(() => {
      expect(screen.getByTestId('custom-preset-import-btn')).toHaveFocus();
    });
  });

  it('omits role="listbox" when empty or filtered empty, and renders listbox only for populated options', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('custom-preset-list')).not.toHaveAttribute('role', 'listbox');

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Alpha Akku' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    expect(listbox).toBeInTheDocument();
    expect(within(listbox).getAllByRole('option')).toHaveLength(1);

    fireEvent.change(screen.getByTestId('custom-preset-search'), { target: { value: 'unbekannt' } });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('custom-preset-list')).toHaveTextContent(
      'Keine eigenen Modelle für diesen Suchbegriff.'
    );
  });

  it('supports roving tabIndex and ArrowDown/ArrowUp/Home/End navigation, resetting tab target on search filter', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    for (const label of ['Alpha 100Ah', 'Beta 200Ah', 'Gamma 300Ah']) {
      fireEvent.click(screen.getByTestId('custom-preset-new'));
      fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: label } });
      fireEvent.click(screen.getByTestId('custom-preset-save'));
    }

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    const options = within(listbox).getAllByRole('option');
    expect(options).toHaveLength(3);
    const first = options[0];
    const second = options[1];
    const third = options[2];
    if (!first || !second || !third) {
      throw new Error('Expected three option buttons');
    }

    act(() => {
      first.focus();
    });
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    expect(third).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(second, { key: 'End' });
    expect(third).toHaveFocus();
    expect(third).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(third, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(third).toHaveFocus();
    expect(third).toHaveAttribute('tabindex', '0');

    // Search filters out the currently focused third option ("Gamma 300Ah")
    fireEvent.change(screen.getByTestId('custom-preset-search'), { target: { value: 'Alpha' } });
    const remaining = within(
      screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' })
    ).getAllByRole('option');
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).toHaveAttribute('tabindex', '0');
  });

  it('groups supported system voltages in a fieldset with legend and mounts persistent live regions', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const voltageGroup = screen.getByRole('group', { name: 'Unterstützte Systemspannungen' });
    expect(voltageGroup.tagName).toBe('FIELDSET');
    expect(voltageGroup.querySelector('legend')).toHaveTextContent('Unterstützte Systemspannungen');
    expect(voltageGroup.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);

    const statusRegion = screen.getByRole('status');
    const alertRegion = screen.getByRole('alert');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveTextContent('');
    expect(alertRegion).toHaveAttribute('aria-live', 'assertive');
    expect(alertRegion).toHaveTextContent('');

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Delta 150Ah' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    expect(statusRegion).toHaveTextContent('„Delta 150Ah“ gespeichert.');
  });

  it('renders electrical spec fields for powerstation and saves a preset with formatted summary', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Meine DELTA Pro' } });
    fireEvent.change(screen.getByTestId('custom-preset-manufacturer'), { target: { value: 'EcoFlow' } });
    fireEvent.change(screen.getByTestId('custom-preset-model'), { target: { value: 'DELTA Pro' } });

    fireEvent.change(screen.getByLabelText('Kapazität (Wh)'), { target: { value: '3600' } });
    fireEvent.change(screen.getByLabelText('Nennspannung (V)'), { target: { value: '12.8' } });
    fireEvent.change(screen.getByLabelText('Max. DC-Ausgang (A)'), { target: { value: '30' } });
    expect(screen.queryByLabelText('Max. 12-V-Ausgang (A)')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('230-V-Dauerleistung (W)'), { target: { value: '3600' } });
    fireEvent.change(screen.getByLabelText('Lade-Wirkungsgrad (%)'), { target: { value: '90' } });
    fireEvent.click(screen.getByLabelText('Integrierter FI-Schutzschalter (RCD)'));
    fireEvent.click(screen.getByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme'));

    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('gespeichert');
    const list = screen.getByTestId('custom-preset-list');
    expect(list).toHaveTextContent('Meine DELTA Pro');
    expect(list).toHaveTextContent('3600 Wh · LiFePO4 · 3600 W AC');
  });

  it('omits cleared optional powerstation fields on save and updates the summary pill', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Bluetti AC180' } });
    fireEvent.change(screen.getByTestId('custom-preset-manufacturer'), { target: { value: 'Bluetti' } });
    fireEvent.change(screen.getByTestId('custom-preset-model'), { target: { value: 'AC180' } });
    fireEvent.change(screen.getByLabelText('Max. PV-Spannung (V)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Max. DC-Ausgang (A)'), { target: { value: '' } });

    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data).not.toHaveProperty('maxPvVoltage');
    expect(stored[0]?.data).not.toHaveProperty('maxDcOutAmps');
    expect(stored[0]?.specsSummary).toBe('2048 Wh · LiFePO4 · 2400 W AC · 12 V');
  });

  it('disables JSON export when no presets exist and enables it after saving a preset', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const exportBtn = screen.getByTestId('custom-preset-export-btn');
    expect(exportBtn).toBeDisabled();

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Export Akku' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(exportBtn).toBeEnabled();
  });

  it('keeps selected preset and form values intact when delete confirmation is cancelled', async () => {
    render(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Meine Powerstation' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Edit form field without saving, then trigger delete and cancel
    fireEvent.change(screen.getByTestId('custom-preset-label'), {
      target: { value: 'Meine Powerstation (Entwurf)' },
    });
    fireEvent.click(screen.getByTestId('custom-preset-delete'));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Abbrechen' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Bitte bestätigen' })).not.toBeInTheDocument();
    });

    expect(screen.getByTestId('custom-preset-list')).toHaveTextContent('Meine Powerstation');
    expect(screen.getByTestId('custom-preset-label')).toHaveValue('Meine Powerstation (Entwurf)');
    expect(screen.getByTestId('custom-preset-delete')).toBeEnabled();
  });

  it('resets search, feedback, selection, and form state when closed and reopened', () => {
    const { rerender } = render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Reopen Station' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    fireEvent.change(screen.getByTestId('custom-preset-search'), { target: { value: 'Reopen' } });

    expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('gespeichert');
    expect(screen.getByTestId('custom-preset-search')).toHaveValue('Reopen');
    expect(screen.getByTestId('custom-preset-delete')).toBeEnabled();

    // Close and reopen modal
    rerender(<CustomPresetManagerModal open={false} onClose={() => {}} />);
    expect(screen.queryByTestId('custom-preset-manager-modal')).not.toBeInTheDocument();

    rerender(<CustomPresetManagerModal open onClose={() => {}} />);

    expect(screen.getByTestId('custom-preset-search')).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');
    expect(screen.getByTestId('custom-preset-type')).toHaveValue('battery');
    expect(screen.getByTestId('custom-preset-label')).toHaveValue('');
    expect(screen.getByTestId('custom-preset-delete')).toBeDisabled();
  });

  it('derives max="10000" from NODE_DATA_SCHEMA for fusedBusbar slot rating inputs', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'fusedBusbar' } });

    for (const slotNum of [1, 2, 3, 4]) {
      const slotInput = screen.getByLabelText(`Abgang F${slotNum} Strom in A`);
      expect(slotInput).toHaveAttribute('max', '10000');
    }
  });

  it('moves focus to the adjacent remaining option with tabIndex="0" when deleting one of multiple presets', async () => {
    render(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );

    for (const label of ['Alpha 100Ah', 'Beta 200Ah', 'Gamma 300Ah']) {
      fireEvent.click(screen.getByTestId('custom-preset-new'));
      fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: label } });
      fireEvent.click(screen.getByTestId('custom-preset-save'));
    }

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    const betaOption = within(listbox).getByRole('option', { name: /Beta 200Ah/ });
    fireEvent.click(betaOption);

    const deleteBtn = screen.getByTestId('custom-preset-delete');
    act(() => {
      deleteBtn.focus();
    });
    fireEvent.click(deleteBtn);

    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      const remainingListbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
      const gammaOption = within(remainingListbox).getByRole('option', { name: /Gamma 300Ah/ });
      expect(gammaOption).toHaveFocus();
      expect(gammaOption).toHaveAttribute('tabindex', '0');
    });
  });

  it('moves focus to the "Neues Modell" button when deleting the last remaining preset', async () => {
    render(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Einziges Modell' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const deleteBtn = screen.getByTestId('custom-preset-delete');
    act(() => {
      deleteBtn.focus();
    });
    fireEvent.click(deleteBtn);

    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.getByTestId('custom-preset-new')).toHaveFocus();
    });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('returns focus to the delete button when delete confirmation is cancelled', async () => {
    render(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Bleibt bestehen' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const deleteBtn = screen.getByTestId('custom-preset-delete');
    act(() => {
      deleteBtn.focus();
    });
    fireEvent.click(deleteBtn);

    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Abbrechen' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Bitte bestätigen' })).not.toBeInTheDocument();
      expect(deleteBtn).toHaveFocus();
    });
  });

  it('persists displayed dropdown defaults for dcdcCharger, fuse, shorePower, and powerstation with hasRcd without toggling selects', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // dcdcCharger -> controlSignal: 'dplus'
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'dcdcCharger' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Booster 30A' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // fuse -> fuseType: 'midi'
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'fuse' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Sicherung 100A' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // shorePower -> systemForm: 'TN-S'
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'shorePower' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Landstrom 16A' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // powerstation with hasRcd checked -> rcdType: 'A'
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Powerstation FI' } });
    fireEvent.click(screen.getByLabelText('Integrierter FI-Schutzschalter (RCD)'));
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      type: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(4);
    expect(stored.find((p) => p.type === 'dcdcCharger')?.data.controlSignal).toBe('dplus');
    expect(stored.find((p) => p.type === 'fuse')?.data.fuseType).toBe('midi');
    expect(stored.find((p) => p.type === 'shorePower')?.data.systemForm).toBe('TN-S');
    expect(stored.find((p) => p.type === 'powerstation')?.data.rcdType).toBe('A');
  });

  it('saves, reloads, and clears optional outputVoltageV on custom dcdcCharger presets', () => {
    const { unmount } = render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'dcdcCharger' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Orion 48/24-20' } });
    fireEvent.change(screen.getByLabelText('Ladestrom (A)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Ausgangsspannung (V)'), { target: { value: '24' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const saved = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      label: string;
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(saved).toHaveLength(1);
    expect(saved[0]?.data.outputVoltageV).toBe(24);
    expect(saved[0]?.specsSummary).toContain('24 V');

    // Reload modal from storage and verify field value & clearing back to undefined
    unmount();
    render(<CustomPresetManagerModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('option', { name: /Orion 48\/24-20/i }));

    const outputVoltageInput = screen.getByLabelText('Ausgangsspannung (V)') as HTMLInputElement;
    expect(outputVoltageInput.value).toBe('24');

    fireEvent.change(outputVoltageInput, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const cleared = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      label: string;
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(cleared).toHaveLength(1);
    expect(cleared[0]?.data.outputVoltageV).toBeUndefined();
    expect(cleared[0]?.specsSummary).not.toContain('24 V');
  });

  it('persists inverter nominalVoltage (synced to systemVoltageV) and busbar polarity role', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // Inverter with nominalVoltage: 24
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'inverter' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'MultiPlus 24/3000' } });
    fireEvent.change(screen.getByLabelText('Nennspannung (V)'), { target: { value: '24' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Busbar with negative role
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'busbar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Minus-Sammelschiene' } });
    const roleSelect = screen.getByLabelText('Polarität / Rolle') as HTMLSelectElement;
    expect(Array.from(roleSelect.options).map((o) => o.textContent)).toEqual([
      'Plus (+)',
      'Minus (−)',
      'Zweipolig (+/-)',
    ]);
    fireEvent.change(roleSelect, { target: { value: 'negative' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Busbar with dual role
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'busbar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Lynx Distributor' } });
    fireEvent.change(screen.getByLabelText('Polarität / Rolle'), { target: { value: 'dual' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      label: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(3);
    const inv = stored.find((p) => p.label === 'MultiPlus 24/3000');
    expect(inv?.data.nominalVoltage).toBe(24);
    expect(inv?.data.systemVoltageV).toBe(24);
    expect(stored.find((p) => p.label === 'Minus-Sammelschiene')?.data.role).toBe('negative');
    expect(stored.find((p) => p.label === 'Lynx Distributor')?.data.role).toBe('dual');
  });

  it('shows inline German error, blocks saving on out-of-range values, and preserves input for correction', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // Out-of-range efficiency (120) on inverter
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'inverter' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Test Wechselrichter' } });
    const effInput = screen.getByLabelText('Wirkungsgrad (%)') as HTMLInputElement;
    fireEvent.change(effInput, { target: { value: '120' } });

    expect(effInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = effInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent('Erlaubter Bereich: 0 bis 100.');

    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(screen.getByRole('alert')).toHaveTextContent(/Wirkungsgrad \(%\)/);
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(effInput).toHaveValue('120');
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();

    // Correct the value and save succeeds
    fireEvent.change(effInput, { target: { value: '93' } });
    expect(effInput).not.toHaveAttribute('aria-invalid');
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(screen.getByRole('status')).toHaveTextContent('„Test Wechselrichter“ gespeichert.');
    expect(screen.getByRole('alert')).toHaveTextContent('');

    // Negative capacity on battery is also rejected
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Ungültige Batterie' } });
    const capInput = screen.getByLabelText('Kapazität (Ah)') as HTMLInputElement;
    fireEvent.change(capInput, { target: { value: '-50' } });
    expect(capInput).toHaveAttribute('aria-invalid', 'true');

    fireEvent.click(screen.getByTestId('custom-preset-save'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Kapazität \(Ah\)/);
    expect(capInput).toHaveValue('-50');
    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      label: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.label).toBe('Test Wechselrichter');
  });

  it('locks cpm-type with a German helper note when editing an existing preset and re-enables it on Neues Modell', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const typeSelect = screen.getByTestId('custom-preset-type') as HTMLSelectElement;
    expect(typeSelect).toBeEnabled();
    expect(screen.queryByTestId('custom-preset-type-locked-hint')).not.toBeInTheDocument();

    // Save a new battery preset -> becomes selectedRecord
    fireEvent.change(screen.getByTestId('custom-preset-label'), {
      target: { value: 'Meine 200Ah Batterie' },
    });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    expect(typeSelect).toBeDisabled();
    expect(typeSelect).toHaveValue('battery');
    expect(typeSelect).toHaveAttribute('aria-describedby', 'cpm-type-locked-hint');
    expect(screen.getByTestId('custom-preset-type-locked-hint')).toHaveTextContent(
      /Komponententyp ist für gespeicherte Modelle gesperrt.*Neues Modell/
    );

    // Click "Neues Modell" -> re-enables cpm-type and hides helper note
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    expect(typeSelect).toBeEnabled();
    expect(typeSelect).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByTestId('custom-preset-type-locked-hint')).not.toBeInTheDocument();

    // Re-selecting the saved preset from the list disables cpm-type again
    const savedOption = within(
      screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' })
    ).getByRole('option');
    fireEvent.click(savedOption);
    expect(typeSelect).toBeDisabled();
    expect(screen.getByTestId('custom-preset-type-locked-hint')).toBeInTheDocument();
  });

  it('accepts German decimal commas and preserves pending decimal text in NumberField and fusedBusbar slots', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // Battery nominal voltage via NumberField (DecimalInput)
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'LiFePO4 12,8V' } });
    const voltageInput = screen.getByLabelText('Nennspannung (V)') as HTMLInputElement;
    expect(voltageInput).toHaveAttribute('type', 'text');
    expect(voltageInput).toHaveAttribute('inputmode', 'decimal');

    fireEvent.focus(voltageInput);
    fireEvent.change(voltageInput, { target: { value: '12,' } });
    // Pending decimal separator is preserved while typing (normalized to "." by DecimalInput)
    expect(voltageInput).toHaveValue('12.');

    fireEvent.change(voltageInput, { target: { value: '12,8' } });
    expect(voltageInput).toHaveValue('12.8');
    fireEvent.blur(voltageInput);
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Fused busbar slot rating via DraftDecimalInput
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'fusedBusbar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Verteiler Dezimal' } });

    const slot1Input = screen.getByLabelText('Abgang F1 Strom in A') as HTMLInputElement;
    expect(slot1Input).toHaveAttribute('type', 'text');
    expect(slot1Input).toHaveAttribute('inputmode', 'decimal');

    fireEvent.focus(slot1Input);
    fireEvent.change(slot1Input, { target: { value: '12,' } });
    expect(slot1Input).toHaveValue('12.');

    fireEvent.change(slot1Input, { target: { value: '12,5' } });
    expect(slot1Input).toHaveValue('12.5');
    fireEvent.blur(slot1Input);
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      label: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(2);
    expect(stored.find((p) => p.label === 'LiFePO4 12,8V')?.data.nominalVoltage).toBe(12.8);
    expect(stored.find((p) => p.label === 'Verteiler Dezimal')?.data.slot1Rating).toBe(12.5);
  });

  it('switches mobile master-detail panes between list and editor and returns to list on delete', async () => {
    const { rerender } = render(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );

    const listPane = screen.getByTestId('custom-preset-list-pane');
    const editorPane = screen.getByTestId('custom-preset-editor-pane');
    const listTab = screen.getByTestId('custom-preset-mobile-tab-list');
    const editorTab = screen.getByTestId('custom-preset-mobile-tab-editor');

    // Empty modal opens in editor view on mobile
    expect(editorPane).toHaveClass('flex');
    expect(listPane).toHaveClass('hidden');
    expect(editorTab).toHaveAttribute('aria-pressed', 'true');
    expect(listTab).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('custom-preset-mobile-back')).toBeInTheDocument();

    // Save two presets
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Akku Eins' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Back to list button switches pane and moves focus to list tab
    fireEvent.click(screen.getByTestId('custom-preset-mobile-back'));
    expect(listPane).toHaveClass('flex');
    expect(editorPane).toHaveClass('hidden');
    expect(listTab).toHaveAttribute('aria-pressed', 'true');
    expect(listTab).toHaveTextContent('Liste (1)');
    expect(screen.queryByTestId('custom-preset-mobile-back')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(listTab).toHaveFocus();
    });

    // Clicking "Neues Modell" switches back to editor
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    expect(editorPane).toHaveClass('flex');
    expect(listPane).toHaveClass('hidden');

    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Akku Zwei' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Switch to list and select first preset -> opens editor
    fireEvent.click(listTab);
    expect(listPane).toHaveClass('flex');
    expect(editorPane).toHaveClass('hidden');
    expect(listTab).toHaveTextContent('Liste (2)');

    const firstOption = within(
      screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' })
    ).getByRole('option', { name: /Akku Eins/ });
    fireEvent.click(firstOption);
    expect(editorPane).toHaveClass('flex');
    expect(listPane).toHaveClass('hidden');

    // Deleting one of multiple presets returns mobile view to list
    fireEvent.click(screen.getByTestId('custom-preset-delete'));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Bitte bestätigen' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.getByTestId('custom-preset-list-pane')).toHaveClass('flex');
      expect(screen.getByTestId('custom-preset-editor-pane')).toHaveClass('hidden');
    });

    // Reopening modal when presets exist starts in list view on mobile
    rerender(
      <>
        <CustomPresetManagerModal open={false} onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );
    rerender(
      <>
        <CustomPresetManagerModal open onClose={() => {}} />
        <ConfirmDialogHost />
      </>
    );
    expect(screen.getByTestId('custom-preset-list-pane')).toHaveClass('flex');
    expect(screen.getByTestId('custom-preset-editor-pane')).toHaveClass('hidden');
  });

  it('uses responsive sm:mt-5 spacing instead of unconditional mt-5 on transferSwitch and powerstation RCD checkboxes', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'transferSwitch' } });
    const interlockLabel = screen.getByLabelText('Gegenseitig verriegelt').closest('label');
    expect(interlockLabel).toHaveClass('sm:mt-5');
    expect(interlockLabel).not.toHaveClass('mt-5');

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'powerstation' } });
    fireEvent.click(screen.getByLabelText('Integrierter FI-Schutzschalter (RCD)'));
    const rcdProofLabel = screen
      .getByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme')
      .closest('label');
    expect(rcdProofLabel).toHaveClass('sm:mt-5');
    expect(rcdProofLabel).not.toHaveClass('mt-5');
  });

  it('configures shorePower RCD protection with live preview and verified saved data', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'shorePower' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'CEE 16A FI Typ A' } });
    fireEvent.change(screen.getByLabelText('Nennstrom (A)'), { target: { value: '16' } });

    const preview = screen.getByTestId('custom-preset-rcd-preview');
    expect(preview).toHaveAttribute('data-rcd-status', 'missing');
    expect(preview).toHaveTextContent('RCD (30mA): Nein');
    expect(screen.queryByLabelText('FI-Typ')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Netzform / N-PE')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Mit FI/LS (RCD)'));
    const rcdTypeSelect = screen.getByLabelText('FI-Typ') as HTMLSelectElement;
    expect(rcdTypeSelect).toHaveValue('A');
    expect(preview).toHaveAttribute('data-rcd-status', 'ok');
    expect(preview).toHaveTextContent('RCD (30mA): Typ A');
    expect(
      screen.queryByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme')
    ).not.toBeInTheDocument();

    fireEvent.change(rcdTypeSelect, { target: { value: 'AC' } });
    expect(preview).toHaveAttribute('data-rcd-status', 'invalid');
    expect(preview).toHaveTextContent('RCD (30mA): Typ AC (unzulässig)');

    fireEvent.change(rcdTypeSelect, { target: { value: 'A' } });
    expect(preview).toHaveAttribute('data-rcd-status', 'ok');

    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data.hasRcd).toBe(true);
    expect(stored[0]?.data.rcdType).toBe('A');
    expect(stored[0]?.specsSummary).toContain('FI/LS Typ A');
    expect(
      evaluateNodeRcdBadgeStatus({
        hasRcd: stored[0]?.data.hasRcd,
        rcdType: stored[0]?.data.rcdType,
        sourceKind: 'shore',
      })
    ).toEqual({ status: 'ok', label: 'RCD (30mA): Typ A' });
  });

  it('configures inverter N-PE bond and RCD protection with live preview and persists all four fields', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'inverter' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), {
      target: { value: 'MultiPlus 12/2000 FI' },
    });

    const preview = screen.getByTestId('custom-preset-rcd-preview');
    expect(preview).toHaveAttribute('data-rcd-status', 'missing');
    expect(preview).toHaveTextContent('RCD (30mA): Fehlt');

    fireEvent.change(screen.getByLabelText('Netzform / N-PE'), { target: { value: 'dynamic' } });
    fireEvent.click(screen.getByLabelText('Integrierter FI-Schutzschalter (RCD)'));

    const rcdTypeSelect = screen.getByLabelText('FI-Typ') as HTMLSelectElement;
    expect(rcdTypeSelect).toHaveValue('A');
    expect(preview).toHaveAttribute('data-rcd-status', 'unverified');
    expect(preview).toHaveTextContent('RCD (30mA): Typ A (ungeprüft)');

    fireEvent.change(rcdTypeSelect, { target: { value: 'AC' } });
    expect(preview).toHaveAttribute('data-rcd-status', 'invalid');
    expect(preview).toHaveTextContent('RCD (30mA): Typ AC (unzulässig)');

    fireEvent.change(rcdTypeSelect, { target: { value: 'B' } });
    expect(preview).toHaveAttribute('data-rcd-status', 'ok');
    expect(preview).toHaveTextContent('RCD (30mA): Typ B');

    fireEvent.change(rcdTypeSelect, { target: { value: 'A' } });
    fireEvent.click(screen.getByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme'));
    expect(preview).toHaveAttribute('data-rcd-status', 'ok');
    expect(preview).toHaveTextContent('RCD (30mA): Typ A');

    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data).toMatchObject({
      neutralEarthBond: 'dynamic',
      hasRcd: true,
      rcdType: 'A',
      rcdProofNoSmoothDc: true,
    });
    expect(stored[0]?.specsSummary).toContain('FI/LS Typ A');
    expect(
      evaluateNodeRcdBadgeStatus({
        hasRcd: stored[0]?.data.hasRcd,
        rcdType: stored[0]?.data.rcdType,
        rcdProofNoSmoothDc: stored[0]?.data.rcdProofNoSmoothDc,
        sourceKind: 'inverter',
      })
    ).toEqual({ status: 'ok', label: 'RCD (30mA): Typ A' });
  });

  it('clears rcdType and rcdProofNoSmoothDc when unchecking hasRcd on shorePower, inverter, and powerstation', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const cases: Array<{
      type: 'shorePower' | 'inverter' | 'powerstation';
      label: string;
      rcdCheckbox: string;
      hasProof: boolean;
    }> = [
      { type: 'shorePower', label: 'Landstrom Ohne FI', rcdCheckbox: 'Mit FI/LS (RCD)', hasProof: false },
      {
        type: 'inverter',
        label: 'Wechselrichter Ohne FI',
        rcdCheckbox: 'Integrierter FI-Schutzschalter (RCD)',
        hasProof: true,
      },
      {
        type: 'powerstation',
        label: 'Powerstation Ohne FI',
        rcdCheckbox: 'Integrierter FI-Schutzschalter (RCD)',
        hasProof: true,
      },
    ];

    for (const tc of cases) {
      fireEvent.click(screen.getByTestId('custom-preset-new'));
      fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: tc.type } });
      fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: tc.label } });

      fireEvent.click(screen.getByLabelText(tc.rcdCheckbox));
      fireEvent.change(screen.getByLabelText('FI-Typ'), { target: { value: 'F' } });
      if (tc.hasProof) {
        fireEvent.click(screen.getByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme'));
      }

      // Now disable hasRcd before saving
      fireEvent.click(screen.getByLabelText(tc.rcdCheckbox));
      expect(screen.queryByLabelText('FI-Typ')).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText('Herstellernachweis: keine glatten Gleichfehlerströme')
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('custom-preset-save'));
    }

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      type: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(3);
    for (const preset of stored) {
      expect(preset.data.hasRcd).toBe(false);
      expect(preset.data).not.toHaveProperty('rcdType');
      expect(preset.data).not.toHaveProperty('rcdProofNoSmoothDc');
    }
  });

  it('normalizes legacy custom presets with hasRcd: true and missing rcdType to Typ A without dropping fields', () => {
    window.localStorage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'custom-legacy-shore',
          type: 'shorePower',
          mode: 'electric',
          label: 'Alt Landstrom 16A',
          manufacturer: 'CEE',
          model: '16A',
          category: 'Eigene Modelle',
          description: 'Legacy',
          specsSummary: '16 A · 230 V AC · TN-S · FI/LS',
          supportedVoltages: [12],
          data: { rating: 16, systemForm: 'TN-S', hasRcd: true },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'custom-legacy-inverter',
          type: 'inverter',
          mode: 'electric',
          label: 'Alt Wechselrichter 2000W',
          manufacturer: 'Victron',
          model: '2000',
          category: 'Eigene Modelle',
          description: 'Legacy',
          specsSummary: '2000 W',
          supportedVoltages: [12],
          data: { continuousPower: 2000, neutralEarthBond: 'dynamic', hasRcd: true },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );
    resetCustomPresetsCacheForTests();

    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    fireEvent.click(within(listbox).getByRole('option', { name: /Alt Landstrom 16A/ }));

    expect(screen.getByLabelText('Nennstrom (A)')).toHaveValue('16');
    expect(screen.getByLabelText('FI-Typ')).toHaveValue('A');
    expect(screen.getByTestId('custom-preset-rcd-preview')).toHaveAttribute('data-rcd-status', 'ok');

    fireEvent.click(within(listbox).getByRole('option', { name: /Alt Wechselrichter 2000W/ }));

    expect(screen.getByLabelText('Dauerleistung (W)')).toHaveValue('2000');
    expect(screen.getByLabelText('Netzform / N-PE')).toHaveValue('dynamic');
    expect(screen.getByLabelText('FI-Typ')).toHaveValue('A');
    expect(screen.getByTestId('custom-preset-rcd-preview')).toHaveAttribute('data-rcd-status', 'unverified');
  });

  it('renders blank rating inputs and unset fuse-type options for open fusedBusbar slots without persisting mega', () => {
    window.localStorage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'custom-open-busbar',
          type: 'fusedBusbar',
          mode: 'electric',
          label: 'Offener Verteiler',
          manufacturer: 'Custom',
          model: 'Dist-4',
          category: 'Eigene Modelle',
          description: 'Verteiler mit offenen Abgängen',
          specsSummary: '400 A · 1× Sicherung · 12 V',
          supportedVoltages: [12],
          data: {
            rating: 400,
            slot1Rating: 200,
            slot1FuseType: 'mega',
            slot1Label: 'Inverter',
          },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );
    resetCustomPresetsCacheForTests();

    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    fireEvent.click(within(listbox).getByRole('option', { name: /Offener Verteiler/ }));

    // Slot 1 is populated; slots 2-4 are open and must render empty strings (not "null") and unset fuse types (not "mega")
    expect(screen.getByLabelText('Abgang F1 Strom in A')).toHaveValue('200');
    expect(screen.getByLabelText('Abgang F1 Sicherungsbauform')).toHaveValue('mega');

    for (const slotNum of [2, 3, 4]) {
      expect(screen.getByLabelText(`Abgang F${slotNum} Strom in A`)).toHaveValue('');
      const fuseTypeSelect = screen.getByLabelText(
        `Abgang F${slotNum} Sicherungsbauform`
      ) as HTMLSelectElement;
      expect(fuseTypeSelect).toHaveValue('');
      expect(fuseTypeSelect.options[0]?.textContent).toBe('— nicht angegeben —');
    }

    // Clear slot 1 fuse type back to unset and save
    fireEvent.change(screen.getByLabelText('Abgang F1 Sicherungsbauform'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data.slot1Rating).toBe(200);
    expect(stored[0]?.data).not.toHaveProperty('slot1FuseType');
    expect(stored[0]?.data).not.toHaveProperty('slot2Rating');
    expect(stored[0]?.data).not.toHaveProperty('slot2FuseType');
    expect(stored[0]?.data).not.toHaveProperty('slot3FuseType');
    expect(stored[0]?.data).not.toHaveProperty('slot4FuseType');
  });

  it('syncs inverter continuousPower/watts and nominalVoltage/systemVoltageV in live preview and saved data', () => {
    window.localStorage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'custom-legacy-watts-inverter',
          type: 'inverter',
          mode: 'electric',
          label: 'Alt-Inverter 1500W',
          manufacturer: 'Victron',
          model: 'Phoenix 1500',
          category: 'Eigene Modelle',
          description: 'Legacy watts-only preset',
          specsSummary: '1500 W · 24 V',
          supportedVoltages: [24],
          data: { watts: 1500, systemVoltageV: 24, efficiency: 92 },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );
    resetCustomPresetsCacheForTests();

    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    fireEvent.click(within(listbox).getByRole('option', { name: /Alt-Inverter 1500W/ }));

    const powerInput = screen.getByLabelText('Dauerleistung (W)') as HTMLInputElement;
    const voltageInput = screen.getByLabelText('Nennspannung (V)') as HTMLInputElement;
    const previewPill = screen.getByTestId('custom-preset-preview-summary');

    // Legacy watts and systemVoltageV are loaded into continuousPower and nominalVoltage
    expect(powerInput).toHaveValue('1500');
    expect(voltageInput).toHaveValue('24');
    expect(previewPill).toHaveTextContent('1500 W');

    // Clearing continuousPower immediately removes wattage from previewSummary
    fireEvent.change(powerInput, { target: { value: '' } });
    expect(previewPill).not.toHaveTextContent('1500 W');
    expect(previewPill).toHaveTextContent('Wechselrichter');

    // Clearing nominalVoltage omits both nominalVoltage and systemVoltageV on save
    fireEvent.change(voltageInput, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const afterClear = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(afterClear).toHaveLength(1);
    expect(afterClear[0]?.data).not.toHaveProperty('continuousPower');
    expect(afterClear[0]?.data).not.toHaveProperty('watts');
    expect(afterClear[0]?.data).not.toHaveProperty('nominalVoltage');
    expect(afterClear[0]?.data).not.toHaveProperty('systemVoltageV');
    expect(afterClear[0]?.specsSummary).not.toContain('1500 W');

    // Updating continuousPower and nominalVoltage syncs both pairs in preview and saved data
    fireEvent.change(powerInput, { target: { value: '2200' } });
    fireEvent.change(voltageInput, { target: { value: '48' } });
    expect(previewPill).toHaveTextContent('2200 W');

    fireEvent.click(screen.getByTestId('custom-preset-save'));
    const afterUpdate = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      data: Record<string, unknown>;
    }>;
    expect(afterUpdate[0]?.data.continuousPower).toBe(2200);
    expect(afterUpdate[0]?.data.watts).toBe(2200);
    expect(afterUpdate[0]?.data.nominalVoltage).toBe(48);
    expect(afterUpdate[0]?.data.systemVoltageV).toBe(48);
  });

  it('renders shorePower RCD checkbox unchecked when hasRcd is undefined and keeps hasRcd unset until checked', () => {
    window.localStorage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'custom-shore-no-rcd-flag',
          type: 'shorePower',
          mode: 'electric',
          label: 'CEE 16A ohne FI-Angabe',
          manufacturer: 'CEE',
          model: '16A',
          category: 'Eigene Modelle',
          description: 'Landstrom ohne hasRcd',
          specsSummary: '16 A · 230 V AC · TN-S · 12 V',
          supportedVoltages: [12],
          data: { rating: 16, systemForm: 'TN-S' },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );
    resetCustomPresetsCacheForTests();

    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    fireEvent.click(within(listbox).getByRole('option', { name: /CEE 16A ohne FI-Angabe/ }));

    const rcdCheckbox = screen.getByLabelText('Mit FI/LS (RCD)') as HTMLInputElement;
    expect(rcdCheckbox).not.toBeChecked();
    expect(screen.getByTestId('custom-preset-rcd-preview')).toHaveAttribute('data-rcd-status', 'missing');
    expect(screen.getByTestId('custom-preset-preview-summary')).not.toHaveTextContent('FI/LS');

    // Saving without toggling keeps hasRcd unset
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data).not.toHaveProperty('hasRcd');

    // Checking the box enables hasRcd and defaults rcdType to A
    fireEvent.click(rcdCheckbox);
    expect(rcdCheckbox).toBeChecked();
    expect(screen.getByTestId('custom-preset-rcd-preview')).toHaveAttribute('data-rcd-status', 'ok');
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const storedAfterCheck = JSON.parse(
      window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]'
    ) as Array<{
      data: Record<string, unknown>;
    }>;
    expect(storedAfterCheck[0]?.data.hasRcd).toBe(true);
    expect(storedAfterCheck[0]?.data.rcdType).toBe('A');
  });

  it('saves, reloads, duplicates, and summarizes 48 V fuse and fusedBusbar custom presets with DC protection ratings', () => {
    const { unmount } = render(<CustomPresetManagerModal open onClose={() => {}} />);

    // 48 V MEGA fuse preset
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'fuse' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'MEGA 48V 125A' } });
    fireEvent.change(screen.getByTestId('custom-preset-manufacturer'), { target: { value: 'Littelfuse' } });
    fireEvent.change(screen.getByTestId('custom-preset-model'), { target: { value: 'MEGA 58V 125A' } });
    fireEvent.change(screen.getByLabelText('Nennstrom (A)'), { target: { value: '125' } });
    fireEvent.change(screen.getByLabelText('Bauform'), { target: { value: 'mega' } });
    fireEvent.change(screen.getByLabelText('Max. DC-Spannung (V)'), { target: { value: '58' } });
    fireEvent.change(screen.getByLabelText('Abschaltvermögen (A)'), { target: { value: '2000' } });
    fireEvent.change(screen.getByLabelText('Prüfstrom I₂ (A)'), { target: { value: '160' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // 48 V fusedBusbar preset (Victron Lynx 48V style)
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'fusedBusbar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Lynx 48V Eigenbau' } });
    fireEvent.change(screen.getByLabelText('Sammelschienen-Dauerstrom (A)'), { target: { value: '1000' } });
    for (const slotNum of [1, 2, 3, 4] as const) {
      fireEvent.change(screen.getByLabelText(`Abgang F${slotNum} Strom in A`), { target: { value: '125' } });
      fireEvent.change(screen.getByLabelText(`Abgang F${slotNum} Sicherungsbauform`), {
        target: { value: 'mega' },
      });
      fireEvent.change(screen.getByLabelText(`Abgang F${slotNum} Max. DC-Spannung (V)`), {
        target: { value: '58' },
      });
      fireEvent.change(screen.getByLabelText(`Abgang F${slotNum} Abschaltvermögen (A)`), {
        target: { value: '2000' },
      });
    }
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      type: string;
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(2);

    const savedFuse = stored.find((p) => p.type === 'fuse');
    expect(savedFuse?.data).toMatchObject({
      rating: 125,
      fuseType: 'mega',
      fuseMaxVoltageV: 58,
      fuseBreakingCapacity: 2000,
      i2A: 160,
    });
    expect(savedFuse?.specsSummary).toContain('max. 58 V DC');
    expect(savedFuse?.specsSummary).toContain('2 kA AIC');

    const savedDist = stored.find((p) => p.type === 'fusedBusbar');
    expect(savedDist?.data).toMatchObject({
      rating: 1000,
      slot1MaxVoltageV: 58,
      slot1BreakingCapacityA: 2000,
      slot4MaxVoltageV: 58,
      slot4BreakingCapacityA: 2000,
    });
    expect(savedDist?.specsSummary).toContain('max. 58 V DC');
    expect(savedDist?.specsSummary).toContain('2 kA AIC');

    // Reload modal and confirm all DC protection fields rehydrate
    unmount();
    render(<CustomPresetManagerModal open onClose={() => {}} />);
    const listbox = screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' });
    fireEvent.click(within(listbox).getByRole('option', { name: /MEGA 48V 125A/ }));
    expect(screen.getByLabelText('Max. DC-Spannung (V)')).toHaveValue('58');
    expect(screen.getByLabelText('Abschaltvermögen (A)')).toHaveValue('2000');
    expect(screen.getByLabelText('Prüfstrom I₂ (A)')).toHaveValue('160');

    fireEvent.click(within(listbox).getByRole('option', { name: /Lynx 48V Eigenbau/ }));
    expect(screen.getByLabelText('Abgang F1 Max. DC-Spannung (V)')).toHaveValue('58');
    expect(screen.getByLabelText('Abgang F4 Abschaltvermögen (A)')).toHaveValue('2000');
  });

  it('reveals integrated busbar fuse fields when checked and clears them before saving when unchecked', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'busbar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'ST Blade 6-fach' } });
    fireEvent.change(screen.getByLabelText('Maximaler Dauerstrom (A)'), { target: { value: '100' } });

    expect(screen.queryByLabelText('Sicherungsplätze')).not.toBeInTheDocument();

    const fusedToggle = screen.getByLabelText('Integrierte Sicherungen') as HTMLInputElement;
    fireEvent.click(fusedToggle);
    expect(fusedToggle).toBeChecked();

    fireEvent.change(screen.getByLabelText('Sicherungsplätze'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Abgangssicherung (A)'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Sicherungs-Bauform'), { target: { value: 'ato' } });
    fireEvent.change(screen.getByLabelText('Max. DC-Spannung (V)'), { target: { value: '32' } });
    fireEvent.change(screen.getByLabelText('Abschaltvermögen (A)'), { target: { value: '1000' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const storedFused = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(storedFused[0]?.data).toMatchObject({
      fused: true,
      fuseSlots: 6,
      branchFuseRating: 15,
      fuseType: 'ato',
      fuseMaxVoltageV: 32,
      fuseBreakingCapacity: 1000,
    });
    expect(storedFused[0]?.specsSummary).toContain('6× ato');
    expect(storedFused[0]?.specsSummary).toContain('15 A Abgang');
    expect(storedFused[0]?.specsSummary).toContain('max. 32 V DC');
    expect(storedFused[0]?.specsSummary).toContain('1 kA AIC');

    // Unchecking fused clears all dependent fuse fields before saving
    fireEvent.click(fusedToggle);
    expect(screen.queryByLabelText('Sicherungsplätze')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const storedUnfused = JSON.parse(
      window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]'
    ) as Array<{
      data: Record<string, unknown>;
    }>;
    expect(storedUnfused[0]?.data.fused).toBe(false);
    for (const key of [
      'fuseSlots',
      'branchFuseRating',
      'fuseType',
      'fuseMaxVoltageV',
      'fuseBreakingCapacity',
    ]) {
      expect(storedUnfused[0]?.data).not.toHaveProperty(key);
    }
  });

  it('persists advanced datasheet fields for battery, solar, inverter, and shorePower and shows German validation errors', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // Battery advanced datasheet fields + validation error
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'LiFePO4 280Ah Pro' } });
    fireEvent.change(screen.getByLabelText('Innenwiderstand (mΩ)'), { target: { value: '3,5' } });
    fireEvent.change(screen.getByLabelText('Peukert-Exponent (k)'), { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Peukert-Exponent \(k\)/);
    expect(screen.getByRole('alert')).not.toHaveTextContent('Technischer Wert');

    fireEvent.change(screen.getByLabelText('Peukert-Exponent (k)'), { target: { value: '1,05' } });
    fireEvent.click(screen.getByLabelText('Internes BMS vorhanden'));
    fireEvent.click(screen.getByLabelText('Externes BMS vorhanden'));
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Solar tempCoefficient (% / K UI -> 1 / K stored)
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'solar' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: '200Wp Schindel' } });
    fireEvent.change(screen.getByLabelText('Temp.-Koeffizient Voc (%/K)'), { target: { value: '0.5' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Temp\.-Koeffizient Voc \(%\/K\)/);

    fireEvent.change(screen.getByLabelText('Temp.-Koeffizient Voc (%/K)'), { target: { value: '-0,35' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // Inverter chargerEfficiency & acInputLimitAmps
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'inverter' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'MultiPlus 12/3000' } });
    fireEvent.change(screen.getByLabelText('Lade-Wirkungsgrad (%)'), { target: { value: '88' } });
    fireEvent.change(screen.getByLabelText('AC-Eingangslimit (A)'), { target: { value: '16' } });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    // ShorePower prospectiveIkA + validation error
    fireEvent.click(screen.getByTestId('custom-preset-new'));
    fireEvent.change(screen.getByTestId('custom-preset-type'), { target: { value: 'shorePower' } });
    fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'CEE 16A Camping' } });
    fireEvent.change(screen.getByLabelText('Prospektiver Kurzschlussstrom Ik (A)'), {
      target: { value: '500000' },
    });
    fireEvent.click(screen.getByTestId('custom-preset-save'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Prospektiver Kurzschlussstrom Ik \(A\)/);

    fireEvent.change(screen.getByLabelText('Prospektiver Kurzschlussstrom Ik (A)'), {
      target: { value: '6000' },
    });
    fireEvent.click(screen.getByTestId('custom-preset-save'));

    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY) ?? '[]') as Array<{
      type: string;
      specsSummary: string;
      data: Record<string, unknown>;
    }>;
    expect(stored).toHaveLength(4);
    expect(stored.find((p) => p.type === 'battery')?.data).toMatchObject({
      internalResistance: 3.5,
      peukertExponent: 1.05,
      hasInternalBms: true,
      hasExternalBms: true,
    });
    expect(stored.find((p) => p.type === 'solar')?.data.tempCoefficient).toBe(-0.0035);
    expect(stored.find((p) => p.type === 'inverter')?.data).toMatchObject({
      chargerEfficiency: 88,
      acInputLimitAmps: 16,
    });
    const savedShore = stored.find((p) => p.type === 'shorePower');
    expect(savedShore?.data.prospectiveIkA).toBe(6000);
    expect(savedShore?.specsSummary).toContain('Ik 6 kA');
  });

  it('enforces modal control parity for every non-aliased key in PRESET_MANAGED_KEYS_BY_TYPE', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    // Explicit allowlist for derived alias keys (and non-electric pump hydraulic metadata
    // outside the 7 electrical forms refactored in this modal).
    const DERIVED_ALIAS_KEYS_BY_TYPE: Partial<Record<HardwarePresetNodeType, ReadonlySet<string>>> = {
      dcdcCharger: new Set(['dplusRequirement']),
      solar: new Set(['voltage']),
      inverter: new Set(['watts', 'systemVoltageV', 'hasTransferSwitch']),
      electroblock: new Set(['eblModel']),
      shorePower: new Set(['acCurrentA']),
      powerstation: new Set(['watts']),
      pump: new Set(['kind', 'flowRateLpm', 'cutoffPressureBar', 'dailyDutyMinutes']),
    };

    const CONTROL_LABEL_BY_TYPE_AND_KEY: Record<HardwarePresetNodeType, Record<string, string>> = {
      battery: {
        capacity: 'Kapazität (Ah)',
        chemistry: 'Zellchemie',
        nominalVoltage: 'Nennspannung (V)',
        hasInternalBms: 'Internes BMS vorhanden',
        hasExternalBms: 'Externes BMS vorhanden',
        bmsContinuousDischarge: 'BMS Dauerentladung (A)',
        bmsPeakDischarge: 'BMS Peak-Entladung (A)',
        bmsContinuousCharge: 'BMS Dauer-Ladestrom (A)',
        internalResistance: 'Innenwiderstand (mΩ)',
        peukertExponent: 'Peukert-Exponent (k)',
      },
      mpptController: {
        amps: 'Ladestrom (A)',
        efficiency: 'Wirkungsgrad (%)',
        maxPvVoltage: 'Max. PV-Spannung (V)',
        maxPvIsc: 'Max. PV-Isc (A)',
        startupVoltageOffset: 'Startspannungs-Offset (V)',
      },
      dcdcCharger: {
        amps: 'Ladestrom (A)',
        efficiency: 'Wirkungsgrad (%)',
        outputVoltageV: 'Ausgangsspannung (V)',
        controlSignal: 'Steuersignal',
      },
      acBatteryCharger: {
        amps: 'Ladestrom (A)',
        efficiency: 'Wirkungsgrad (%)',
      },
      solar: {
        watts: 'Leistung (Wp)',
        vmp: 'Vmp (V)',
        amps: 'Imp (A)',
        voc: 'Voc (V)',
        isc: 'Isc (A)',
        tempCoefficient: 'Temp.-Koeffizient Voc (%/K)',
      },
      inverter: {
        nominalVoltage: 'Nennspannung (V)',
        continuousPower: 'Dauerleistung (W)',
        idleWatts: 'Leerlaufverbrauch (W)',
        surgePower: 'Spitzenleistung (W)',
        efficiency: 'Wirkungsgrad (%)',
        chargerAmps: 'Integrierter Lader (A)',
        chargerEfficiency: 'Lade-Wirkungsgrad (%)',
        transferSwitchAmps: 'Transferschalter (A)',
        acInputLimitAmps: 'AC-Eingangslimit (A)',
        hasRcd: 'Integrierter FI-Schutzschalter (RCD)',
        rcdType: 'FI-Typ',
        rcdProofNoSmoothDc: 'Herstellernachweis: keine glatten Gleichfehlerströme',
        neutralEarthBond: 'Netzform / N-PE',
      },
      pump: {
        watts: 'Leistung (W)',
      },
      electroblock: {
        amps: 'Ladestrom (A)',
        efficiency: 'Wirkungsgrad (%)',
        hasInternalShunt: 'Interner Shunt',
        hasInternalTrennrelais: 'Internes Trennrelais',
      },
      fusedBusbar: {
        rating: 'Sammelschienen-Dauerstrom (A)',
        slot1FuseType: 'Abgang F1 Sicherungsbauform',
        slot1Rating: 'Abgang F1 Strom in A',
        slot1MaxVoltageV: 'Abgang F1 Max. DC-Spannung (V)',
        slot1BreakingCapacityA: 'Abgang F1 Abschaltvermögen (A)',
        slot2FuseType: 'Abgang F2 Sicherungsbauform',
        slot2Rating: 'Abgang F2 Strom in A',
        slot2MaxVoltageV: 'Abgang F2 Max. DC-Spannung (V)',
        slot2BreakingCapacityA: 'Abgang F2 Abschaltvermögen (A)',
        slot3FuseType: 'Abgang F3 Sicherungsbauform',
        slot3Rating: 'Abgang F3 Strom in A',
        slot3MaxVoltageV: 'Abgang F3 Max. DC-Spannung (V)',
        slot3BreakingCapacityA: 'Abgang F3 Abschaltvermögen (A)',
        slot4FuseType: 'Abgang F4 Sicherungsbauform',
        slot4Rating: 'Abgang F4 Strom in A',
        slot4MaxVoltageV: 'Abgang F4 Max. DC-Spannung (V)',
        slot4BreakingCapacityA: 'Abgang F4 Abschaltvermögen (A)',
      },
      busbar: {
        role: 'Polarität / Rolle',
        rating: 'Maximaler Dauerstrom (A)',
        fused: 'Integrierte Sicherungen',
        fuseSlots: 'Sicherungsplätze',
        branchFuseRating: 'Abgangssicherung (A)',
        fuseType: 'Sicherungs-Bauform',
        fuseMaxVoltageV: 'Max. DC-Spannung (V)',
        fuseBreakingCapacity: 'Abschaltvermögen (A)',
      },
      shunt: {
        rating: 'Maximaler Dauerstrom (A)',
      },
      mainSwitch: {
        rating: 'Maximaler Dauerstrom (A)',
      },
      fuse: {
        rating: 'Nennstrom (A)',
        fuseType: 'Bauform',
        i2A: 'Prüfstrom I₂ (A)',
        fuseMaxVoltageV: 'Max. DC-Spannung (V)',
        fuseBreakingCapacity: 'Abschaltvermögen (A)',
      },
      transferSwitch: {
        interlocked: 'Gegenseitig verriegelt',
        transferSwitchAmps: 'Nennstrom (A)',
      },
      shorePower: {
        hasRcd: 'Mit FI/LS (RCD)',
        rcdType: 'FI-Typ',
        rating: 'Nennstrom (A)',
        systemForm: 'Netzform',
        prospectiveIkA: 'Prospektiver Kurzschlussstrom Ik (A)',
      },
      powerstation: {
        capacityWh: 'Kapazität (Wh)',
        chemistry: 'Zellchemie',
        nominalVoltage: 'Nennspannung (V)',
        continuousPower: '230-V-Dauerleistung (W)',
        surgePower: 'Spitzenleistung (W)',
        idleWatts: 'Eigenverbrauch AC (W)',
        efficiency: 'WR-Wirkungsgrad (%)',
        maxPvVoltage: 'Max. PV-Spannung (V)',
        maxPvIsc: 'Max. PV-Isc (A)',
        maxDcInAmps: 'Max. DC-Eingang (A)',
        maxDcOutAmps: 'Max. DC-Ausgang (A)',
        neutralEarthBond: 'Netzform / N-PE',
        hasRcd: 'Integrierter FI-Schutzschalter (RCD)',
        rcdType: 'FI-Typ',
        rcdProofNoSmoothDc: 'Herstellernachweis: keine glatten Gleichfehlerströme',
        hasTransferSwitch: 'Integrierter AC-Bypass / USV',
        transferSwitchAmps: 'Transferschalter (A)',
        acInputLimitAmps: 'AC-Eingangslimit (A)',
        chargerAmps: 'Integrierter Ladestrom (A)',
        chargerEfficiency: 'Lade-Wirkungsgrad (%)',
      },
    };

    const typeSelect = screen.getByTestId('custom-preset-type');

    for (const [nodeType, managedKeys] of Object.entries(PRESET_MANAGED_KEYS_BY_TYPE) as Array<
      [HardwarePresetNodeType, readonly string[]]
    >) {
      fireEvent.change(typeSelect, { target: { value: nodeType } });

      // Enable conditional gates so dependent controls are rendered for verification
      if (nodeType === 'busbar') {
        fireEvent.click(screen.getByLabelText('Integrierte Sicherungen'));
      }
      if (nodeType === 'shorePower') {
        fireEvent.click(screen.getByLabelText('Mit FI/LS (RCD)'));
      }
      if (nodeType === 'inverter' || nodeType === 'powerstation') {
        fireEvent.click(screen.getByLabelText('Integrierter FI-Schutzschalter (RCD)'));
      }

      const allowlist = DERIVED_ALIAS_KEYS_BY_TYPE[nodeType];
      for (const key of managedKeys) {
        if (allowlist?.has(key)) continue;
        const expectedLabel = CONTROL_LABEL_BY_TYPE_AND_KEY[nodeType]?.[key];
        expect(expectedLabel, `Missing modal control mapping for ${nodeType}.${key}`).toBeTruthy();
        expect(
          screen.getByLabelText(expectedLabel!),
          `Expected modal control for ${nodeType}.${key} (${expectedLabel})`
        ).toBeInTheDocument();
      }
    }
  });

  it('moves focus into #cpm-label on narrow viewports (< 768px) after clicking custom-preset-new and custom-preset-item', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const matchMediaMock = vi.fn((query: string): MediaQueryList => ({
      matches: query === '(max-width: 767px)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }));
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMediaMock,
    });

    try {
      render(<CustomPresetManagerModal open onClose={() => {}} />);

      // Create one preset so we can switch between list and editor
      fireEvent.change(screen.getByTestId('custom-preset-label'), { target: { value: 'Mobil Akku 200Ah' } });
      fireEvent.click(screen.getByTestId('custom-preset-save'));

      // Return to list view
      fireEvent.click(screen.getByTestId('custom-preset-mobile-back'));
      const newBtn = screen.getByTestId('custom-preset-new');
      act(() => {
        newBtn.focus();
      });
      fireEvent.click(newBtn);

      await waitFor(() => {
        expect(screen.getByTestId('custom-preset-label')).toHaveFocus();
      });

      // Return to list view and open the saved preset item
      fireEvent.click(screen.getByTestId('custom-preset-mobile-back'));
      const savedOption = within(
        screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' })
      ).getByRole('option', { name: /Mobil Akku 200Ah/ });
      act(() => {
        savedOption.focus();
      });
      fireEvent.click(savedOption);

      await waitFor(() => {
        expect(screen.getByTestId('custom-preset-label')).toHaveFocus();
      });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'matchMedia', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
    }
  });

  it('preserves focus on desktop viewports (>= 768px) when clicking custom-preset-new or custom-preset-item', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const matchMediaMock = vi.fn((query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }));
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMediaMock,
    });

    try {
      const { rerender } = render(<CustomPresetManagerModal open onClose={() => {}} />);

      fireEvent.change(screen.getByTestId('custom-preset-label'), {
        target: { value: 'Desktop Akku 100Ah' },
      });
      fireEvent.click(screen.getByTestId('custom-preset-save'));

      // Reopen so initial mobileView starts at 'list'
      rerender(<CustomPresetManagerModal open={false} onClose={() => {}} />);
      rerender(<CustomPresetManagerModal open onClose={() => {}} />);

      await waitFor(() => {
        expect(screen.getByTestId('custom-preset-import-btn')).toHaveFocus();
      });

      const savedOption = within(
        screen.getByRole('listbox', { name: 'Gespeicherte eigene Modelle' })
      ).getByRole('option', { name: /Desktop Akku 100Ah/ });
      act(() => {
        savedOption.focus();
      });
      fireEvent.click(savedOption);

      // Flush animation frame and verify focus did not jump to #cpm-label
      await act(async () => {
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      });
      expect(savedOption).toHaveFocus();
      expect(screen.getByTestId('custom-preset-label')).not.toHaveFocus();

      // Switch mobileView back to 'list' via tab and click "Neues Modell"
      fireEvent.click(screen.getByTestId('custom-preset-mobile-tab-list'));
      const newBtn = screen.getByTestId('custom-preset-new');
      act(() => {
        newBtn.focus();
      });
      fireEvent.click(newBtn);

      await act(async () => {
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      });
      expect(newBtn).toHaveFocus();
      expect(screen.getByTestId('custom-preset-label')).not.toHaveFocus();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'matchMedia', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
    }
  });

  it('links inline validation error to #cpm-label on empty submit, focuses it, and clears error on input', () => {
    render(<CustomPresetManagerModal open onClose={() => {}} />);

    const labelInput = screen.getByTestId('custom-preset-label');
    const saveBtn = screen.getByTestId('custom-preset-save');

    expect(labelInput).not.toHaveAttribute('aria-invalid');
    expect(labelInput).not.toHaveAttribute('aria-describedby');
    expect(document.getElementById('cpm-label-error')).not.toBeInTheDocument();

    act(() => {
      saveBtn.focus();
    });
    fireEvent.click(saveBtn);

    expect(labelInput).toHaveAttribute('aria-invalid', 'true');
    expect(labelInput).toHaveAttribute('aria-describedby', 'cpm-label-error');
    expect(labelInput).toHaveClass('border-destructive');
    expect(labelInput).toHaveFocus();

    const inlineError = document.getElementById('cpm-label-error');
    expect(inlineError).toBeInTheDocument();
    expect(inlineError).toHaveTextContent('Bitte eine Bezeichnung für das Modell angeben.');
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte eine Bezeichnung für das Modell angeben.');

    // Editing the label clears the inline field error and restores normal border styling
    fireEvent.change(labelInput, { target: { value: 'Neue Batterie' } });
    expect(labelInput).not.toHaveAttribute('aria-invalid');
    expect(labelInput).not.toHaveAttribute('aria-describedby');
    expect(labelInput).toHaveClass('border-control-border');
    expect(labelInput).not.toHaveClass('border-destructive');
    expect(document.getElementById('cpm-label-error')).not.toBeInTheDocument();
  });
});
