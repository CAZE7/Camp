import { describe, expect, it } from 'vitest';

import { validComponent, validScenario, validSymptom, validVehicle } from '../gate/fixtures/invalid';
import { SOURCE_MAP } from '../sources/registry';
import { validateCollection, validateProfile, type GuardContext } from './guards';

/**
 * Jeder Zweig der Strukturprüfung braucht einen Fall, der ihn auslöst.
 * Ohne diese Datei wäre der Guard nur auf dem glücklichen Pfad bewiesen.
 * Geprüft wird jeweils nur: der Guard meldet etwas — nicht der genaue Wortlaut.
 */

const ctx: GuardContext = {
  sources: SOURCE_MAP,
  components: [
    { slug: 'ladebooster', priceRange: { minEur: 140, maxEur: 260 } },
    { slug: 'solarpanel', priceRange: { minEur: 180, maxEur: 420 } },
    { slug: 'sicherungshalter' },
  ],
  today: '2026-12-10',
};

const pv = validVehicle.provenance;

const v = (over: Record<string, unknown>) => ({ ...validVehicle, ...over });
const s = (over: Record<string, unknown>) => ({ ...validSymptom, ...over });
const c = (over: Record<string, unknown>) => ({ ...validComponent, ...over });
const n = (over: Record<string, unknown>) => ({ ...validScenario, ...over });

const brokenProfiles: readonly [string, unknown][] = [
  // --- Grundform -----------------------------------------------------------
  ['kein Objekt', 42],
  ['Array statt Objekt', []],
  ['unbekannter Profiltyp', { kind: 'rezept' }],

  // --- Fahrzeug ------------------------------------------------------------
  ['slug leer', v({ slug: '   ' })],
  ['slug mit Großbuchstaben', v({ slug: 'VW-T6' })],
  ['marke fehlt', v({ make: '' })],
  ['baujahr keine Liste', v({ years: 2016 })],
  ['baujahr nur ein Wert', v({ years: [2016] })],
  ['baujahr verdreht', v({ years: [2019, 2015] })],
  ['batterie kein Objekt', v({ battery: 'AGM' })],
  ['batterie ohne Ort', v({ battery: { type: 'agm', capacityAh: 75 } })],
  ['kapazität null', v({ battery: { location: 'Sitz', type: 'agm', capacityAh: 0 } })],
  ['kapazität unplausibel', v({ battery: { location: 'Sitz', type: 'agm', capacityAh: 5000 } })],
  ['lichtmaschine kein Objekt', v({ alternator: 140 })],
  ['lichtmaschinenstrom zu klein', v({ alternator: { amps: 10, smartAlternator: true } })],
  ['lichtmaschinenstrom zu groß', v({ alternator: { amps: 400, smartAlternator: true } })],
  ['smartAlternator fehlt', v({ alternator: { amps: 140 } })],
  ['ladekonfiguration kein Objekt', v({ charging: null })],
  [
    'dcDcRequired kein Wahrheitswert',
    v({ charging: { dcDcRequired: 'ja', relayPossible: true, maxChargeA: 30 } }),
  ],
  ['maxChargeA fehlt', v({ charging: { dcDcRequired: true, relayPossible: true } })],
  ['schwachstellen keine Liste', v({ knownIssues: 'keine' })],
  ['nur eine Schwachstelle', v({ knownIssues: [validVehicle.knownIssues[0]] })],
  ['Schwachstelle kein Objekt', v({ knownIssues: ['Batterie', 'Kabel'] })],
  [
    'Schwachstelle ohne Abhilfe',
    v({ knownIssues: [{ issue: 'Lädt nicht', causeClass: 'alter', likelihood: 'haeufig' }] }),
  ],
  ['kostenverweise kein Objekt', v({ costRefs: 'booster' })],
  ['kostenverweis kein Text', v({ costRefs: { booster: 5 } })],
  ['kostenverweis ohne Preispanne', v({ costRefs: { booster: 'sicherungshalter' } })],

  // --- Herkunft ------------------------------------------------------------
  ['herkunft fehlt', v({ provenance: undefined })],
  ['prüfdatum im falschen Format', v({ provenance: { ...pv, lastVerified: '10.12.2026' } })],
  ['prüfdatum in der Zukunft', v({ provenance: { ...pv, lastVerified: '2030-01-01' } })],
  ['prüfer leer', v({ provenance: { ...pv, verifiedBy: ' ' } })],
  ['prüfverfahren unbekannt', v({ provenance: { ...pv, method: 'gefuehl' } })],
  ['quellenverweise keine Struktur', v({ provenance: { ...pv, refs: [] } })],
  ['quellenverweis kein Text', v({ provenance: { ...pv, refs: { years: 'quelle' } } })],
  ['quellenverweis leer', v({ provenance: { ...pv, refs: { years: [] } } })],
  ['quellenkennung kein Text', v({ provenance: { ...pv, refs: { years: [42] } } })],

  // --- Symptom -------------------------------------------------------------
  ['schwere unbekannt', s({ severity: 'egal' })],
  ['prüfschritte keine Liste', s({ checks: 'keine' })],
  ['prüfschritt kein Objekt', s({ checks: ['Sicherung', 'Kabel', 'Masse', 'Stecker', 'Klemme'] })],
  [
    'prüfschritt falsch nummeriert',
    s({ checks: [{ step: 2, tool: 'keins', expected: 'x' }, ...validSymptom.checks.slice(1)] }),
  ],
  [
    'werkzeug unbekannt',
    s({ checks: [{ step: 1, tool: 'hammer', expected: 'x' }, ...validSymptom.checks.slice(1)] }),
  ],
  ['erwartung fehlt', s({ checks: [{ step: 1, tool: 'keins' }, ...validSymptom.checks.slice(1)] })],
  ['ursachen keine Liste', s({ causes: 'keine' })],
  ['zu wenige Ursachen', s({ causes: validSymptom.causes.slice(0, 3) })],
  [
    'ursache kein Objekt',
    s({ causes: ['Kabel', 'Stecker', 'Masse', 'Klemme', 'Relais', 'Sicherung', 'Pumpe', 'Licht'] }),
  ],
  ['ursache ohne Text', s({ causes: [{ likelihood: 'haeufig', measurement: '1 Ω', fix: 'Prüfe es.' }] })],
  ['messung fehlt', s({ causes: [{ cause: 'Kabel', likelihood: 'haeufig', fix: 'Prüfe es.' }] })],
  ['abbruchbedingungen keine Liste', s({ stopCondition: 'keine' })],
  ['symptom-slug ungültig', s({ slug: 'Sicherung Fliegt' })],
  ['nur vier prüfschritte', s({ checks: validSymptom.checks.slice(0, 4) })],

  // --- Komponente ----------------------------------------------------------
  ['komponenten-slug ungültig', c({ slug: 'Lade Booster' })],
  ['größenbestimmung kein Objekt', c({ sizing: 'formel' })],
  [
    'rechenfunktion fehlt',
    c({ sizing: { ...validComponent.sizing, computedBy: { module: 'lib/electrical' } } }),
  ],
  ['rechenherkunft kein Objekt', c({ sizing: { ...validComponent.sizing, computedBy: 'lib/electrical' } })],
  ['beispielergebnis leer', c({ sizing: { ...validComponent.sizing, exampleResult: [] } })],
  ['beispielergebnis keine Liste', c({ sizing: { ...validComponent.sizing, exampleResult: '30 A' } })],
  ['nicht-nötig keine Liste', c({ notNeeded: 'nie' })],
  ['nicht-nötig ohne Bedingung', c({ notNeeded: ['Nie.', 'Auch nie.'] })],
  ['preispanne ohne Stand', c({ priceRange: { minEur: 5, maxEur: 9 } })],
  ['preispanne negativ', c({ priceRange: { minEur: -5, maxEur: 9, asOf: '2026-11-01' } })],
  ['preispanne nicht ganzzahlig', c({ priceRange: { minEur: 5.5, maxEur: 9.5, asOf: '2026-11-01' } })],
  ['preispanne in der Zukunft', c({ priceRange: { minEur: 5, maxEur: 9, asOf: '2030-01-01' } })],
  ['preispanne verdreht', c({ priceRange: { minEur: 90, maxEur: 40, asOf: '2026-11-01' } })],
  ['partnerlinks keine Liste', c({ affiliate: 'amazon' })],
  ['partnerlink kein Objekt', c({ affiliate: ['amazon'] })],
  ['partner kein Text', c({ affiliate: [{ partner: 5, url: 'https://example.org' }] })],

  // --- Anlage --------------------------------------------------------------
  ['anlagen-slug ungültig', n({ slug: 'Kaffee Automat' })],
  ['verbraucher keine Liste', n({ loads: 'Kaffee' })],
  ['verbraucher kein Objekt', n({ loads: ['Kaffee', 'Kühlschrank', 'Licht'] })],
  ['leistung negativ', n({ loads: [{ device: 'Kaffee', watt: Number.NaN, hoursPerDay: 1 }] })],
  ['stunden unplausibel', n({ loads: [{ device: 'Kaffee', watt: 500, hoursPerDay: 40 }] })],
  ['voreinstellung kein Objekt', n({ preset: 'gross' })],
  ['voreinstellung unvollständig', n({ preset: { dailyWh: 1240 } })],
  ['bezugskapazität kein Wert', n({ assumedCapacityAh: 'viel' })],
  ['urteil unbekannt', n({ verdict: 'vielleicht' })],
  ['kostenspanne ohne Stand', n({ costRange: { minEur: 800, maxEur: 2500 } })],
  ['kostenspanne kein Wert', n({ costRange: { minEur: 'viel', maxEur: 2500, asOf: '2026-11-01' } })],
  ['wege keine Liste', n({ ways: 'drei' })],
  ['weg kein Objekt', n({ ways: ['gross', 'klein', 'nichts'] })],
  ['weg ohne Kosten', n({ ways: [{ label: 'groß' }, { label: 'klein' }] })],
];

describe('Strukturprüfung — jeder Zweig wird ausgelöst', () => {
  it.each(brokenProfiles)('erkennt: %s', (_name, profile) => {
    const result = validateProfile(profile, ctx);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('erkennt ein ungültiges Prüfdatum im Kontext statt es zu übergehen', () => {
    const result = validateProfile(validVehicle, { ...ctx, today: '10.12.2026' });
    expect(result.issues.some((entry) => entry.message.includes('Prüfdatum des Kontexts'))).toBe(true);
  });

  it('meldet in der Sammlung auch Profile, die gar keine sind', () => {
    const result = validateCollection([42, validVehicle], ctx);
    expect(result.ok).toBe(false);
  });

  it('hält gültige Profile für gültig, auch wenn die Sammlung gemischt ist', () => {
    const result = validateCollection([validVehicle, validSymptom, validComponent, validScenario], ctx);
    expect(result.issues.filter((entry) => entry.class === 'build')).toEqual([]);
  });
});
