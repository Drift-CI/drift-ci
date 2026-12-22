import { describe, expect, it } from 'vitest';

import type { CaseResult, RunResult } from '../../types/index.js';
import { checkUnscored } from '../unscored.js';

/** A run whose cases c1, c2, … have these statuses. Unscored cases carry `error` unless it's null. */
function run(statuses: CaseResult['status'][], error: string | null = 'boom'): RunResult {
  const cases = statuses.map((status, i): CaseResult => ({
    caseId: `c${i + 1}`,
    runId: 'r',
    output: status === 'pass' ? 'out' : null,
    score: status === 'pass' ? 1 : NaN,
    threshold: 0.1,
    latencyMs: 1,
    status,
    ...(status !== 'pass' && error !== null ? { error } : {}),
  }));
  return {
    id: 'r',
    suiteId: 's',
    provider: 'mock/m',
    startedAt: new Date(0),
    completedAt: new Date(1),
    cases,
    summary: {
      total: cases.length,
      passed: cases.filter((c) => c.status === 'pass').length,
      transient: 0,
      evaluatorErrors: 0,
      failed: 0,
      regressions: 0,
      avgScore: 1,
      avgLatencyMs: 1,
    },
  };
}

describe('checkUnscored', () => {
  it('has nothing to report when every case was scored, or there are no cases', () => {
    expect(checkUnscored(run(['pass', 'pass']), 0)).toBeNull();
    expect(checkUnscored(run([]), 0)).toBeNull();
  });

  it('counts every status except pass', () => {
    const report = checkUnscored(
      run(['pass', 'evaluator-error', 'provider-auth', 'provider-rate-limit', 'provider-network', 'timeout']),
    );
    expect(report?.message).toContain('5 of 6 cases could not be scored: c2, c3, c4, c5, c6.');
  });

  it('reports but does not fail without a limit', () => {
    expect(checkUnscored(run(['pass', 'evaluator-error', 'evaluator-error']))).toEqual({
      message: 'drift-ci: 2 of 3 cases could not be scored: c2, c3. First error: boom',
      fails: false,
    });
  });

  it('fails only above the limit', () => {
    const two = run(['pass', 'evaluator-error', 'evaluator-error']);
    expect(checkUnscored(two, 2)?.fails).toBe(false);
    expect(checkUnscored(two, 1)).toEqual({
      message: 'drift-ci: 2 of 3 cases could not be scored (limit: 1): c2, c3. First error: boom',
      fails: true,
    });
    expect(checkUnscored(run(['pass', 'timeout']), 0)).toEqual({
      message: 'drift-ci: 1 of 2 cases could not be scored (limit: 0): c2. First error: boom',
      fails: true,
    });
  });

  it('fails when nothing was scored, with no limit or a high one', () => {
    expect(checkUnscored(run(['provider-auth', 'provider-auth']))?.fails).toBe(true);
    const report = checkUnscored(run(['provider-auth', 'provider-auth']), 10);
    expect(report).toEqual({
      message: 'drift-ci: no case could be scored (0 of 2), so nothing was tested. First error: boom',
      fails: true,
    });
  });

  it('lists at most 10 ids', () => {
    const report = checkUnscored(run(['pass', ...Array.from({ length: 12 }, () => 'timeout' as const)]));
    expect(report?.message).toContain('c2, c3, c4, c5, c6, c7, c8, c9, c10, c11 and 2 more.');
    expect(report?.message).not.toContain('c12');
    const ten = checkUnscored(run(['pass', ...Array.from({ length: 10 }, () => 'timeout' as const)]));
    expect(ten?.message).toContain('c10, c11.');
  });

  it('puts a long error on one line and cuts it, and leaves the sentence out when there is no error', () => {
    const long = checkUnscored(run(['pass', 'timeout'], `line one\n  line two ${'x'.repeat(400)}`))!;
    expect(long.message).toContain('First error: line one line two xxx');
    expect(long.message).not.toContain('\n');
    expect(long.message.endsWith('…')).toBe(true);
    expect(long.message.split('First error: ')[1]).toHaveLength(301);
    expect(checkUnscored(run(['pass', 'timeout'], null))?.message).toBe(
      'drift-ci: 1 of 2 cases could not be scored: c2.',
    );
  });

  it.each([
    ['a known key format', `bad key sk-ant-${'a'.repeat(20)}`, 'bad key [REDACTED:anthropic-key]'],
    [
      'a key pasted with a line break, which Node quotes in its error',
      'Headers.append: "Bearer sk-FAKE\nkeytail" is an invalid header value.',
      'Headers.append: "[REDACTED]" is an invalid header value.',
    ],
    ['text GitHub Actions would run as a command', '404 ##[set-output name=x]y', '404 # #[set-output name=x]y'],
  ])('does not print %s', (_what, error, printed) => {
    expect(checkUnscored(run(['pass', 'timeout'], error))?.message).toBe(
      `drift-ci: 1 of 2 cases could not be scored: c2. First error: ${printed}`,
    );
  });

  it('keeps an error of exactly 300 characters whole', () => {
    expect(checkUnscored(run(['pass', 'timeout'], 'x'.repeat(300)))?.message.endsWith('x')).toBe(true);
  });

  it('takes the first error from whichever unscored case has one', () => {
    const r = run(['pass', 'timeout', 'evaluator-error']);
    delete r.cases[1].error;
    expect(checkUnscored(r)?.message).toContain('First error: boom');
  });
});
