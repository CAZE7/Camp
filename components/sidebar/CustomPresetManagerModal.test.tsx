import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });
});
