import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  DERATE_FACTOR,
  VDE_AMPACITY,
  VDE_SIZES,
  FUSE_MAP,
  calculateMaxFuse,
  getSingleConductorModelLimit,
  fuseLimitForInstalledCrossSection,
  maxFuseForDisplay,
  lookupThermalCrossSection,
  calculateCrossSection,
  voltageDropBudgetVolts,
  assessCableSelection,
  getEdgeDomain,
  getHandleDomain,
  selectFuseSize,
  crossSectionForFuse,
  isFuseFeasible,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAX_UNPROTECTED_SOURCE,
} from './electrical';

describe('electrical safety refactoring tests', () => {
  it('should have the correct DERATE_FACTOR', () => {
    expect(DERATE_FACTOR).toBe(0.7);
  });

  it('should have VDE safety-compliant values in FUSE_MAP', () => {
    // AUDIT ELE-001: FUSE_MAP ist abgeleitet — größte Norm-Sicherung unter
    // der design-Belastbarkeit (Tabelle × 0,7). Spot-Check der Ableitung:
    expect(FUSE_MAP[1.5]).toBe(10); // 16.5 × 0.7 = 11.55 → 10
    expect(FUSE_MAP[2.5]).toBe(16); // 23 × 0.7 = 16.1 → 16
    expect(FUSE_MAP[4.0]).toBe(20);
    expect(FUSE_MAP[6.0]).toBe(25);
    expect(FUSE_MAP[10.0]).toBe(32);
    expect(FUSE_MAP[16.0]).toBe(40);
    expect(FUSE_MAP[25.0]).toBe(63); // 90 × 0.7 = 63 (exakt)
    expect(FUSE_MAP[35.0]).toBe(63);
    expect(FUSE_MAP[50.0]).toBe(80);
    expect(FUSE_MAP[70.0]).toBe(100); // 172 × 0.7 = 120.4 → 100
  });

  it('ELE-001: Sicherungsgrenze liegt NIEMALS über der Dimensionierungs-Belastbarkeit', () => {
    // Die Koordination I_B ≤ I_n ≤ I_z muss im Modell durch Konstruktion
    // gelten — vorher lag FUSE_MAP für jeden Querschnitt ÜBER der zur
    // Dimensionierung verwendeten (derateten) Belastbarkeit.
    for (const size of [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70]) {
      const designIz = (VDE_AMPACITY[size] ?? 0) * DERATE_FACTOR;
      expect(FUSE_MAP[size]!).toBeLessThanOrEqual(designIz + 1e-9);
    }
  });

  it('should throw RangeError for unknown cross sections in calculateMaxFuse', () => {
    expect(() => calculateMaxFuse(99.0)).toThrow(RangeError);
    expect(() => calculateMaxFuse(12.0)).toThrow(RangeError);
  });

  it('should calculate lookupThermalCrossSection using (1 / DERATE_FACTOR)', () => {
    // For 10A current:
    // requiredAmpacity = 10 * (1 / 0.70) = 14.28A
    // VDE_AMPACITY size >= 14.28 is 1.5 (which supports 16.5A)
    expect(lookupThermalCrossSection(10)).toBe(1.5);

    // For 12A current:
    // requiredAmpacity = 12 * (1 / 0.70) = 17.14A
    // VDE_AMPACITY size >= 17.14 is 2.5 (which supports 23A)
    expect(lookupThermalCrossSection(12)).toBe(2.5);

    // For 40A current:
    // requiredAmpacity = 40 * (1 / 0.70) = 57.14A
    // VDE_AMPACITY size >= 57.14 is 16.0 (which supports 69.0A)
    expect(lookupThermalCrossSection(40)).toBe(16.0);
  });

  it('should calculate AC_230V cross section correctly and round up to standard VDE size', () => {
    // Current 10A, length 5m:
    // dropAreaAC = (10 * 5 * 2) / (58 * 4.6) = 100 / 266.8 = 0.37 mm²
    // thermalAreaAC = lookupThermalCrossSection(10) = 1.5 mm²
    // max(1.5, 0.37, 1.5, 0) = 1.5 => VDE standard size >= 1.5 is 1.5
    expect(calculateCrossSection(10, 5, undefined, 'AC_230V')).toBe(1.5);

    // Current 30A, length 10m:
    // dropAreaAC = (30 * 10 * 2) / (58 * 4.6) = 600 / 266.8 = 2.25 mm²
    // thermalAreaAC = lookupThermalCrossSection(30) = 10.0 mm² (requiredAmpacity = 30 / 0.7 = 42.85A, size >= 42.85 is 10.0)
    // max(1.5, 2.25, 10.0, 0) = 10.0 => standard size is 10.0
    expect(calculateCrossSection(30, 10, undefined, 'AC_230V')).toBe(10.0);

    // Current 30A, length 10m, but overridden by larger dataCrossSection (16.0):
    expect(calculateCrossSection(30, 10, 16.0, 'AC_230V')).toBe(16.0);
  });

  it('skaliert DC-Spannungsfall-Budget und Querschnitt über optionales systemVoltageV (12 V / 24 V / 48 V)', () => {
    expect(voltageDropBudgetVolts('DC_12V')).toBeCloseTo(0.36, 6);
    expect(voltageDropBudgetVolts('DC_12V', 24)).toBeCloseTo(0.72, 6);
    expect(voltageDropBudgetVolts('DC_12V', 48)).toBeCloseTo(1.44, 6);
    expect(voltageDropBudgetVolts('AC_230V', 24)).toBeCloseTo(4.6, 6);

    // 35 A über 5 m: bei 12 V (ΔU ≤ 0,36 V) → 25 mm² (20,36 mm²); bei 24 V (ΔU ≤ 0,72 V) → 16 mm² (10,18 mm² bei 70 °C)
    expect(calculateCrossSection(35, 5, undefined, 'DC_12V', 12)).toBe(25);
    expect(calculateCrossSection(35, 5, undefined, 'DC_12V', 24)).toBe(16);
    // 40 A über 5 m: bei 12 V → 25 mm² (23,27 mm²); bei 24 V → 16 mm² (thermisch & drop 11,63 mm²)
    expect(calculateCrossSection(40, 5, undefined, 'DC_12V', 12)).toBe(25);
    expect(calculateCrossSection(40, 5, undefined, 'DC_12V', 24)).toBe(16);
  });

  it('should identify inverter AC handles correctly in getEdgeDomain', () => {
    expect(getEdgeDomain('inverter', 'consumer230v', 'ac_out')).toBe('AC_230V');
    expect(getEdgeDomain('inverter', 'consumer230v', 'plus')).toBe('AC_230V');
    expect(getEdgeDomain('inverter', 'consumer230v', 'L')).toBe('AC_230V');
    expect(getEdgeDomain('inverter', 'consumer230v', 'ac')).toBe('AC_230V');
    expect(getEdgeDomain('inverter', 'consumer230v', 'output')).toBe('AC_230V');

    // DC handles or unrelated handles should return DC_12V
    expect(getEdgeDomain('inverter', 'battery', 'minus')).toBe('DC_12V');
    expect(getEdgeDomain('inverter', 'battery', 'ground')).toBe('DC_12V');

    // Ziel-Handles am Wechselrichter: 'plus' (links) ist der 12-V-DC-Eingang,
    // nur 'ac_in' (oben) ist der 230-V-Eingang — konsistent mit getHandleDomain
    // und der Registry (builtinComponents.ts). Eine Batterie-Plus-Kante auf den
    // Inverter-'plus'-Ziel-Handle ist deshalb DC, keine 230-V-Leitung.
    expect(getEdgeDomain('battery', 'inverter', null, 'ac_in')).toBe('AC_230V');
    expect(getEdgeDomain('battery', 'inverter', null, 'plus')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'ac_out')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'L')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'ac')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'output')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'minus')).toBe('DC_12V');
    expect(getEdgeDomain('battery', 'inverter', null, 'ground')).toBe('DC_12V');
  });

  it('erkennt Solar-Kanten (solar/roofSolar) als Solar — in beiden Richtungen', () => {
    expect(getEdgeDomain('solar', 'mpptController', 'plus')).toBe('Solar');
    expect(getEdgeDomain('mpptController', 'solar', undefined, 'plus')).toBe('Solar');
    expect(getEdgeDomain('roofSolar', 'charger', 'plus')).toBe('Solar');
    expect(getEdgeDomain('charger', 'roofSolar', undefined, 'minus')).toBe('Solar');
    // Solar schlägt auch dann, wenn ein Handle AC-typisch aussähe.
    expect(getEdgeDomain('solar', 'consumer230v', 'plus')).toBe('Solar');
  });

  it('behält AC/DC-Zuordnung für Nicht-Solar-Kanten', () => {
    expect(getEdgeDomain('shorePower', 'consumer230v', 'plus')).toBe('AC_230V');
    expect(getEdgeDomain('battery', 'consumer', 'plus')).toBe('DC_12V');
  });

  it('should identify inverter AC handles correctly in getHandleDomain', () => {
    expect(getHandleDomain('inverter', 'ac_out', 'source')).toBe('AC_230V');
    expect(getHandleDomain('inverter', 'plus', 'source')).toBe('AC_230V');
    expect(getHandleDomain('inverter', 'ac', 'source')).toBe('AC_230V');
    expect(getHandleDomain('inverter', 'minus', 'source')).toBe('DC_12V');
    // InverterNode: left target plus is the 12V DC input, not the AC output
    expect(getHandleDomain('inverter', 'plus', 'target')).toBe('DC_12V');
    expect(getHandleDomain('inverter', 'ac_in', 'target')).toBe('AC_230V');
  });

  it('selectFuseSize never exceeds the cable maximum (FUSE_MAP)', () => {
    // ELE-001: 1,5 mm² trägt nach Modell max. 10 A design-Strom
    // (16,5 × 0,7 = 11,55 A). Bei 17 A Nennstrom gibt es KEINE zulässige
    // Sicherung auf 1,5 mm² — Rückgabe ist die Kabelgrenze (10 A) als
    // Signal, dass der Querschnitt vergrößert werden muss (niemals mehr!).
    expect(selectFuseSize(17, 1.5)).toBeLessThanOrEqual(FUSE_MAP[1.5]!);
    expect(selectFuseSize(17, 1.5)).toBe(10);
    expect(isFuseFeasible(17, 1.5)).toBe(false);

    // 2,5 mm² max 16 A — 21 A sind unzulässig, Rückgabe ist die Grenze.
    expect(selectFuseSize(21, 2.5)).toBeLessThanOrEqual(FUSE_MAP[2.5]!);
    expect(selectFuseSize(21, 2.5)).toBe(16);

    // ELEC-001, zweiter Grenzstrom der Abnahme: auch 17 A auf 2,5 mm² liegt
    // über der Normstufe, die das Kabel noch trägt (16 A). Die Funktion darf
    // hier NIEMALS auf 20 A ausweichen (der historische Fehler) — sie meldet
    // die Kabelgrenze, der Aufrufer dimensioniert den Querschnitt hoch.
    expect(selectFuseSize(17, 2.5)).toBeLessThanOrEqual(FUSE_MAP[2.5]!);
    expect(selectFuseSize(17, 2.5)).toBe(16);
    expect(isFuseFeasible(17, 2.5)).toBe(false);

    // Normalfall: kleinste passende Norm-Sicherung.
    expect(selectFuseSize(10, 2.5)).toBe(10);
    expect(selectFuseSize(10, 1.5)).toBe(10);
    expect(selectFuseSize(16, 2.5)).toBe(16);
  });

  it('crossSectionForFuse findet den kleinsten Querschnitt, der eine Absicherung trägt (B3)', () => {
    // Koordination I_n ≤ I_z: Für ein 16-A-Schutzorgan (CEE) muss der
    // Querschnitt mindestens 2,5 mm² betragen (FUSE_MAP[2,5] = 16).
    expect(crossSectionForFuse(16)).toBe(2.5);
    expect(crossSectionForFuse(10)).toBe(1.5);
    expect(crossSectionForFuse(5)).toBe(1.5);
    expect(crossSectionForFuse(32)).toBe(10);
    expect(crossSectionForFuse(1.4)).toBe(1.5); // aufgerundet wie selectFuseSize
    // Über der Modellgrenze wird nichts behauptet.
    expect(crossSectionForFuse(1000)).toBeUndefined();
    // Gegenprobe gegen die Umkehrrichtung: was gefunden wird, trägt auch.
    for (const rating of [5, 10, 16, 20, 25, 32, 40]) {
      const cs = crossSectionForFuse(rating)!;
      expect(cs).toBeDefined();
      expect(FUSE_MAP[cs]!).toBeGreaterThanOrEqual(rating);
    }
  });

  it('isFuseFeasible indicates whether a cable can carry the current', () => {
    expect(isFuseFeasible(10, 1.5)).toBe(true);
    // ELE-001: 16 A übersteigen die design-Belastbarkeit von 1,5 mm²
    // (11,55 A) — früher true, obwohl die eigene Dimensionierung hier
    // bereits 2,5 mm² verlangt hätte.
    expect(isFuseFeasible(16, 1.5)).toBe(false);
    expect(isFuseFeasible(17, 1.5)).toBe(false);
    expect(isFuseFeasible(0, 1.5)).toBe(true);
  });

  it('wählt 7,5-A-Normsicherung für Ströme in (5, 7.5] A statt Math.ceil auf 10 A zu runden', () => {
    expect(selectFuseSize(7.2, 1.5)).toBe(7.5);
    expect(selectFuseSize(7.5, 1.5)).toBe(7.5);
    expect(selectFuseSize(7.51, 1.5)).toBe(10);
    expect(selectFuseSize(0, 1.5)).toBe(5);
    expect(isFuseFeasible(7.2, 1.5)).toBe(true);
    expect(crossSectionForFuse(7.2)).toBe(1.5);
  });

  it('lehnt nicht-endliche oder negative Eingaben in calculateCrossSection und selectFuseSize mit RangeError ab', () => {
    expect(() => calculateCrossSection(10, Number.NaN)).toThrow(RangeError);
    expect(() => calculateCrossSection(Number.NaN, 2)).toThrow(RangeError);
    expect(() => calculateCrossSection(-1, 2)).toThrow(RangeError);
    expect(() => calculateCrossSection(10, -1)).toThrow(RangeError);
    expect(() => calculateCrossSection(10, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => selectFuseSize(Number.NaN, 1.5)).toThrow(RangeError);
    expect(() => selectFuseSize(-1, 1.5)).toThrow(RangeError);
    expect(() => selectFuseSize(Number.POSITIVE_INFINITY, 1.5)).toThrow(RangeError);
  });
});

describe('M11-1: maxFuseForDisplay — Anzeige-Klemmung statt Render-Crash', () => {
  it('liefert für Normquerschnitte dieselben Werte wie calculateMaxFuse', () => {
    for (const cs of [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70]) {
      expect(maxFuseForDisplay(cs)).toBe(calculateMaxFuse(cs));
    }
  });

  it('klemmt Nicht-Normquerschnitte auf die größte Normstufe darunter ein', () => {
    expect(maxFuseForDisplay(2.75)).toBe(calculateMaxFuse(2.5));
    expect(maxFuseForDisplay(240)).toBe(calculateMaxFuse(185)); // Import-Fall oberhalb 185 mm²
    expect(() => calculateMaxFuse(240)).toThrow(RangeError); // strikt bleibt strikt
  });

  it('ELE-012: unter 1,5 mm² keine Behauptung mehr (0 statt 1,5-mm²-Zeile)', () => {
    // Das frühere Klemmen auf die 1,5-mm²-Zeile hätte „Max: 10 A“ für einen
    // 0,5-mm²-Leiter angezeigt — eine Aussage über ein größeres Kabel, die
    // die tatsächlich zulässige Grenze überschreiten kann. Unterhalb der
    // kleinsten Tabellenzeile gibt es keine ehrliche Untergrenze: 0 = Label
    // bleibt verborgen, die Kante meldet zwingend cross-section-undersized.
    expect(maxFuseForDisplay(0.5)).toBe(0);
    expect(maxFuseForDisplay(1)).toBe(0);
    expect(maxFuseForDisplay(1.49)).toBe(0);
    expect(maxFuseForDisplay(1.5)).toBe(calculateMaxFuse(1.5)); // Grenze unverändert
  });
});

describe('ELE-011: fuseLimitForInstalledCrossSection — zweistufige Sicherungsgrenze', () => {
  it('liefert für Normquerschnitte die Tabellenzeile (kritisch = konservativ)', () => {
    for (const cs of [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185]) {
      expect(fuseLimitForInstalledCrossSection(cs)).toEqual({
        status: 'modelCapped',
        maxFuse: FUSE_MAP[cs],
        conservativeMaxFuse: FUSE_MAP[cs],
      });
    }
  });

  it('rundet Nicht-Norm unterhalb des Modellrands auf die nächstgrößere Normstufe', () => {
    // 3 mm²: kritische Grenze = Zeile von 4 mm² (20 A), beweisbar = Zeile von 2,5 mm² (16 A)
    expect(fuseLimitForInstalledCrossSection(3)).toEqual({
      status: 'modelCapped',
      maxFuse: 20,
      conservativeMaxFuse: 16,
    });
    // 5.5 mm² → 6 mm² (25 A) / 4 mm² (20 A)
    expect(fuseLimitForInstalledCrossSection(5.5)).toEqual({
      status: 'modelCapped',
      maxFuse: 25,
      conservativeMaxFuse: 20,
    });
  });

  it('führt Nicht-Norm oberhalb des Modellrands zu noModelAbove (kein kritisches Urteil)', () => {
    // 240 mm² / 300 mm²: Modell endet bei 185 mm² — keine Normstufe darüber mit Tabellenzeile.
    expect(fuseLimitForInstalledCrossSection(240)).toEqual({
      status: 'noModelAbove',
      conservativeMaxFuse: FUSE_MAP[185],
    });
    expect(fuseLimitForInstalledCrossSection(300)).toEqual({
      status: 'noModelAbove',
      conservativeMaxFuse: FUSE_MAP[185],
    });
  });
});

describe('ELE-012: Sub-1,5-mm²-Querschnitte und ungültige Eingaben (Safety Review)', () => {
  it('Grenzwert: 1,5 mm² bleibt Tabellenzeile (modelCapped, byte-identisch wie vor ELE-012)', () => {
    expect(fuseLimitForInstalledCrossSection(1.5)).toEqual({
      status: 'modelCapped',
      maxFuse: 10,
      conservativeMaxFuse: 10,
    });
  });

  it('Grenzwerte: alle Querschnitte unter 1,5 mm² → belowModel (keine Sicherungsaussage)', () => {
    for (const cs of [0.5, 1, 1.25, 1.49]) {
      expect(fuseLimitForInstalledCrossSection(cs)).toEqual({
        status: 'belowModel',
        maxFuse: 0,
        conservativeMaxFuse: 0,
      });
    }
  });

  it('Regression: kein stiller Fallback auf die 1,5-mm²-Zeile (nextStandardCrossSection(0,5) = 1,5)', () => {
    // Die frühere Aufrundung hätte „modelCapped: max. 10 A, beweisbar 10 A“
    // für einen 0,5-mm²-Leiter ausgegeben — eine Zeilen-Behauptung über ein
    // größeres Kabel. Die angezeigte Grenze darf die tatsächlich für den
    // eingegebenen Querschnitt zulässige Grenze nie überschreiten: unter
    // 1,5 mm² ergeht deshalb KEINE Grenze.
    for (const cs of [0.5, 1]) {
      expect(fuseLimitForInstalledCrossSection(cs)).toEqual({
        status: 'belowModel',
        maxFuse: 0,
        conservativeMaxFuse: 0,
      });
      expect(maxFuseForDisplay(cs)).toBe(0);
    }
  });

  it('ungültige, nicht endliche und negative Eingaben werden explizit behandelt (fail-closed RangeError)', () => {
    for (const bad of [0, -1, -100, NaN, Infinity, -Infinity]) {
      expect(() => fuseLimitForInstalledCrossSection(bad)).toThrow(RangeError);
    }
  });

  it('maxFuseForDisplay: 0 unterhalb der kleinsten Zeile, ab 1,5 mm² unverändert (byte-stabil)', () => {
    expect(maxFuseForDisplay(0.5)).toBe(0);
    expect(maxFuseForDisplay(1)).toBe(0);
    expect(maxFuseForDisplay(NaN)).toBe(0);
    expect(maxFuseForDisplay(1.5)).toBe(FUSE_MAP[1.5]);
    expect(maxFuseForDisplay(2)).toBe(FUSE_MAP[1.5]); // geklemmt auf 1,5 mm² (unchanged)
    expect(maxFuseForDisplay(2.5)).toBe(FUSE_MAP[2.5]);
    expect(maxFuseForDisplay(240)).toBe(FUSE_MAP[185]);
  });

  it('assessCableSelection: gespeicherte Sub-1,5-Werte werden als VERBAUT bewertet (nicht aufgerundet)', () => {
    for (const cs of [0.5, 1]) {
      const sel = assessCableSelection(15, 2, cs);
      expect(sel.installedCrossSection).toBe(cs);
      expect(sel.crossSectionIsStored).toBe(true);
      // Empfehlung liegt nie unter 1,5 mm² → sub-1,5 ist immer unterdimensioniert
      expect(sel.undersized).toBe(true);
    }
  });

  it('assessCableSelection: gespeicherte 0/negativer/NaN-Wert ist Vertragsbruch (RangeError), kein stiller Rückfall', () => {
    for (const bad of [0, -3, NaN]) {
      expect(() => assessCableSelection(15, 2, bad)).toThrow(RangeError);
    }
    // `undefined` bleibt legitim: kein Speicherwert → Empfehlung
    const sel = assessCableSelection(15, 2, undefined);
    expect(sel.crossSectionIsStored).toBe(false);
    expect(sel.installedCrossSection).toBe(sel.recommendedCrossSection);
  });

  it('Property: die angezeigte Grenze ist für jeden endlichen Querschnitt > 0 vollständig charakterisiert', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 500, noNaN: true }), (cs) => {
        const limit = fuseLimitForInstalledCrossSection(cs);
        if (cs < 1.5) {
          // Unterhalb der kleinsten Tabellenzeile: keine Aussage — die
          // angezeigte Grenze übersteigt die zulässige Grenze nicht, weil
          // gar keine ergeht (Anforderung der Safety Review).
          expect(limit).toEqual({ status: 'belowModel', maxFuse: 0, conservativeMaxFuse: 0 });
          expect(maxFuseForDisplay(cs)).toBe(0);
          return;
        }
        if (cs <= 185) {
          // 1,5 ≤ cs ≤ 185: immer entscheidbar (eigene Zeile oder aufrundende
          // Normstufe) — Status ist die Urteilsgrundlage, echte Narrowing:
          if (limit.status !== 'modelCapped') {
            throw new Error(`cs=${cs}: unerwarteter Status ${limit.status}`);
          }
          const ownRow = FUSE_MAP[cs];
          if (ownRow !== undefined) {
            // Normquerschnitt: eigene Zeile (byte-identisch)
            expect(limit.maxFuse).toBe(ownRow);
            expect(limit.conservativeMaxFuse).toBe(ownRow);
          } else {
            // Nicht-Norm: kritische Grenze = Zeile der aufrundenden Normstufe
            const ceiling = VDE_SIZES.find((size) => size > cs);
            expect(ceiling).toBeDefined();
            expect(limit.maxFuse).toBe(ceiling !== undefined ? FUSE_MAP[ceiling] : undefined);
          }
          // Konservativer Wert (Klemm-Untergrenze) ist nie über der kritischen Grenze
          expect(limit.conservativeMaxFuse).toBeLessThanOrEqual(limit.maxFuse);
          // Anzeigewert nie über der Zeile der nächstgrößeren Normstufe
          const nextRow = VDE_SIZES.find((size) => size >= cs);
          if (nextRow === undefined || FUSE_MAP[nextRow] === undefined) {
            throw new Error(`cs=${cs}: Normreihe unvollständig — Test-Voraussetzung verletzt`);
          }
          expect(maxFuseForDisplay(cs)).toBeLessThanOrEqual(FUSE_MAP[nextRow]);
          return;
        }
        expect(limit).toEqual({ status: 'noModelAbove', conservativeMaxFuse: FUSE_MAP[185] });
      }),
      { numRuns: 500 }
    );
  });
});

describe('AUDIT ELE-004 — 20-cm-Regel als Planungsvorgabe', () => {
  it('Grenze ist exakt die planerinterne 0,2-m-Vorgabe', () => {
    expect(FUSE_MAX_UNPROTECTED_LENGTH_M).toBe(0.2);
  });

  it('Quellenanker trennt historische Quelle, aktuelle Referenz und ABYC-Wert', () => {
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('Planerinterne Planungsvorgabe 0,2 m');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('ISO 10133:2000 §8.1');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('ISO 13297:2020 Clause 12.1');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).not.toContain('ISO 13297:2020 §8.1');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('Amd 1:2022');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('178 mm');
  });
});

describe('Nennspannungs-Skalierung und Verlegebedingungen (calculateCrossSection / assessCableSelection)', () => {
  it('skaliert voltageDropBudgetVolts auf 12V, 24V, 48V, Solar-Vmp und 230V AC', () => {
    expect(voltageDropBudgetVolts('DC_12V')).toBeCloseTo(0.36, 6);
    expect(voltageDropBudgetVolts('DC_12V', 24)).toBeCloseTo(0.72, 6);
    expect(voltageDropBudgetVolts('DC_12V', 48)).toBeCloseTo(1.44, 6);
    expect(voltageDropBudgetVolts('DC_12V', 38.8)).toBeCloseTo(1.164, 6);
    expect(voltageDropBudgetVolts('AC_230V')).toBeCloseTo(4.6, 6);
    expect(() => voltageDropBudgetVolts('DC_12V', 0)).toThrow(RangeError);
    expect(() => voltageDropBudgetVolts('DC_12V', -12)).toThrow(RangeError);
    expect(() => voltageDropBudgetVolts('DC_12V', NaN)).toThrow(RangeError);
  });

  it('48V, 20A, 5m auf 4 mm² ist nicht unterdimensioniert (recommendedCrossSection = 4)', () => {
    const sel = assessCableSelection(20, 5, 4, 'DC_12V', 48);
    expect(sel.undersized).toBe(false);
    expect(sel.recommendedCrossSection).toBe(4);
    expect(sel.installedCrossSection).toBe(4);
    expect(sel.conditionsValid).toBe(true);
  });

  it('24V skaliert das 3-%-Budget korrekt und empfiehlt dünnere Leitungen als 12V', () => {
    // 20 A, 5 m bei 70 °C: bei 12 V (0,36 V) → 16 mm² (11,63 mm²); bei 24 V (0,72 V) → 6 mm² (5,82 mm²)
    expect(calculateCrossSection(20, 5, undefined, 'DC_12V')).toBe(16);
    expect(calculateCrossSection(20, 5, undefined, 'DC_12V', 24)).toBe(6);
  });

  it('berücksichtigt Derating aus Verlegebedingungen (engine-bay) bei Empfehlung und Sicherungsgrenzen', () => {
    // 40 A im Motorraum (60 °C PVC, f₁ = 0,5): 16 mm² trägt nur 34,5 A (< 40 A),
    // erst 25 mm² (90 × 0,5 = 45 A) reicht thermisch.
    expect(calculateCrossSection(40, 1, undefined, 'DC_12V', 48)).toBe(16);
    expect(
      calculateCrossSection(40, 1, undefined, 'DC_12V', 48, { installationCondition: 'engine-bay' })
    ).toBe(25);

    const sel = assessCableSelection(40, 1, 16, 'DC_12V', 48, { installationCondition: 'engine-bay' });
    expect(sel.undersized).toBe(true);
    expect(sel.recommendedCrossSection).toBe(25);
    expect(sel.conditionsValid).toBe(true);

    // Sicherungsgrenze für 16 mm² im Motorraum: 34,5 A → 32 A (statt 40 A Referenz)
    expect(maxFuseForDisplay(16, { installationCondition: 'engine-bay' })).toBe(32);
    expect(fuseLimitForInstalledCrossSection(16, { installationCondition: 'engine-bay' })).toEqual({
      status: 'modelCapped',
      maxFuse: 32,
      conservativeMaxFuse: 32,
    });
  });

  it('fällt bei ungültigen Verlegebedingungen niemals still auf Referenz-Ampazität zurück', () => {
    const invalid = { installationCondition: 'custom', ambientC: 80, cableInsulation: 'FLRY-B' };
    expect(() => calculateCrossSection(20, 2, undefined, 'DC_12V', 12, invalid)).toThrow(RangeError);

    const sel = assessCableSelection(20, 2, 6, 'DC_12V', 12, invalid);
    expect(sel.conditionsValid).toBe(false);
    expect(sel.conditionsError).toBeTruthy();
    expect(maxFuseForDisplay(16, invalid)).toBe(0);
    expect(fuseLimitForInstalledCrossSection(16, invalid)).toEqual({
      status: 'belowModel',
      maxFuse: 0,
      conservativeMaxFuse: 0,
    });
  });

  it('erweitert VDE_SIZES, VDE_AMPACITY und abgeleitete FUSE_MAP konsistent für 95–185 mm²', () => {
    expect(VDE_SIZES.slice(-4)).toEqual([95, 120, 150, 185]);
    expect(VDE_AMPACITY[95]).toBe(201);
    expect(VDE_AMPACITY[120]).toBe(232);
    expect(VDE_AMPACITY[150]).toBe(258);
    expect(VDE_AMPACITY[185]).toBe(294);
    expect(FUSE_MAP[95]).toBe(125);
    expect(FUSE_MAP[120]).toBe(160);
    expect(FUSE_MAP[150]).toBe(160);
    expect(FUSE_MAP[185]).toBe(200);
    for (const cs of [95, 120, 150, 185]) {
      expect(FUSE_MAP[cs]!).toBeLessThanOrEqual(VDE_AMPACITY[cs]! * DERATE_FACTOR + 1e-9);
    }
  });

  it('leitet getSingleConductorModelLimit konsistent aus VDE_SIZES, VDE_AMPACITY, DERATE_FACTOR und FUSE_MAP ab', () => {
    const limit = getSingleConductorModelLimit();
    const expectedMaxCrossSection = VDE_SIZES[VDE_SIZES.length - 1]!;
    const expectedRawAmpacity = VDE_AMPACITY[expectedMaxCrossSection]!;
    const expectedDeratedAmpacity = Math.round(expectedRawAmpacity * DERATE_FACTOR * 10) / 10;
    const expectedMaxFuse = FUSE_MAP[expectedMaxCrossSection]!;

    expect(limit).toEqual({
      maxCrossSectionMm2: 185,
      rawAmpacityA: 294,
      deratedAmpacityA: 205.8,
      maxStandardFuseA: 200,
    });
    expect(limit.maxCrossSectionMm2).toBe(expectedMaxCrossSection);
    expect(limit.rawAmpacityA).toBe(expectedRawAmpacity);
    expect(limit.deratedAmpacityA).toBe(expectedDeratedAmpacity);
    expect(limit.maxStandardFuseA).toBe(expectedMaxFuse);
  });

  it('Datenblatt-I_z (150 A) drückt thermischen Mindestquerschnitt bei 120 A nicht auf 1,5/2,5 mm²', () => {
    const datasheet = { installationCondition: 'datasheet', manufacturerIzA: 150 };

    // 120 A auf sehr kurzen Strecken (0,1 m / 0,2 m): VDE-Tabelle verlangt thermisch 70 mm² (172 × 0,7 = 120,4 A)
    expect(calculateCrossSection(120, 0.1, undefined, 'DC_12V', 12, datasheet)).toBe(70);
    expect(calculateCrossSection(120, 0.2, undefined, 'DC_12V', 12, datasheet)).toBe(70);

    // Gespeicherte 2,5-mm²-Leitung wird trotz manufacturerIzA = 150 als unterdimensioniert erkannt
    const selection = assessCableSelection(120, 0.2, 2.5, 'DC_12V', 12, datasheet);
    expect(selection.installedCrossSection).toBe(2.5);
    expect(selection.recommendedCrossSection).toBe(70);
    expect(selection.undersized).toBe(true);
    expect(selection.beyondModeledRange).toBe(false);
    expect(selection.conditionsValid).toBe(true);
  });
});
