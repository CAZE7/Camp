import { describe, expect, it } from 'vitest';

import {
  buildGhRulesetApiArgs,
  buildMainRulesetPayload,
  DEFAULT_REPO,
  evaluateRulesetDrift,
  findMatchingRulesetSummary,
  MAIN_RULESET_NAME,
  parseCliArgs,
  syncMainRuleset,
  type GhApiRunner,
  type LiveRuleset,
} from './syncMainRuleset';

describe('syncMainRuleset', () => {
  it('standardmäßig ist --dry-run aktiv; --execute und --repo werden validiert', () => {
    expect(parseCliArgs([])).toEqual({ execute: false, repo: DEFAULT_REPO });
    expect(parseCliArgs(['--dry-run'])).toEqual({ execute: false, repo: DEFAULT_REPO });
    expect(parseCliArgs(['--execute'])).toEqual({ execute: true, repo: DEFAULT_REPO });
    expect(parseCliArgs(['--repo', 'owner/other'])).toEqual({ execute: false, repo: 'owner/other' });
    expect(() => parseCliArgs(['--dry-run', '--execute'])).toThrow(/schließen sich gegenseitig aus/);
    expect(() => parseCliArgs(['--repo'])).toThrow(/erfordert einen Wert/);
    expect(() => parseCliArgs(['--unknown'])).toThrow(/Unbekannte Option/);
  });

  it('erzeugt die Soll-Payload mit SQUASH, ALLGREEN, bypass_actors: [] und exakten Check-Namen', () => {
    const payload = buildMainRulesetPayload();

    expect(payload.name).toBe(MAIN_RULESET_NAME);
    expect(payload.target).toBe('branch');
    expect(payload.enforcement).toBe('active');
    expect(payload.bypass_actors).toEqual([]);
    expect(payload.conditions.ref_name).toEqual({
      include: ['~DEFAULT_BRANCH'],
      exclude: [],
    });

    const statusRule = payload.rules.find((rule) => rule.type === 'required_status_checks');
    expect(statusRule).toEqual({
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [
          { context: 'Quality Gate / Typecheck, Tests & Build' },
          { context: 'Quality Gate / End-to-End (Playwright)' },
          { context: 'Quality Gate / Workflow & Shell Lint' },
          { context: 'Quality Gate / Requirements-Matrix Konsistenzcheck' },
          { context: 'CodeQL (javascript-typescript)' },
          { context: 'CodeQL (actions)' },
        ],
      },
    });

    const queueRule = payload.rules.find((rule) => rule.type === 'merge_queue');
    expect(queueRule).toEqual({
      type: 'merge_queue',
      parameters: {
        check_response_timeout_minutes: 60,
        grouping_strategy: 'ALLGREEN',
        max_entries_to_build: 5,
        max_entries_to_merge: 5,
        merge_method: 'SQUASH',
        min_entries_to_merge: 1,
        min_entries_to_merge_wait_minutes: 5,
      },
    });
  });

  it('erkennt fehlende Rulesets und einzelne Konfigurations-Drifts zuverlässig', () => {
    expect(evaluateRulesetDrift(null)).toHaveLength(1);

    const compliantLive: LiveRuleset = {
      id: 42,
      ...buildMainRulesetPayload(),
    };
    expect(evaluateRulesetDrift(compliantLive)).toEqual([]);

    const driftedLive: LiveRuleset = {
      id: 42,
      name: MAIN_RULESET_NAME,
      target: 'branch',
      enforcement: 'evaluate',
      bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
      conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
      rules: [
        { type: 'deletion' },
        {
          type: 'required_status_checks',
          parameters: {
            strict_required_status_checks_policy: false,
            required_status_checks: [{ context: 'CI / Quality Gate / Typecheck, Tests & Build' }],
          },
        },
        {
          type: 'merge_queue',
          parameters: {
            check_response_timeout_minutes: 60,
            grouping_strategy: 'HEADGREEN',
            max_entries_to_build: 5,
            max_entries_to_merge: 5,
            merge_method: 'MERGE',
            min_entries_to_merge: 1,
            min_entries_to_merge_wait_minutes: 5,
          },
        },
      ],
    };

    const drift = evaluateRulesetDrift(driftedLive);
    expect(drift.some((msg) => msg.includes('enforcement'))).toBe(true);
    expect(drift.some((msg) => msg.includes('bypass_actors'))).toBe(true);
    expect(drift.some((msg) => msg.includes('non_fast_forward'))).toBe(true);
    expect(drift.some((msg) => msg.includes('strict_required_status_checks_policy'))).toBe(true);
    expect(drift.some((msg) => msg.includes('required_status_checks.required_status_checks'))).toBe(true);
    expect(drift.some((msg) => msg.includes('merge_queue.grouping_strategy'))).toBe(true);
    expect(drift.some((msg) => msg.includes('merge_queue.merge_method'))).toBe(true);
  });

  it('baut POST für Neuanlage und PUT für Aktualisierung und findet nur das passende Branch-Ruleset', () => {
    expect(buildGhRulesetApiArgs('CAZE7/Camp')).toEqual([
      'api',
      '-X',
      'POST',
      'repos/CAZE7/Camp/rulesets',
      '-H',
      'Accept: application/vnd.github+json',
      '--input',
      '-',
    ]);
    expect(buildGhRulesetApiArgs('CAZE7/Camp', 99)).toEqual([
      'api',
      '-X',
      'PUT',
      'repos/CAZE7/Camp/rulesets/99',
      '-H',
      'Accept: application/vnd.github+json',
      '--input',
      '-',
    ]);

    expect(
      findMatchingRulesetSummary([
        { id: 1, name: MAIN_RULESET_NAME, target: 'tag' },
        { id: 2, name: 'other', target: 'branch' },
        { id: 3, name: MAIN_RULESET_NAME, target: 'branch' },
      ])
    ).toEqual({ id: 3, name: MAIN_RULESET_NAME, target: 'branch' });
  });

  it('meldet im --dry-run-Modus Drift (compliant: false) bei leerer Ruleset-Liste und OK bei Konformität', () => {
    const emptyRunner: GhApiRunner = () => '[]';
    const driftResult = syncMainRuleset({ execute: false, repo: DEFAULT_REPO }, emptyRunner);
    expect(driftResult.compliant).toBe(false);
    expect(driftResult.action).toBe('create');
    expect(driftResult.drift.length).toBeGreaterThan(0);
    expect(driftResult.report).toContain('DRIFT');
    expect(driftResult.report).toContain('POST repos/CAZE7/Camp/rulesets');

    const compliantPayload = { id: 77, ...buildMainRulesetPayload() };
    const compliantRunner: GhApiRunner = (args) => {
      if (args[1] === 'repos/CAZE7/Camp/rulesets') {
        return JSON.stringify([{ id: 77, name: MAIN_RULESET_NAME, target: 'branch', enforcement: 'active' }]);
      }
      if (args[1] === 'repos/CAZE7/Camp/rulesets/77') {
        return JSON.stringify(compliantPayload);
      }
      throw new Error(`Unerwarteter gh-Aufruf: ${args.join(' ')}`);
    };

    const okResult = syncMainRuleset({ execute: false, repo: DEFAULT_REPO }, compliantRunner);
    expect(okResult.compliant).toBe(true);
    expect(okResult.action).toBe('none');
    expect(okResult.drift).toEqual([]);
    expect(okResult.report).toContain('OK');
  });

  it('legt im --execute-Modus ein fehlendes Ruleset per POST an und verifiziert es live', () => {
    const calls: Array<{ args: string[]; input?: string }> = [];
    const expected = buildMainRulesetPayload();

    const runner: GhApiRunner = (args, input) => {
      calls.push({ args, ...(input !== undefined ? { input } : {}) });
      if (args[1] === 'repos/CAZE7/Camp/rulesets') {
        return '[]';
      }
      if (args[1] === '-X' && args[2] === 'POST' && args[3] === 'repos/CAZE7/Camp/rulesets') {
        return JSON.stringify({ id: 101, ...expected });
      }
      if (args[1] === 'repos/CAZE7/Camp/rulesets/101') {
        return JSON.stringify({ id: 101, ...expected });
      }
      throw new Error(`Unerwarteter gh-Aufruf: ${args.join(' ')}`);
    };

    const result = syncMainRuleset({ execute: true, repo: DEFAULT_REPO }, runner);
    expect(result.compliant).toBe(true);
    expect(result.action).toBe('create');
    expect(result.rulesetId).toBe(101);
    expect(calls).toHaveLength(3);
    expect(calls[1]?.input).toBe(JSON.stringify(expected, null, 2));
  });

  it('aktualisiert im --execute-Modus ein bestehendes Ruleset per PUT und verifiziert es live', () => {
    const calls: Array<{ args: string[]; input?: string }> = [];
    const expected = buildMainRulesetPayload();
    let updated = false;

    const runner: GhApiRunner = (args, input) => {
      calls.push({ args, ...(input !== undefined ? { input } : {}) });
      if (args[1] === 'repos/CAZE7/Camp/rulesets') {
        return JSON.stringify([{ id: 55, name: MAIN_RULESET_NAME, target: 'branch', enforcement: 'active' }]);
      }
      if (args[1] === 'repos/CAZE7/Camp/rulesets/55') {
        return JSON.stringify(
          updated ? { id: 55, ...expected } : { id: 55, ...expected, enforcement: 'disabled' }
        );
      }
      if (args[1] === '-X' && args[2] === 'PUT' && args[3] === 'repos/CAZE7/Camp/rulesets/55') {
        updated = true;
        return JSON.stringify({ id: 55, ...expected });
      }
      throw new Error(`Unerwarteter gh-Aufruf: ${args.join(' ')}`);
    };

    const result = syncMainRuleset({ execute: true, repo: DEFAULT_REPO }, runner);
    expect(result.compliant).toBe(true);
    expect(result.action).toBe('update');
    expect(result.rulesetId).toBe(55);
    expect(calls).toHaveLength(4);
  });
});
