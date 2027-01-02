import { describe, expect, it } from 'vitest';
import { formatDeNumber, formatFixedComma, formatFixedDe, formatNumberDe } from './formatNumber';

/**
 * L18 (Layout-Runde 27.10.2026): Die Bauteilkarten renderten Rohwerte
 * („Strom: 11.1 A“, „Nutzung: 0.5 h/Tag“, „Leistung: 99999 W“), während die
 * Prüfliste dieselben Größen deutsch formatiert („50.000 W“). Zwei
 * Zahlenschreibweisen in einer Anwendung sind ein Lesefehler — der Test hält
 * die deutsche Form auf den Karten fest.
 */
describe('formatNumberDe (L18 — deutsche Zahlen auf Bauteilkarten)', () => {
  it('Tausenderpunkt, Komma als Dezimaltrenner', () => {
    expect(formatNumberDe(99999)).toBe('99.999');
    expect(formatNumberDe(1500)).toBe('1.500');
    expect(formatNumberDe(11.1)).toBe('11,1');
    expect(formatNumberDe(0.5)).toBe('0,5');
    expect(formatNumberDe(0)).toBe('0');
  });

  it('rundet auf die erlaubten Nachkommastellen, statt abzuschneiden', () => {
    expect(formatNumberDe(1.006, 2)).toBe('1,01');
    expect(formatNumberDe(12.34, 0)).toBe('12');
    expect(formatNumberDe(2.5, 0)).toBe('3');
  });

  it('gibt ganze Zahlen ohne Dezimaltrenner aus (kein „50,0 W“)', () => {
    expect(formatNumberDe(50)).toBe('50');
    expect(formatNumberDe(4)).toBe('4');
  });

  /**
   * Regel M: Eine unbekannte Größe darf nicht als gültige Zahl erscheinen.
   * „0 W“ auf einer Karte wäre eine Aussage über das Bauteil.
   */
  it('unbekannte Werte bleiben erkennbar unbestimmt', () => {
    expect(formatNumberDe(undefined)).toBe('—');
    expect(formatNumberDe(null)).toBe('—');
    expect(formatNumberDe(Number.NaN)).toBe('—');
    expect(formatNumberDe(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatNumberDe(undefined, 2, 'nicht angegeben')).toBe('nicht angegeben');
  });
});

describe('formatFixedDe', () => {
  it('behält feste Nachkommastellen inklusive führender/nachfolgender Nullen bei', () => {
    expect(formatFixedDe(6, 1)).toBe('6,0');
    expect(formatFixedDe(23, 1)).toBe('23,0');
    expect(formatFixedDe(0, 2)).toBe('0,00');
    expect(formatFixedDe(12, 0)).toBe('12');
  });

  it('gruppiert Tausender in deutscher Schreibweise und rundet korrekt', () => {
    expect(formatFixedDe(1500, 0)).toBe('1.500');
    expect(formatFixedDe(93520, 0)).toBe('93.520');
    expect(formatFixedDe(1234.5, 2)).toBe('1.234,50');
    expect(formatFixedDe(1.006, 2)).toBe('1,01');
  });
});

describe('formatFixedComma', () => {
  it('formatiert ICU-unabhängig mit Dezimalkomma und ohne Tausendergruppen', () => {
    expect(formatFixedComma(1500, 1)).toBe('1500,0');
    expect(formatFixedComma(1500, 0)).toBe('1500');
    expect(formatFixedComma(6)).toBe('6,0');
    expect(formatFixedComma(2.5)).toBe('2,5');
    expect(formatFixedComma(0.36, 2)).toBe('0,36');
    expect(formatFixedComma(0, 1)).toBe('0,0');
  });
});

describe('formatDeNumber', () => {
  it('formatiert Ganzzahlen ohne Nachkommastellen und Dezimalzahlen mit deutschem Komma', () => {
    expect(formatDeNumber(6)).toBe('6');
    expect(formatDeNumber(0)).toBe('0');
    expect(formatDeNumber(6.5)).toBe('6,5');
    expect(formatDeNumber(1.5)).toBe('1,5');
    expect(formatDeNumber(12.34, 2)).toBe('12,34');
    expect(formatDeNumber(1500.5, 1)).toBe('1500,5');
  });

  it('gibt bei null, undefined oder nicht-endlichen Werten einen leeren String zurück', () => {
    expect(formatDeNumber(null)).toBe('');
    expect(formatDeNumber(undefined)).toBe('');
    expect(formatDeNumber(Number.NaN)).toBe('');
    expect(formatDeNumber(Number.POSITIVE_INFINITY)).toBe('');
    expect(formatDeNumber(Number.NEGATIVE_INFINITY)).toBe('');
  });
});
