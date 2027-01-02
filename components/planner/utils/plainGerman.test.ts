import { describe, expect, it } from 'vitest';
import { toPlainGerman } from './plainGerman';

describe('toPlainGerman', () => {
  it('ersetzt die Formelzeichen aus dem Nachtest durch Klartext', () => {
    expect(toPlainGerman('höchstens 100 A (I_n ≤ I_z, AMP-001).')).toBe(
      'höchstens 100 A (der Nennstrom darf die zulässige Strombelastbarkeit nicht übersteigen).'
    );
    expect(toPlainGerman('verkleinern (I_b beachten), den Querschnitt erhöhen')).toContain(
      'den Betriebsstrom dabei nicht unterschreiten'
    );
    expect(toPlainGerman('(In ≥ I_b, In ≤ I_z)')).not.toMatch(/I_[bnz]|In\s*[≤≥]/);
    expect(toPlainGerman('I_z stammt aus der Tabelle.')).toBe(
      'zulässige Strombelastbarkeit stammt aus der Tabelle.'
    );
    expect(toPlainGerman('Regel AMP-001-ib-in-iz bleibt intern.')).not.toMatch(/AMP-/);
  });

  it('schreibt Auto-Wire-Konflikte und Sicherungshinweise in Klartext', () => {
    const conflict = toPlainGerman(
      'Verbindung umgelegt (Regel AUTO-SHUNT-BYPASS): Rückleiter. auto-node:shunt:Smart%20Shunt → busbar-minus.'
    );
    expect(conflict).not.toMatch(/AUTO-|%20|auto-node:|busbar-minus/);
    expect(conflict).toContain('Batteriecomputer „Smart Shunt“');
    expect(conflict).toContain('Minus-Sammelschiene');

    const path = toPlainGerman(
      'Minus-Abgang. battery-1 → busbar-minus → auto-node:shunt:Smart%20Shunt → busbar-minus.'
    );
    expect(path).not.toMatch(/battery-1|auto-node:|busbar-minus/);
    expect(path).toContain('Batterie');
    expect(path).toContain('Minus-Sammelschiene');

    const hint = toPlainGerman(
      'Sicherung 80 A (ul248-classT classT): I_2 im Feld `i2A` eintragen (Regel AUTO-SHUNT-BYPASS).'
    );
    expect(hint).not.toMatch(/ul248|classT|i2A|AUTO-/);
    expect(hint).toContain('Class T');
    expect(hint).toContain('Prüfstrom');

    const amp002 = toPlainGerman(
      'Kabel Plus Busbar → Sicherungskasten: konventioneller Auslösestrom I_2 von Sicherung 40 A (bolt-down midi) ist nicht belegt (kein konventioneller Auslösestrom belegt (bolt-down)). Eine Annahme wäre eine erfundene Schutzwirkung.'
    );
    expect(amp002).not.toMatch(/bolt-down|I_2/i);
    expect(amp002).toContain('MIDI-Sicherung');
    expect(amp002).toContain('Hersteller-Datenblatt');
  });

  it('ersetzt ≤/≥ nicht blind durch höchstens/mindestens und entfernt interne Audit- und Faktor-Kürzel', () => {
    const rationale = toPlainGerman(
      'Behebt Überlastung: Betriebsstrom 59,0 A bleibt sicher unter der neuen Belastbarkeit von 63,0 A.'
    );
    expect(rationale).toBe(
      'Behebt Überlastung: Betriebsstrom 59,0 A bleibt sicher unter der neuen Belastbarkeit von 63,0 A.'
    );
    expect(rationale).not.toMatch(/höchstens|mindestens/);

    // Ungleichungen ohne bekannte Formel-Phrase werden nicht zu gebrochenem Deutsch umgeschrieben.
    expect(toPlainGerman('FI mit IΔn ≤ 30 mA und Verhältnis ≥ 3:1 einsetzen.')).toBe(
      'FI mit IΔn ≤ 30 mA und Verhältnis ≥ 3:1 einsetzen.'
    );

    // Interne Audit-Tokens und f₁/f₂-Kürzel werden für die Primäranzeige bereinigt.
    const amp001 = toPlainGerman(
      'Kabel A → B: I_b = 59.0 A überschreitet die korrigierte Belastbarkeit I_z = 11.6 A (Basis 16.5 A × 0.700; f₁ = 1.000, f₂ = 1.000) — die 0,700 ist die pauschale Planer-Abminderung (DERATE_FACTOR, AUDIT ELE-001), nicht f₁/f₂.'
    );
    expect(amp001).not.toMatch(/DERATE_FACTOR|AUDIT\s+ELE-001|f₁|f₂/);
    expect(amp001).toContain('pauschale Planer-Abminderung');
    expect(amp001).toContain('Temperaturfaktor = 1.000');
    expect(amp001).toContain('Häufungsfaktor = 1.000');
  });

  it('entfernt NET/ELE/TOPO/AUD/PWR-Regel-IDs, Hinweis-A8-Marker und rohe Schema-Feldnamen, erhält aber Normen und Isc', () => {
    const withRuleCodes = toPlainGerman(
      'Fehlerschutz nach VDE 0100-410 (NET-002, ELE-011, TOPO-007, AUD-004, PWR-001) — Abschaltung wird geschätzt (Hinweis A8).'
    );
    expect(withRuleCodes).toContain('VDE 0100-410');
    expect(withRuleCodes).not.toMatch(/NET-002|ELE-011|TOPO-007|AUD-004|PWR-001|Hinweis A8/);

    const withSchemaKeys = toPlainGerman(
      'Prüfung: maxPvVoltage, maxPvIsc (Isc = 12 A), maxDcOutAmps, `fuseOffset`, `fuseSize`, `acProtection`, `systemForm`, neutralEarthBond, hasRcd, interlocked, hasTransferSwitch.'
    );
    expect(withSchemaKeys).toContain('Isc = 12 A');
    expect(withSchemaKeys).toContain('max. PV-Eingangsspannung');
    expect(withSchemaKeys).toContain('max. PV-Kurzschlussstrom');
    expect(withSchemaKeys).toContain('max. 12-V-Ausgangsstrom');
    expect(withSchemaKeys).toContain('Sicherungsabstand zum Pol');
    expect(withSchemaKeys).toContain('Sicherungsgröße');
    expect(withSchemaKeys).toContain('230-V-Schutzorgan');
    expect(withSchemaKeys).toContain('Netzform');
    expect(withSchemaKeys).toContain('N-PE-Bezug');
    expect(withSchemaKeys).toContain('integrierter FI');
    expect(withSchemaKeys).toContain('Verriegelung');
    expect(withSchemaKeys).toContain('integrierte Netzvorrangschaltung');
    expect(withSchemaKeys).not.toMatch(
      /maxPvVoltage|maxPvIsc|maxDcOutAmps|fuseOffset|fuseSize|acProtection|systemForm|neutralEarthBond|hasRcd|interlocked|hasTransferSwitch/
    );
  });

  it('übersetzt die sechs Sicherungs-/Leerrohr-Schema-Schlüssel, alle vier LoadClass-Werte sowie Regel-Präfixe, UNKNOWN und (VDE_AMPACITY)', () => {
    const withSixKeys = toPlainGerman(
      'Felder: `fuseType`, `fuseMaxVoltageV`, `fuseBreakingCapacity`, `preArcingI2tA2s`, `clearingI2tA2s`, `assignedEdges` für Class T und MRBF.'
    );
    expect(withSixKeys).toContain('Sicherungsbauform');
    expect(withSixKeys).toContain('max. Sicherungsspannung');
    expect(withSixKeys).toContain('Abschaltvermögen');
    expect(withSixKeys).toContain('Schmelzintegral');
    expect(withSixKeys).toContain('Ausschaltintegral');
    expect(withSixKeys).toContain('zugeordnete Leitungen');
    expect(withSixKeys).toContain('Class T');
    expect(withSixKeys).toContain('MRBF');
    expect(withSixKeys).not.toMatch(
      /fuseType|fuseMaxVoltageV|fuseBreakingCapacity|preArcingI2tA2s|clearingI2tA2s|assignedEdges/
    );

    const withLoadClasses = toPlainGerman(
      'Lastklasse „charging“, Lastklasse „sensitive“, Lastklasse „standard“, Lastklasse „safety“ — Standard bleibt erhalten.'
    );
    expect(withLoadClasses).toContain('Lastklasse „Ladekreis“');
    expect(withLoadClasses).toContain('Lastklasse „Sensibel / Mess- & Funktechnik“');
    expect(withLoadClasses).toContain('Lastklasse „Standard“');
    expect(withLoadClasses).toContain('Lastklasse „Sicherheitsrelevant“');
    expect(withLoadClasses).toContain('Standard bleibt erhalten.');
    expect(withLoadClasses).not.toMatch(/\b(charging|sensitive|standard|safety)\b/);

    const withInternalSource = toPlainGerman(
      'Regel M: fehlende Eingabe ⇒ UNKNOWN; Regel E2: Pfadprüfung nach VDE 0100-410; Tabelle endet bei 70 mm² (VDE_AMPACITY) bei Isc = 12 A.'
    );
    expect(withInternalSource).toContain('VDE 0100-410');
    expect(withInternalSource).toContain('Isc = 12 A');
    expect(withInternalSource).toContain('unbekannt');
    expect(withInternalSource).not.toMatch(/Regel\s+M:|Regel\s+E2:|\bUNKNOWN\b|VDE_AMPACITY/);
  });
});
