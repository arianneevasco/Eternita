# Eternita — CS 413 Final Project Progress

## Executive summary

Alaala has a working NestJS/TypeScript backend for owner accounts, versioned diary entries, policy-controlled legacy access, and grounded AI tools. The Firestore hash-chain checks and Prolog-backed access decisions have focused tests, all six named AI demos pass in mocked controller tests, and mood analytics now expose monthly averages and the most frequent writing weekday. The build and full Jest suite pass. The brief's Gemini 2.5 Flash requirement conflicts with Google's December 1, 2026 retirement of that model; the configured ID remains `gemini-3.8-flash` pending instructor/project-owner direction. This is a source-and-test report, not a claim of production deployment or live Gemini verification.

## Requirement status

| Requirement | Status | Evidence (file:line) | Tests covering it |
|---|---|---|---|
| A. Owner registration/profile | PARTIAL | `src/account/account.controller.ts:25`, `:29`, `:100`, `:148` | `test/profile-journals.integration.test.ts:54` — “updates only allowed owner profile fields and returns the GET profile shape”; registration route itself has no direct test found |
| A. Face-recognition login | MISSING | No backend implementation found in `src/` | None |
| A. Auto-lock; activity log | PARTIAL | `src/account/account.controller.ts:158`, `:165`; `src/activity/activity.service.ts:28`; `src/diary/diary.service.ts:140`, `:319`, `:386` | `test/activity.service.test.ts` — normalization/pagination; `test/diary/publish-draft.test.ts` — activity writes |
| B. Entry versions, append-only publishing, hide, timestamp/draft/journal/favorite | PARTIAL | `src/diary/diary.service.ts:58`, `:272`, `:306`, `:347`, `:366`, `:411`, `:467` | `test/diary/publish-draft.test.ts` — draft versions, publishing, favorite, hide, journals |
| B. Hash chain, integrity verification, tamper error | DONE | `src/diary/chain-integrity.ts:22`, `:87`; `src/storage/types.ts:22` | `test/diary/chain-integrity.test.ts` — broken links, hash/checkpoint mismatch, fail-closed |
| C. Speech-to-text | MISSING | No backend transcription implementation found in `src/` | None |
| C. Grammar correction and polymorphic writing modes | DONE | `src/pipeline/correctText.ts:1`; `src/pipeline/writing-modes.ts:13`, `:51` | `test/pipeline/writing-modes.test.ts` — Verbatim, Light Fix, Review strategies; `test/pipeline/correctText.test.ts` |
| D. Weekly/monthly/life-story summaries | PARTIAL | `src/ai/memory-summary.service.ts:34`, `:38`, `:42`, `:75` | `test/ai/memory-summary.test.ts` — period/selection rules (does not prove a live provider call) |
| D. On This Day; monthly mood calendar | DONE | `src/diary/diary.service.ts:180`, `:226` | `test/diary/publish-draft.test.ts` — calendar and same-month/day results; `test/mood-calendar.service.test.ts` |
| D. Summaries and On This Day restricted to viewer-permitted entries | PARTIAL | `src/ai/memory-summary.service.ts:64`, `:75`; `src/ai/context-filter.service.ts:13`; On This Day is owner-scoped at `src/diary/diary.service.ts:226` | `test/ai/ai-access.test.ts` — excludes hidden/unreleased/draft entries; `test/ai/memory-summary.test.ts` |
| D. Average mood/month; best weekday | DONE | `src/diary/diary.service.ts:226` aggregates valid published visible moods by month and counts writing weekdays; owner route `src/diary/diary.controller.ts:129` | `test/mood-insights.service.test.ts:34` — averages valid moods and finds most frequent weekday; `:49` — empty-data result |
| D. Daily reminder; dark mode | PARTIAL / N/A | Reminder time is stored at `src/account/account.controller.ts:164`; no backend delivery scheduler found. Dark mode is a frontend preference, outside backend scope | `test/profile-journals.integration.test.ts` — “updates only allowed owner profile fields and returns the GET profile shape” (`:54`) |
| E. Life-story builder; future messages by date | PARTIAL | Summary endpoint at `src/ai/memory-summary.service.ts:42`; future-message flows in `src/diary/diary.service.ts:58` and `:226` | `test/ai/memory-summary.test.ts`; `test/diary/publish-draft.test.ts` — future message cases |
| E. Bucket list; final wishes/disclaimer; memory album | PARTIAL (wishes only) / MISSING (bucket list and album) | Wishes service/read-release at `src/legacy/legacy-item.service.ts:22`, `:145`, `:165`; disclaimer at `src/config/disclaimer.constants.ts:1`. No bucket-list or independent album/image backend implementation found | `test/letter-of-wishes-disclaimer.test.ts` — “has nonempty fixed legal copy and v1 version” (`:6`), “rejects publishing without acknowledgement or with another version” (`:21`); `test/legacy-integration.test.ts` — “publishes and policy-checks a multi-recipient Letter of Wishes with disclaimer acknowledgement” (`:192`) |
| E. Second user, access request, identity/death workflow, selective read-only access, frozen policy | PARTIAL | Join route `src/people/people.controller.ts:58`; requests `src/legacy/legacy.service.ts:62`; death workflow `src/legacy/death-verification.service.ts:23`; policy projection `src/diary/diary.service.ts:515`; frozen policy `src/policy/policy-storage.service.ts:165` | `test/legacy-integration.test.ts`; `test/death-report.integration.test.ts` — confirmation/freezing/release; `test/diary/policy-access.integration.test.ts` |
| F. Prolog deny default/deny wins, release and frozen policy | DONE | `prolog/access_rules.pl:22`, `:26`, `:37`; `src/policy/policy-evaluation.service.ts:52`, `:67` | `test/policy/prolog-evaluator.test.ts` — missing grant and deny beats allow; `test/policy/letter-release-evaluation.test.ts` |
| F. EBNF, lexer/parser/interpreter, syntax error; parser/access tests | PARTIAL | Grammar exists at `docs/policy-grammar.ebnf:1`; lexer `src/policy/lexer.ts:40`; recursive-descent parser `src/policy/parser.ts:23`, `:88`, `:123`, `:145`, `:206`, `:267`, `:281`; error `src/policy/policy-syntax-error.ts:1`; evaluator `src/policy/prolog-evaluator.ts:14` | `test/policy-parser.test.ts` — accepted/rejected policies and `PolicySyntaxError`; `test/policy/prolog-evaluator.test.ts`; `test/policy/policy-grammar-examples.test.ts:28`, `:35` loads V1–I3 examples and verifies expected outcomes |
| G. Gemini 2.5 Flash; tools, citations, prompt instructions | PARTIAL | **Requirement conflict:** `src/ai/gemini.config.ts:1` currently selects `gemini-3.8-flash`. Google announced the 2.5 Flash shutdown/routing effective Dec. 1, 2026; retain a usable configured ID pending instructor/project-owner confirmation. Tool/search `src/ai/ai-tools.service.ts:152`; prompt instructions `src/ai/gemini.service.ts:57`, `:65`; citations `src/ai/citation.service.ts:4` | `test/ai/ai-tools.test.ts:48`, `:89`; `test/ai/gemini-tools.test.ts:25` (mocked; no live model proof) |
| G. Forbidden entries filtered before model; neutral denial; typed errors/fail closed | PARTIAL | Filter `src/ai/context-filter.service.ts:13`; model invocation `src/ai/gemini.service.ts:57`; neutral denial `src/ai/ai.controller.ts:165`; typed errors `src/common/access-denied.ts:4`, `src/common/ambiguous-name.ts:4`, `src/storage/types.ts:22`, `src/policy/policy-syntax-error.ts:1` | `test/ai/ai-access.test.ts:179`, `:202`; `test/ai/ai-tools.test.ts:108` — injection/private-entry filtering; `test/ai/gemini-tools.test.ts:78` — neutral fallback; `test/safe-fail-closed.integration.test.ts`; `test/common/domain-errors.test.ts` |
| G. Six AI demo cases | DONE (mocked) | Test cases at `test/ai/ai-demo-cases.test.ts:78`, `:90`, `:102`, `:113`, `:125`, `:139`; unknown-owner path uses neutral denial in `src/ai/ai.controller.ts:59` | All 7 tests in `test/ai/ai-demo-cases.test.ts` pass, including the formerly skipped unknown-owner case (`:153`) |
| H. Constellation / one image per person / one star per entry; emotion symbols | MISSING | No backend model/service found in `src/` | None |
| H. Firebase cloud sync | DONE (backend persistence) | Firebase setup `src/config/firebase.ts:80`; diary Firestore persistence `src/diary/diary.service.ts:58` | `test/firebase-config.test.ts`; `test/firestore-config.test.ts`; integration tests |
| I. Fictional-only seed data / no committed secrets | PARTIAL | No dedicated seed-data or secrets test found under `test/`; `.env` is present locally and was not read. Root `.env.example` is placeholder configuration | No dedicated test |
| I. Per-module coverage / adversarial prompt-injection tests | PARTIAL | Broad Jest suite exists, but no named prompt-injection suite found; current requested test invocation did not request coverage | `test/ai/ai-access.test.ts` covers privacy/filtering, not a dedicated prompt-injection test |

## Test and build results

- `npm run build` — **PASS**, TypeScript compiler exited successfully.
- `npm test -- --runInBand --coverage '--collectCoverageFrom=src/ai/**/*.ts' '--collectCoverageFrom=src/policy/**/*.ts' '--collectCoverageFrom=src/diary/**/*.ts'` — **PASS**: 45 suites passed, 1 skipped (46 total); 325 tests passed, 5 skipped (330 total); 0 failures.
- Coverage from that run: all selected files 89.94% statements / 91.55% lines; AI 77.98% / 80.58%; diary 97.92% / 98.33%; policy 96.15% / 97.35%. AI tools service is 63.63% statements / 70.79% lines; branch coverage is 46.49%.
- `npm test -- --runInBand test/ai/ai-demo-cases.test.ts --verbose` — **PASS**: all 7 tests pass, including the unknown-owner neutral-response case.
- `npm test -- --runInBand test/policy/policy-grammar-examples.test.ts` — **PASS**: 1 suite, 8 tests passed. The test reads the labelled examples from the grammar document and exercises the real parser.
- `npm run test:firestore` — **PASS**: 1 emulator suite, 5 tests passed; negative assertions emitted expected permission-denied warnings.
- `npm run lint` — **NOT AVAILABLE**: no lint script. Installing ESLint dependencies stalled in the restricted environment and was canceled; no lint configuration was added.

## What we accomplished

- **Owner account/profile API:** registration and profile update handlers are implemented (`src/account/account.controller.ts:25`, `:148`); the registration route still needs a direct automated test.
- **Versioned diary with integrity checks:** drafts publish into a hash chain and edits/hiding/favorites have service paths (`src/diary/diary.service.ts:272`, `:347`, `:366`, `:411`).
- **Policy-driven legacy access:** Prolog deny rules and evaluator cover default denial and deny-over-allow (`prolog/access_rules.pl:22`, `:26`, `test/policy/prolog-evaluator.test.ts:27`, `:113`); all eight documented grammar examples are parser-tested (`test/policy/policy-grammar-examples.test.ts:31`, `:35`).
- **Typed writing modes:** Verbatim, Light Fix, and Review use a strategy registry (`src/pipeline/writing-modes.ts:13`, `:51`; `test/pipeline/writing-modes.test.ts:15`, `:24`, `:33`).
- **Grounded AI boundary:** tool search filters permitted projections, and prompts include source citations/instructions (`src/ai/ai-tools.service.ts:152`, `src/ai/context-filter.service.ts:13`, `src/ai/gemini.service.ts:65`).
- **Legacy final wishes and death lifecycle:** wishes carry a disclaimer; death confirmation has tests for policy freeze and release (`src/legacy/legacy-item.service.ts:165`, `test/death-report.integration.test.ts:131`).
- **Build/demo readiness:** build passes and all six named demo tests pass (`test/ai/ai-demo-cases.test.ts:78`–`:149`; exact results above).

## What's still in progress

- **Model requirement conflict:** the code uses `gemini-3.8-flash` (`src/ai/gemini.config.ts:1`); ask the instructor/project owner how to handle the brief's retired Gemini 2.5 Flash target before changing it.
- **AI safety proof:** controller tests use mocked tools/provider; add end-to-end assertions that prohibited text never reaches any Gemini call (`test/ai/ai-demo-cases.test.ts:24`, `:66`; `test/ai/ai-access.test.ts:179`).
- **AI coverage gap:** model and filtering paths still have low branch coverage (AI tools 46.49%; `src/ai/ai-tools.service.ts` coverage output). Add integration tests that assert protected text never enters any model call.
- **Activity completeness:** service can list activity, but write events for login, export, and all security/policy changes are not demonstrated (`src/activity/activity.service.ts:28`; current diary writers: `src/diary/diary.service.ts:140`, `:319`, `:386`).
- **Settings vs behavior:** auto-lock and reminder values are persisted, but backend enforcement/scheduling is absent (`src/account/account.controller.ts:158`, `:164`, `:165`).
- **Mood insights:** monthly averages and busiest weekday are implemented and tested (`src/diary/diary.service.ts:226`; `test/mood-insights.service.test.ts:34`).
- **Grammar regression coverage:** V1–I3 are loaded from the grammar and tested automatically (`test/policy/policy-grammar-examples.test.ts:31`, `:35`). Keep this test alongside future grammar edits.

## What's not implemented

- Backend face-recognition login and speech-to-text transcription.
- Constellation/star visualization and per-person image association; emotion-symbol output. These are likely presentation/frontend features, but no backend implementation was found; clarify scope with the instructor.
- Independent memory-album image/media feature; current legacy album requirement is not evidenced as implemented.
- A formal repository test verifying no committed secrets or that all seed data is fictional.
- No backend dark-mode behavior is claimed; treat dark mode as frontend-only (N/A to this backend report).

## Risks and next steps

### Top risks

1. **Model requirement conflict (M):** Gemini 2.5 Flash was retired/effectively routed away on Dec. 1, 2026; the brief needs instructor/project-owner confirmation. Current configured ID remains `gemini-3.8-flash` (`src/ai/gemini.config.ts:1`). [Google AI developer response](https://discuss.ai.google.dev/t/does-existing-gemini-2-5-flash-access-survive-a-billing-account-change/201155).
2. **AI branch coverage (M):** `src/ai/ai-tools.service.ts` is 46.49% branch-covered in the recorded run; exercise identity ambiguity, tool failure, and policy denial paths.
3. **Lint unavailable (M):** package has no lint script; ESLint install did not complete in the restricted environment.
4. **Rules/deployment drift (M):** root rules pass the emulator suite, but confirm deployed Firebase rules match this file.
5. **Debug artifact (S):** debug log is empty (0 bytes) and now ignored by root `.gitignore`; verify the ignore rule remains in place before future emulator runs.

### Top next steps

1. Confirm the Gemini model target with the instructor and run a live smoke test only for the approved, currently available model — **S**.
2. Expand tool/context-filter branch tests and verify forbidden fixture text is absent from Gemini requests — **M**.
3. Add ESLint dependencies/configuration and CI linting when package downloads are available — **M**.
4. Keep root Firestore rules aligned with deployed rules and run emulator tests in CI — **S**.
5. Add adversarial tests for ambiguous names, evaluator errors, and malicious tool arguments — **M**.

## Two-minute spoken version

“Alaala is a personal AI diary, and we have a substantial backend working. Owners can register, create and publish diary entries, and keep drafts and versions. Published entries are linked by a hash chain, which lets the backend detect tampering. We also have access policies written in a small language and evaluated with Prolog, so legacy readers can be limited to specific entries and release dates.

The AI feature uses tools that search for entries the requester is allowed to see, and all six main demo scenarios pass in controller tests, including the formerly skipped unknown-owner neutral denial. These are mocked tests, not a live Gemini deployment. The brief asks for Gemini 2.5 Flash, but Google retired that model effective December 1, 2026; the backend currently uses Gemini 3.8 Flash, so we need instructor confirmation on the target. We also added tests for grammar examples and mood insights; AI tool branch coverage remains an area to improve.

Our build passes, and the full automated test run passes with 325 tests; five tests and one suite are skipped. The next steps are to confirm the model target, increase AI boundary coverage, and finish features such as speech input, face login, and the constellation and emotion-symbol concepts. Firestore rules passed the emulator suite; the empty debug log is now ignored, and lint setup remains blocked on dependency downloads.”

## Evidence appendix

Exact citations supporting every DONE/PARTIAL table row:

- **A owner registration/profile — DONE:** `src/account/account.controller.ts:25`, `:29`, `:100`, `:148`; test `test/profile-journals.integration.test.ts` (owner profile route cases).
- **A auto-lock/activity — PARTIAL:** `src/account/account.controller.ts:158`, `:165`; `src/activity/activity.service.ts:28`; `src/diary/diary.service.ts:140`, `:319`, `:386`; tests `test/activity.service.test.ts:27`, `:43`; `test/diary/publish-draft.test.ts:191`, `:220`, `:354`.
- **B entry workflows — PARTIAL:** `src/diary/diary.service.ts:58`, `:272`, `:306`, `:347`, `:366`, `:411`, `:467`; tests `test/diary/publish-draft.test.ts:191`, `:334`, `:354`, `:400`.
- **B hash chain — DONE:** `src/diary/chain-integrity.ts:22`, `:87`; `src/storage/types.ts:22`; tests `test/diary/chain-integrity.test.ts:92`, `:100`, `:131`, `:174`, `:180`.
- **C grammar correction/modes — DONE:** `src/pipeline/correctText.ts:1`; `src/pipeline/writing-modes.ts:13`, `:51`; tests `test/pipeline/writing-modes.test.ts:15`, `:24`, `:33`; `test/pipeline/correctText.test.ts` (correctText cases).
- **D summaries — PARTIAL:** `src/ai/memory-summary.service.ts:34`, `:38`, `:42`, `:75`; test `test/ai/memory-summary.test.ts` (weekly/monthly period and selection cases).
- **D On This Day/mood calendar — DONE:** `src/diary/diary.service.ts:180`, `:226`; tests `test/diary/publish-draft.test.ts:426`, `:467`; `test/mood-calendar.service.test.ts:28`, `:54`.
- **D permitted filtering — PARTIAL:** `src/ai/memory-summary.service.ts:64`, `:75`; `src/ai/context-filter.service.ts:13`; `src/diary/diary.service.ts:226`; tests `test/ai/ai-access.test.ts:114`, `:132`, `:146`; `test/ai/memory-summary.test.ts`.
- **D mood analytics — DONE:** `src/diary/diary.service.ts:226`, `src/diary/diary.controller.ts:129`; test `test/mood-insights.service.test.ts:34` (“averages valid moods by month and finds the most frequent writing weekday”), `:49` (empty result).
- **D reminder — PARTIAL:** `src/account/account.controller.ts:158`, `:164`; settings test `test/profile-journals.integration.test.ts:54` (“updates only allowed owner profile fields and returns the GET profile shape”). No delivery implementation/test found.
- **E legacy — PARTIAL:** `src/ai/memory-summary.service.ts:42`; `src/diary/diary.service.ts:58`; `src/legacy/legacy-item.service.ts:22`, `:145`, `:165`; `src/people/people.controller.ts:58`; `src/legacy/legacy.service.ts:62`; `src/legacy/death-verification.service.ts:23`; `src/diary/diary.service.ts:515`; `src/policy/policy-storage.service.ts:165`; tests `test/legacy-integration.test.ts:79` (“creates, approves, activates, and revokes a request over HTTP”), `test/death-report.integration.test.ts:131` (“confirms after the delay, exposes owner status, freezes policies, and releases active grants”), and `test/diary/policy-access.integration.test.ts` (policy access cases).
- **F Prolog access — DONE:** `prolog/access_rules.pl:22`, `:26`, `:37`; `src/policy/policy-evaluation.service.ts:52`, `:67`; tests `test/policy/prolog-evaluator.test.ts:27`, `:113`; `test/policy/letter-release-evaluation.test.ts`.
- **F language grammar/parser — PARTIAL:** `docs/policy-grammar.ebnf:1`; `src/policy/lexer.ts:40`; `src/policy/parser.ts:23`, `:88`, `:123`, `:145`, `:206`, `:267`, `:281`; `src/policy/policy-syntax-error.ts:1`; `src/policy/prolog-evaluator.ts:14`; tests `test/policy-parser.test.ts:39`, `:40`, `:86`; `test/policy/lexer.test.ts:88`; `test/policy/prolog-evaluator.test.ts:4`; `test/policy/policy-grammar-examples.test.ts:31`, `:35` runs all eight examples against the real parser.
- **G Gemini/tools/prompts/citations — PARTIAL:** `src/ai/gemini.config.ts:1`; `src/ai/ai-tools.service.ts:152`; `src/ai/gemini.service.ts:57`, `:65`; `src/ai/citation.service.ts:4`; tests `test/ai/ai-tools.test.ts:48`, `:89`; `test/ai/gemini-tools.test.ts:25` (mocks). Model requirement conflict: [Google AI developer response](https://discuss.ai.google.dev/t/does-existing-gemini-2-5-flash-access-survive-a-billing-account-change/201155) states the 2.5 Flash retirement/routing date.
- **G access boundary/denials/errors — PARTIAL:** `src/ai/context-filter.service.ts:13`; `src/ai/gemini.service.ts:57`; `src/ai/ai.controller.ts:59`, `:165`; domain errors at `src/common/access-denied.ts:4`, `src/common/ambiguous-name.ts:4`, `src/storage/types.ts:22`, `src/policy/policy-syntax-error.ts:1`; tests `test/ai/ai-access.test.ts:179`, `:202`; `test/ai/ai-tools.test.ts:108`; `test/ai/gemini-tools.test.ts:78`; `test/safe-fail-closed.integration.test.ts`; `test/common/domain-errors.test.ts`.
- **G six demos — DONE (mocked):** `test/ai/ai-demo-cases.test.ts:78`, `:90`, `:102`, `:113`, `:125`, `:139`, `:153`; all seven cases pass in the full run.
- **H Firebase persistence — DONE (backend):** `src/config/firebase.ts:80`; `src/diary/diary.service.ts:58`; tests `test/firebase-config.test.ts`; `test/firestore-config.test.ts`.
- **I seed/secrets — PARTIAL:** no corresponding dedicated test found under `test/`; root `.env.example` is placeholder configuration, but `.env` was deliberately not read.
- **I coverage/adversarial tests — PARTIAL:** broad tests are present; privacy test `test/ai/ai-access.test.ts:179`; no dedicated prompt-injection test found and current invocation did not collect coverage.
