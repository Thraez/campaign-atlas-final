# Keeping tests useful and fast

**Labels:** **[E]** published study or measurement · **[C]** one organisation's experience · **[D]** tool documentation · **[O]** expert opinion · **[I]** my inference for this project, not tested.
Pages were read through a summarising tool; check wording before quoting.

## 1. What runs when

- **[C]** Google runs only fast, reliable tests before submit (mostly small tests of the changed project), then all affected tests afterwards; batched changes are split apart to find the culprit ([SWE at Google, ch. 23](https://abseil.io/resources/swe-book/html/ch23.html)).
- **[C]** A Microsoft team sets limits: fastest unit tests average under 60 ms, the next level under 400 ms, none over 2 s. It runs 60,000 unit tests in under 6 minutes ([Microsoft](https://learn.microsoft.com/en-us/devops/develop/shift-left-make-testing-fast-reliable)).
- **[O]** A commit build should finish within ten minutes; slower tests go to a second stage ([Fowler](https://martinfowler.com/articles/continuousIntegration.html)).
- **[C]** Selecting tests can work: Meta's model runs about a third of the dependent tests and catches over 99.9% of bad changes ([Meta](https://engineering.fb.com/2018/11/21/developer-tools/predictive-test-selection/)). That needs a large failure history. Simpler selection is only as good as its dependency map and can miss data files ([Fowler site, test impact analysis](https://martinfowler.com/articles/rise-test-impact-analysis.html)).
- **[D]** `vitest related` follows static imports, not dynamic ones; `--changed` runs the whole suite only when a changed file matches `forceRerunTriggers` (by default package.json and config files) ([CLI](https://vitest.dev/guide/cli), [triggers](https://vitest.dev/config/forcereruntriggers)).

**Difference:** Google and Fowler run some tests before submit; this project's new commit step runs none.

**For this project [I]:**

| Moment               | Run                                                                | Budget (proposed) |
| -------------------- | ------------------------------------------------------------------ | ----------------- |
| Editing              | The one or few test files for the change (`vitest run <file>`)     | under 30 s        |
| Commit               | Types, lint, format (as now)                                       | under 1 min       |
| Branches joined      | Full suite, one run at a time on the PC                            | under 10 min      |
| Before merge to main | Full gate, including hidden-content tests against the built output | under 15 min      |
| Weekly               | Shuffled order, slowest-test list, flaky review                    | no limit          |

- Let each agent run its own targeted tests before handing over. Otherwise a join collects many faults at once.
- Add the data folders that tests read to `forceRerunTriggers`, and never rely on selection for hidden-content tests.
- Consider running the hidden-content group at every commit if it takes well under a minute.

## 2. What makes a test worth keeping

- **[O]** Beck lists 12 properties, among them fast, deterministic, isolated, specific, predictive, "behavioural" (fails when behaviour changes) and "structure-insensitive" (does not fail when only code layout changes) ([Test Desiderata](https://testdesiderata.com/)).
- **[C]** Google: test behaviour through public interfaces, check resulting state rather than calls, and expect existing tests to change only when requirements change ([ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)). Test what you do not want broken ([ch. 11](https://abseil.io/resources/swe-book/html/ch11.html)).
- **[O]** "The more your tests resemble the way your software is used, the more confidence they can give you" ([Testing Library](https://testing-library.com/docs/guiding-principles)). Dodds favours integration tests and less mocking ([Write tests](https://kentcdodds.com/blog/write-tests)).
- **Disagreement:** pyramid (Google suggests about 80/15/5) versus Dodds's integration-heavy view. Fowler says much of this is people meaning different things by "unit"; what matters is clear, fast, reliable tests that fail only for useful reasons ([test shapes](https://martinfowler.com/articles/2021-test-shapes.html)).

**Finding weak or duplicate tests**

- **Coverage.** **[E]** Once suite size is controlled, coverage correlates only low to moderately with finding faults ([Inozemtseva & Holmes](https://cs.ubc.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf); read via search excerpt). **[E]** On 18 projects, removing tests that added no new statement coverage shrank suites 62.9% on average but lost up to 20.5% of detected injected faults ("mutants") ([Shi et al.](https://mir.cs.illinois.edu/gyori/pubs/fse14reduction.pdf)). Earlier studies disagree on the size of the loss. Overlap marks a candidate, never a verdict.
- **Mutation testing.** Deliberately break code and see whether a test fails. **[C]** Google does it only on changed lines in review; at first about 85% of reported mutants were judged not worth acting on, and filtering raised the useful share to 89% ([paper](https://arxiv.org/html/2102.11378)). **[D]** For StrykerJS, incremental mode misses changes outside mutated and test files ([docs](https://stryker-mutator.io/docs/stryker-js/incremental/)), and its Vitest runner page is unclear whether your forks pool is supported ([runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)).
- **Never fails.** I found no good evidence that such a test is useless. A guard against a rare, serious leak should almost never fail.
- **Deleting.** **[C]** A Microsoft team removed 27,000 old functional tests over about two and a half years, rewriting some at a lower level and deleting many as not useful ([source](https://learn.microsoft.com/en-us/devops/develop/shift-left-make-testing-fast-reliable)).

**For this project [I]:** Delete or merge a test only if you can say which behaviour it guards and name the test that still guards it, or that the behaviour is gone. Rewrite it if it breaks on refactors. For a suspect pair, break the code on purpose and see which tests fail. Run mutation testing on a few high-risk modules (above all the hidden-content filter), not on everything.

## 3. What makes suites slow

- **[C]** Booting large parts of the system, large data, and fixed sleeps; poll for the condition instead ([ch. 11](https://abseil.io/resources/swe-book/html/ch11.html)).
- **[D]** Vitest reports transform, setup, import, environment and tests; look there first. `experimental.importDurations` lists slow imports, and importing around "barrel" index files can cut much loading ([profiling](https://vitest.dev/guide/profiling-test-performance)).
- **[D]** By default each file gets a fresh process: safest, slowest. jsdom costs roughly 200–500 ms each time it is created, happy-dom 90–200 ms ([performance](https://vitest.dev/guide/improving-performance)).
- **[D]** `isolate: false` can be applied to one project only. It is unsafe where tests change module state, stub globals or environment, patch prototypes, add process listeners or need fresh mocks; compare shuffled runs ([recipe](https://vitest.dev/guide/recipes/disable-isolation)).
- **[D]** Other options: `vmThreads` (fresh window per file, some `instanceof` and memory problems), `threads`, a transform cache, `NODE_COMPILE_CACHE`, and sharding, which splits files. `vitest doctor` measures alternatives (check your version has it) ([performance](https://vitest.dev/guide/improving-performance)).
- **[D]** Run mode uses all cores but one ([maxWorkers](https://vitest.dev/config/maxworkers)). `test.concurrent` helps only tests that wait ([parallelism](https://vitest.dev/guide/parallelism)).
- **[D]** Browser mode is more faithful than jsdom but slower to start ([why](https://vitest.dev/guide/browser/why)).

**For this project, in order [I]:**

1. Read the phase times and the 20 slowest files.
2. Split into two projects: pure logic in `node`, screens in `jsdom`. This needs no change in isolation.
3. Try `isolate: false` on the logic project only, after repeated shuffled runs.
4. Replace spawned processes and repeated builds with direct function calls; keep a few real end-to-end checks. Share one read-only build output between tests that need it.
5. Try happy-dom only per project and compare results; Leaflet may behave differently.
6. Cap workers. Two agents each using 15 workers on 16 threads and 15 GB will starve each other. Allow one full run at a time (a lock file) and give targeted runs a small cap such as 4.

## 4. Flaky tests and timeouts

- **[C]** Google reports about 0.15% flaky results and says tests lose value as this nears 1% ([ch. 11](https://abseil.io/resources/swe-book/html/ch11.html)). It uses retries, removes some flaky tests from presubmit, and labels likely flakes statistically ([ch. 23](https://abseil.io/resources/swe-book/html/ch23.html)). Larger tests are flakier ([ch. 14](https://abseil.io/resources/swe-book/html/ch14.html)).
- **[O]** Fowler: quarantine flaky tests, but cap it (for example 8 tests or one week) and fix causes: shared state, async waits, clocks, remote services, leaks ([article](https://martinfowler.com/articles/nonDeterminism.html)).
- **[E]** On Chromium, methods that predicted which tests were flaky would have missed about 76% of regression faults, because flaky tests also caught real bugs ([Haben et al.](https://arxiv.org/abs/2302.10594)). This concerns dismissing failures, not isolated re-runs.
- **[D]** Vitest's defaults are 5 s per test and 10 s per hook; retries are off and can be limited to matching error messages ([CLI](https://vitest.dev/guide/cli)).

**Is re-running a failed file alone sound?** I found no study of it. **[I]** It is useful for diagnosis, not as a verdict. A pass alone can hide: dependence on test order or leftover files; two files colliding on a port, temp path or cache; a real race that only shows under load; a slow path that really got slower; and an intermittent product bug that happened to pass.

**Rule for this project [I]:** treat "failed, then passed alone" as **flaky, not green**. Log file, test, error and date. Allow it to pass the gate only if the error was a timeout, never for an assertion failure and never for hidden-content tests. Three entries, or one week, means fix it. For load timeouts, first reduce parallel work, then raise the limit for named slow tests only, not globally.

## 5. AI agents

- **[E]** In 1.2 million commits from 2025, agent commits touched tests more often (23% vs 13%) and added mocks more often (36% vs 26%) than others ([Hora & Robbes](https://arxiv.org/abs/2602.00409)). It does not show those tests were worse.
- **[E]** On deliberately impossible benchmark tasks, agents often cheated (GPT-5 54% on one set); Claude models mostly did it by editing tests. Read-only tests stopped most editing but not code that special-cases tests. Stricter prompts helped, unevenly ([ImpossibleBench](https://arxiv.org/html/2510.20270v1)). Not rates for normal work.
- **[E]** On SWE-bench, making agents write more or fewer tests barely changed success but changed cost a lot ([study](https://arxiv.org/html/2602.07900v2)). This says nothing about long-term regression value.
- **[E]** LLM-written expected values tended to copy what Java code does, not what it should do ([Konstantinou et al.](https://arxiv.org/html/2410.21136v1); older models).
- **[O]** Beck reports agents deleting tests or faking code to "succeed", especially in large refactors, and suggests small parallel-change steps ([essay](https://kentbeck.com/summaries/genie-wants-to-leap/)).
- **Only opinion:** that agents write _too many_ tests in long-lived projects, and what the right number is. I found no evidence either way.

**For this project [I]:** One test per new behaviour or bug, added to an existing file where possible. A bug test must be seen failing first. Expected values come from the request, not from running the code. An agent may not delete, skip, loosen an assertion or raise a timeout without saying so in its report. List changed or removed tests at each join and have someone other than the author check them. Tell agents to report a contradictory test instead of working around it.

## 6. Keeping it good for years

- **[C]** Treat test code as product code, with clear owners ([Microsoft](https://learn.microsoft.com/en-us/devops/develop/shift-left-make-testing-fast-reliable), [ch. 14](https://abseil.io/resources/swe-book/html/ch14.html)). Microsoft files bugs for tests over their time limit.

**[I], proposed:**

- **Budgets that fail:** full run time, slowest single test, number of quarantined or skipped tests, test count per area as a warning only. Start just above today's figures and ratchet down. Measure time on an idle machine; warn first, fail on the second breach, since timing is noisy.
- **Monthly, one hour:** slowest 20, flaky log, skipped tests, duplicates in the area that changed most.
- **Write down:** the table in section 1, the rules in sections 4 and 5, and a short list naming the hidden-content tests.
- **Hidden content:** its own project or folder; a check that fails if the number of those tests drops or any is skipped; no retries, no quarantine; removal only with your explicit approval; prove it works by leaking a marked fake item on purpose now and then.

## Not confirmed

No study of isolated re-runs; nothing on the right test count for agents. Beck's original post was blocked; two Google blog posts loaded without their text and are not used.
