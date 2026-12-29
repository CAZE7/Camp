import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  ValidatingInput,
  COMMON_RULES,
  INPUT_ERROR_MESSAGES,
  buildEdgeSchemaRules,
  buildSchemaRules,
} from './ValidatingInput';

describe('ValidatingInput', () => {
  it('allows valid input and calls onValidChange', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={10}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.positive]}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '20' } });

    expect(onValidChange).toHaveBeenCalledWith(20);
    expect(screen.queryByText(/Wert darf nicht negativ sein/)).not.toBeInTheDocument();
  });

  it('shows error message and blocks onValidChange on invalid input', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={10}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.positive]}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '-5' } });

    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByText('Wert darf nicht negativ sein.')).toBeInTheDocument();
  });

  it('reverts to the initial/last valid value on blur when invalid', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={10}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.positive]}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '-5' } });
    expect(input.value).toBe('-5');

    fireEvent.blur(input);
    expect(input.value).toBe('10');
    expect(screen.queryByText('Wert darf nicht negativ sein.')).not.toBeInTheDocument();
  });

  it('validates strictly positive', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={10}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.strictlyPositive]}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByText('Wert muss größer als 0 sein.')).toBeInTheDocument();
  });

  it('validates float correctly when isFloat is true', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={1.5}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.strictlyPositive]}
        isFloat={true}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2.5' } });
    expect(onValidChange).toHaveBeenCalledWith(2.5);
  });

  // ── AUDIT S2: deutsches Dezimalkomma ──────────────────────────────────────
  // `parseFloat('2,5')` = 2. Das Feld meldete „gültig" und schrieb 2 — bei
  // Querschnitten/Sicherungen eine Unterdimensionierung ohne Fehleranzeige.
  it('keeps decimal-comma input intact and opens the decimal keyboard', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={1.5}
        onValidChange={onValidChange}
        rules={[COMMON_RULES.strictlyPositive]}
        isFloat={true}
        aria-label="test-input"
      />
    );

    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('decimal');

    fireEvent.change(input, { target: { value: '2,5' } });
    expect(onValidChange).toHaveBeenCalledWith(2.5);
    expect(screen.queryByText(INPUT_ERROR_MESSAGES.invalidNumber)).not.toBeInTheDocument();
  });

  // ── AUDIT S4: Kürzung ist keine Tatsache ──────────────────────────────────
  it('rejects text that merely starts with a number', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput value={1.5} onValidChange={onValidChange} isFloat={true} aria-label="test-input" />
    );

    fireEvent.change(screen.getByLabelText('test-input'), { target: { value: '2.5mm' } });
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByText(INPUT_ERROR_MESSAGES.invalidNumber)).toBeInTheDocument();
  });

  // Nachtest 2026-10-16 (Komma-Bug): Auch Ganzzahlfelder sind Textfelder —
  // `type="number"` verschluckte das Komma, bevor der Parser es sah
  // („12,5“ → 125). Die Tastatur bleibt numerisch, die Ganzzahl-Prüfung
  // meldet „12,5“ im Ganzzahlfeld als Fehler statt still zu runden.
  it('keeps whole-number fields on the numeric keyboard', () => {
    render(<ValidatingInput value={10} onValidChange={vi.fn()} aria-label="test-input" />);
    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('numeric');
  });

  // Nachtest 2026-10-16, Abb. 15: Mobil wurde aus „12,5“ der Text „12520“ —
  // der Zwischenstand „12,“ galt als Wert/Fehler und der Prop-Abgleich
  // schrieb den Feldtext mitten im Tippen um. Jetzt bleibt der Text stehen,
  // bis die Zahl vollständig ist.
  it('does not rewrite the field text while a decimal comma is being typed', () => {
    const onValidChange = vi.fn();
    render(<ValidatingInput value={20} onValidChange={onValidChange} isFloat aria-label="test-input" />);
    const input = screen.getByLabelText('test-input') as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '12,' } });
    // Zwischenstand: weder Wert noch Fehler.
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.queryByText(INPUT_ERROR_MESSAGES.invalidNumber)).not.toBeInTheDocument();
    expect(input.value).toBe('12,');

    fireEvent.change(input, { target: { value: '12,5' } });
    expect(onValidChange).toHaveBeenCalledWith(12.5);
    // Der getippte Text bleibt, wie er ist — kein „125“, kein „12.5“-Sprung.
    expect(input.value).toBe('12,5');
  });

  it('reverts an unfinished decimal text on blur', () => {
    const onValidChange = vi.fn();
    render(<ValidatingInput value={20} onValidChange={onValidChange} isFloat aria-label="test-input" />);
    const input = screen.getByLabelText('test-input') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '12,' } });
    fireEvent.blur(input);
    expect(input.value).toBe('20');
    expect(onValidChange).not.toHaveBeenCalled();
  });

  it('reports non-integral input in integer mode instead of rounding it', () => {
    const onValidChange = vi.fn();
    render(<ValidatingInput value={10} onValidChange={onValidChange} aria-label="test-input" />);

    // Vorher: parseInt('2.5', 10) = 2 → onValidChange(2) ohne Hinweis.
    fireEvent.change(screen.getByLabelText('test-input'), { target: { value: '2.5' } });
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByText(INPUT_ERROR_MESSAGES.integerRequired)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('test-input'), { target: { value: '3' } });
    expect(onValidChange).toHaveBeenCalledWith(3);
  });
  // AUDIT N1: Der gemessene I_k der Einspeisung ist ein OPTIONALES Feld. Ohne
  // `allowEmpty` konnte ein optionales Feld nie zurückgesetzt werden: Leer
  // tippen setzte „Wert erforderlich", und der Blur holte den alten Wert
  // zurück — die UI hätte eine Angabe festgehalten, die der Nutzer löschen
  // wollte. Ein Feld, das seinen Wert nicht mehr hergibt, ist eine Falle.
  it('treats an emptied optional field as unset instead of an error', () => {
    const onValidChange = vi.fn();
    const onEmptyChange = vi.fn();
    render(
      <ValidatingInput
        value={6000}
        onValidChange={onValidChange}
        onEmptyChange={onEmptyChange}
        allowEmpty
        aria-label="test-input"
      />
    );
    const input = screen.getByLabelText('test-input') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '' } });
    expect(onEmptyChange).toHaveBeenCalledTimes(1);
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.queryByText(INPUT_ERROR_MESSAGES.required)).not.toBeInTheDocument();

    // Der Blur darf den gelöschten Wert nicht zurückholen.
    fireEvent.blur(input);
    expect(input.value).toBe('');
  });

  it('keeps the required-field error when the field is not optional', () => {
    const onValidChange = vi.fn();
    render(<ValidatingInput value={6000} onValidChange={onValidChange} aria-label="test-input" />);
    const input = screen.getByLabelText('test-input') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByText(INPUT_ERROR_MESSAGES.required)).toBeInTheDocument();

    // Pflichtfeld: letzte gültige Angabe bleibt stehen.
    fireEvent.blur(input);
    expect(input.value).toBe('6000');
  });
  // B-01 (QA-Bericht): „12,5“ W wurde als 125 W übernommen, weil das Feld
  // `type="number"` war. Jetzt ein Textfeld, das das Dezimalkomma liest.
  it('accepts the German decimal comma in float fields (B-01)', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={0}
        isFloat
        onValidChange={onValidChange}
        rules={[COMMON_RULES.strictlyPositive]}
        aria-label="test-input"
      />
    );
    const input = screen.getByLabelText('test-input') as HTMLInputElement;

    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(input, { target: { value: '12,5' } });

    expect(onValidChange).toHaveBeenCalledWith(12.5);
    expect(onValidChange).not.toHaveBeenCalledWith(125);
  });

  it('H4: verwirft Zwischenstände bei nachträglich ungültiger Eingabe („1e3“, „2,5,5“) und stellt den Fokus-Ausgangswert wieder her', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={500}
        isFloat
        onValidChange={onValidChange}
        rules={[COMMON_RULES.strictlyPositive, COMMON_RULES.maxPower]}
        aria-label="test-input"
      />
    );
    const input = screen.getByLabelText('test-input') as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1' } });
    expect(onValidChange).toHaveBeenLastCalledWith(1);
    fireEvent.change(input, { target: { value: '1e3' } });
    // Rollback auf den Ausgangswert vor Fokusbeginn statt „1“ stehenzulassen:
    expect(onValidChange).toHaveBeenLastCalledWith(500);
    expect(screen.getByText(INPUT_ERROR_MESSAGES.invalidNumber)).toBeInTheDocument();

    fireEvent.blur(input);
    expect(input.value).toBe('500');
  });

  it('buildSchemaRules erzwingt Schema-Obergrenzen, allowZero=false und strictlyPositive mit deutscher Fehlermeldung', () => {
    const onValidChange = vi.fn();
    render(
      <ValidatingInput
        value={200}
        isFloat
        onValidChange={onValidChange}
        rules={buildSchemaRules('battery', 'capacity', 'Ah', { strictlyPositive: true })}
        aria-label="capacity-input"
      />
    );
    const input = screen.getByLabelText('capacity-input') as HTMLInputElement;

    // 0 wird durch strictlyPositive abgelehnt
    fireEvent.change(input, { target: { value: '0' } });
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByText('Wert muss größer als 0 sein.')).toBeInTheDocument();

    // Exaktes Schema-Maximum (100.000 Ah) wird akzeptiert
    fireEvent.change(input, { target: { value: '100000' } });
    expect(onValidChange).toHaveBeenLastCalledWith(100_000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Über Schema-Maximum wird mit formatiertem Limit abgelehnt
    onValidChange.mockClear();
    fireEvent.change(input, { target: { value: '100001' } });
    expect(onValidChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Wert darf höchstens 100.000 Ah betragen.');
  });

  it('buildSchemaRules respektiert allowZero=false aus NODE_DATA_SCHEMA und gibt bei unbekanntem Feld leere Liste zurück', () => {
    const fuseRules = buildSchemaRules('fuse', 'fuseBreakingCapacity', 'A');
    expect(fuseRules.some((r) => !r.validate(0))).toBe(true);
    expect(fuseRules.every((r) => r.validate(1_000_000))).toBe(true);
    expect(fuseRules.some((r) => !r.validate(1_000_001))).toBe(true);

    expect(buildSchemaRules('unknownType', 'watts', 'W')).toEqual([]);
    expect(buildSchemaRules('battery', 'chemistry')).toEqual([]);
  });

  it('buildEdgeSchemaRules leitet Grenzen aus EDGE_DATA_SCHEMA ab inkl. allowZero-Override und ambientC', () => {
    const lengthRules = buildEdgeSchemaRules('length', 'm', { strictlyPositive: true });
    expect(lengthRules.some((r) => !r.validate(0))).toBe(true);
    expect(lengthRules.every((r) => r.validate(1_000))).toBe(true);
    expect(lengthRules.some((r) => !r.validate(1_001))).toBe(true);
    expect(lengthRules.find((r) => !r.validate(1_001))?.message).toBe(
      'Wert darf höchstens 1.000 m betragen.'
    );

    const i2Rules = buildEdgeSchemaRules('i2A', 'A', { allowZero: true });
    expect(i2Rules.every((r) => r.validate(0))).toBe(true);
    expect(i2Rules.every((r) => r.validate(100_000))).toBe(true);
    expect(i2Rules.some((r) => !r.validate(-1))).toBe(true);
    expect(i2Rules.some((r) => !r.validate(100_001))).toBe(true);
    expect(i2Rules.find((r) => !r.validate(100_001))?.message).toBe(
      'Wert muss zwischen 0 und 100.000 A liegen.'
    );

    const ambientRules = buildEdgeSchemaRules('ambientC', '°C');
    expect(ambientRules.every((r) => r.validate(-40))).toBe(true);
    expect(ambientRules.every((r) => r.validate(90))).toBe(true);
    expect(ambientRules.every((r) => r.validate(120))).toBe(true);
    expect(ambientRules.some((r) => !r.validate(-41))).toBe(true);
    expect(ambientRules.some((r) => !r.validate(121))).toBe(true);

    expect(buildEdgeSchemaRules('unknownField', 'A')).toEqual([]);
    expect(buildEdgeSchemaRules('edgeDomain')).toEqual([]);
  });

  it('COMMON_RULES.maxPower erlaubt Leistungen zwischen 50.000 W und 100.000 W gemäß NODE_DATA_SCHEMA', () => {
    expect(COMMON_RULES.maxPower.validate(75_000)).toBe(true);
    expect(COMMON_RULES.maxPower.validate(100_000)).toBe(true);
    expect(COMMON_RULES.maxPower.validate(100_001)).toBe(false);
    expect(COMMON_RULES.maxPower.message).toContain('100.000 W');
  });

  it('merges caller aria-describedby with errorId when invalid and restores caller IDs on valid input or blur', () => {
    const onValidChange = vi.fn();
    render(
      <div>
        <ValidatingInput
          id="charger-1-maxPvIsc"
          value={30}
          isFloat
          onValidChange={onValidChange}
          rules={[COMMON_RULES.positive]}
          aria-label="Max. PV-Kurzschlussstrom"
          aria-describedby="charger-1-maxPvIsc-help"
        />
        <p id="charger-1-maxPvIsc-help">Hilfetext</p>
      </div>
    );

    const input = screen.getByLabelText('Max. PV-Kurzschlussstrom');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-errormessage');
    expect(input).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help');

    fireEvent.change(input, { target: { value: '-5' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-errormessage', 'charger-1-maxPvIsc-error');
    expect(input).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help charger-1-maxPvIsc-error');
    expect(document.getElementById('charger-1-maxPvIsc-error')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '35' } });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-errormessage');
    expect(input).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help');

    fireEvent.change(input, { target: { value: '-1' } });
    expect(input).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help charger-1-maxPvIsc-error');
    fireEvent.blur(input);
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help');
  });

  it('sets only errorId in aria-describedby when no caller aria-describedby is provided', () => {
    render(
      <ValidatingInput
        id="plain-input"
        value={10}
        onValidChange={vi.fn()}
        rules={[COMMON_RULES.positive]}
        aria-label="plain-input"
      />
    );

    const input = screen.getByLabelText('plain-input');
    expect(input).not.toHaveAttribute('aria-describedby');

    fireEvent.change(input, { target: { value: '-2' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-errormessage', 'plain-input-error');
    expect(input).toHaveAttribute('aria-describedby', 'plain-input-error');

    fireEvent.change(input, { target: { value: '5' } });
    expect(input).not.toHaveAttribute('aria-describedby');
  });
});
