import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomPresetManagerModal } from './CustomPresetManagerModal';
import { resetCustomPresetsCacheForTests } from './useCustomPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../../lib/storageKeys';

describe('CustomPresetManagerModal', () => {
  beforeEach(() => {
    window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
    resetCustomPresetsCacheForTests();
  });

  it('supports create, update, duplicate, delete, and Escape close', () => {
    const onClose = vi.fn();
    render(<CustomPresetManagerModal open onClose={onClose} />);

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

    // Delete copy
    fireEvent.click(screen.getByTestId('custom-preset-delete'));
    expect(screen.getByTestId('custom-preset-feedback')).toHaveTextContent('gelöscht');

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
});
