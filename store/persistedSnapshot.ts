/**
 * Strukturvergleich persistierter Stände.
 *
 * Bewusst KEINE JSON-Signatur: `JSON.stringify` hängt von der Schlüsselreihenfolge ab und
 * behandelt `undefined` anders als ein fehlendes Feld. Der Vergleich hier ist reihenfolge-
 * unabhängig und liefert im Zweifel „verschieden“ (sicher: lieber eine zusätzliche Sicherung
 * als eine übersehene Nutzeränderung).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (!sameValue(a[key], b[key])) return false;
    }
    return true;
  }
  // Zahlen, Strings, Booleans, null, undefined sind über Object.is erfasst. Alles andere
  // (Klasseninstanzen, Funktionen, Daten) gilt bei abweichender Referenz als verschieden.
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
