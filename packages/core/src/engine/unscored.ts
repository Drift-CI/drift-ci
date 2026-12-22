import type { RunResult } from '../types/index.js';

const MAX_IDS = 10;
const MAX_ERROR_CHARS = 300;

/** " First error: …" on one line, or '' when no unscored case recorded an error. */
function firstError(run: RunResult): string {
  const error = run.cases
    .find((c) => c.status !== 'pass' && c.error)
    ?.error?.replace(/\s+/g, ' ')
    .trim();
  if (!error) return '';
  return ` First error: ${error.length > MAX_ERROR_CHARS ? `${error.slice(0, MAX_ERROR_CHARS)}…` : error}`;
}

/**
 * When a run scored no case at all (bad key, no credit, a retired model…), a message naming the
 * first error; otherwise null. Such a run proves nothing, so callers must fail it rather than
 * report "no regressions".
 */
export function nothingScoredMessage(run: RunResult): string | null {
  if (run.cases.length === 0 || run.cases.some((c) => c.status === 'pass')) return null;
  return `drift-ci: no case could be scored (0 of ${run.cases.length}), so nothing was tested.${firstError(run)}`;
}

export interface UnscoredReport {
  /** Ready to print. Names the cases and the first error. */
  message: string;
  /** True when the run must fail: nothing was scored, or the limit was passed. */
  fails: boolean;
}

/**
 * Reports the cases that got no score (any status but `pass`), or null when there are none.
 * `maxUnscored` is the opt-in limit; without it, a partly scored run is reported but doesn't fail.
 */
export function checkUnscored(run: RunResult, maxUnscored?: number): UnscoredReport | null {
  const nothingScored = nothingScoredMessage(run);
  if (nothingScored) return { message: nothingScored, fails: true };

  const ids = run.cases.filter((c) => c.status !== 'pass').map((c) => c.caseId);
  if (ids.length === 0) return null;
  const limit = maxUnscored === undefined ? '' : ` (limit: ${maxUnscored})`;
  const more = ids.length > MAX_IDS ? ` and ${ids.length - MAX_IDS} more` : '';
  return {
    message:
      `drift-ci: ${ids.length} of ${run.cases.length} cases could not be scored${limit}: ` +
      `${ids.slice(0, MAX_IDS).join(', ')}${more}.${firstError(run)}`,
    fails: maxUnscored !== undefined && ids.length > maxUnscored,
  };
}
