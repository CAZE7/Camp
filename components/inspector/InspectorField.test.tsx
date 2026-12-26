import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { COMMON_RULES } from '../ui/ValidatingInput';
import { InspectorField, InspectorNumberField } from './InspectorField';

describe('InspectorField', () => {
  it('verbindet Label und Steuerelement über htmlFor und id', () => {
    render(
      <InspectorField id="field-sample" label="Beispielwert">
        <select id="field-sample" defaultValue="a">
          <option value="a">Option A</option>
        </select>
      </InspectorField>
    );

    const control = screen.getByLabelText('Beispielwert');
    expect(control.tagName).toBe('SELECT');
    expect(control).toHaveAttribute('id', 'field-sample');
  });

  it('rendert optionalen Hilfetext nur wenn angegeben', () => {
    const { rerender, container } = render(
      <InspectorField id="field-help" label="Spannung (V)">
        <input id="field-help" />
      </InspectorField>
    );

    expect(container.querySelector('.insp-field__help')).toBeNull();

    rerender(
      <InspectorField id="field-help" label="Spannung (V)" help="Typisch 12,8 V bei LiFePO4.">
        <input id="field-help" />
      </InspectorField>
    );

    const help = screen.getByText('Typisch 12,8 V bei LiFePO4.');
    expect(help).toHaveClass('insp-field__help');
  });

  it('übernimmt wrapperClassName und unterstützt JSX-Labels', () => {
    const { container } = render(
      <InspectorField
        id="field-ik"
        wrapperClassName="col-span-2 mt-2"
        label={
          <>
            Kurzschlussstrom I<sub>k</sub> (A)
          </>
        }
      >
        <input id="field-ik" />
      </InspectorField>
    );

    const wrapper = container.firstElementChild;
    expect(wrapper).toHaveClass('flex', 'flex-col', 'col-span-2', 'mt-2');
    expect(screen.getByLabelText(/Kurzschlussstrom I/i)).toHaveAttribute('id', 'field-ik');
  });
});

describe('InspectorNumberField', () => {
  it('koppelt Label mit ValidatingInput und setzt Standard-Klassen inkl. min-h-11', () => {
    const onValidChange = vi.fn();
    render(
      <InspectorNumberField
        id="num-watts"
        label="Leistung (W)"
        isFloat
        min="0"
        value={120}
        rules={[COMMON_RULES.strictlyPositive]}
        onValidChange={onValidChange}
        help="Dauerleistung laut Typenschild."
      />
    );

    const input = screen.getByLabelText('Leistung (W)') as HTMLInputElement;
    expect(input).toHaveAttribute('id', 'num-watts');
    expect(input.value).toBe('120');
    expect(input).toHaveClass('insp-field__input', 'min-h-11');
    expect(screen.getByText('Dauerleistung laut Typenschild.')).toHaveClass('insp-field__help');
  });

  it('leitet Validierungsregeln weiter und meldet Fehler bei ungültigen Werten', () => {
    const onValidChange = vi.fn();
    render(
      <InspectorNumberField
        id="num-amps"
        label="Strom (A)"
        isFloat
        value={10}
        rules={[COMMON_RULES.strictlyPositive]}
        onValidChange={onValidChange}
      />
    );

    const input = screen.getByLabelText('Strom (A)');
    fireEvent.change(input, { target: { value: '0' } });

    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(COMMON_RULES.strictlyPositive.message);

    fireEvent.change(input, { target: { value: '25.5' } });
    expect(onValidChange).toHaveBeenCalledWith(25.5);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ruft onEmptyChange bei allowEmpty auf, wenn das Feld geleert wird', () => {
    const onValidChange = vi.fn();
    const onEmptyChange = vi.fn();
    render(
      <InspectorNumberField
        id="num-optional"
        label="Optionaler Wert (A)"
        isFloat
        allowEmpty
        value={16}
        placeholder="optional"
        rules={[COMMON_RULES.positive]}
        onValidChange={onValidChange}
        onEmptyChange={onEmptyChange}
      />
    );

    const input = screen.getByLabelText('Optionaler Wert (A)');
    expect(input).toHaveAttribute('placeholder', 'optional');

    fireEvent.change(input, { target: { value: '' } });
    expect(onEmptyChange).toHaveBeenCalledTimes(1);
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('unterstützt wrapperClassName und footer-Inhalte', () => {
    const { container } = render(
      <InspectorNumberField
        id="num-grid"
        label="I_z laut Datenblatt (A)"
        wrapperClassName="col-span-2"
        isFloat
        value={40}
        onValidChange={vi.fn()}
        footer={<span className="insp-field__mono">Zusatzinfo</span>}
      />
    );

    expect(container.firstElementChild).toHaveClass('flex', 'flex-col', 'col-span-2');
    expect(screen.getByText('Zusatzinfo')).toHaveClass('insp-field__mono');
  });
});
