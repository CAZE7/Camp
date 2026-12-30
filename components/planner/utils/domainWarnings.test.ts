import { describe, expect, it } from 'vitest';
import { buildDomainWarnings, warningDedupeKey } from './domainWarnings';

describe('buildDomainWarnings — AC-Wandler Dauerlast-Überlastung', () => {
  const consumers = [
    { id: 'ac-1', type: 'consumer230v', data: { label: 'Kaffeemaschine', watts: 1200 } },
    { id: 'ac-2', type: 'consumer230v', data: { label: 'Wasserkocher', watts: 1000 } },
  ];

  it('meldet kritische Sicherheitswarnung mit Fokus auf überlastete Powerstation', () => {
    const warnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes: [
        {
          id: 'ps-1',
          type: 'powerstation',
          data: { label: 'EcoFlow DELTA 2', continuousPower: 1800, concurrentDevices: ['ac-1', 'ac-2'] },
        },
        ...consumers,
      ],
      liveWarnings: [],
    });

    expect(warnings).toHaveLength(1);
    const warning = warnings[0]!;
    expect(warning.id).toBe('powerstation-overload-ps-1');
    expect(warning.category).toBe('safety');
    expect(warning.type).toBe('critical');
    expect(warning.title).toBe('Powerstation überlastet');
    expect(warning.focusId).toBe('ps-1');
    expect(warning.focusType).toBe('node');
    expect(warning.message).toContain('2200 W');
    expect(warning.message).toContain('1800 W');
    expect(warning.message).toContain('Powerstation');
    expect(warningDedupeKey(warning)).toBe('PLAN_INCOMPLETE|critical|ps-1|');
  });

  it('liefert keine Überlast-Warnung, wenn Powerstation innerhalb der Dauerleistung liegt', () => {
    const warnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes: [
        {
          id: 'ps-1',
          type: 'powerstation',
          data: { label: 'EcoFlow DELTA 2', continuousPower: 1800, concurrentDevices: ['ac-1'] },
        },
        ...consumers,
      ],
      liveWarnings: [],
    });

    expect(warnings).toEqual([]);
  });

  it('nutzt den watts-Fallback für Powerstation und Wechselrichter konsistent', () => {
    const warnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes: [
        {
          id: 'ps-legacy',
          type: 'powerstation',
          data: { label: 'Legacy Powerstation', watts: 1000, concurrentDevices: ['ac-1'] },
        },
        {
          id: 'inv-legacy',
          type: 'inverter',
          data: { label: 'Legacy Wechselrichter', watts: 1000, concurrentDevices: ['ac-1'] },
        },
        ...consumers,
      ],
      liveWarnings: [],
    });

    expect(warnings).toHaveLength(2);
    const psWarning = warnings.find((w) => w.focusId === 'ps-legacy');
    const invWarning = warnings.find((w) => w.focusId === 'inv-legacy');

    expect(psWarning?.title).toBe('Powerstation überlastet');
    expect(psWarning?.focusType).toBe('node');
    expect(psWarning?.message).toContain('1200 W');
    expect(psWarning?.message).toContain('1000 W');

    expect(invWarning?.id).toBe('inverter-overload-inv-legacy');
    expect(invWarning?.title).toBe('Wechselrichter überlastet');
    expect(invWarning?.focusType).toBe('node');
    expect(invWarning?.message).toContain('Wechselrichter');
    expect(warningDedupeKey(invWarning!)).toBe('PLAN_INCOMPLETE|critical|inv-legacy|');
  });

  it('erfindet keinen Standardwert wenn continuousPower und watts fehlen', () => {
    const warnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes: [
        {
          id: 'ps-unrated',
          type: 'powerstation',
          data: { label: 'Unbewertete Powerstation', concurrentDevices: ['ac-1', 'ac-2'] },
        },
        ...consumers,
      ],
      liveWarnings: [],
    });

    expect(warnings).toEqual([]);
  });
});
