import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InlineNodeInput } from './InlineNodeInput';

describe('InlineNodeInput', () => {
  it('verknüpft das Titel-Eingabefeld über ein sr-only-Label programmatisch', () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const onKeyDown = vi.fn();

    render(
      <InlineNodeInput
        variant="title"
        label="Netzvorrangschaltung Bezeichnung"
        value="ATS-1"
        onChange={onChange}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    );

    const input = screen.getByLabelText('Netzvorrangschaltung Bezeichnung') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('ATS-1');
    expect(input.id).not.toBe('');

    const label = document.querySelector(`label[for="${input.id}"]`);
    expect(label).not.toBeNull();
    expect(label?.className).toContain('sr-only');

    fireEvent.change(input, { target: { value: 'ATS-2' } });
    expect(onChange).toHaveBeenCalledWith('ATS-2');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    fireEvent.blur(input);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('umschließt Kennwert-Eingaben mit Präfix und Einheit in einem nativen Label', () => {
    const onChange = vi.fn();

    render(
      <InlineNodeInput
        variant="metric"
        label="Ladeleistung:"
        unit="A"
        value="30"
        onChange={onChange}
        onBlur={vi.fn()}
        onKeyDown={vi.fn()}
      />
    );

    const input = screen.getByLabelText(/Ladeleistung:.*A/) as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('30');
    expect(input.id).not.toBe('');

    const label = input.closest('label');
    expect(label).not.toBeNull();
    expect(label?.getAttribute('for')).toBe(input.id);
    expect(label?.textContent).toContain('Ladeleistung:');
    expect(label?.textContent).toContain('A');
    const prefixSpan = label?.querySelector('span');
    expect(prefixSpan?.className).not.toContain('sr-only');
  });

  it('versteckt das Präfix bei variant="metric" und hideLabel visuell mit sr-only und behält das native Label', () => {
    const onChange = vi.fn();

    render(
      <InlineNodeInput
        variant="metric"
        label="Sammelschienen-Belastbarkeit"
        unit="A"
        hideLabel
        className="min-h-8 w-16 rounded border border-border px-1 text-xs"
        value="1000"
        onChange={onChange}
        onBlur={vi.fn()}
        onKeyDown={vi.fn()}
      />
    );

    const input = screen.getByLabelText(/Sammelschienen-Belastbarkeit.*A/) as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('1000');
    expect(input.className).toContain('min-h-8');

    const label = input.closest('label');
    expect(label).not.toBeNull();
    expect(label?.getAttribute('for')).toBe(input.id);

    const spans = label?.querySelectorAll('span') ?? [];
    expect(spans).toHaveLength(2);
    expect(spans[0]?.textContent).toBe('Sammelschienen-Belastbarkeit');
    expect(spans[0]?.className).toContain('sr-only');
    expect(spans[1]?.textContent).toBe('A');
    expect(spans[1]?.className).not.toContain('sr-only');

    fireEvent.change(input, { target: { value: '800' } });
    expect(onChange).toHaveBeenCalledWith('800');
  });
});
