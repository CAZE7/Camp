import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useRovingFocus, type RovingFocusOrientation } from './useRovingFocus';

interface DemoItem {
  label: string;
  disabled?: boolean;
  ariaDisabled?: boolean;
}

function DemoToolbar({
  items,
  initialIndex = 0,
  orientation = 'horizontal',
  onParentKeyDown,
}: {
  items: DemoItem[];
  initialIndex?: number;
  orientation?: RovingFocusOrientation;
  onParentKeyDown?: () => void;
}) {
  const { getTabIndex, getItemRef, handleFocus, handleKeyDown } = useRovingFocus({
    items,
    initialIndex,
    orientation,
  });

  return (
    <div role="toolbar" aria-label="Testleiste" onKeyDown={onParentKeyDown}>
      {items.map((item, index) => (
        <button
          key={item.label}
          ref={getItemRef(index)}
          type="button"
          tabIndex={getTabIndex(index)}
          disabled={item.disabled}
          aria-disabled={item.ariaDisabled ? 'true' : undefined}
          onFocus={() => handleFocus(index)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

describe('useRovingFocus', () => {
  it('exposes a single tabIndex=0 stop, wraps on ArrowLeft/ArrowRight/Home/End, and skips disabled and aria-disabled controls', () => {
    const onParentKeyDown = vi.fn();
    render(
      <DemoToolbar
        items={[
          { label: 'Eins' },
          { label: 'Deaktiviert', disabled: true },
          { label: 'Zwei' },
          { label: 'AriaGesperrt', ariaDisabled: true },
          { label: 'Drei' },
        ]}
        onParentKeyDown={onParentKeyDown}
      />
    );

    const eins = screen.getByRole('button', { name: 'Eins' });
    const deaktiviert = screen.getByRole('button', { name: 'Deaktiviert' });
    const zwei = screen.getByRole('button', { name: 'Zwei' });
    const ariaGesperrt = screen.getByRole('button', { name: 'AriaGesperrt' });
    const drei = screen.getByRole('button', { name: 'Drei' });

    expect(eins).toHaveAttribute('tabindex', '0');
    expect(deaktiviert).toHaveAttribute('tabindex', '-1');
    expect(zwei).toHaveAttribute('tabindex', '-1');
    expect(ariaGesperrt).toHaveAttribute('tabindex', '-1');
    expect(drei).toHaveAttribute('tabindex', '-1');

    eins.focus();
    fireEvent.keyDown(eins, { key: 'ArrowRight' });
    expect(zwei).toHaveFocus();
    expect(zwei).toHaveAttribute('tabindex', '0');
    expect(eins).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(zwei, { key: 'ArrowRight' });
    expect(drei).toHaveFocus();
    expect(drei).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(drei, { key: 'ArrowRight' });
    expect(eins).toHaveFocus();

    fireEvent.keyDown(eins, { key: 'ArrowLeft' });
    expect(drei).toHaveFocus();

    fireEvent.keyDown(drei, { key: 'Home' });
    expect(eins).toHaveFocus();

    fireEvent.keyDown(eins, { key: 'End' });
    expect(drei).toHaveFocus();

    // Handled keys must not bubble to canvas-level key handlers.
    expect(onParentKeyDown).not.toHaveBeenCalled();

    // Modified keys are ignored and bubble normally.
    fireEvent.keyDown(drei, { key: 'ArrowLeft', altKey: true });
    expect(drei).toHaveFocus();
    expect(onParentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('falls back to the first enabled button when the active button becomes disabled', () => {
    const { rerender } = render(
      <DemoToolbar items={[{ label: 'Links' }, { label: 'Mitte' }, { label: 'Verteilen' }]} />
    );

    const links = screen.getByRole('button', { name: 'Links' });
    const verteilen = screen.getByRole('button', { name: 'Verteilen' });

    links.focus();
    fireEvent.keyDown(links, { key: 'End' });
    expect(verteilen).toHaveFocus();
    expect(verteilen).toHaveAttribute('tabindex', '0');
    expect(links).toHaveAttribute('tabindex', '-1');

    rerender(
      <DemoToolbar items={[{ label: 'Links' }, { label: 'Mitte' }, { label: 'Verteilen', disabled: true }]} />
    );

    expect(links).toHaveAttribute('tabindex', '0');
    expect(verteilen).toHaveAttribute('tabindex', '-1');
  });

  it('supports vertical orientation and gracefully handles all-disabled lists', () => {
    const { rerender } = render(
      <DemoToolbar items={[{ label: 'Oben' }, { label: 'Unten' }]} orientation="vertical" />
    );

    const oben = screen.getByRole('button', { name: 'Oben' });
    const unten = screen.getByRole('button', { name: 'Unten' });
    oben.focus();

    fireEvent.keyDown(oben, { key: 'ArrowRight' });
    expect(oben).toHaveFocus();

    fireEvent.keyDown(oben, { key: 'ArrowDown' });
    expect(unten).toHaveFocus();

    fireEvent.keyDown(unten, { key: 'ArrowUp' });
    expect(oben).toHaveFocus();

    rerender(
      <DemoToolbar
        items={[
          { label: 'Oben', disabled: true },
          { label: 'Unten', disabled: true },
        ]}
        orientation="vertical"
      />
    );
    expect(oben).toHaveAttribute('tabindex', '-1');
    expect(unten).toHaveAttribute('tabindex', '-1');
  });
});
