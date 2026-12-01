import { describe, it, expect } from 'vitest';
import type { SaveFailure } from '../../../store/storage';
import { saveFailureNotice } from './saveFailureText';

const base = { key: 'elektroplaner-planner-v1', at: 0 };

describe('saveFailureNotice', () => {
  it('behauptet keinen erneuten Versuch, wenn keiner eingeplant ist', () => {
    const text = saveFailureNotice({
      ...base,
      kind: 'read',
      message: 'Lesen fehlgeschlagen (Error: x)',
      recoverable: false,
      retrying: false,
    });
    expect(text).not.toContain('erneut');
  });

  it('nennt den erneuten Versuch, wenn er tatsächlich eingeplant ist', () => {
    const text = saveFailureNotice({
      ...base,
      kind: 'read',
      message: 'Lesen fehlgeschlagen (Error: x)',
      recoverable: false,
      retrying: true,
    });
    expect(text).toContain('Es wird erneut versucht.');
  });

  it('meldet „gesichert“ nur bei nachweislicher Sicherung', () => {
    const unsecured = saveFailureNotice({
      ...base,
      kind: 'write',
      message: 'QuotaExceededError: voll',
      recoverable: false,
      retrying: true,
    });
    const secured = saveFailureNotice({
      ...base,
      kind: 'write',
      message: 'QuotaExceededError: voll',
      recoverable: true,
      retrying: true,
    });
    expect(unsecured).not.toContain('gesichert');
    expect(secured).toContain('in dieser Sitzung gesichert');
  });

  it('die Wiederherstellungs-Meldung zeigt den Warnhinweis ohne falsche Sicherungszusage', () => {
    const failure: SaveFailure = {
      ...base,
      kind: 'recovery',
      message: 'Dieser Stand liegt nur im Speicher dieses Tabs.',
      recoverable: false,
      retrying: false,
    };
    const text = saveFailureNotice(failure);
    expect(text).toContain('nur im Speicher dieses Tabs');
    expect(text).not.toContain('in dieser Sitzung gesichert');
  });
});
