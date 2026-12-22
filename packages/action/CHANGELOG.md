# Changelog

## [1.12.0](https://github.com/Drift-CI/drift-ci/compare/v1.11.0...v1.12.0) (2026-12-22)


### Features

* fail a run when more cases than `max-unscored` (`thresholds.maxUnscored`) can't be scored ([0d3c916](https://github.com/Drift-CI/drift-ci/commit/0d3c9169206fa9c5256082544e2ca9da82557a7a))


### Bug Fixes

* **action:** don't show a green row in the PR comment for a case that failed authentication ([0d3c916](https://github.com/Drift-CI/drift-ci/commit/0d3c9169206fa9c5256082544e2ca9da82557a7a))
* **action:** stop with an error when `threshold` isn't a number from 0 to 1, instead of switching the regression check off. Values such as `10%` or `10` meant the check could never fail. Values such as `0.1%` or `0,1` were read as 0.1 and 0. Workflows with any of these now fail until the value is corrected ([0d3c916](https://github.com/Drift-CI/drift-ci/commit/0d3c9169206fa9c5256082544e2ca9da82557a7a))
* keep API keys out of the provider error shown when cases can't be scored ([0d3c916](https://github.com/Drift-CI/drift-ci/commit/0d3c9169206fa9c5256082544e2ca9da82557a7a))

## [1.11.0](https://github.com/Drift-CI/drift-ci/compare/v1.10.0...v1.11.0) (2026-12-22)


### Features

* tool-call traces become multi-step cases ([#218](https://github.com/Drift-CI/drift-ci/issues/218)) ([1ffeaa8](https://github.com/Drift-CI/drift-ci/commit/1ffeaa82a4cb7f874103b72b6c3a037c8ce1404d))


### Bug Fixes

* **core:** appending cases leaves the rest of the suite untouched ([#220](https://github.com/Drift-CI/drift-ci/issues/220)) ([5e1148d](https://github.com/Drift-CI/drift-ci/commit/5e1148dc3357024868ad219cd218cb9457999400))
* **core:** baseline $schema points at drift-ci.com ([#213](https://github.com/Drift-CI/drift-ci/issues/213)) ([c83818d](https://github.com/Drift-CI/drift-ci/commit/c83818da11bd8125771c899ed48ccdc05608bf2e))
* **core:** fail runs where no case could be scored ([#239](https://github.com/Drift-CI/drift-ci/issues/239)) ([53a657f](https://github.com/Drift-CI/drift-ci/commit/53a657f57fba1d9f67e8097cdf44960ee072d42a))
* **deps:** clear security advisories and update openai, vite, vitest, turbo ([#235](https://github.com/Drift-CI/drift-ci/issues/235)) ([e6692b6](https://github.com/Drift-CI/drift-ci/commit/e6692b6b9759532b31a843fc9420a87faaca5605))

## [1.10.0](https://github.com/Drift-CI/drift-ci/compare/v1.9.1...v1.10.0) (2026-11-17)


### Features

* **core:** appendCasesToSuite shared by drift-ci import and drift-ci.com ([#206](https://github.com/Drift-CI/drift-ci/issues/206)) ([dd054cb](https://github.com/Drift-CI/drift-ci/commit/dd054cb2de793a825441a2a03053fb8cadf9b9fa))
* **core:** multi-step tool cases with scripted tool results ([#211](https://github.com/Drift-CI/drift-ci/issues/211)) ([b0d8429](https://github.com/Drift-CI/drift-ci/commit/b0d8429a4d39ae40e17b57771993555a7da3a948))


### Bug Fixes

* **core:** scan private-key blocks in one pass ([#205](https://github.com/Drift-CI/drift-ci/issues/205)) ([f86fc1c](https://github.com/Drift-CI/drift-ci/commit/f86fc1ccaf9b688bed349965f418d45560dcf548))

## [1.9.1](https://github.com/Drift-CI/drift-ci/compare/v1.9.0...v1.9.1) (2026-11-17)


### Bug Fixes

* **core:** make secret redaction linear-time on crafted input ([#202](https://github.com/Drift-CI/drift-ci/issues/202)) ([1c42e25](https://github.com/Drift-CI/drift-ci/commit/1c42e2512e0b0bff86906f5d2623b52552eb41c7))

## [1.9.0](https://github.com/Drift-CI/drift-ci/compare/v1.8.0...v1.9.0) (2026-11-16)


### Features

* **core:** faithfulness evaluator and case context for RAG ([#194](https://github.com/Drift-CI/drift-ci/issues/194)) ([d07b1d9](https://github.com/Drift-CI/drift-ci/commit/d07b1d9a67e35d98b5847014173dba2069314020))
* **core:** tool definitions, provider tool calls and the tool-call evaluator ([#197](https://github.com/Drift-CI/drift-ci/issues/197)) ([1b1404e](https://github.com/Drift-CI/drift-ci/commit/1b1404eae4f2805e86708902818a00f52649c8f1))
* drift-ci import turns production chat traces into test cases ([#189](https://github.com/Drift-CI/drift-ci/issues/189)) ([6fe5d18](https://github.com/Drift-CI/drift-ci/commit/6fe5d189b6fb1fa3836c416312a1afb5e9e97cf3))


### Bug Fixes

* **core:** redact current OpenAI keys and GitHub and Slack tokens ([#193](https://github.com/Drift-CI/drift-ci/issues/193)) ([38514c0](https://github.com/Drift-CI/drift-ci/commit/38514c08827bd24fdfe8518b3b307de87058eb52))

## [1.8.0](https://github.com/Drift-CI/drift-ci/compare/v1.7.1...v1.8.0) (2026-11-16)


### Features

* **action:** show baselines changed in this PR in the comment ([#187](https://github.com/Drift-CI/drift-ci/issues/187)) ([7b44972](https://github.com/Drift-CI/drift-ci/commit/7b449725b9195bf4aa576debc5f6803019d71a16))

## [1.7.1](https://github.com/Drift-CI/drift-ci/compare/v1.7.0...v1.7.1) (2026-11-12)


### Bug Fixes

* **deps:** bump @anthropic-ai/bedrock-sdk to 0.36 (clears fast-xml-parser alert) ([#179](https://github.com/Drift-CI/drift-ci/issues/179)) ([060b447](https://github.com/Drift-CI/drift-ci/commit/060b447825bdf2c0822c0b8938b853fe8e17fe55))

## [1.7.0](https://github.com/Drift-CI/drift-ci/compare/v1.6.0...v1.7.0) (2026-11-09)


### Features

* repeated sampling — run cases N times, score the median ([#168](https://github.com/Drift-CI/drift-ci/issues/168)) ([44db714](https://github.com/Drift-CI/drift-ci/commit/44db7145fcf9660b45645b2b3a2cc11d21160081))

## [1.6.0](https://github.com/Drift-CI/drift-ci/compare/v1.5.0...v1.6.0) (2026-11-09)


### Features

* git/PR context and aborted flag on dashboard sync ([#163](https://github.com/Drift-CI/drift-ci/issues/163)) ([3e1c543](https://github.com/Drift-CI/drift-ci/commit/3e1c543074a4fd36ea1874792c2e95c803acc82c))

## [1.5.0](https://github.com/Drift-CI/drift-ci/compare/v1.4.1...v1.5.0) (2026-11-09)


### Features

* **core:** add contains evaluator ([#154](https://github.com/Drift-CI/drift-ci/issues/154)) ([79ac01b](https://github.com/Drift-CI/drift-ci/commit/79ac01b3f046dd91d875fe3196b464e55699eb09))

## [1.4.1](https://github.com/Drift-CI/drift-ci/compare/v1.4.0...v1.4.1) (2026-11-07)


### Bug Fixes

* **action:** correct baseline accept command in PR comment ([13fe99b](https://github.com/Drift-CI/drift-ci/commit/13fe99b1cae865526457533234112d9a2907dd59))
* **action:** correct baseline accept command in PR comment ([5d82f89](https://github.com/Drift-CI/drift-ci/commit/5d82f899c84648fb7491a7be9de8704c466ec9c8))

## [1.4.0](https://github.com/Drift-CI/drift-ci/compare/v1.3.1...v1.4.0) (2026-11-03)


### Features

* **action:** sync runs aborted for transient errors to the dashboard ([e17f73a](https://github.com/Drift-CI/drift-ci/commit/e17f73a9807cb169459385c01d991b6fab67d9b3))
* sync runs aborted for transient errors ([dd8bb05](https://github.com/Drift-CI/drift-ci/commit/dd8bb05c01c7ecec01bc4cdb02e93190b41742cb))


### Bug Fixes

* **action,cli:** harden aborted-run sync ([6f0d2c6](https://github.com/Drift-CI/drift-ci/commit/6f0d2c6d4f3091069f58e81bf6c81ddc48bc0522))

## [1.3.1](https://github.com/Drift-CI/drift-ci/compare/v1.3.0...v1.3.1) (2026-11-02)


### Bug Fixes

* **action:** action.yml invalid YAML in 1.3.0 ([272de64](https://github.com/Drift-CI/drift-ci/commit/272de64af1af0c9ce026687536713f94f48e3c0a))
* **action:** quote dashboard-token description so action.yml parses ([dfffd84](https://github.com/Drift-CI/drift-ci/commit/dfffd84435f15f3588e39a6543110cf991070ae2))

## [1.3.0](https://github.com/Drift-CI/drift-ci/compare/v1.2.1...v1.3.0) (2026-11-02)


### Features

* **action:** keyless dashboard sync via GitHub OIDC ([9499cb0](https://github.com/Drift-CI/drift-ci/commit/9499cb0518529027c17ec316624bf63b62289154))
* **action:** keyless dashboard sync via GitHub OIDC ([99c7b3b](https://github.com/Drift-CI/drift-ci/commit/99c7b3bff35298e91b352fc9afce30ad940a991a))

## [1.2.1](https://github.com/Drift-CI/drift-ci/compare/v1.2.0...v1.2.1) (2026-11-01)


### Bug Fixes

* **deps:** patch Dependabot security alerts and judge-fence ReDoS ([6246242](https://github.com/Drift-CI/drift-ci/commit/6246242e9aaa168a4289ff5d096e0b9cc0a201f7))
* **deps:** patch Dependabot security alerts and judge-fence ReDoS ([abb8f1e](https://github.com/Drift-CI/drift-ci/commit/abb8f1e5249e2723fa603335cb0714cea537e80f))

## [1.2.0](https://github.com/Drift-CI/drift-ci/compare/v1.1.5...v1.2.0) (2026-11-01)


### Features

* **action:** upload regression verdicts with each run ([1572113](https://github.com/Drift-CI/drift-ci/commit/157211330e345f85fbd23b555a912141bac1e45c))
* send regression verdicts on ingest (context.delta) ([d5c0e60](https://github.com/Drift-CI/drift-ci/commit/d5c0e60c375d513ecd175576b374321d81b635c7))

## [1.1.5](https://github.com/Drift-CI/drift-ci/compare/v1.1.4...v1.1.5) (2026-06-16)


### Bug Fixes

* **core:** stale-judge cases are not regressions ([#84](https://github.com/Drift-CI/drift-ci/issues/84)) ([aee323a](https://github.com/Drift-CI/drift-ci/commit/aee323a1f58b93e19839be7303ecc8b9a2dd928c))

## [1.1.4](https://github.com/Drift-CI/drift-ci/compare/v1.1.3...v1.1.4) (2026-06-15)


### Bug Fixes

* **action:** pass api-key to the judge provider ([#82](https://github.com/Drift-CI/drift-ci/issues/82)) ([9a5168d](https://github.com/Drift-CI/drift-ci/commit/9a5168dd5bae4dc829c27968cdd77be96182af45))

## [1.1.3](https://github.com/Drift-CI/drift-ci/compare/v1.1.2...v1.1.3) (2026-06-15)


### Bug Fixes

* **core:** resolve a judge for per-case and rubric-checklist evaluators ([d13a33e](https://github.com/Drift-CI/drift-ci/commit/d13a33e716694d1d41b8630c9d5413a4c682bb58))
* judge resolution, temperature on claude-4.7+, judge-JSON fences, Node 24 ([02bda41](https://github.com/Drift-CI/drift-ci/commit/02bda41530903966d169646f79e5ec1f889090c3))

## [1.1.2](https://github.com/Drift-CI/drift-ci/compare/v1.1.1...v1.1.2) (2026-06-12)


### Bug Fixes

* address high-severity CodeQL code-scanning alerts ([#63](https://github.com/Drift-CI/drift-ci/issues/63)) ([f0f5a64](https://github.com/Drift-CI/drift-ci/commit/f0f5a649a544cdb6d5da76ba11aec8ba8d4a5c2f))
* **deps:** resolve Dependabot security alerts ([#58](https://github.com/Drift-CI/drift-ci/issues/58)) ([30f3296](https://github.com/Drift-CI/drift-ci/commit/30f3296412a9ba2e2eb3f7592b9e9c7df43baf61))

## [1.1.1](https://github.com/Drift-CI/drift-ci/compare/v1.1.0...v1.1.1) (2026-06-12)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @drift-ci/core bumped to 1.1.1

## [1.1.0](https://github.com/Drift-CI/drift-ci/compare/v1.0.3...v1.1.0) (2026-06-11)


### Features

* initial public release of drift-ci ([bcb86ec](https://github.com/Drift-CI/drift-ci/commit/bcb86ec482a93948b772824d101649343186ae6d))


### Bug Fixes

* **action:** document the root action.yml location ([146e86b](https://github.com/Drift-CI/drift-ci/commit/146e86b2f652858242d55efa0fffc837f28fb8ba))
* **core:** bump openai SDK to v6.42.0 ([#27](https://github.com/Drift-CI/drift-ci/issues/27)) ([3898073](https://github.com/Drift-CI/drift-ci/commit/389807379f0ee572048830142fe96f9df967436e))
* **deps:** bump js-yaml, p-limit, better-sqlite3 (runtime-prod subset) ([03ceda9](https://github.com/Drift-CI/drift-ci/commit/03ceda904d27297ac8c89d48c65b1a710a1a1700))

## [1.0.3](https://github.com/Drift-CI/drift-ci/compare/v1.0.2...v1.0.3) (2026-06-11)


### Bug Fixes

* **deps:** bump js-yaml, p-limit, better-sqlite3 (runtime-prod subset) ([03ceda9](https://github.com/Drift-CI/drift-ci/commit/03ceda904d27297ac8c89d48c65b1a710a1a1700))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @drift-ci/core bumped to 1.0.2

## [1.0.2](https://github.com/Drift-CI/drift-ci/compare/v1.0.1...v1.0.2) (2026-06-11)


### Bug Fixes

* **core:** bump openai SDK to v6.42.0 ([#27](https://github.com/Drift-CI/drift-ci/issues/27)) ([3898073](https://github.com/Drift-CI/drift-ci/commit/389807379f0ee572048830142fe96f9df967436e))

## [1.0.1](https://github.com/Drift-CI/drift-ci/compare/v1.0.0...v1.0.1) (2026-06-11)


### Bug Fixes

* **action:** document the root action.yml location ([146e86b](https://github.com/Drift-CI/drift-ci/commit/146e86b2f652858242d55efa0fffc837f28fb8ba))

## [1.0.0](https://github.com/Drift-CI/drift-ci/compare/v0.1.0...v1.0.0) (2026-06-11)


### Features

* initial public release of drift-ci ([bcb86ec](https://github.com/Drift-CI/drift-ci/commit/bcb86ec482a93948b772824d101649343186ae6d))
