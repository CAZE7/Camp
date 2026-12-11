import { describe, expect, it } from 'vitest';

import * as electrical from '../../lib/electrical';
import {
  INVALID_CAUSE_TEXT,
  INVALID_DISCLOSURE_HTML,
  INVALID_FIXTURES,
  INVALID_RECOMMENDATION_TEXT,
  validComponent,
  validScenario,
  validSymptom,
  validVehicle,
} from '../gate/fixtures/invalid';
import {
  AFFILIATE_ALLOWLIST,
  causeViolation,
  daysBetween,
  disclosureBeforeFirstLink,
  ELECTRICAL_FUNCTIONS,
  expectedRecommendation,
  expectedVerdict,
  parseIsoDate,
  recommendationViolation,
  SOURCED_PATHS,
  TOOL_RANK,
  validateCollection,
  validateProfile,
  type GuardContext,
} from './guards';
import { hasSource, SOURCES, SOURCE_MAP } from '../sources/registry';

const components = [
  { slug: 'ladebooster', priceRange: { minEur: 140, maxEur: 260 } },
  { slug: 'solarpanel', priceRange: { minEur: 180, maxEur: 420 } },
];

const ctx: GuardContext = {
  sources: SOURCE_MAP,
  components,
  today: '2026-12-10',
};

describe('Guard — Ausgangslage', () => {
  it('akzeptiert die vier gültigen Referenzprofile ohne Befund der Klasse build', () => {
    for (const profile of [validVehicle, validSymptom, validComponent, validScenario]) {
      const result = validateProfile(profile, ctx);
      expect(result.issues.filter((entry) => entry.class === 'build')).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  it('kennt für jeden Profiltyp die Pflichtpfade der Quellenangabe', () => {
    expect(SOURCED_PATHS.vehicle).toContain('alternator.amps');
    expect(SOURCED_PATHS.component).toContain('priceRange.maxEur');
    expect(SOURCED_PATHS.scenario).toContain('loads[].watt');
    expect(SOURCED_PATHS.symptom).toEqual([]);
  });
});

describe('Struktur und Herkunft', () => {
  it('meldet fehlende Pflichtfelder mit Feldpfad', () => {
    const broken = { ...validVehicle, alternator: { amps: 140 } };
    const result = validateProfile(broken, ctx);
    expect(result.ok).toBe(false);
    expect(result.issues.some((entry) => entry.path === 'alternator.smartAlternator')).toBe(true);
  });

  it('lehnt eine Zahl ohne Quelle ab', () => {
    const broken = {
      ...validVehicle,
      provenance: {
        ...validVehicle.provenance,
        refs: { ...validVehicle.provenance.refs, 'alternator.amps': [] },
      },
    };
    const result = validateProfile(broken, ctx);
    expect(result.ok).toBe(false);
    expect(
      result.issues.some(
        (entry) => entry.code === 'SOURCE' && entry.path === 'provenance.refs.alternator.amps'
      )
    ).toBe(true);
  });

  it('lehnt eine unbekannte Quellenkennung ab', () => {
    const broken = {
      ...validVehicle,
      provenance: {
        ...validVehicle.provenance,
        refs: { ...validVehicle.provenance.refs, 'battery.capacityAh': ['gibt-es-nicht'] },
      },
    };
    const result = validateProfile(broken, ctx);
    expect(result.ok).toBe(false);
    expect(result.issues.some((entry) => entry.message.includes('unbekannte Quelle'))).toBe(true);
  });

  it('stuft ein zu altes Prüfdatum als sitemap-Befund ein, nicht als Build-Fehler', () => {
    const old = { ...validVehicle, provenance: { ...validVehicle.provenance, lastVerified: '2026-01-01' } };
    const result = validateProfile(old, ctx);
    expect(result.ok).toBe(true);
    const finding = result.issues.find((entry) => entry.code === 'V-22');
    expect(finding?.class).toBe('sitemap');
  });

  it('erkennt doppelte Slugs in einer Sammlung', () => {
    const result = validateCollection([validVehicle, validVehicle], ctx);
    expect(result.ok).toBe(false);
    expect(result.issues.some((entry) => entry.code === 'SLUG')).toBe(true);
  });
});

describe('Die 18 Invarianten — jedes Fixture muss rot werden', () => {
  it.each(INVALID_FIXTURES.map((fixture) => [fixture.invariant, fixture.profile] as const))(
    '%s wird genau dann erkannt, wenn das Fixture es verletzt',
    (invariant, profile) => {
      const result = validateProfile(profile, ctx);
      const codes = result.issues.map((entry) => entry.code);
      expect(codes).toContain(invariant);
    }
  );

  it('deckt jede Invariante aus Teil 18 mit einem Fixture ab', () => {
    const covered = new Set(INVALID_FIXTURES.map((fixture) => fixture.invariant));
    // I-01, I-06 und I-14 sind textbasiert und werden unten geprüft.
    covered.add('I-01');
    covered.add('I-06');
    covered.add('I-14');
    for (let index = 1; index <= 18; index += 1) {
      expect(covered).toContain(`I-${String(index).padStart(2, '0')}`);
    }
  });
});

describe('I-01 — Empfehlung folgt aus der Datenlage', () => {
  it('leitet das erwartete Wort allein aus dcDcRequired ab', () => {
    expect(
      expectedRecommendation({ charging: { dcDcRequired: true, relayPossible: true, maxChargeA: 30 } })
    ).toBe('Ladebooster');
    expect(
      expectedRecommendation({ charging: { dcDcRequired: false, relayPossible: true, maxChargeA: 30 } })
    ).toBe('Trennrelais');
  });

  it('erkennt einen Widerspruch in der Kurzantwort', () => {
    const reason = recommendationViolation(INVALID_RECOMMENDATION_TEXT, validVehicle);
    expect(reason).toContain('Trennrelais');
  });

  it('beanstandet eine Kurzantwort, die die Empfehlung gar nicht nennt', () => {
    expect(recommendationViolation('Der Bus fährt gut.', validVehicle)).toContain(
      'nennt "Ladebooster" nicht'
    );
  });

  it('akzeptiert eine Kurzantwort, die zur Datenlage passt', () => {
    const text =
      'Der VW T6 hat eine 140-A-Lichtmaschine. Für eine AGM-Aufbaubatterie brauchst du einen Ladebooster.';
    expect(recommendationViolation(text, validVehicle)).toBeUndefined();
  });
});

describe('I-06 — Kurzantwort nennt die häufigste Ursache', () => {
  it('erkennt eine Kurzantwort, die an der häufigsten Ursache vorbeigeht', () => {
    expect(causeViolation(INVALID_CAUSE_TEXT, validSymptom)).toContain('durchgescheuert');
  });

  it('akzeptiert eine Kurzantwort mit der häufigsten Ursache', () => {
    expect(
      causeViolation('Kabel durchgescheuert — nicht eine zu schwache Sicherung.', validSymptom)
    ).toBeUndefined();
  });
});

describe('I-07 — Werkzeug-Rang ist monoton', () => {
  it('ordnet die Werkzeuge von harmlos nach invasiv', () => {
    expect(TOOL_RANK.keins).toBeLessThan(TOOL_RANK.sicht);
    expect(TOOL_RANK.sicht).toBeLessThan(TOOL_RANK.multimeter);
    expect(TOOL_RANK.multimeter).toBeLessThan(TOOL_RANK.zange);
    expect(TOOL_RANK.zange).toBeLessThan(TOOL_RANK.demontage);
  });
});

describe('I-14 — Offenlegung steht vor dem ersten Partnerlink', () => {
  it('prüft die Position im HTML, nicht die Existenz', () => {
    const good =
      '<p>Die folgenden Links sind Partnerlinks.</p><a href="https://example.org" rel="sponsored">Kaufen</a>';
    expect(disclosureBeforeFirstLink(good)).toBe(true);
    expect(disclosureBeforeFirstLink(INVALID_DISCLOSURE_HTML)).toBe(false);
  });

  it('verlangt keine Offenlegung, wenn es keinen Partnerlink gibt', () => {
    expect(disclosureBeforeFirstLink('<p>Nur Text.</p>')).toBe(true);
  });
});

describe('I-16 — Urteil folgt aus der Rechnung', () => {
  it('rechnet mit 80 % Entladetiefe und 12,8 V Nennspannung', () => {
    expect(expectedVerdict({ preset: { dailyWh: 1240, days: 3 }, assumedCapacityAh: 400 })).toBe('geht');
    expect(expectedVerdict({ preset: { dailyWh: 1240, days: 3 }, assumedCapacityAh: 100 })).toBe(
      'geht-nicht'
    );
  });
});

describe('Hilfsfunktionen', () => {
  it('verwirft unmögliche Daten', () => {
    expect(parseIsoDate('2026-02-31')).toBeUndefined();
    expect(parseIsoDate('2026-13-01')).toBeUndefined();
    expect(parseIsoDate('10.12.2026')).toBeUndefined();
    expect(parseIsoDate('2026-12-10')).toBeTypeOf('number');
  });

  it('rechnet Tagesabstände über die Zeitumstellung hinweg korrekt', () => {
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('führt ausschließlich Partner aus der Allowlist', () => {
    expect(AFFILIATE_ALLOWLIST).not.toContain('unbekannter-shop');
  });
});

describe('Anbindung an den Rechenkern', () => {
  it('nennt nur Funktionen, die in lib/electrical.ts wirklich existieren', () => {
    for (const fn of ELECTRICAL_FUNCTIONS) {
      expect(Object.keys(electrical)).toContain(fn);
      expect((electrical as Record<string, unknown>)[fn]).toBeTypeOf('function');
    }
  });

  it('beantwortet, ob eine Quelle im Register steht', () => {
    expect(hasSource('vwn-aufbaurichtlinie-t6')).toBe(true);
    expect(hasSource('erfundene-quelle')).toBe(false);
  });

  it('kennt in der Quellenliste nur Einträge mit Datum', () => {
    for (const source of SOURCES) {
      expect(parseIsoDate(source.date)).toBeTypeOf('number');
      expect(source.title.trim()).not.toBe('');
    }
  });
});
