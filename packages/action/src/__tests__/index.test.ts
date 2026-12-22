import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runAction = vi.hoisted(() => vi.fn());
const setFailed = vi.hoisted(() => vi.fn());

vi.mock('../run-action.js', () => ({ runAction }));
vi.mock('@actions/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@actions/core')>()),
  setFailed,
}));

/** Runs the Action's entry point with these inputs, given the way the runner gives them. */
async function start(inputs: Record<string, string>) {
  const defaults = { provider: 'mock', 'fail-on-regression': 'true', 'post-comment': 'false' };
  for (const [name, value] of Object.entries({ ...defaults, ...inputs })) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
  await import('../index.js');
}

describe('Action entry point', () => {
  let exit: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    runAction.mockReset().mockResolvedValue(undefined);
    setFailed.mockReset();
    vi.stubEnv('GITHUB_EVENT_PATH', '');
    exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    exit.mockRestore();
    vi.unstubAllEnvs();
  });

  it('passes threshold and max-unscored to the run', async () => {
    await start({ threshold: '0.2', 'max-unscored': '0' });
    await vi.waitFor(() => expect(runAction).toHaveBeenCalledOnce());
    expect(runAction.mock.calls[0]![0]).toMatchObject({ threshold: 0.2, maxUnscored: 0 });
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('leaves both unset when neither is given, so the config decides', async () => {
    await start({ threshold: '', 'max-unscored': '' });
    await vi.waitFor(() => expect(runAction).toHaveBeenCalledOnce());
    expect(runAction.mock.calls[0]![0]).toMatchObject({ threshold: undefined, maxUnscored: undefined });
  });

  it.each([
    ['threshold', '10%', 'threshold must be a number from 0 to 1; got "10%"'],
    ['max-unscored', '-1', 'max-unscored must be a whole number of 0 or more; got "-1"'],
  ])('fails the check without running when %s is %j', async (name, value, message) => {
    await start({ [name]: value });
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(setFailed).toHaveBeenCalledWith(message);
    expect(runAction).not.toHaveBeenCalled();
  });
});
