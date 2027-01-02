import { describe, expect, it } from 'vitest';
import { formatDeDecimal, formatDeFixed } from './formatDe';

describe('formatDeFixed', () => {
  it('formatiert positive und negative endliche Zahlen mit deutschem Dezimalkomma', () => {
    expect(formatDeFixed(1.5333, 2)).toBe('1,53');
    expect(formatDeFixed(12, 1)).toBe('12,0');
    expect(formatDeFixed(0.8, 2)).toBe('0,80');
    expect(formatDeFixed(0.7, 3)).toBe('0,700');
    expect(formatDeFixed(123.6, 0)).toBe('124');
    expect(formatDeFixed(-12.34, 1)).toBe('-12,3');
    expect(formatDeFixed(-0.15, 2)).toBe('-0,15');
  });

  it('normalisiert negatives Null-Ergebnis auf positive Null', () => {
    expect(formatDeFixed(-0, 0)).toBe('0');
    expect(formatDeFixed(-0, 2)).toBe('0,00');
    expect(formatDeFixed(-0.001, 2)).toBe('0,00');
    expect(formatDeFixed(-0.04, 1)).toBe('0,0');
  });

  it('klemmt Nachkommastellen sauber und gibt nicht-endliche Werte unverändert zurück', () => {
    expect(formatDeFixed(2.5, -2)).toBe('3');
    expect(formatDeFixed(2.567, 1.9)).toBe('2,6');
    expect(formatDeFixed(2.5, Number.NaN)).toBe('3');
    expect(formatDeFixed(Number.NaN, 2)).toBe('NaN');
    expect(formatDeFixed(Number.POSITIVE_INFINITY, 2)).toBe('Infinity');
    expect(formatDeFixed(Number.NEGATIVE_INFINITY, 1)).toBe('-Infinity');
  });
});

describe('formatDeDecimal', () => {
  it('formatiert Querschnitte, Impedanzen und ganze Zahlen ohne überflüssige Nullen', () => {
    expect(formatDeDecimal(2.5)).toBe('2,5');
    expect(formatDeDecimal(1.5)).toBe('1,5');
    expect(formatDeDecimal(0.75)).toBe('0,75');
    expect(formatDeDecimal(0.8)).toBe('0,8');
    expect(formatDeDecimal(0.15)).toBe('0,15');
    expect(formatDeDecimal(16)).toBe('16');
    expect(formatDeDecimal(100)).toBe('100');
    expect(formatDeDecimal(-2.5)).toBe('-2,5');
    expect(formatDeDecimal(-0)).toBe('0');
  });

  it('rundet mit maxFractionDigits und entfernt nur Nachkomma-Nullen', () => {
    expect(formatDeDecimal(2.5, 2)).toBe('2,5');
    expect(formatDeDecimal(2.0, 2)).toBe('2');
    expect(formatDeDecimal(10, 2)).toBe('10');
    expect(formatDeDecimal(100, 1)).toBe('100');
    expect(formatDeDecimal(2.567, 2)).toBe('2,57');
    expect(formatDeDecimal(0.15, 3)).toBe('0,15');
    expect(formatDeDecimal(-2.5, 2)).toBe('-2,5');
    expect(formatDeDecimal(-0.001, 2)).toBe('0');
    expect(formatDeDecimal(12.6, 0)).toBe('13');
  });

  it('gibt nicht-endliche Werte unverändert zurück', () => {
    expect(formatDeDecimal(Number.NaN)).toBe('NaN');
    expect(formatDeDecimal(Number.POSITIVE_INFINITY, 2)).toBe('Infinity');
    expect(formatDeDecimal(Number.NEGATIVE_INFINITY)).toBe('-Infinity');
  });
});
