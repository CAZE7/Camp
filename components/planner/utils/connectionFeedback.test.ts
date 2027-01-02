import { describe, it, expect } from 'vitest';
import type { ConnectionRejectionReason } from '../../../lib/connectionRules';
import {
  CONNECTION_REJECTION_MESSAGES,
  SINGLE_LINE_WIRING_HINT,
  connectionRejectionMessage,
  sameHandleDirectionMessage,
} from './connectionFeedback';

const ALL_REASONS: readonly ConnectionRejectionReason[] = [
  'missing-endpoint',
  'self-loop',
  'unknown-node',
  'non-connectable-node',
  'water-direction',
  'ac-dc-mismatch',
  'polarity-mismatch',
  'solar-requires-mppt',
  'incompatible-battery-chemistry',
  'incompatible-battery-voltage',
  'busbar-short-circuit',
  'ac-dual-source-backfeed',
  'duplicate-edge',
];

describe('connectionFeedback', () => {
  it('bildet jeden ConnectionRejectionReason auf eine eindeutige deutsche Meldung ab', () => {
    const messages = ALL_REASONS.map((reason) => connectionRejectionMessage(reason));
    for (const msg of messages) {
      expect(msg.trim().length).toBeGreaterThan(10);
    }
    expect(new Set(messages).size).toBe(ALL_REASONS.length);
    expect(Object.keys(CONNECTION_REJECTION_MESSAGES).sort()).toEqual([...ALL_REASONS].sort());
  });

  it('nennt bei Solar-Direktverbindung den MPPT-/Laderegler', () => {
    expect(connectionRejectionMessage('solar-requires-mppt')).toMatch(/MPPT|Laderegler/);
  });

  it('nennt bei Grauwasser-Rückfluss Spüle, Dusche und Grauwassertank', () => {
    const msg = connectionRejectionMessage('water-direction');
    expect(msg).toContain('Spüle');
    expect(msg).toContain('Dusche');
    expect(msg).toContain('Grauwassertank');
  });

  it('formuliert eine klare Meldung für gleiche Anschlussrichtung', () => {
    expect(sameHandleDirectionMessage('source')).toContain('Ausgang');
    expect(sameHandleDirectionMessage('source')).toContain('Eingang');
    expect(sameHandleDirectionMessage('target')).toContain('Eingang');
    expect(sameHandleDirectionMessage('target')).toContain('Ausgang');
  });

  it('verweist im Einlinien-Hinweis auf den Detailplan', () => {
    expect(SINGLE_LINE_WIRING_HINT.trim().length).toBeGreaterThan(10);
    expect(SINGLE_LINE_WIRING_HINT).toContain('Detailplan');
  });
});
