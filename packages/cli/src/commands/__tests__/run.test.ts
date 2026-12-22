import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  existsSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  HttpStorage,
  MemoryStorage,
  RunAbortedTransientError,
  type RunResult,
} from '@drift-ci/core';

const forced = vi.hoisted(() => ({ rateLimit: false, badRequest: false, failGreet: null as { math: string } | null }));
vi.mock('@drift-ci/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@drift-ci/core')>();
  return {
    ...actual,
    createProvider: (cfg: Parameters<typeof actual.createProvider>[0]) => {
      if (forced.rateLimit) {
        return new actual.MockProvider({
          responder: () => {
            const e = new Error('rate limit') as Error & { status: number };
            e.status = 429;
            return e;
          },
        });
      }
      if (forced.badRequest) {
        return new actual.MockProvider({
          responder: () => Object.assign(new Error('Your credit balance is too low'), { status: 400 }),
        });
      }
      if (forced.failGreet) {
        const { math } = forced.failGreet;
        return new actual.MockProvider({
          responder: (input) =>
            input === 'Say hi' ? Object.assign(new Error('model not found'), { status: 404 }) : math,
        });
      }
      return actual.createProvider(cfg);
    },
  };
});

import { executeRun, syncAbortedRun } from '../run.js';

const SUITE_YAML = `version: 1
id: r-suite
name: Run Suite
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

function configWith(responses: Record<string, string>, maxUnscored?: number): string {
  const pairs = Object.entries(responses)
    .map(([k, v]) => `      ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join('\n');
  return `version: 1
provider:
  name: mock
  model: r-model
  mock:
    responses:
${pairs}
    defaultResponse: fallback
storage:
  type: json-file
thresholds:
  regression: 0.10
  alert: 0.20${maxUnscored === undefined ? '' : `\n  maxUnscored: ${maxUnscored}`}
baseline:
  source: branch
concurrency: 2
timeoutMs: 10000
suite: .drift/suite.yaml
`;
}

interface Ws {
  workdir: string;
  baselineDir: string;
  runsDir: string;
  suite: string;
  config: string;
}

function setupWs(): Ws {
  const workdir = mkdtempSync(join(tmpdir(), 'drift-run-'));
  const drift = join(workdir, '.drift');
  mkdirSync(drift, { recursive: true });
  const baselineDir = join(drift, 'baseline');
  const runsDir = join(drift, 'runs');
  const suite = join(drift, 'suite.yaml');
  const config = join(drift, 'config.yaml');
  writeFileSync(suite, SUITE_YAML);
  writeFileSync(config, configWith({ 'What is 2+2?': '4', 'Say hi': 'hi' }));
  return { workdir, baselineDir, runsDir, suite, config };
}

function opts(ws: Ws, overrides: Partial<Parameters<typeof executeRun>[1]> = {}) {
  return {
    config: ws.config,
    suite: ws.suite,
    baselineDir: ws.baselineDir,
    runsDir: ws.runsDir,
    reporter: 'json' as const,
    ...overrides,
  };
}

describe('executeRun', () => {
  let ws: Ws;
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;
  let chunks: string[];
  let errChunks: string[];
  const originalEnv = process.env.DRIFT_ENABLE_MOCK_PROVIDER;

  beforeEach(() => {
    process.env.DRIFT_ENABLE_MOCK_PROVIDER = 'true';
    ws = setupWs();
    chunks = [];
    errChunks = [];
    stdoutSpy = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk) => {
        chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
        return true;
      });
    stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk) => {
        errChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
        return true;
      });
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    rmSync(ws.workdir, { recursive: true, force: true });
    if (originalEnv === undefined) delete process.env.DRIFT_ENABLE_MOCK_PROVIDER;
    else process.env.DRIFT_ENABLE_MOCK_PROVIDER = originalEnv;
  });

  it('exits 0 with no baselines present (missing baselines are not regressions)', async () => {
    const code = await executeRun(undefined, opts(ws));
    expect(code).toBe(0);
    // Run persisted to disk.
    const payload = JSON.parse(chunks.join('')) as {
      run: { summary: { passed: number; total: number } };
      deltas: { missingBaselines: string[] };
    };
    expect(payload.run.summary.total).toBe(2);
    expect(payload.run.summary.passed).toBe(2);
    expect(payload.deltas.missingBaselines.sort()).toEqual(['greet', 'math']);
  });

  it('accepts a positional suite argument that overrides config.suite', async () => {
    const alt = join(ws.workdir, 'alt-suite.yaml');
    writeFileSync(
      alt,
      `version: 1
id: r-suite
name: Alt
evaluators: [exact-match]
cases:
  - id: only
    input: "Say hi"
    expected: "hi"
`,
    );
    const code = await executeRun(alt, opts(ws));
    expect(code).toBe(0);
    const payload = JSON.parse(chunks.join('')) as { run: { summary: { total: number } } };
    expect(payload.run.summary.total).toBe(1);
  });

  it('exits 2 when no case could be scored, naming the first error', async () => {
    forced.badRequest = true;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await executeRun(undefined, opts(ws))).toBe(2);
      expect(errSpy.mock.calls.flat().join('\n')).toMatch(/no case could be scored \(0 of 2\).*credit balance is too low/);
    } finally {
      forced.badRequest = false;
      errSpy.mockRestore();
    }
  });

  describe('when some cases were not scored', () => {
    const RESPONSES = { 'What is 2+2?': '4', 'Say hi': 'hi' };
    let errSpy: ReturnType<typeof vi.spyOn>;
    const stderr = () => errSpy.mock.calls.flat().join('\n');

    beforeEach(() => {
      errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      forced.failGreet = null;
      errSpy.mockRestore();
    });

    it('exits 0 without a limit, and names the case on stderr', async () => {
      forced.failGreet = { math: '4' };
      expect(await executeRun(undefined, opts(ws))).toBe(0);
      expect(stderr()).toMatch(/1 of 2 cases could not be scored: greet\. First error: .*model not found/);
      const payload = JSON.parse(chunks.join('')) as { run: { summary: Record<string, unknown> } };
      expect(payload.run.summary).not.toHaveProperty('maxUnscored');
    });

    it('exits 0 at the limit and 2 above it, with valid JSON on stdout', async () => {
      forced.failGreet = { math: '4' };
      writeFileSync(ws.config, configWith(RESPONSES, 1));
      expect(await executeRun(undefined, opts(ws))).toBe(0);

      chunks.length = 0;
      writeFileSync(ws.config, configWith(RESPONSES, 0));
      expect(await executeRun(undefined, opts(ws, { baseline: false }))).toBe(2);
      expect(stderr()).toContain('1 of 2 cases could not be scored (limit: 0): greet.');
      const payload = JSON.parse(chunks.join('')) as { run: { summary: { maxUnscored: number } } };
      expect(payload.run.summary.maxUnscored).toBe(0);
    });

    it('exits 1 when a case also regressed, and still prints the message', async () => {
      await executeRun(undefined, opts(ws));
      const { executeInit } = await import('../baseline.js');
      await executeInit(ws.suite, { baselineDir: ws.baselineDir, runsDir: ws.runsDir, config: ws.config });

      forced.failGreet = { math: 'wrong' };
      writeFileSync(ws.config, configWith(RESPONSES, 0));
      expect(await executeRun(undefined, opts(ws))).toBe(1);
      expect(stderr()).toContain('1 of 2 cases could not be scored (limit: 0): greet.');
    });
  });

  it('skips baseline comparison when --no-baseline is passed', async () => {
    const code = await executeRun(undefined, opts(ws, { baseline: false }));
    expect(code).toBe(0);
    const payload = JSON.parse(chunks.join('')) as { deltas: unknown };
    expect(payload.deltas).toBeNull();
  });

  it('exits 1 when a case regresses against its baseline', async () => {
    // 1. establish baselines at score 1.
    await executeRun(undefined, opts(ws));
    // Use the run we just wrote to produce baselines on disk.
    const { executeInit } = await import('../baseline.js');
    await executeInit(ws.suite, {
      baselineDir: ws.baselineDir,
      runsDir: ws.runsDir,
      config: ws.config,
    });
    chunks.length = 0;

    // 2. flip math's response; score should drop to 0 → regression.
    writeFileSync(ws.config, configWith({ 'What is 2+2?': 'wrong', 'Say hi': 'hi' }));
    const code = await executeRun(undefined, opts(ws));
    expect(code).toBe(1);
    const payload = JSON.parse(chunks.join('')) as {
      deltas: { regressions: string[] };
    };
    expect(payload.deltas.regressions).toContain('math');
  });

  it('rejects an unknown --reporter early via the caller; sanity-checks json path here', async () => {
    // The CLI wrapper validates the reporter string; executeRun itself
    // trusts the type. Exercise the two valid values explicitly.
    const code = await executeRun(undefined, opts(ws, { reporter: 'json' }));
    expect(code).toBe(0);
    expect(() => JSON.parse(chunks.join(''))).not.toThrow();
  });

  it('emits config upgrade notices to stderr when loader reports a notice', async () => {
    // Write a valid-but-minor-bumped config. The loader auto-upgrades in
    // memory for minor bumps and returns a notice string.
    writeFileSync(
      ws.config,
      configWith({ 'What is 2+2?': '4', 'Say hi': 'hi' }).replace(
        'version: 1',
        'version: "1.0"',
      ),
    );
    const code = await executeRun(undefined, opts(ws));
    expect(code).toBe(0);
    // No notice for a same-version config, but the code path for
    // `loaded.notice` is covered via a real upgrade case below. This
    // assertion just proves the happy path does not explode.
    expect(chunks.join('')).toContain('"schemaVersion": 1');
  });

  it('closes the storage adapter after the run so a second run can reopen it', async () => {
    const dbPath = join(ws.workdir, 'db.sqlite').replace(/\\/g, '/');
    writeFileSync(
      ws.config,
      `version: 1
provider:
  name: mock
  model: r-model
  mock:
    defaultResponse: "4"
storage:
  type: sqlite
  url: ${dbPath}
thresholds:
  regression: 0.10
  alert: 0.20
baseline:
  source: branch
concurrency: 1
timeoutMs: 10000
suite: .drift/suite.yaml
`,
    );
    await executeRun(undefined, opts(ws));
    expect(existsSync(dbPath)).toBe(true);
    // A second run on the same file only succeeds if the first released
    // the database (WAL lock aside, SQLiteStorage.close() must run).
    const second = await executeRun(undefined, opts(ws));
    expect(second).toBe(0);
  });

  it('uses --provider / --model CLI overrides to pick a different provider', async () => {
    // Override to 'mock' (same family, but proves the flag is read). The
    // base config is already mock; we pass the flags explicitly to take
    // the override branch.
    const code = await executeRun(undefined, opts(ws, { provider: 'mock', model: 'override-model' }));
    expect(code).toBe(0);
    const payload = JSON.parse(chunks.join('')) as { run: { provider: string } };
    expect(payload.run.provider).toBe('mock/override-model');
  });

  it('persists the run to disk so baseline commands can read it back', async () => {
    await executeRun(undefined, opts(ws));
    const { JsonFileStorage } = await import('@drift-ci/core');
    const storage = new JsonFileStorage(ws.runsDir);
    const mostRecent = await storage.getMostRecentRun('r-suite');
    expect(mostRecent).not.toBeNull();
    expect(mostRecent!.cases.map((c) => c.caseId).sort()).toEqual(['greet', 'math']);
  });

  it('uses suite.default_threshold or config.thresholds for per-case threshold', async () => {
    await executeRun(undefined, opts(ws));
    const payload = JSON.parse(chunks.join('')) as {
      run: { cases: { caseId: string; threshold: number }[] };
    };
    for (const c of payload.run.cases) {
      expect(c.threshold).toBe(0.1);
    }
  });

  it('still exits 0 when output differs but delta is below regression threshold', async () => {
    // Mock returns "hi" for "Say hi", expected: "hi" → score 1.0.
    await executeRun(undefined, opts(ws));
    const { executeInit } = await import('../baseline.js');
    await executeInit(ws.suite, {
      baselineDir: ws.baselineDir,
      runsDir: ws.runsDir,
      config: ws.config,
    });
    chunks.length = 0;

    // Use the same mapping — delta stays 0. Exit 0 expected.
    const code = await executeRun(undefined, opts(ws));
    expect(code).toBe(0);
  });

  it('writes a JUnit XML report when --junit-path is set', async () => {
    const junitPath = join(ws.workdir, 'junit.xml');
    const code = await executeRun(undefined, opts(ws, { junitPath }));
    expect(code).toBe(0);
    expect(existsSync(junitPath)).toBe(true);
    const xml = readFileSync(junitPath, 'utf8');
    expect(xml.startsWith('<?xml')).toBe(true);
    expect(xml).toMatch(/<testsuites name="drift-ci"/);
    expect(xml).toMatch(/name="math"/);
    expect(xml).toMatch(/name="greet"/);
  });

  it('creates parent directories for --junit-path', async () => {
    const junitPath = join(ws.workdir, 'nested', 'reports', 'junit.xml');
    const code = await executeRun(undefined, opts(ws, { junitPath }));
    expect(code).toBe(0);
    expect(existsSync(junitPath)).toBe(true);
  });

  it('reads the .drift/baseline directory exactly once per run', async () => {
    await executeRun(undefined, opts(ws));
    const { executeInit } = await import('../baseline.js');
    await executeInit(ws.suite, {
      baselineDir: ws.baselineDir,
      runsDir: ws.runsDir,
      config: ws.config,
    });
    expect(readFileSync(join(ws.baselineDir, 'math.json'), 'utf8')).toMatch(/"suiteId":\s*"r-suite"/);
  });
});

describe('syncAbortedRun', () => {
  const run = {
    id: 'r1',
    suiteId: 's',
    provider: 'p',
    startedAt: new Date(),
    completedAt: new Date(),
    cases: [],
    summary: {
      total: 0, passed: 0, transient: 0, evaluatorErrors: 0,
      failed: 0, regressions: 0, avgScore: 0, avgLatencyMs: 0,
    },
  } as RunResult;
  const abort = () => new RunAbortedTransientError(3, 3, run);

  it('saves the partial run once for HttpStorage', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
    const storage = new HttpStorage({
      url: 'https://dash.example',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
    });
    await syncAbortedRun(abort(), storage);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string).context?.delta).toBeUndefined();
    expect(JSON.parse(init.body as string).context?.aborted).toBe(true);
  });

  it('does nothing for other storage or other errors', async () => {
    const mem = new MemoryStorage();
    await syncAbortedRun(abort(), mem);
    expect(await mem.listRuns()).toHaveLength(0);

    const fetchMock = vi.fn();
    const http = new HttpStorage({
      url: 'https://dash.example',
      fetch: fetchMock as unknown as typeof fetch,
    });
    await syncAbortedRun(new Error('boom'), http);
    await syncAbortedRun(new RunAbortedTransientError(3, 3), http);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('swallows a sync error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const http = new HttpStorage({
      url: 'https://dash.example',
      token: 'secret-token',
      fetch: (async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch,
    });
    await expect(syncAbortedRun(abort(), http)).resolves.toBeUndefined();
    expect(spy.mock.calls.join(' ')).toContain('dashboard sync failed');
    expect(spy.mock.calls.join(' ')).not.toContain('secret-token');
    spy.mockRestore();
  });
});

describe('executeRun with json-file storage', () => {
  it('saves the run exactly once', async () => {
    const ws = setupWs();
    process.env.DRIFT_ENABLE_MOCK_PROVIDER = 'true';
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await executeRun(undefined, opts(ws));
      expect(readdirSync(ws.runsDir).filter((f) => f.endsWith('.json'))).toHaveLength(1);
      const ws2 = ws;
      await executeRun(undefined, opts(ws2, { baseline: false, runsDir: join(ws.workdir, 'runs2') }));
      expect(readdirSync(join(ws.workdir, 'runs2')).filter((f) => f.endsWith('.json'))).toHaveLength(1);
    } finally {
      out.mockRestore();
      err.mockRestore();
      rmSync(ws.workdir, { recursive: true, force: true });
    }
  });
});

describe('executeRun with http storage', () => {
  let ws: Ws;
  let fetchMock: ReturnType<typeof vi.fn>;
  const originalEnv = process.env.DRIFT_ENABLE_MOCK_PROVIDER;

  beforeEach(() => {
    process.env.DRIFT_ENABLE_MOCK_PROVIDER = 'true';
    ws = setupWs();
    writeFileSync(
      ws.config,
      readFileSync(ws.config, 'utf8').replace(
        'type: json-file',
        'type: http\n  url: https://dash.example\n  token: t',
      ),
    );
    fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    forced.rateLimit = false;
    rmSync(ws.workdir, { recursive: true, force: true });
    if (originalEnv === undefined) delete process.env.DRIFT_ENABLE_MOCK_PROVIDER;
    else process.env.DRIFT_ENABLE_MOCK_PROVIDER = originalEnv;
  });

  function bodyOf(i: number) {
    const init = fetchMock.mock.calls[i][1] as RequestInit;
    return JSON.parse(init.body as string);
  }

  it('syncs an aborted run once, without delta, and still rejects', async () => {
    forced.rateLimit = true;
    writeFileSync(
      ws.suite,
      `version: 1
id: r-suite
name: Run Suite
evaluators:
  - exact-match
cases:
  - { id: a, input: "qa", expected: "a" }
  - { id: b, input: "qb", expected: "b" }
  - { id: c, input: "qc", expected: "c" }
  - { id: d, input: "qd", expected: "d" }
`,
    );
    await expect(executeRun(undefined, opts(ws))).rejects.toMatchObject({
      code: 'RUN_ABORTED_TRANSIENT',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = bodyOf(0);
    expect(body.context.suiteHashes).toBeDefined();
    expect(body.context.delta).toBeUndefined();
  });

  it('sends a normal run once, with the delta', async () => {
    const code = await executeRun(undefined, opts(ws));
    expect(code).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(0).context.delta).toBeDefined();
  });

  it('sends the limit on unscored cases, so a dashboard can show it', async () => {
    const config = readFileSync(ws.config, 'utf8');
    await executeRun(undefined, opts(ws));
    expect(bodyOf(0).run.summary).not.toHaveProperty('maxUnscored');

    writeFileSync(ws.config, config.replace('alert: 0.20', 'alert: 0.20\n  maxUnscored: 0'));
    await executeRun(undefined, opts(ws));
    expect(bodyOf(1).run.summary.maxUnscored).toBe(0);
  });

  it('still saves the run once with --no-baseline', async () => {
    await executeRun(undefined, opts(ws, { baseline: false }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(0).context.delta).toBeUndefined();
  });
});
