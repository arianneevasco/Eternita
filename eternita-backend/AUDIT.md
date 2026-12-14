# Eternita Backend Requirements Audit

Audit scope: `eternita-backend` source and tests as present on 2026-12-07. Status is backend-only; frontend-dependent requirements are marked N/A where appropriate. Line references are 1-based. `DONE` means implemented with relevant test coverage, not independently validated against a production Firebase/Gemini deployment. This audit is based on the current checkout, not the historical assertions in `docs/IMPLEMENTATION_STATUS.md`.

## Repository map

- NestJS modules/controllers/services: `src/{account,activity,ai,auth,diary,health,legacy,people,policy}` plus `src/app.module.ts` and `src/main.ts`.
- Firestore persistence and hash chain: `src/storage/`, `src/diary/`; Firebase Admin config: `src/config/firebase.ts`.
- Policy language: `src/policy/{lexer,parser,compiler,policy-evaluation.service,prolog-evaluator}.ts`; Prolog rules: `prolog/access_rules.pl`.
- Gemini tools/filter/prompt/logging: `src/ai/`.
- Entry text processing: `src/pipeline/`.
- Tests: Jest unit and integration-style suites in `test/`, including `test/ai`, `test/policy`, `test/diary`, `test/pipeline`, plus emulator-marked suites.
- `package.json` scripts: `test`, `build`, `start:dev`, `test:firestore`, `test:integration`, `test:integration:emulator`, `verify:gemini`, `prolog-smoke`. There is **no lint script**.
- `.env.example` contains placeholders for Firebase, Gemini, CORS, emulator and death confirmation settings. No `firestore.rules` or `firebase.json` was found in this backend repository; therefore Firestore client-side rules cannot be audited here. `firestore-debug.log` is present in the tree and should be reviewed for accidental local data before distribution.

## Requirement status

Evidence line references point to implementation or tests; test names are listed in the final column. `PARTIAL` includes implemented features that are not fully covered or have material gaps.

| Requirement | Status | Evidence | Tests covering it |
|---|---|---|---|
| A. Owner registration/profile | DONE | [account.controller.ts:25](/C:/Users/user/Desktop/Eternita/eternita-backend/src/account/account.controller.ts:25), [firebase-auth.service.ts:1](/C:/Users/user/Desktop/Eternita/eternita-backend/src/auth/firebase-auth.service.ts:1) | `profile-journals.integration.test.ts`, `firebase-config.test.ts` |
| A. Face-recognition login support (backend) | MISSING | No face-recognition route/provider/storage found in `src/`; auth is Firebase token based | None |
| A. Auto-lock settings | PARTIAL | [account.controller.ts:137](/C:/Users/user/Desktop/Eternita/eternita-backend/src/account/account.controller.ts:137) accepts/stores `autoLockMinutes`; server does not lock sessions or enforce inactivity | `profile-journals.integration.test.ts` profile settings only |
| A. Activity log (logins/edit/export/security changes) | PARTIAL | [activity.service.ts:27](/C:/Users/user/Desktop/Eternita/eternita-backend/src/activity/activity.service.ts:27); diary records selective edit/publish/hide events in [diary.service.ts:140](/C:/Users/user/Desktop/Eternita/eternita-backend/src/diary/diary.service.ts:140) | `activity.service.test.ts`, `profile-journals.integration.test.ts` |
| B. Append-only versions + hiding | PARTIAL | `diary.service.ts` saves draft versions and hides by flag; published-entry editing is prohibited, but arbitrary deletion is not a versioned operation | `diary/chain-integrity.test.ts`, `diary/publish-draft.test.ts`, `hash-chain.integration.test.ts` |
| B. Timestamp, drafts, multiple journals, favorites | DONE | `diary.service.ts` create/list/edit/favorite paths; journal names are user-provided rather than a fixed four-journal enum | `entry.test.ts`, `profile-journals.integration.test.ts` |
| B. Hash chain, verification, TamperDetected | DONE | [chain-integrity.ts:29](/C:/Users/user/Desktop/Eternita/eternita-backend/src/diary/chain-integrity.ts:29), [diary.service.ts:511](/C:/Users/user/Desktop/Eternita/eternita-backend/src/diary/diary.service.ts:511); chain checked by viewer path at [diary.service.ts:515](/C:/Users/user/Desktop/Eternita/eternita-backend/src/diary/diary.service.ts:515) | `hash-chain.integration.test.ts`, `diary/chain-integrity.test.ts`, `safe-fail-closed.integration.test.ts` |
| C. Speech-to-text | MISSING | No speech/audio transcription implementation found | None |
| C. Grammar correction | DONE | `src/pipeline/correctText.ts`, `processEntry.ts`, `writing-modes.ts` | `pipeline/correctText.test.ts`, `pipeline/processEntry.test.ts` |
| C. Polymorphic verbatim/light-fix/review modes | DONE | [writing-modes.ts:13](/C:/Users/user/Desktop/Eternita/eternita-backend/src/pipeline/writing-modes.ts:13) strategy interface and [writing-modes.ts:51](/C:/Users/user/Desktop/Eternita/eternita-backend/src/pipeline/writing-modes.ts:51) registry | `pipeline/writing-modes.test.ts` |
| D. Weekly/monthly/life-story summaries | PARTIAL | [memory-summary.service.ts:34](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/memory-summary.service.ts:34), [memory-summary.service.ts:38](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/memory-summary.service.ts:38), [memory-summary.service.ts:42](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/memory-summary.service.ts:42); tests cover selection/access, not live provider behavior | `ai/memory-summary.test.ts` |
| D. On This Day | PARTIAL | `diary.service.ts` listOnThisDay, owner-scoped; no general legacy viewer-specific endpoint demonstrated | `mood-calendar.service.test.ts`, `profile-journals.integration.test.ts` |
| D. Summaries/On This Day only viewer-permitted entries | PARTIAL | Summary candidates filtered through `ContextFilterService`; On This Day is owner-only. No test evidence of every viewer class and all paths | `ai/memory-summary.test.ts`, `ai/ai-access.test.ts` |
| D. Monthly mood calendar | PARTIAL | `diary.service.ts` mood calendar filters visible entries; endpoint returns daily moods, not explicit monthly average | `mood-calendar.service.test.ts` |
| D. Average mood/month; best weekday | MISSING | No computation/endpoints found | None |
| D. Daily reminder | PARTIAL | Profile stores `reminderTime` only; no scheduler/notification delivery | `profile-journals.integration.test.ts` settings coverage |
| D. Dark mode | N/A | Frontend presentation preference; backend profile does not expose it as a stored setting | None |
| E. Life story builder | PARTIAL | AI life-story summary exists; no distinct editable/persisted builder or structured narrative workflow | `ai/memory-summary.test.ts` |
| E. Future messages by date | PARTIAL | Future-message diary routes/storage exist; no full proof here of recipient release journey | `legacy-lifecycle.test.ts`, `letter-release-date.test.ts` |
| E. Bucket list, final wishes, memory album | PARTIAL | Legacy item model/service supports bucket-list and wishes; album behavior is limited to entry-derived memories, not independent uploads | `legacy-item.service.ts`, `letter-of-wishes-disclaimer.test.ts` |
| E. Second-user registration / legacy access request / identity verification / read-only and selective entry access | PARTIAL | `legacy.service.ts`, `death-verification.service.ts`, `people` and diary access paths provide request/grant and policy-mediated reads; identity verification is based on configured workflow, not independent proof-of-death authority | `legacy-integration.test.ts`, `legacy-auth-guard.test.ts`, `role-authorization.integration.test.ts`, `diary/policy-access.integration.test.ts` |
| E. Death trigger and frozen policy | PARTIAL | Death-report lifecycle and policy freeze exist; scheduled/in-process confirmation and deployment durability are operational risks | `death-report.integration.test.ts`, `legacy-lifecycle.test.ts` |
| F. Prolog deny-by-default/deny-beats-allow/release/frozen | PARTIAL | `prolog/access_rules.pl` has fallback denial and deny precedence; date/freeze logic is split across policy/legacy services. Must verify production Prolog runtime and all release transitions | `policy/prolog-evaluator.test.ts`, `policy/policy-evaluation-denials.test.ts`, `letter-release-evaluation.test.ts` |
| F. EBNF/lexer/recursive-descent/interpreter/PolicySyntaxError | PARTIAL | [lexer.ts:40](/C:/Users/user/Desktop/Eternita/eternita-backend/src/policy/lexer.ts:40), [parser.ts:23](/C:/Users/user/Desktop/Eternita/eternita-backend/src/policy/parser.ts:23), [prolog-evaluator.ts:14](/C:/Users/user/Desktop/Eternita/eternita-backend/src/policy/prolog-evaluator.ts:14); no formal EBNF spec found in source/docs | `policy/lexer.test.ts`, `policy-parser.test.ts`, `policy-compiler.test.ts` |
| F. Parser valid+invalid tests / access test table | PARTIAL | Valid/invalid parser tests and policy denial/access suites exist; no single exhaustive asker-entry-expected matrix established | `policy-parser.test.ts`, `policy-evaluation-denials.test.ts`, `policy/access-disclosure.test.ts` |
| G. Model/tools/instructions grounded Q&A | PARTIAL | [gemini.service.ts:42](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/gemini.service.ts:42), [gemini.service.ts:68](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/gemini.service.ts:68), [ai-tools.service.ts:152](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/ai-tools.service.ts:152); provider/tool behavior tested with mocks, not end-to-end production Gemini | `ai/gemini-tools.test.ts`, `ai/ai-tools.test.ts`, `ai/ai-demo-cases.test.ts` |
| G. Forbidden entries excluded before Gemini call | PARTIAL (high risk) | [ai-tools.service.ts:152](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/ai-tools.service.ts:152), [context-filter.service.ts:7](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/context-filter.service.ts:7), and Gemini tool loop [gemini.service.ts:57](/C:/Users/user/Desktop/Eternita/eternita-backend/src/ai/gemini.service.ts:57). Search filters before returning tool results; initial request contains question/instructions, not entry list. Confirm every dispatch path maintains this invariant. See Security findings | `ai/ai-access.test.ts`, `ai/gemini-tools.test.ts`, `safe-fail-closed.integration.test.ts` |
| G. Neutral identical denial, no existence confirmation | PARTIAL | Access-denial response helper/tests exist, but denial variants and pre-release date disclosure intentionally differ in some flows; prove identicality across every denied route | `policy/access-disclosure.test.ts`, `policy/letter-release-evaluation.test.ts`, `ai/ai-demo-cases.test.ts` |
| G. Typed exceptions + fail-closed | PARTIAL | Domain errors include AccessDenied/AmbiguousName/TamperDetected/PolicySyntaxError; fail-closed tests exist. Audit HTTP filter/error details for no data leakage | `common/domain-errors.test.ts`, `safe-fail-closed.integration.test.ts` |
| G. Six demo cases | PARTIAL | `test/ai/ai-demo-cases.test.ts` exists; test coverage alone is not proof of live model consistency, especially wording/citations/neutral denials | `ai/ai-demo-cases.test.ts` |
| H. Constellation and emotion symbols | MISSING | No constellation aggregation or functional symbol generation found | None |
| H. Firebase cloud sync | DONE | [firebase.ts:1](/C:/Users/user/Desktop/Eternita/eternita-backend/src/config/firebase.ts:1), [diary.service.ts:58](/C:/Users/user/Desktop/Eternita/eternita-backend/src/diary/diary.service.ts:58); client sync itself is outside backend proof | `firebase-config.test.ts`, `firestore-config.test.ts`, integration suites |
| I. Fictional seed data/no committed secrets | PARTIAL | `.env.example` uses placeholders; tests contain fixtures, but no repository-wide secret/PII scan was run and `firestore-debug.log` exists | No dedicated test |
| I. Test coverage per module/adversarial prompt injection | PARTIAL | Broad suite coverage, including AI and policy; no explicit prompt-injection/adversarial suite identified by name | `test/ai/*`, `test/policy/*`; no dedicated injection test |

## Test and build results

Commands run in `eternita-backend` on 2026-12-07:

- `npm test -- --runInBand`: **PASS** — 43 suites passed, 1 skipped (44 total); 312 tests passed, 6 skipped (318 total). Jest output did not identify the skipped suite in the concise summary; inspect verbose output or Jest configuration to name the skip.
- `npm run build`: **PASS** — `tsc` exited successfully.
- `npm run lint`: **NOT AVAILABLE** — `package.json` has no `lint` script; npm returned “Missing script: lint.”
- Emulator suites were not separately run in this audit. `npm test`'s skip count is recorded above; the dedicated `test:firestore` and `test:integration:emulator` scripts were not invoked.

## Security findings (ranked)

1. **High — no Firestore rules artifact in audited repo.** No `firestore.rules`/`firebase.json` is present. Firebase Admin backend authorization can be audited, but direct client SDK access policy cannot. Ensure client reads/writes cannot bypass backend access policy; add the deployed rules file and emulator tests to this repository or document the authoritative separate repo.
2. **High — verify every model tool result is policy-filtered before returning to Gemini.** Gemini's tool loop can invoke search/get/access tools repeatedly. The key safety boundary is `AiToolsService` + `ContextFilterService`, not prompt wording. Require explicit adversarial tests asserting forbidden fixture content is absent from every tool response and all Gemini request payloads on denial, ambiguous identity, policy errors, chain failures, and release-date boundaries.
3. **Medium — log/error leakage requires production-level inspection.** AI logs are intended to record metadata/hashes, not prompt text; inspect `ai-log.ts`, `ai-use-log.service.ts`, exception filter, and provider diagnostics before deployment. Do not log raw question, entry body, or raw provider error. The audit found no executed production log sink in this run.
4. **Medium — auto-lock and reminder are settings, not backend enforcement/delivery.** A stored value should not be interpreted as session revocation or a scheduled notification.
5. **Medium — death confirmation timing may be process-local.** If confirmation relies on an in-process timer, restart/multiple-instance behavior can delay or duplicate state transitions; verify durable scheduler semantics and idempotency before claiming a dependable death trigger.
6. **Low — local debug log is committed/present.** `firestore-debug.log` should be checked for user data, project identifiers, or credentials. This audit did not inspect it for secrets to avoid reproducing any sensitive content in this report.

## Six demo cases: gaps/risks

1. “Did he write about me?” Count-only behavior is explicitly represented in AI tests/tools, but prove the response cannot include snippets, titles, or hidden-entry existence through alternate tool calls.
2. Family question with cited dates depends on filtered full-access results and citation formatting; verify output cites only source dates and quotes exact stored words.
3. Before-release letter should disclose only the release date. Date lookup is a special path; ensure no title, recipient identity, or letter content leaks and denial wording is consistent with the intended exception.
4. On/after release should return verbatim letter content. Confirm date boundary timezone and frozen-policy semantics at midnight and after deployment restarts.
5. Business question should be neutral. A prompt-category policy shortcut must not disclose whether matching business records exist.
6. Person with no protocol should get the same neutral answer as every other denial. Compare exact response bodies/statuses across missing grant, no policy, hidden entry, absent entry, ambiguous person, and evaluator error.

## Prioritized TODOs

1. Add authoritative Firestore rules/config to the repo and emulator tests — **M**.
2. Add adversarial end-to-end assertions that forbidden text never enters Gemini prompts/tool responses, including injected tool arguments — **L**.
3. Establish one byte-for-byte neutral denial contract and test every denial branch — **M**.
4. Review and redact production logging/error envelopes; add tests forbidding raw question/entry/provider error disclosure — **M**.
5. Make death confirmation durable across process restarts and safe under multiple instances — **L**.
6. Implement backend face-recognition support only if the product truly requires server-side biometric login — **L**.
7. Add speech-to-text integration and privacy controls — **L**.
8. Implement monthly mood averages and best weekday analytics — **M**.
9. Add actual reminder delivery/scheduling, or explicitly scope reminder as client-only preference — **M**.
10. Add formal policy-language EBNF and an exhaustive access decision table — **S**.
11. Add an adversarial prompt-injection test suite for owner/recipient/denied personas — **M**.
12. Add activity event writers for login, export, and all security/policy changes — **M**.
13. Add dedicated tests for all six demos against a deterministic model adapter and a separately controlled live-provider smoke test — **M**.
14. Inspect/remove or document `firestore-debug.log`; run secret and fictional-data scans before release — **S**.
15. Add lint script and enforce it in CI — **S**.

## Unresolved questions

- Is the authoritative Firestore rules/config stored in another repository or deployment console? No rules file was present here.
- Are face-recognition login and speech transcription firm backend requirements or frontend/provider responsibilities?
- Is the intended mood calendar an entry-by-entry calendar, monthly average, or both?
- Must denial replies be byte-for-byte identical even for the explicitly requested pre-release date-only disclosure?
- Does death verification require external identity evidence, or is the delayed report/approval workflow the complete intended verification model?
- Are fixed journal names required, or should owners be allowed arbitrary journal labels?
- Which exact test suite was skipped by Jest, and are emulator-only tests expected to run in the normal CI gate?
