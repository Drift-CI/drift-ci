# drift-ci GitHub Action

Behaviour regression testing for LLM applications, as a merge-blocking
check. The action runs your `.drift/suite.yaml` against the configured
provider on every pull request, compares scores to the committed
baseline, and posts a rich PR comment with a per-case diff.

**Runtime:** native JavaScript (no Docker). Bundled via `@vercel/ncc` and
shipped as `dist/index.js` inside this package. The action's metadata
(`action.yml`) lives at the **repository root** — GitHub Marketplace and
the `Drift-CI/drift-ci@v1` reference only resolve a root `action.yml` — with
its `runs.main` pointing back at `packages/action/dist/index.js`.

## Quick start

```yaml
# .github/workflows/drift.yml
name: drift-ci

on:
  pull_request:
    paths:
      - '.drift/**'
      - 'src/prompts/**'
      - 'src/lib/llm/**'

permissions:
  pull-requests: write     # needed for the PR comment
  contents: read

jobs:
  drift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0   # needed for baseline-source: main + base-ref diff

      - uses: actions/cache@v4
        with:
          path: ~/.cache/huggingface
          key: drift-ci-embeddings-all-MiniLM-L6-v2-v1

      - uses: Drift-CI/drift-ci@v1
        with:
          provider: anthropic
          api-key: ${{ secrets.ANTHROPIC_API_KEY }}
          threshold: '0.10'
          baseline-source: branch
          post-comment: 'true'
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

## Keyless dashboard sync (drift-ci.com)

Connect your repo to drift-ci.com through the GitHub App and the Action authenticates with GitHub OIDC: no `DRIFT_PROJECT_TOKEN` secret to create or rotate. Just grant the job `id-token: write` and set `dashboard-url`:

```yaml
permissions:
  contents: read
  pull-requests: write
  id-token: write      # lets the Action request a GitHub OIDC token
steps:
  - uses: actions/checkout@v6
  - uses: Drift-CI/drift-ci@v1
    with:
      provider: anthropic
      api-key: ${{ secrets.ANTHROPIC_API_KEY }}
      dashboard-url: https://drift-ci.com
    env:
      GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

The OIDC token's audience is the origin of `dashboard-url`. If `dashboard-token` is set it always takes precedence, so token-based setups (other dashboards, self-hosted) are unchanged:

```yaml
      dashboard-url: https://drift.example.com
      dashboard-token: ${{ secrets.DRIFT_PROJECT_TOKEN }}
```

## Inputs

| Input              | Default              | Notes |
| ------------------ | -------------------- | ----- |
| `suite`            | `.drift/suite.yaml`  | Path to the suite YAML. |
| `config`           | `.drift/config.yaml` | Path to the drift-ci config. |
| `provider`         | _required_           | `anthropic` \| `openai` \| `azure` \| `bedrock` \| `google` \| `vertex` \| `ollama`. |
| `api-key`          | —                    | Provider API key. Omit for `ollama` local or mock. |
| `model`            | — (from config)      | Override model name. |
| `threshold`        | — (from config)      | Regression threshold, a number from 0.0 to 1.0. Anything else, such as `10%`, stops the action with an error. |
| `max-unscored`     | — (from config)      | Fail if more cases than this can't be scored. `0` means every case must be scored. No limit by default. |
| `baseline-source`  | `branch`             | `branch` (PR head) or `main` (origin/main). |
| `fail-on-regression` | `true`             | Exit non-zero if any case regressed. |
| `post-comment`     | `true`               | Post / update a PR comment via `GITHUB_TOKEN`. |
| `dashboard-url` / `dashboard-token` | — | Sync results to a dashboard. `dashboard-token` is optional on drift-ci.com with the GitHub App (keyless, see above). |

## Outputs

| Output             | Description |
| ------------------ | ----------- |
| `regression-count` | Number of regressions detected. |
| `avg-score`        | Average score across all cases. |
| `run-id`           | UUID for this run (for dashboard lookup). |
| `baseline-changed` | `true` if this PR modifies any `.drift/baseline/` files. |
| `junit-path`       | Absolute path to `$RUNNER_TEMP/drift-junit.xml`. |

### Exposing JUnit to downstream steps

```yaml
      - uses: Drift-CI/drift-ci@v1
        id: drift
        with:
          provider: anthropic
          api-key: ${{ secrets.ANTHROPIC_API_KEY }}

      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: drift-junit
          path: ${{ steps.drift.outputs.junit-path }}
```

## `baseline-source: main` — comparing against origin/main

By default the action uses the baseline committed on the PR branch. This
is ideal for reviewing intentional behaviour changes: the developer runs
`npx @drift-ci/cli baseline accept <suite> --cases <ids>` (or `--all`) locally, commits the new baseline in the same
PR, and the action compares the PR's new scores against the PR's own
updated baseline (so the check stays green).

Setting `baseline-source: main` instead materialises
`.drift/baseline/` from `origin/main` and compares against that. This
is useful for gate workflows where you want to catch *any* score drop
vs. `main`, even when a PR is also committing baseline updates.

`fetch-depth: 0` on `actions/checkout` is required so `git fetch origin
main --depth=1` can resolve from a shallow clone.

### Baselines changed in this PR

When a PR changes files under `.drift/baseline/`, the PR comment gains a
**Baselines changed in this PR** section so reviewers can see what they are
approving: for each case, the old and new baseline score, and a line diff of
the old and new stored output. Lowered baselines are flagged with a warning,
since lowering a baseline accepts worse behaviour as the new normal. Baselines
that were only re-captured (same score and output) are counted, not listed.
Long diffs are truncated to keep the comment within GitHub's size limit.

The section is display only and works with either `baseline-source`. It reads
the base branch version with `git show` against the merge base, so it needs
`fetch-depth: 0` (already required above). If git cannot read the base branch,
the section is omitted and a warning is logged; the check is never failed
because of it.

## Fork pull requests

GitHub does **not** pass repository secrets to workflows triggered by
`pull_request` events from forks — by design. Without secrets the
provider call will fail, so drift-ci skips cleanly on fork PRs and
posts an explanatory comment instead of blocking the check.

If you want drift-ci to run against fork PRs that you've reviewed as
safe, apply a `safe-to-run-llm-tests` label on the PR and use the
split-workflow pattern below. **Do not skip the label check** — without
it a malicious fork can exfiltrate your API keys.

```yaml
# .github/workflows/drift-fork.yml
name: drift-ci (fork, gated)

on:
  pull_request_target:
    types: [labeled, synchronize]
    branches: [main]

permissions:
  pull-requests: write
  contents: read

jobs:
  gated-drift:
    # Only run when a maintainer has applied the label to *this* PR.
    if: >
      github.event_name == 'pull_request_target' &&
      contains(github.event.pull_request.labels.*.name, 'safe-to-run-llm-tests')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          # Check out the fork's head SHA, not the base — we want to test
          # the contributor's code. The label gate is what makes this safe.
          ref: ${{ github.event.pull_request.head.sha }}
          repository: ${{ github.event.pull_request.head.repo.full_name }}
          fetch-depth: 0

      - uses: Drift-CI/drift-ci@v1
        with:
          provider: anthropic
          api-key: ${{ secrets.ANTHROPIC_API_KEY }}
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Scope the provider's API key with a low cost ceiling and a rate limit —
a bad commit in a forked PR shouldn't be able to drain your monthly
budget.

## Permissions

- `pull-requests: write` — required when `post-comment: true`.
- `contents: read` — required always.
- `GITHUB_TOKEN` must be exposed as an env var for the octokit client.
  Actions set it automatically under `secrets.GITHUB_TOKEN`; pass it
  through with `env: GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}`.

## Exit codes

- `0` — clean run, or intentionally skipped (fork without key).
- `1` — the step failed, and its error message says why:
  - One or more cases regressed beyond `threshold`. Controlled by
    `fail-on-regression`; the reasons below fail the step whatever it says.
  - The run was aborted because too many provider calls failed
    (`max(3, 20%)` of cases). The provider is having problems; it doesn't
    mean your prompts got worse.
  - **No case could be scored**, for example because of a bad API key or an
    account with no credit. Nothing was tested, so a green check would be
    misleading.
  - More cases than `max-unscored` couldn't be scored.
  - The config or the suite isn't valid, or an input such as `threshold`
    isn't.

By default the step passes, with a warning that names the cases, when only
**some** cases can't be scored, for example because the judge model was
retired. To fail it instead, set a limit with `max-unscored`, or with
`thresholds.maxUnscored` in `.drift/config.yaml`. The input overrides the
config, so a nightly workflow can be stricter than your pull requests. Both
need version 1.12.0 or later; older versions ignore them.

## Invariants worth knowing

- **Baselines are git-committed JSON files.** There is no "promote"
  endpoint — accept locally, commit, review as code.
- **The action never imports `better-sqlite3`.** Storage is in-memory
  only; the SQLite adapter is CLI-only by design.
- **The `mock` provider is disabled.** Production builds refuse to
  instantiate it (`DRIFT_ENABLE_MOCK_PROVIDER` is never set inside the
  action).
- **Transient provider errors are not regressions.** See the exit
  codes above.

## Development

From the repo root:

```bash
pnpm install
pnpm --filter @drift-ci/action build      # rebuild dist/index.js
pnpm --filter @drift-ci/action test       # unit tests
pnpm --filter @drift-ci/action test:coverage
```

The committed `dist/` artifact is what GitHub executes, so every PR
that touches `packages/action/src/**` must also refresh `dist/`. CI
enforces this via the `check-action-bundle` job.
