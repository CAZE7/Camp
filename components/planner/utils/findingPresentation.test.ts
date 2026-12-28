import { describe, expect, it } from 'vitest';
import type { ValidationWarning } from '../hooks/useLiveValidation';
import {
  buildFindingDisplayEntries,
  nextStep,
  sortFindingsBySeverity,
  toPlainFindingText,
} from './findingPresentation';

const makeWarning = (overrides: Partial<ValidationWarning> = {}): ValidationWarning => ({
  id: 'w1',
  category: 'safety',
  type: 'info',
  title: 'Testbefund',
  message: 'Hinweis: Beispieltext.',
  ...overrides,
});

describe('findingPresentation', () => {
  it('sortiert Befunde nach Schweregrad (kritisch → Warnung → Hinweis)', () => {
    const sorted = sortFindingsBySeverity([
      makeWarning({ id: 'i1', type: 'info' }),
      makeWarning({ id: 'c1', type: 'critical' }),
      makeWarning({ id: 'w1', type: 'warning' }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['c1', 'w1', 'i1']);
  });

  it('gruppiert gleichartige unvollständige Hinweise derselben Regel ab 2 Treffern', () => {
    const entries = buildFindingDisplayEntries([
      makeWarning({
        id: 'megafuse-1',
        type: 'info',
        status: 'incomplete',
        ruleId: 'PRO-003-tripping-current',
        title: 'Großer Prüfstrom ≤ 1,45 × Belastbarkeit',
      }),
      makeWarning({
        id: 'crit-1',
        type: 'critical',
        ruleId: 'PRO-001-overcurrent',
        title: 'Überlast',
      }),
      makeWarning({
        id: 'megafuse-2',
        type: 'info',
        status: 'incomplete',
        ruleId: 'PRO-003-tripping-current',
        title: 'Großer Prüfstrom ≤ 1,45 × Belastbarkeit',
      }),
      makeWarning({
        id: 'single-info',
        type: 'info',
        status: 'incomplete',
        ruleId: 'RCD-005-loop-impedance',
        title: 'Wechselrichter-Ausgang: Modellgrenze',
      }),
    ]);

    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ kind: 'single', warning: { id: 'crit-1' } });
    expect(entries[1]).toMatchObject({ kind: 'group', key: 'PRO-003-tripping-current' });
    if (entries[1]?.kind === 'group') {
      expect(entries[1].warnings.map((w) => w.id)).toEqual(['megafuse-1', 'megafuse-2']);
    }
    expect(entries[2]).toMatchObject({ kind: 'single', warning: { id: 'single-info' } });
  });

  it('lässt kritische Befunde und Warnungen derselben Regel immer einzeln', () => {
    const entries = buildFindingDisplayEntries([
      makeWarning({ id: 'c1', type: 'critical', status: 'incomplete', ruleId: 'SAME-RULE' }),
      makeWarning({ id: 'c2', type: 'critical', status: 'incomplete', ruleId: 'SAME-RULE' }),
    ]);
    expect(entries.every((entry) => entry.kind === 'single')).toBe(true);
    expect(entries).toHaveLength(2);
  });

  it('formatiert Abhilfezeilen über warning.remedy und erkennt Modellgrenzen', () => {
    expect(
      nextStep(
        makeWarning({
          id: 'mega-1',
          remedy: 'Auslöse-Prüfstrom aus dem Hersteller-Datenblatt im Sicherungs-Inspektor eintragen.',
        })
      )
    ).toBe(
      'So löst du es: Auslöse-Prüfstrom aus dem Hersteller-Datenblatt im Sicherungs-Inspektor eintragen.'
    );

    expect(
      nextStep(
        makeWarning({
          id: 'rcd-inv',
          ruleId: 'RCD-005-loop-impedance',
          message: 'inverter-limited output',
        })
      )
    ).toContain('Kein Fehler im Plan:');
  });

  it('entfernt Emojis und Schwere-Präfixe im Klartext', () => {
    expect(toPlainFindingText('⚠️ Hinweis: Wert fehlt')).toBe('Wert fehlt');
  });
});
