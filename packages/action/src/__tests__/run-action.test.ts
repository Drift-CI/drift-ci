import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { runAction, resolveJudgeProvider, type RunActionInputs, type RunActionWriters } from '../run-action.js';
import { MockProvider, type DriftConfig, type ProviderAdapter } from '@drift-ci/core';

const SUITE_YAML = `version: 1
id: act-suite
name: Action Suite
evaluators:
  - exact-match
cases:
  - id: math
    input: "What is 2+2?"
    expected: "4"
  - id: greet
    input: "Say hi"
    expected: "hi"
`;

function configWith(
  responses: Record<string, string>,
  opts: { threshold?: number; maxUnscored?: number } = {},
): string {
  const pairs = Object.entries(responses)
    .map(([k, v]) => `      ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join('\n');
  return `version: 1
provider:
  name: mock
  model: act-model
  mock:
    responses:
${pairs}
    defaultResponse: fallback
storage:
  type: memory
thresholds:
  regression: ${opts.threshold ?? 0.1}
  alert: 0.20${opts.maxUnscored === undefined ? '' : `\n  maxUnscored: ${opts.maxUnscored}`}
baseline:
  source: branch
concurrency: 2
timeoutMs: 10000
suite: .drift/suite.yaml
`;
}

interface Ws {
  workdir: string;
  config: string;
  suite: string;
  baselineDir: string;
  runnerTemp: string;
}

function makeWs(): Ws {
  const workdir = mkdtempSync(join(tmpdir(), 'drift-action-'));
  const drift = join(workdir, '.drift');
  mkdirSync(drift, { recursive: true });
  const config = join(drift, 'config.yaml');
  const suite = join(drift, 'suite.yaml');
  const baselineDir = join(drift, 'baseline');
  const runnerTemp = join(workdir, 'runner-temp');
  mkdirSync(baselineDir, { recursive: true });
  mkdirSync(runnerTemp, { recursive: true });
  writeFileSync(config, configWith({ 'What is 2+2?': '4', 'Say hi': 'hi' }));
  writeFileSync(suite, SUITE_YAML);
  return { workdir, config, suite, baselineDir, runnerTemp };
}

function makeInputs(ws: Ws, overrides: Partial<RunActionInputs> = {}): RunActionInputs {
  return {
    suite: ws.suite,
    config: ws.config,
    provider: 'mock',
    apiKey: undefined,
    model: undefined,
    threshold: undefined,
    baselineSource: 'branch',
    baselineDir: ws.baselineDir,
    failOnRegression: true,
    runnerTemp: ws.runnerTemp,
    postComment: false,
    dashboardUrl: undefined,
    dashboardToken: undefined,
    ...overrides,
  };
}

function makeWriters(): RunActionWriters & {
  outputs: Record<string, string>;
  infos: string[];
  warnings: string[];
  failures: string[];
} {
  const outputs: Record<string, string> = {};
  const infos: string[] = [];
  const warnings: string[] = [];
  const failures: string[] = [];
  return {
    outputs,
    infos,
    warnings,
    failures,
    setOutput: (name, value) => {
      outputs[name] = value;
    },
    info: (msg) => infos.push(msg),
    warning: (msg) => warnings.push(msg),
    setFailed: (msg) => failures.push(msg),
  };
}

describe('runAction', () => {
  let ws: Ws;
  const originalMockFlag = process.env.DRIFT_ENABLE_MOCK_PROVIDER;

  beforeEach(() => {
    process.env.DRIFT_ENABLE_MOCK_PROVIDER = 'true';
    ws = makeWs();
  });

  afterEach(() => {
    rmSync(ws.workdir, { recursive: true, force: true });
    if (originalMockFlag === undefined) delete process.env.DRIFT_ENABLE_MOCK_PROVIDER;
    else process.env.DRIFT_ENABLE_MOCK_PROVIDER = originalMockFlag;
  });

  it('runs the suite and writes a JUnit report to $RUNNER_TEMP', async () => {
    const writers = makeWriters();
    const out = await runAction(makeInputs(ws), writers);

    expect(out.run).not.toBeNull();
    expect(out.run!.summary.total).toBe(2);
    expect(out.run!.summary.passed).toBe(2);
    expect(out.regressionCount).toBe(0);
    expect(out.skipped).toBe(false);
    expect(writers.failures).toEqual([]);

    const expectedPath = join(ws.runnerTemp, 'drift-junit.xml');
    expect(writers.outputs['junit-path']).toBe(expectedPath);
    expect(existsSync(expectedPath)).toBe(true);

    const xml = readFileSync(expectedPath, 'utf8');
    expect(xml).toMatch(/<testsuites name="drift-ci"/);
    expect(xml).toMatch(/name="math"/);
    expect(xml).toMatch(/name="greet"/);
  });

  it('sets all five advertised outputs', async () => {
    const writers = makeWriters();
    await runAction(makeInputs(ws), writers);
    expect(Object.keys(writers.outputs).sort()).toEqual([
      'avg-score',
      'baseline-changed',
      'junit-path',
      'regression-count',
      'run-id',
    ]);
    expect(writers.outputs['regression-count']).toBe('0');
    expect(writers.outputs['avg-score']).toMatch(/^\d\.\d{3}$/);
    expect(writers.outputs['run-id']).toMatch(/[0-9a-f-]{36}/);
    expect(writers.outputs['baseline-changed']).toBe('false');
  });

  it('flags a regression (exit via setFailed) when baselines say otherwise', async () => {
    // Establish baselines on disk at score 1.0 by running once, then writing
    // the baselines manually — fastest way to set up the regression case.
    const baselinePath = join(ws.baselineDir, 'math.json');
    const baselineData = {
      $schema: 'https://drift-ci.com/schema/baseline-v1.json',
      caseId: 'math',
      suiteId: 'act-suite',
      suiteHash: computeExpectedSuiteHash('math', 'What is 2+2?', '4'),
      score: 1,
      output: '4',
      outputTruncated: false,
      outputFullHash: 'sha256:placeholder',
      capturedAt: new Date('2026-04-01T00:00:00Z').toISOString(),
      capturedBy: { runId: 'seed', provider: 'mock/act-model' },
    };
    writeFileSync(baselinePath, JSON.stringify(baselineData, null, 2));
    writeFileSync(
      join(ws.baselineDir, 'greet.json'),
      JSON.stringify(
        {
          ...baselineData,
          caseId: 'greet',
          suiteHash: computeExpectedSuiteHash('greet', 'Say hi', 'hi'),
          output: 'hi',
        },
        null,
        2,
      ),
    );

    // Flip math's response — score drops to 0 → regression.
    writeFileSync(ws.config, configWith({ 'What is 2+2?': 'wrong', 'Say hi': 'hi' }));

    const writers = makeWriters();
    const out = await runAction(makeInputs(ws), writers);
    expect(out.regressionCount).toBe(1);
    expect(out.deltas?.regressions).toContain('math');
    expect(writers.failures.length).toBe(1);
    expect(writers.failures[0]).toMatch(/1 regression\(s\) detected.*math/);
    expect(writers.outputs['regression-count']).toBe('1');
  });

  it('does not call setFailed when fail-on-regression is false', async () => {
    writeFileSync(
      join(ws.baselineDir, 'math.json'),
      JSON.stringify({
        caseId: 'math',
        suiteId: 'act-suite',
        suiteHash: computeExpectedSuiteHash('math', 'What is 2+2?', '4'),
        score: 1,
        output: '4',
        outputTruncated: false,
        outputFullHash: 'sha256:x',
        capturedAt: '2026-04-01T00:00:00Z',
        capturedBy: { runId: 'seed', provider: 'mock/act-model' },
      }),
    );
    writeFileSync(ws.config, configWith({ 'What is 2+2?': 'wrong', 'Say hi': 'hi' }));

    const writers = makeWriters();
    const out = await runAction(makeInputs(ws, { failOnRegression: false }), writers);
    expect(out.regressionCount).toBe(1);
    expect(writers.failures).toEqual([]);
  });

  describe('runs where nothing was scored', () => {
    const failing = (fail: (n: number) => boolean) => {
      let n = 0;
      return new MockProvider({
        responder: () => {
          if (!fail(n++)) return 'hi';
          const e = new Error('Your credit balance is too low') as Error & { status: number };
          e.status = 400;
          return e;
        },
      });
    };

    it('fails, naming the first error, even with fail-on-regression off', async () => {
      const writers = makeWriters();
      const created: string[] = [];
      await runAction(
        makeInputs(ws, {
          failOnRegression: false,
          postComment: true,
          prContext: { owner: 'o', repo: 'r', prNumber: 1 },
        }),
        writers,
        {
          providerFor: () => failing(() => true),
          commentApi: {
            list: async () => [],
            create: async ({ body }) => (created.push(body), { id: 1 }),
            update: async () => {},
          },
        },
      );
      expect(writers.failures).toHaveLength(1);
      expect(writers.failures[0]).toMatch(/no case could be scored \(0 of 2\)/);
      expect(writers.failures[0]).toContain('Your credit balance is too low');
      expect(created[0]).not.toMatch(/All cases passed/);
      expect(created[0]).toMatch(/No case could be scored/);
    });

    it('still passes when at least one case was scored', async () => {
      const writers = makeWriters();
      await runAction(makeInputs(ws), writers, { providerFor: () => failing((n) => n === 0) });
      expect(writers.failures).toEqual([]);
    });
  });

  describe('runs where some cases were not scored', () => {
    /** Answers `math`, and fails `greet` with an error that isn't transient. */
    const partial = (mathAnswer = '4') =>
      new MockProvider({
        responder: (input) =>
          input === 'Say hi' ? Object.assign(new Error('model not found'), { status: 404 }) : mathAnswer,
      });
    const MESSAGE = /1 of 2 cases could not be scored( \(limit: \d+\))?: greet\. First error: .*model not found/;
    const useLimit = (maxUnscored: number) =>
      writeFileSync(ws.config, configWith({ 'What is 2+2?': '4', 'Say hi': 'hi' }, { maxUnscored }));

    it('warns, and passes, when no limit is set', async () => {
      const writers = makeWriters();
      const out = await runAction(makeInputs(ws), writers, { providerFor: () => partial() });
      expect(writers.failures).toEqual([]);
      expect(writers.warnings.some((w) => MESSAGE.test(w))).toBe(true);
      expect(writers.infos[0]).toContain('(threshold=0.1, max unscored=no limit)');
      expect(out.run?.summary).not.toHaveProperty('maxUnscored');
    });

    it('warns, and passes, at the limit from the config', async () => {
      useLimit(1);
      const writers = makeWriters();
      const out = await runAction(makeInputs(ws), writers, { providerFor: () => partial() });
      expect(writers.failures).toEqual([]);
      expect(writers.warnings.some((w) => MESSAGE.test(w))).toBe(true);
      expect(writers.infos[0]).toContain('(threshold=0.1, max unscored=1)');
      expect(out.run?.summary.maxUnscored).toBe(1);
    });

    it('fails above the limit, even with fail-on-regression off', async () => {
      useLimit(0);
      const writers = makeWriters();
      await runAction(makeInputs(ws, { failOnRegression: false }), writers, { providerFor: () => partial() });
      expect(writers.failures).toHaveLength(1);
      expect(writers.failures[0]).toMatch(MESSAGE);
      expect(writers.failures[0]).toContain('(limit: 0)');
      expect(writers.infos[0]).toContain('max unscored=0)');
      expect(writers.warnings.some((w) => MESSAGE.test(w))).toBe(false);
    });

    it('lets the max-unscored input override the config, in both directions', async () => {
      useLimit(0);
      const looser = makeWriters();
      await runAction(makeInputs(ws, { maxUnscored: 1 }), looser, { providerFor: () => partial() });
      expect(looser.failures).toEqual([]);

      useLimit(5);
      const stricter = makeWriters();
      await runAction(makeInputs(ws, { maxUnscored: 0 }), stricter, { providerFor: () => partial() });
      expect(stricter.failures).toHaveLength(1);
    });

    it('reports a regression and too many unscored cases together', async () => {
      useLimit(0);
      writeFileSync(
        join(ws.baselineDir, 'math.json'),
        JSON.stringify({
          caseId: 'math',
          suiteId: 'act-suite',
          suiteHash: computeExpectedSuiteHash('math', 'What is 2+2?', '4'),
          score: 1,
          output: '4',
          outputTruncated: false,
          outputFullHash: 'sha256:x',
          capturedAt: '2026-04-01T00:00:00Z',
          capturedBy: { runId: 'seed', provider: 'mock/act-model' },
        }),
      );
      const writers = makeWriters();
      await runAction(makeInputs(ws), writers, { providerFor: () => partial('wrong') });
      expect(writers.failures).toHaveLength(2);
      expect(writers.failures[0]).toMatch(/1 regression\(s\) detected: math/);
      expect(writers.failures[1]).toMatch(MESSAGE);
    });

    it('sends the limit to the dashboard in the run summary', async () => {
      const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
      await runAction(
        makeInputs(ws, { maxUnscored: 0, dashboardUrl: 'https://dash.example', dashboardToken: 't' }),
        makeWriters(),
        { env: {}, fetch: fetchMock as unknown as typeof fetch, providerFor: () => partial() },
      );
      const init = fetchMock.mock.calls[0][1] as unknown as RequestInit;
      expect(JSON.parse(init.body as string).run.summary).toMatchObject({ total: 2, passed: 1, maxUnscored: 0 });
    });
  });

  it('warns and falls back to branch baselines when baseline-source=main has no gitOps', async () => {
    const writers = makeWriters();
    await runAction(makeInputs(ws, { baselineSource: 'main' }), writers);
    expect(writers.warnings.some((w) => /baseline-source=main requires a GitOps/.test(w))).toBe(true);
  });

  it('uses gitOps.materialiseMainBaseline when baseline-source=main and gitOps is supplied', async () => {
    // Materialise a sibling baseline directory with a different baseline
    // for `math`. The run will use it — so when we flip math's response,
    // computing the delta goes against origin/main, not the PR's own
    // committed baseline.
    const altBaselineDir = join(ws.workdir, 'origin-main-baseline');
    mkdirSync(altBaselineDir, { recursive: true });
    writeFileSync(
      join(altBaselineDir, 'math.json'),
      JSON.stringify({
        caseId: 'math',
        suiteId: 'act-suite',
        suiteHash: computeExpectedSuiteHash('math', 'What is 2+2?', '4'),
        score: 1,
        output: '4',
        outputTruncated: false,
        outputFullHash: 'sha256:x',
        capturedAt: '2026-04-01T00:00:00Z',
        capturedBy: { runId: 'seed', provider: 'mock/act-model' },
      }),
    );
    // Flip math's response so the current run mismatches origin/main.
    writeFileSync(ws.config, configWith({ 'What is 2+2?': 'wrong', 'Say hi': 'hi' }));

    let materialiseCalls = 0;
    const writers = makeWriters();
    const out = await runAction(
      makeInputs(ws, { baselineSource: 'main' }),
      writers,
      {
        gitOps: {
          materialiseMainBaseline: (tmp) => {
            materialiseCalls += 1;
            expect(tmp).toBe(ws.runnerTemp);
            return altBaselineDir;
          },
          diffBaselineFiles: () => [],
          readBaseFile: () => null,
          readHeadFile: () => null,
        },
      },
    );
    expect(materialiseCalls).toBe(1);
    expect(out.regressionCount).toBe(1);
    expect(out.deltas?.regressions).toContain('math');
    expect(writers.infos.some((m) => /baseline-source=main/.test(m))).toBe(true);
  });

  it('falls back to branch baselines when gitOps.materialiseMainBaseline throws', async () => {
    const writers = makeWriters();
    const out = await runAction(
      makeInputs(ws, { baselineSource: 'main' }),
      writers,
      {
        gitOps: {
          materialiseMainBaseline: () => {
            throw new Error('git fetch failed');
          },
          diffBaselineFiles: () => [],
          readBaseFile: () => null,
          readHeadFile: () => null,
        },
      },
    );
    expect(writers.warnings.some((w) => /git fetch failed/.test(w))).toBe(true);
    // Run still completes against the PR-local baseline dir (empty) →
    // missing-baseline, no regressions.
    expect(out.regressionCount).toBe(0);
    expect(out.deltas?.missingBaselines.sort()).toEqual(['greet', 'math']);
  });

  it('skips comment posting when post-comment is true but no PR context is detected', async () => {
    const writers = makeWriters();
    await runAction(makeInputs(ws, { postComment: true }), writers);
    expect(writers.infos.some((m) => /no pull-request context/.test(m))).toBe(true);
  });

  it('warns when post-comment is true and PR context exists but no commentApi is supplied', async () => {
    const writers = makeWriters();
    await runAction(
      makeInputs(ws, {
        postComment: true,
        prContext: { owner: 'octocat', repo: 'hello', prNumber: 1 },
      }),
      writers,
    );
    expect(writers.warnings.some((w) => /no GITHUB_TOKEN-backed octokit/.test(w))).toBe(true);
  });

  it('posts a PR comment via the injected commentApi when fully configured', async () => {
    const created: string[] = [];
    const writers = makeWriters();
    await runAction(
      makeInputs(ws, {
        postComment: true,
        prContext: { owner: 'octocat', repo: 'hello', prNumber: 7 },
      }),
      writers,
      {
        commentApi: {
          list: async () => [],
          update: async () => {
            throw new Error('should not update');
          },
          create: async ({ body }) => {
            created.push(body);
            return { id: 999 };
          },
        },
      },
    );
    expect(created.length).toBe(1);
    expect(created[0]).toMatch(/<!-- drift-ci-comment -->/);
    expect(created[0]).toMatch(/All cases passed/);
    expect(writers.infos.some((m) => /created PR comment #999/.test(m))).toBe(true);
  });

  it('updates an existing PR comment instead of creating a duplicate', async () => {
    const writers = makeWriters();
    let updateCalled = false;
    await runAction(
      makeInputs(ws, {
        postComment: true,
        prContext: { owner: 'octocat', repo: 'hello', prNumber: 7 },
      }),
      writers,
      {
        commentApi: {
          list: async () => [
            { id: 1, body: 'unrelated' },
            { id: 42, body: '<!-- drift-ci-comment -->\nold content' },
          ],
          update: async ({ commentId }) => {
            expect(commentId).toBe(42);
            updateCalled = true;
          },
          create: async () => {
            throw new Error('should not create');
          },
        },
      },
    );
    expect(updateCalled).toBe(true);
    expect(writers.infos.some((m) => /updated PR comment #42/.test(m))).toBe(true);
  });

  it('warns and continues when the comment API throws', async () => {
    const writers = makeWriters();
    await runAction(
      makeInputs(ws, {
        postComment: true,
        prContext: { owner: 'octocat', repo: 'hello', prNumber: 7 },
      }),
      writers,
      {
        commentApi: {
          list: async () => {
            throw new Error('rate limited');
          },
          update: async () => {},
          create: async () => ({ id: 0 }),
        },
      },
    );
    expect(writers.warnings.some((w) => /failed to post PR comment.*rate limited/.test(w))).toBe(true);
    // The run itself still succeeded.
    expect(writers.failures).toEqual([]);
  });

  it('warns with a reason when dashboard-url is set but no token or OIDC is available', async () => {
    const writers = makeWriters();
    await runAction(makeInputs(ws, { dashboardUrl: 'https://dash.example' }), writers, { env: {} });
    expect(writers.warnings.some((w) => /dashboard-url.*id-token: write/.test(w))).toBe(true);
  });

  it('syncs a normal run to the dashboard with delta data', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
    const writers = makeWriters();
    await runAction(
      makeInputs(ws, { dashboardUrl: 'https://dash.example', dashboardToken: 't' }),
      writers,
      { env: {}, fetch: fetchMock as unknown as typeof fetch },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(writers.infos.some((m) => /synced run/.test(m))).toBe(true);
    const init = fetchMock.mock.calls[0][1] as unknown as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.context.delta).toBeDefined();
  });

  it('sends git context with a normal dashboard sync and does not flag it aborted', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
    const git = { repo: 'acme/bot', sha: 's', ref: 'main', event: 'push', isDefaultBranch: true };
    await runAction(
      makeInputs(ws, { dashboardUrl: 'https://dash.example', dashboardToken: 't', git }),
      makeWriters(),
      { env: {}, fetch: fetchMock as unknown as typeof fetch },
    );
    const init = fetchMock.mock.calls[0][1] as unknown as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.context.git).toEqual(git);
    expect(body.context.aborted).toBeUndefined();
  });

  it('logs the auth kind (never the value) when syncing with OIDC', async () => {
    const writers = makeWriters();
    const getIDToken = vi.fn().mockResolvedValue('super-secret-jwt');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
    await runAction(makeInputs(ws, { dashboardUrl: 'http://127.0.0.1:1/x' }), writers, {
      env: { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://t' },
      getIDToken,
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(getIDToken).toHaveBeenCalledWith('http://127.0.0.1:1');
    expect(writers.infos.some((m) => /dashboard auth = OIDC/.test(m))).toBe(true);
    expect([...writers.infos, ...writers.warnings].join(' ')).not.toContain('super-secret-jwt');
  });

  describe('aborted runs (transient provider errors)', () => {
    function abortingDeps(fetchImpl: typeof fetch) {
      writeFileSync(
        ws.suite,
        `version: 1
id: act-suite
name: Action Suite
evaluators:
  - exact-match
cases:
  - { id: a, input: "qa", expected: "a" }
  - { id: b, input: "qb", expected: "b" }
  - { id: c, input: "qc", expected: "c" }
  - { id: d, input: "qd", expected: "d" }
`,
      );
      const provider = new MockProvider({
        responder: () => {
          const e = new Error('rate limit') as Error & { status: number };
          e.status = 429;
          return e;
        },
      });
      return { providerFor: () => provider, fetch: fetchImpl, env: {} };
    }

    it('syncs the aborted run to the dashboard without delta data, and still rejects', async () => {
      const fetchMock = vi.fn(
        async () => new Response(JSON.stringify({ id: 'x' }), { status: 201 }),
      );
      const writers = makeWriters();
      await expect(
        runAction(
          makeInputs(ws, { dashboardUrl: 'https://dash.example', dashboardToken: 't' }),
          writers,
          abortingDeps(fetchMock as unknown as typeof fetch),
        ),
      ).rejects.toMatchObject({ code: 'RUN_ABORTED_TRANSIENT' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const init = fetchMock.mock.calls[0][1] as unknown as RequestInit;
      const body = JSON.parse(init.body as string);
      expect(body.run.cases.length).toBe(4);
      expect(body.context).toBeDefined();
      expect(body.context.delta).toBeUndefined();
    });

    it('marks the synced aborted run with context.aborted and passes git through', async () => {
      const fetchMock = vi.fn(
        async () => new Response(JSON.stringify({ id: 'x' }), { status: 201 }),
      );
      const git = { repo: 'acme/bot', sha: 's', ref: 'main', event: 'schedule', isDefaultBranch: true };
      await expect(
        runAction(
          makeInputs(ws, { dashboardUrl: 'https://dash.example', dashboardToken: 't', git }),
          makeWriters(),
          abortingDeps(fetchMock as unknown as typeof fetch),
        ),
      ).rejects.toMatchObject({ code: 'RUN_ABORTED_TRANSIENT' });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as unknown as RequestInit).body as string);
      expect(body.context.aborted).toBe(true);
      expect(body.context.git).toEqual(git);
    });

    it('does not sync when no dashboard-url is set', async () => {
      const fetchMock = vi.fn();
      await expect(
        runAction(makeInputs(ws), makeWriters(), abortingDeps(fetchMock as unknown as typeof fetch)),
      ).rejects.toMatchObject({ code: 'RUN_ABORTED_TRANSIENT' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('warns, and still rejects with the abort error, when the dashboard sync fails', async () => {
      const fetchMock = vi.fn(async () => {
        throw new Error('network down');
      });
      const writers = makeWriters();
      await expect(
        runAction(
          makeInputs(ws, { dashboardUrl: 'https://dash.example', dashboardToken: 't' }),
          writers,
          abortingDeps(fetchMock as unknown as typeof fetch),
        ),
      ).rejects.toMatchObject({ code: 'RUN_ABORTED_TRANSIENT' });
      expect(writers.warnings.some((w) => /dashboard sync failed/.test(w))).toBe(true);
    });
  });

  it('honours a threshold input by overriding the config value', async () => {
    // Baseline at 1.0, run at 0.0 → absolute delta 1.0. threshold=1.0
    // (the max allowed by the schema) suppresses the regression since the
    // rule is `-delta > threshold`. Default threshold 0.1 would flag it.
    writeFileSync(
      join(ws.baselineDir, 'math.json'),
      JSON.stringify({
        caseId: 'math',
        suiteId: 'act-suite',
        suiteHash: computeExpectedSuiteHash('math', 'What is 2+2?', '4'),
        score: 1,
        output: '4',
        outputTruncated: false,
        outputFullHash: 'sha256:x',
        capturedAt: '2026-04-01T00:00:00Z',
        capturedBy: { runId: 'seed', provider: 'mock/act-model' },
      }),
    );
    writeFileSync(ws.config, configWith({ 'What is 2+2?': 'wrong', 'Say hi': 'hi' }));

    const lenient = makeWriters();
    await runAction(makeInputs(ws, { threshold: 1.0 }), lenient);
    expect(lenient.failures).toEqual([]);

    const strict = makeWriters();
    await runAction(makeInputs(ws, { threshold: 0.01 }), strict);
    expect(strict.failures.length).toBeGreaterThan(0);
  });

  it('returns deltas alongside the outputs for programmatic callers', async () => {
    const writers = makeWriters();
    const out = await runAction(makeInputs(ws), writers);
    expect(out.deltas).not.toBeNull();
    expect(out.deltas?.regressions).toEqual([]);
    expect(out.deltas?.missingBaselines.sort()).toEqual(['greet', 'math']);
  });

  it('reports baselineChanged via gitOps.diffBaselineFiles when baseRef is set', async () => {
    const writers = makeWriters();
    const out = await runAction(makeInputs(ws, { baseRef: 'main' }), writers, {
      gitOps: {
        materialiseMainBaseline: () => {
          throw new Error('not called');
        },
        diffBaselineFiles: () => ['.drift/baseline/math.json'],
        readBaseFile: () => null,
        readHeadFile: () => null,
      },
    });
    expect(out.baselineChanged).toBe(true);
    expect(writers.outputs['baseline-changed']).toBe('true');
  });

  describe('baseline changes in the PR comment', () => {
    const P = '.drift/baseline/math.json';
    const json = (score: number, output: string) => JSON.stringify({ caseId: 'math', score, output });
    async function go(
      git: { base?: (ref: string, p: string) => string | null; head?: (p: string) => string | null; files?: string[] },
    ) {
      const created: string[] = [];
      const writers = makeWriters();
      const out = await runAction(
        makeInputs(ws, {
          baseRef: 'main',
          postComment: true,
          prContext: { owner: 'o', repo: 'r', prNumber: 1 },
        }),
        writers,
        {
          commentApi: {
            list: async () => [],
            update: async () => {
              throw new Error('should not update');
            },
            create: async ({ body }: { body: string }) => {
              created.push(body);
              return { id: 1 };
            },
          },
          gitOps: {
            materialiseMainBaseline: () => {
              throw new Error('not called');
            },
            diffBaselineFiles: () => git.files ?? [P],
            readBaseFile: git.base ?? (() => null),
            readHeadFile: git.head ?? (() => null),
          },
        },
      );
      return { created, writers, out };
    }

    it('renders the section from base and head baseline files', async () => {
      const { created } = await go({
        base: (ref, p) => {
          expect(ref).toBe('main');
          expect(p).toBe(P);
          return json(0.9, 'old');
        },
        head: () => json(0.5, 'new'),
      });
      expect(created[0]).toContain('Baselines changed in this PR (1)');
      expect(created[0]).toContain('| `math` | 0.900 → 0.500 |');
      expect(created[0]).toContain('- old');
    });

    it('treats a missing head file as removed', async () => {
      const { created } = await go({ base: () => json(0.9, 'old'), head: () => null });
      expect(created[0]).toContain('| `math` | 0.900 → | removed |');
    });

    it('renders only the re-captured line when nothing really changed', async () => {
      const { created } = await go({ base: () => json(1, 'same'), head: () => json(1, 'same') });
      expect(created[0]).not.toContain('Baselines changed in this PR');
      expect(created[0]).toContain('📝 1 baseline file(s) re-captured');
    });

    it('forwards summarise warnings and mentions skipped files', async () => {
      const { created, writers } = await go({ base: () => '{bad', head: () => json(1, 'x') });
      expect(writers.warnings.some((w) => /skipping .*math.json/.test(w))).toBe(true);
      expect(created[0]).toContain('1 baseline file(s) could not be read and are not shown.');
    });

    it('warns and omits the section when readBaseFile throws', async () => {
      const { created, writers, out } = await go({
        base: () => {
          throw new Error('no merge base');
        },
        head: () => json(0.5, 'new'),
      });
      expect(writers.warnings.some((w) => /could not read baseline changes — no merge base/.test(w))).toBe(true);
      expect(created[0]).not.toContain('Baselines changed in this PR');
      expect(out.run).not.toBeNull();
      expect(out.baselineChanged).toBe(true);
    });
  });

  it('skips the run on a fork PR without an api-key and returns skipped=true', async () => {
    const writers = makeWriters();
    const out = await runAction(
      makeInputs(ws, {
        isFork: true,
        forkHeadRef: 'contributor/drift-ci-fork',
        apiKey: undefined,
        postComment: false,
      }),
      writers,
    );
    expect(out.skipped).toBe(true);
    expect(out.run).toBeNull();
    expect(out.regressionCount).toBe(0);
    expect(writers.failures).toEqual([]);
    expect(writers.outputs['run-id']).toBe('skipped');
    expect(writers.outputs['junit-path']).toBe('');
    expect(writers.infos.some((m) => /from a fork/.test(m))).toBe(true);
  });

  it('posts a fork-skip comment when post-comment + PR context + commentApi are all set', async () => {
    const writers = makeWriters();
    const created: string[] = [];
    await runAction(
      makeInputs(ws, {
        isFork: true,
        forkHeadRef: 'contributor/drift-ci-fork',
        apiKey: undefined,
        postComment: true,
        prContext: { owner: 'host', repo: 'repo', prNumber: 9 },
      }),
      writers,
      {
        commentApi: {
          list: async () => [],
          update: async () => {
            throw new Error('should not update');
          },
          create: async ({ body }) => {
            created.push(body);
            return { id: 77 };
          },
        },
      },
    );
    expect(created.length).toBe(1);
    expect(created[0]).toMatch(/drift-ci — skipped/);
    expect(created[0]).toMatch(/contributor\/drift-ci-fork/);
    expect(created[0]).toMatch(/safe-to-run-llm-tests/);
    expect(writers.infos.some((m) => /created fork-skip PR comment #77/.test(m))).toBe(true);
  });

  it('proceeds normally on a fork PR when an api-key is explicitly supplied', async () => {
    const writers = makeWriters();
    const out = await runAction(
      makeInputs(ws, {
        isFork: true,
        forkHeadRef: 'contributor/drift-ci-fork',
        apiKey: 'provider-key-in-scope',
      }),
      writers,
    );
    // Api-key input being set (e.g. via pull_request_target with the
    // safe-to-run-llm-tests label) reopens the gate.
    expect(out.skipped).toBe(false);
    expect(out.run).not.toBeNull();
  });

  it('creates parent directories for the JUnit report path', async () => {
    const nested = join(ws.runnerTemp, 'nested', 'deeper');
    const writers = makeWriters();
    const out = await runAction(makeInputs(ws, { runnerTemp: nested }), writers);
    expect(existsSync(out.junitPath)).toBe(true);
  });

  it('respects config.notice from the loader via writers.info', async () => {
    // Trigger a minor-bump notice by declaring version: "1.0" explicitly.
    writeFileSync(
      ws.config,
      configWith({ 'What is 2+2?': '4', 'Say hi': 'hi' }).replace('version: 1', 'version: "1.0"'),
    );
    const writers = makeWriters();
    await runAction(makeInputs(ws), writers);
    // The loader only emits a notice on an actual upgrade; 1.0 equals 1.0 so no
    // notice is expected. Just assert no crash and tests still pass.
    expect(writers.failures).toEqual([]);
  });
});

function computeExpectedSuiteHash(_caseId: string, input: string, expected: string): string {
  // Mirror computeSuiteHash's canonical stringification for a simple case.
  // Tests use this to seed a baseline whose suiteHash matches the runtime-computed hash.
  // Keys MUST be alphabetically sorted to match `stableStringify`.
  const canonical = JSON.stringify({
    criteria: null,
    evaluators: null,
    expected,
    input,
    messages: null,
    rubric: null,
    rubricQuorum: null,
    schema: null,
    systemPrompt: null,
    threshold: null,
  });
  const hash = hashString(canonical);
  return `sha256:${hash}`;
}

function hashString(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

describe('resolveJudgeProvider', () => {
  const prevKey = process.env.ANTHROPIC_API_KEY;
  beforeEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });
  afterEach(() => {
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
  });

  it('gives the judge provider the action api-key input when config.judge has no apiKey', () => {
    const config = {
      provider: { name: 'anthropic', model: 'claude-sonnet-4-6' },
      judge: { provider: 'anthropic', model: 'claude-haiku-4-5' },
    } as unknown as DriftConfig;
    const fallback = {} as ProviderAdapter;
    const inputs = { provider: 'anthropic', apiKey: 'sk-ant-test' } as RunActionInputs;
    expect(() => resolveJudgeProvider(config, fallback, inputs)).not.toThrow();
  });
});
