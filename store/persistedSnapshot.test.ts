import { describe, it, expect } from 'vitest';
import { sameValue } from './persistedSnapshot';

describe('sameValue (strukturell, reihenfolgeunabhängig)', () => {
  it('ist unabhängig von der Schlüsselreihenfolge', () => {
    expect(sameValue({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
  });

  it('behandelt ein fehlendes Feld und undefined gleich', () => {
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(true);
  });

  it('erkennt Unterschiede in Werten, Länge und Typ', () => {
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue([1, 2], [1])).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
    expect(sameValue(null, {})).toBe(false);
  });

  it('vergleicht Klasseninstanzen im Zweifel als verschieden', () => {
    class Box {
      constructor(public v: number) {}
    }
    expect(sameValue(new Box(1), new Box(1))).toBe(false);
    const box = new Box(1);
    expect(sameValue(box, box)).toBe(true);
  });
});
