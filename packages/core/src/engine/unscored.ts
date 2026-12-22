import type { RunResult } from '../types/index.js';

/**
 * When a run scored no case at all (bad key, no credit, a retired model…), a message naming the
 * first error; otherwise null. Such a run proves nothing, so callers must fail it rather than
 * report "no regressions".
 */
export function nothingScoredMessage(run: RunResult): string | null {
  if (run.cases.length === 0 || run.cases.some((c) => c.status === 'pass')) return null;
  const first = run.cases.find((c) => c.error)?.error?.replace(/\s+/g, ' ').trim();
  const detail = first ? ` First error: ${first.length > 300 ? `${first.slice(0, 300)}…` : first}` : '';
  return `drift-ci: no case could be scored (0 of ${run.cases.length}), so nothing was tested.${detail}`;
}
