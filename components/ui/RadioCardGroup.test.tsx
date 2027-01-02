import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RadioCardGroup, RadioCardOption } from './RadioCardGroup';

type DemoChoice = 'alpha' | 'beta' | 'gamma';

function DemoRadioGroup({
  initialValue = 'alpha',
  readOnly = false,
  disabledValues = [],
  onChangeSpy,
}: {
  initialValue?: DemoChoice;
  readOnly?: boolean;
  disabledValues?: DemoChoice[];
  onChangeSpy?: (next: DemoChoice) => void;
}) {
  const [value, setValue] = useState<DemoChoice>(initialValue);
  const handleChange = (next: DemoChoice) => {
    onChangeSpy?.(next);
    setValue(next);
  };

  return (
    <div>
      <span id="demo-group-label">Demo-Auswahl</span>
      <RadioCardGroup
        value={value}
        onChange={handleChange}
        readOnly={readOnly}
        aria-labelledby="demo-group-label"
        aria-describedby="demo-group-help"
        data-testid="demo-radiogroup"
      >
        {(['alpha', 'beta', 'gamma'] as const).map((choice) => (
          <RadioCardOption
            key={choice}
            value={choice}
            disabled={disabledValues.includes(choice)}
            data-testid={`demo-option-${choice}`}
          >
            {({ selected }) => `${choice}${selected ? ' (aktiv)' : ''}`}
          </RadioCardOption>
        ))}
      </RadioCardGroup>
      <p id="demo-group-help">Hilfetext</p>
    </div>
  );
}

describe('RadioCardGroup & useRovingRadioGroup', () => {
  it('setzt genau einen Roving-Tab-Stopp (0 auf aktiv, -1 auf Geschwistern) und exportiert ARIA-Attribute', () => {
    render(<DemoRadioGroup initialValue="beta" />);

    const group = screen.getByRole('radiogroup', { name: 'Demo-Auswahl' });
    expect(group).toHaveAttribute('aria-labelledby', 'demo-group-label');
    expect(group).toHaveAttribute('aria-describedby', 'demo-group-help');
    expect(group).not.toHaveAttribute('aria-readonly');

    const alpha = screen.getByTestId('demo-option-alpha');
    const beta = screen.getByTestId('demo-option-beta');
    const gamma = screen.getByTestId('demo-option-gamma');

    expect(alpha).toHaveAttribute('aria-checked', 'false');
    expect(alpha).toHaveAttribute('tabindex', '-1');
    expect(beta).toHaveAttribute('aria-checked', 'true');
    expect(beta).toHaveAttribute('tabindex', '0');
    expect(gamma).toHaveAttribute('aria-checked', 'false');
    expect(gamma).toHaveAttribute('tabindex', '-1');
  });

  it('navigiert zirkulär mit Pfeiltasten, Home und End und überträgt den Fokus', () => {
    const onChangeSpy = vi.fn();
    render(<DemoRadioGroup initialValue="alpha" onChangeSpy={onChangeSpy} />);

    const alpha = screen.getByTestId('demo-option-alpha');
    const beta = screen.getByTestId('demo-option-beta');
    const gamma = screen.getByTestId('demo-option-gamma');

    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    expect(beta).toHaveFocus();
    expect(beta).toHaveAttribute('aria-checked', 'true');
    expect(beta).toHaveAttribute('tabindex', '0');
    expect(alpha).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(beta, { key: 'ArrowDown' });
    expect(gamma).toHaveFocus();
    expect(gamma).toHaveAttribute('aria-checked', 'true');

    // Wraparound am Ende -> erstes Element
    fireEvent.keyDown(gamma, { key: 'ArrowRight' });
    expect(alpha).toHaveFocus();
    expect(alpha).toHaveAttribute('aria-checked', 'true');

    // Wraparound am Anfang -> letztes Element
    fireEvent.keyDown(alpha, { key: 'ArrowLeft' });
    expect(gamma).toHaveFocus();
    expect(gamma).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(gamma, { key: 'ArrowUp' });
    expect(beta).toHaveFocus();
    expect(beta).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(beta, { key: 'Home' });
    expect(alpha).toHaveFocus();
    expect(alpha).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(alpha, { key: 'End' });
    expect(gamma).toHaveFocus();
    expect(gamma).toHaveAttribute('aria-checked', 'true');

    expect(onChangeSpy).toHaveBeenCalledTimes(7);
  });

  it('überspringt deaktivierte Optionen und wählt bei deaktiviertem Ausgangswert die erste aktive Option als Tab-Stopp', () => {
    render(<DemoRadioGroup initialValue="alpha" disabledValues={['alpha', 'beta']} />);

    const alpha = screen.getByTestId('demo-option-alpha');
    const beta = screen.getByTestId('demo-option-beta');
    const gamma = screen.getByTestId('demo-option-gamma');

    expect(alpha).toBeDisabled();
    expect(alpha).toHaveAttribute('tabindex', '-1');
    expect(beta).toBeDisabled();
    expect(beta).toHaveAttribute('tabindex', '-1');
    expect(gamma).toHaveAttribute('tabindex', '0');
  });

  it('überspringt deaktivierte mittlere Optionen bei Pfeiltasten-Navigation', () => {
    render(<DemoRadioGroup initialValue="alpha" disabledValues={['beta']} />);

    const alpha = screen.getByTestId('demo-option-alpha');
    const gamma = screen.getByTestId('demo-option-gamma');

    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    expect(gamma).toHaveFocus();
    expect(gamma).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(gamma, { key: 'ArrowLeft' });
    expect(alpha).toHaveFocus();
    expect(alpha).toHaveAttribute('aria-checked', 'true');
  });

  it('erlaubt im readOnly-Modus Fokus-Inspektion per Tastatur ohne Wertänderung', () => {
    const onChangeSpy = vi.fn();
    render(<DemoRadioGroup initialValue="alpha" readOnly onChangeSpy={onChangeSpy} />);

    const group = screen.getByTestId('demo-radiogroup');
    expect(group).toHaveAttribute('aria-readonly', 'true');

    const alpha = screen.getByTestId('demo-option-alpha');
    const beta = screen.getByTestId('demo-option-beta');
    const gamma = screen.getByTestId('demo-option-gamma');

    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    expect(beta).toHaveFocus();
    expect(alpha).toHaveAttribute('aria-checked', 'true');
    expect(beta).toHaveAttribute('aria-checked', 'false');
    expect(onChangeSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(beta, { key: 'End' });
    expect(gamma).toHaveFocus();
    expect(alpha).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(gamma);
    expect(alpha).toHaveAttribute('aria-checked', 'true');
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('setzt border-control-border standardmäßig auf nicht ausgewählten Optionen und respektiert explizite Überschreibungen', () => {
    render(
      <RadioCardGroup value="alpha" onChange={() => undefined} aria-label="Rahmen-Test">
        <RadioCardOption value="alpha" data-testid="border-alpha" selectedClassName="border-primary">
          Alpha
        </RadioCardOption>
        <RadioCardOption value="beta" data-testid="border-beta" className="border">
          Beta
        </RadioCardOption>
        <RadioCardOption
          value="gamma"
          data-testid="border-gamma"
          className="border"
          unselectedClassName="border-destructive"
        >
          Gamma
        </RadioCardOption>
      </RadioCardGroup>
    );

    expect(screen.getByTestId('border-alpha')).toHaveClass('border-primary');
    expect(screen.getByTestId('border-alpha')).not.toHaveClass('border-control-border');
    expect(screen.getByTestId('border-beta')).toHaveClass('border-control-border');
    expect(screen.getByTestId('border-gamma')).toHaveClass('border-destructive');
    expect(screen.getByTestId('border-gamma')).not.toHaveClass('border-control-border');
  });
});
