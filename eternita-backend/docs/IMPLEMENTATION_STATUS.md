# Presentation Implementation Status

Inspection of the current NestJS source, controllers, services, DTOs, guards, Firestore rules, environment configuration and tests. This report is based on the presentation checklist only, not an ERD. Statuses describe backend behavior present in this repository.

## Connected frontend status (2026-11-29)

This section compares the backend in this repository with the Expo app checkout at `Eternita-frontend/eternita-frontend`. It describes source-level wiring, not a claim that every journey has passed a live browser-to-Firebase end-to-end run. Firebase sign-in/API communication have been reported working by the project team; the listed test commands below validate backend compilation and emulator/unit behavior.

| Journey | Frontend screen/component | Backend route(s) and request fields | Auth handling and UI states | Connected status, gaps, mismatch |
|---|---|---|---|---|
| Firebase sign-in and ID token | `src/app/sign-in.tsx`, `src/app/owner.tsx`; native persistence in `src/features/account/firebase.native.ts` | Firebase SDK sign-in (no backend route); `GET /auth/me` | Signs in with email/password; retrieves `user.getIdToken()`; `onIdTokenChanged` refreshes the owner screen token. Sign-in errors are shown inline. | IMPLEMENTED/CONNECTED for owner flow. No documented refresh retry on a protected request returning 401; test token expiry/refresh in the running app. |
| Bearer token | `src/features/api/client.ts` | Protected API routes; no request body change | API helper adds `Authorization: Bearer <idToken>` when supplied; API error payloads are surfaced as errors. | IMPLEMENTED for existing calls. Audit all future callers to ensure they pass the current token. |
| Registration and profile | `src/app/register.tsx`; profile lookup through account API | `POST /auth/register-owner` `{email,password,displayName}`; `GET /auth/me` | Registration calls backend first, then Firebase sign-in and profile lookup; protected profile lookup uses ID token. Inline loading/error UI exists. | CONNECTED. No profile edit route/screen. `GET /auth/me` missing-profile response is HTTP 200 with `{error:...}` rather than a conventional 404; client helper treats it as an error. |
| Entry create/list/retrieve/edit/publish/favorite/delete/versions | `src/screens/owner/OwnerHomeScreen.tsx`; wrappers in `src/features/diary/api.ts` | UI calls `POST /entries`, `GET /entries`, `POST /entries/:entryId/publish`. Wrappers also exist for `GET /entries/:entryId`, `PATCH /entries/:entryId`, favorite, delete, versions. | Current ID token passed on actual calls. Diary has loading, generic load/save/publish error, and empty states. | Create/list/publish CONNECTED (draft creation then explicit publish). Other operations are API-wrapper-only; no screen actions invoke them. API typing mismatches remain for `getEntry`/`editEntry` (`id` vs backend `entryId`), favorite/hide (`id` vs `entryId`), and versions (frontend expects `{versions}` while backend returns array). List response array mismatch is fixed in current frontend source. |
| Invitations and beneficiary join | Owner Legacy tab in `OwnerAuxiliaryScreens.tsx`; `features/people/api.ts` | UI calls `POST /invites` `{handle,name}`. `POST /auth/join` `{code,name}` wrapper exists. | Invite uses current bearer token and shows generated invite details/errors. | Invite creation CONNECTED. No join screen/route uses `joinWithInvite`; beneficiary Firebase account setup and join are not connected as a journey. `GET /people` wrapper exists but is not called; frontend `Person` type expects `deceased`, absent from backend response. |
| Policy and legacy request lifecycle | No connected screens/API calls | `POST /policies` `{policyText}`, `GET /policies/active`, freeze; `/legacy/request` `{ownerUid}`, status and approve/deny/activate/revoke/cancel actions | No frontend bearer calls or success/failure UI found. | Backend IMPLEMENTED; frontend NOT CONNECTED. |
| Death report/delayed confirmation | No connected screen/API call | `POST /legacy/death-reports` `{ownerUid}`; delayed transition is server-side | No report pending/confirmation UI or polling flow. | Backend PARTIALLY IMPLEMENTED as described above; frontend NOT CONNECTED. |
| Permitted beneficiary entry access | Asker home is explicitly a static preview | `GET /entries/:entryId?ownerUid=&access=` | Asker preview sends no API request. | Backend IMPLEMENTED; frontend NOT CONNECTED. No beneficiary entry list/detail UI. |
| AI question, citations, safe denial | Asker screen and owner Ask tab are mock/static; controls are disabled or preview-only | `POST /ai/ask` `{ownerUid,question,promptCategory?}` | No bearer API request, citation renderer, denial, or provider-error state is wired. | Backend IMPLEMENTED with policy-gated candidates and safe denial; frontend NOT CONNECTED. |
| CORS/error behavior | Frontend requests are made from Expo | Backend `src/main.ts`; normalized exception filter | CORS defaults are development origins `http://localhost:8081` and `http://localhost:19006`; `CORS_ALLOWED_ORIGINS` overrides. Auth token expiry refresh is event-driven in owner shell, not a proven retry strategy. | Source config implemented. Verify the browser's actual `location.origin` against the allowlist; do not assume Expo port. |

### Routes and screens still disconnected

Backend routes with no frontend API call in the current app: `GET /people`, all policy routes, all legacy request/status/action routes, `POST /legacy/death-reports`, `GET /entries/:entryId` cross-user projection, and `POST /ai/ask`. Frontend wrappers without a current screen action: join, list people, entry get/edit/favorite/delete/version history. Frontend screens with mock/static behavior: Ask/Asker, Star/mood calendar, Legacy (except owner invite creation), and Vault hash/security visualization. Face check is preview-only; email verification is not backed by an email-verification API.

The current owner diary screen has loading/error/empty states. Authentication/profile and invite have local error feedback. The static beneficiary/Ask/Star/Vault screens do not provide real backend loading/error states. Navigation does not yet provide an invite-accept/join beneficiary flow or an owner-to-beneficiary policy/request/death-report review journey.

## Tier 1 legacy integration source audit (2026-11-29)

This section is based on the current `eternita-backend/src` and `Eternita-frontend/eternita-frontend/src` checkouts. It distinguishes backend route availability from frontend wiring; the latter has **not** been demonstrated end-to-end by the current UI.

### Flow readiness

| Flow | Backend | Frontend source status | Main integration note |
|---|---|---|---|
| Beneficiary Firebase account setup/sign-in | Firebase Admin creates owner accounts at `POST /auth/register-owner`; beneficiary accounts must be created by Firebase client Auth before `/auth/join`. | No beneficiary registration/sign-in/join screen found; `joinWithInvite` wrapper exists but is not called. | Join requires bearer token from the just-created Firebase account; do not send email/password to `/auth/join`. |
| Join by invite code | `POST /auth/join`, strict `{code,name}` DTO. | Wrapper only. | Invalid, used, expired, or already-profiled outcomes are HTTP 201 `{error:string}` and must be treated as failure by body, not status. |
| Trusted people | `GET /people` returns `{people:[{uid,role,ownerUid,name,handle}]}`. | Wrapper only; no list screen call. | `deceased` is not returned; do not assume or require it. |
| Policy create/read/freeze | `POST /policies`, `GET /policies/active`, `POST /policies/:policyId/freeze`. | Policy text panel is local preview state; no route calls. | The UI's “Compile” button does not compile/save on the server. Policy parser rules and server response are authoritative. |
| Request/status/actions | Request, status, approve, deny, activate, revoke and cancel routes exist. | No API wrapper or screen action found. | Request status is requester-scoped; action endpoints check owner/requester UID and lifecycle state. |
| Permitted entry | `GET /entries/:entryId?ownerUid=&access=` performs grant, hidden, date, and policy checks server-side. | No cross-user entry call or beneficiary entry detail screen found. | `access` is a request for a projection, not proof of permission. Refusal is HTTP 200 `{accessGranted:false,message}`. |
| AI, citations and safe denial | `POST /ai/ask` enforces grant/policy and returns selected IDs, citations, access levels, and body status. | Owner Ask and Asker views are previews; no API call, citation list, or denial handling. | HTTP 201 can mean success, denial (`NO_ACTIVE_LEGACY_GRANT`, `NO_PERMITTED_ENTRIES`), or provider error. Branch on body `status` and `error.code`. |
| Death report and release | `POST /legacy/death-reports` plus delayed backend confirmation. | No API call or status UI. | There is no report-status endpoint. `GET /legacy/status/:ownerUid` reports the latest request state; `released` is the observable release signal, not a death-report record. |
| Release-date gated entry | Entry route and AI context filter both enforce release date on backend time. | No beneficiary integration. | A client-side date check is display-only and must never grant access. |

### Security and contract findings

- **No direct Firestore path for frontend legacy reads.** Use the authenticated backend only. Root `firestore.rules` denies client reads/writes to invites, policies, legacy requests, death reports, AI logs, and all unmatched paths. Owner document and owner entry reads are permitted by rules, but this does not authorize beneficiary access and must not be used to bypass backend policy evaluation.
- `GET /people` filters `users` by `ownerUid == authenticated UID`. It does not return the profile's `deceased` field. It is a projection, not a grant or authorization decision.
- `POST /policies` stores under `users/{authenticatedUid}/policies`; the routes use Firebase authentication and caller UID scoping. Do not send a client-selected `ownerUid` or infer that policy text submitted by the UI has been accepted until the request succeeds.
- Safe cross-user entry refusal is an expected **HTTP 200** result. UI must render no content unless `accessGranted === true`, and only render the fields present in the granted projection.
- `GET /legacy/status/:ownerUid` returns the latest request belonging to the authenticated requester, not all beneficiaries and not death-report metadata. It returns `{status:"not_requested"}` when no request exists.
- Death-report confirmation has no response/poll endpoint. The submit response includes `confirmAfter`; the UI can keep that value locally and poll legacy status for `released`, but it cannot query report `pending`/`confirmed` state through this API.
- Owner-facing presentation copy currently claims beneficiary identity is verified by “ID digits and face”. No such identity-verification endpoint or enforcement was found. Do not display that as a completed security control.
- `POST /auth/join` and AI result failures use HTTP-success status with a result body. These are not missing authorization checks, but the result unions need explicit frontend handling. Normal exception errors are normalized as `{statusCode,code,message,errors?}`; forbidden/not-found/conflict messages are genericized by the global filter.
- No explicit backend contract gap was found that requires a new feature before the frontend can begin Tier 1 wiring. Documentation should distinguish the absent death-report-status route and the intentional 200/201 business-result responses. Existing backend routes need examples and live two-account verification, not changed lifecycle semantics.
- Role caveat: `POST /invites`, `GET /people`, and `/policies` rely on Firebase authentication and token-UID data scoping but do not apply an explicit owner-role guard. This does not let the caller target another UID through these routes, but a recipient can operate in their own UID scope. The frontend must not treat hidden owner-only buttons as backend authorization; if owner-role-only semantics are required, resolve that as a separate backend authorization change.

No backend secret or service-account value was found embedded in frontend source. Firebase Web config and `EXPO_PUBLIC_API_BASE_URL` are client environment values; Firebase Web config is public client configuration, while ID tokens are credentials and must not be logged or committed. No production API URL is configured in the repository. Local API URL is environment-driven in frontend config; verify deployment URLs outside source. `onIdTokenChanged` and `getIdToken()` are present, but no explicit one-time retry after an API 401 was found.

### Confirmed frontend/backend contract mismatches

| Contract | Backend contract | Frontend wrapper contract / result | Required alignment |
|---|---|---|---|
| Entry identifier | Entry documents and mutation responses use `entryId`. | `DiaryEntry` requires `id` and treats `entryId` as optional; `createEntry`/`getEntry`/`editEntry`/`publishEntry` are typed as that interface. The UI mapper currently supports `entry.entryId ?? entry.id`. | Frontend should define `entryId` as the canonical field (or normalize once at API boundary). Do not change backend IDs. |
| Version history | `GET /entries/:entryId/versions` returns `EntryVersion[]`. | Wrapper expects `{versions: EntryVersion[]}`; entry version model also expects `id` while backend returns `versionId`. | Frontend should consume an array and use `versionId`. |
| Favorite and soft hide | `PATCH /entries/:entryId/favorite` returns `{entryId,isFavorite}`; `DELETE /entries/:entryId` returns `{entryId,isHidden:true}`. | Wrappers type both responses with `id`. | Align response types to `entryId`; backend output is stable. |
| People `deceased` | `GET /people` returns only `{uid,role,ownerUid,name,handle}`. | Frontend `Person` requires `deceased:boolean`. | Treat as optional/absent or remove from frontend type. Backend intentionally does not expose it; existing integration assertion confirms omission. |
| Profile update | Added owner-only `PATCH /auth/me` with `{displayName?,reminderTime?,autoLockMinutes?}`; returns same profile shape as GET. | No frontend wrapper or profile settings UI currently calls it. | Add a typed wrapper and form only when frontend work is authorized. |
| Journal list/filter | Added owner-only `GET /entries/journals` => `{journals:string[]}`; `GET /entries?journal=<exact name>` => visible entry array, same newest-first ordering. | No wrapper/screen calls either contract. | Add wrappers and connect filter UI. Empty/unknown journal returns `[]`. |
| AI request/response | `POST /ai/ask` requires `{ownerUid,question,promptCategory?}` and returns HTTP 201 with `{answer,status,error,citations,selectedEntryIds,accessLevels}`; `status` is `success|denied|error`. | No AI API wrapper/call exists in frontend. | Add typed wrapper and branch on `status` and `error.code`, not HTTP 201 alone. |
| Cross-user entry access | `GET /entries/:entryId?ownerUid=<uid>&access=existence|summary|full`; returns access projection or HTTP 200 `{accessGranted:false,message}`. | No cross-user entry wrapper or UI exists. | Add explicit API type and render only fields in granted projection; denial is an expected result, not an HTTP error. |
| Error envelope | HTTP failures normalize to `{statusCode,code,message,errors?}`; 400 can carry field-keyed errors. Some business outcomes remain 201 `{error:...}`; AI uses 201 result status; safe access denial uses 200. | Shared frontend `ApiError` retains only `message` and `status`, dropping backend `code` and validation `errors`; it detects business-level string `error`. | Extend frontend error model if field-specific errors/recovery are needed. Never infer success of business-level result from HTTP status alone. |
| 401 token refresh | Firebase guard returns 401 for missing/invalid/expired ID token. Firebase client `getIdToken()` can refresh an expired token; forced refresh is `getIdToken(true)`. | Owner shell uses `onIdTokenChanged` and gets current token; shared API client has no 401 refresh-and-retry path. | Decide and implement one bounded forced-refresh retry in frontend; never change backend token verification or retry indefinitely. |

### Backend support tasks for frontend Tier 1

These are support/API tasks; the core routes already exist except where identified. Keep the front-end work focused on wiring these contracts and retain server-side authorization as the source of truth.

| Task | Backend support | Firestore paths | Verification / acceptance | Priority and risk |
|---|---|---|---|---|
| Beneficiary join | Keep `POST /auth/join` strict `{code,name}`; clarify 201 `{error}` business-result handling in Swagger/client guidance. | `invites/{inviteId}`, `users/{uid}` | Two-account test: join consumes invite once, attaches expected `ownerUid`, duplicate/expired code never links a profile. | P0; high identity-binding risk. |
| Policy creation/freeze | Use `POST /policies` `{policyText}`, `GET /policies/active`, `POST /policies/:policyId/freeze`; provide syntax/examples and surface parser errors. | `users/{uid}/policies/{policyId}` | Owner creates/reads/freezes policy; active response becomes null; policy evaluator tests remain green. | P0; critical policy risk. |
| Legacy request lifecycle | Use existing request/status/approve/deny/activate/revoke/cancel routes and exact transition responses; no lifecycle modifications. | `users/{ownerUid}/legacyRequests/{requestId}` | Role-separated calls reflect valid states; wrong actor 403 and invalid transition 409; existing tests pass. | P0; critical grant/lifecycle risk. |
| Permitted entry access | Use `GET /entries/:entryId?ownerUid=&access=` and interpret projection vs safe denial. No direct Firestore access. | `users/{ownerUid}/entries/{entryId}`, policy/grant docs | Existence/summary/full show only corresponding projection; denied cases contain no entry content; release date and hidden checks remain enforced. | P0; critical privacy risk. |
| AI ask/citations/denial | Use exact `/ai/ask` request and response `status`; add Swagger examples for success/denied/provider error if needed, without widening context selection. | Owner entries; `users/{requesterUid}/aiUseLogs/{logId}` | Only selected permitted IDs have citations; denied response has empty selections/citations and safe answer; Gemini unavailable yields generic error status. | P0; critical privacy/policy risk. |
| Death report/release status | Existing `POST /legacy/death-reports`; current observation API is `GET /legacy/status/:ownerUid`. If UI needs report confirmation details, first define a privacy-safe response contract; do not expose raw report documents. | `users/{ownerUid}/deathReports/{reportId}`, policy, legacy requests, activity | Delay, confirmation, freeze and release remain server-driven; UI reports pending until server-observed release. Existing death-report emulator tests remain unchanged and pass. | P1; critical lifecycle risk. |

### Connected integration implementation plan

Firestore changes below mean “expected storage touched”; do not change rules or authorization as part of frontend wiring unless a separately reviewed concrete defect requires it. Preserve all existing policy and death-report checks.

| Tier / task | Backend work | Frontend work | Firestore changes | Tests | Complexity / priority | Dependencies | Acceptance criteria | Authorization / legacy risk |
|---|---|---|---|---|---|---|---|---|
| Tier 1 — Complete core legacy journey: beneficiary join and people | No new route assumed; confirm response contract and document service error outcomes. | Build beneficiary Firebase sign-in/account setup, invite-code join screen, owner trusted-people list. | Existing `invites/{inviteId}`, `users/{uid}` only. | Manual two-account test plus existing people emulator tests. | Medium / P0 | Firebase test project and invite from owner. | Invitee joins once, sees linked owner; owner sees person; expired/used code has clear UI. | High: do not bypass invite consumption or alter identity binding. |
| Tier 1 — Policy and request lifecycle UI | No lifecycle changes; expose existing policy and request APIs. | Owner policy editor/active/freeze UI; beneficiary request/status; owner approve/deny/activate/revoke; beneficiary cancellation. | Existing `users/{ownerUid}/policies/{id}` and `legacyRequests/{id}`. | Existing lifecycle emulator tests + manual role-separated flow. | High / P0 | Join flow, policy syntax/help, two test users. | UI reflects server statuses and rejects invalid transitions without granting access. | Critical: preserve actor checks, policy evaluation, and transition graph. |
| Tier 1 — Permitted access and AI UI | No policy change; confirm request/response contract and any generic provider failures. | Beneficiary permitted entry list/detail, `/ai/ask` screen, citations, denial/error/empty states. | Existing owner entries and beneficiary `aiUseLogs`. | Existing AI/policy tests + manual real-token test with Gemini configured. | High / P0 | Active/released grant, active/frozen policy fixture, Gemini config. | Only API-permitted projections and cited selected IDs render; denial never renders private content. | Critical: do not fetch owner entries directly or trust client-side policy decisions. |
| Tier 1 — Death report and release status | No lifecycle change; clarify observation path since there is no death-report status route. | Submit report, show pending state, refresh request status and communicate confirmation delay. | Existing `deathReports`, policy, legacy requests, activity paths. | Existing death-report emulator suite + delayed manual test. | High / P1 | Active grant; configured delay; privileged emulator/console inspection. | Confirmation and release display only after backend state transition; release-date entry remains gated until date. | Critical: do not simulate confirmation or release in frontend. |
| Tier 2 — Entry actions and API typing | Keep existing draft-only editing and append-only publish behavior; align wrapper types with exact response shapes. | Add entry detail/edit draft, favorite, soft-delete, versions UI. | Existing entries and nested versions only. | Add/extend frontend unit tests; manual owner flow; existing backend tests unchanged. | Medium / P1 | Tier 1 auth; API contract review. | Draft edits save, published entries cannot edit, favorite/hide/version responses parse correctly. | High: no client-side hard deletion or published mutation. |
| Tier 2 — Profile, mood, reminders, writing assistance | Scope API gaps first; no unapproved backend feature implementation. | Profile settings, mood analytics/calendar, reminders, and writing-mode feedback where supported. | Likely existing user profile/entries for settings and mood; scheduler/storage design needed for reminders. | Contract tests for any approved new endpoint; UI state tests. | High / P2 | Product decisions on profile and reminders; writing mode behavior. | UI distinguishes stored mood from unavailable analytics; reminders only claim active delivery when configured. | Medium: avoid implying unsupported server processing or notifications. |
| Tier 2 — Speech, summaries, media | Design contracts and storage only after product scope approval. | Transcription, weekly/monthly/life-story summaries, media attachment flows. | New storage/index/provider needs likely; none exists currently. | Provider/storage tests and security/rules review before implementation. | High / P2 | Product scope, provider/storage choice, data retention rules. | Upload/transcription/summary outcomes have explicit states and owner authorization. | High: media/privacy and derived-content access controls. |
| Tier 3 — Future/polish screens | No backend work until scope is confirmed. | Life-story builder, future messages, bucket list, memory album, constellation, emotion symbols, face login, auto-lock UX. | New collections/storage only if approved; none required now. | Design-level acceptance then feature tests. | Medium–High / P3 | Product confirmation and threat/privacy review. | Features are clearly labeled unavailable until backed by server behavior. | Medium–High: face login/auto-lock cannot replace Firebase/backend authorization. |

## Presentation feature checklist

| # | Feature | Status | Evidence / gap |
|---:|---|---|---|
| 1 | Owner registration and profile | PARTIALLY IMPLEMENTED | `POST /auth/register-owner`, `GET /auth/me`, and owner-only `PATCH /auth/me` update display name, reminder time and auto-lock minutes. No email/handle/profile lifecycle management. |
| 2 | Firebase Authentication and ID-token verification | IMPLEMENTED | `AuthGuard` verifies Firebase bearer ID tokens through Firebase Admin and attaches verified UID. |
| 3 | Owner invitations | IMPLEMENTED | `POST /invites` creates seven-day invite; strict Zod request validation is applied. |
| 4 | Beneficiary joining | IMPLEMENTED | `POST /auth/join` consumes pending invite transactionally and creates associated profile. The backend role is currently `recipient`. |
| 5 | Trusted people list | PARTIALLY IMPLEMENTED | `GET /people` lists profiles with `ownerUid` equal to authenticated UID. No update/removal management. |
| 6 | Diary entry creation | IMPLEMENTED | `POST /entries`, Zod validation, defaults, Firestore transaction. |
| 7 | Diary entry listing | IMPLEMENTED | `GET /entries`, authenticated owner; non-hidden newest-first. |
| 8 | Single entry retrieval | IMPLEMENTED | `GET /entries/:entryId`, owner or gated cross-user access. `access` accepts `existence`, `summary`, or `full` (default `full`) and invalid values return 400. |
| 9 | Entry editing | IMPLEMENTED | `PATCH /entries/:entryId`; owner only; published entries rejected; draft snapshot written. |
| 10 | Entry publishing | IMPLEMENTED | `POST /entries/:entryId/publish`; transaction assigns sequence and hash metadata. |
| 11 | Entry favorites | IMPLEMENTED | `PATCH /entries/:entryId/favorite`; strict Zod validation requires a boolean `isFavorite`. |
| 12 | Entry deletion | PARTIALLY IMPLEMENTED | `DELETE /entries/:entryId` marks `isHidden: true`; it does not physically delete. |
| 13 | Entry version history | PARTIALLY IMPLEMENTED | Draft edits write snapshots to versions subcollection; `GET /entries/:entryId/versions`. No published-entry edit history because published edits are prohibited. |
| 14 | Entry drafts | IMPLEMENTED | `isDraft` default true; publishing is separate. |
| 15 | Multiple journals | PARTIALLY IMPLEMENTED | Entry has required `journal` string; `GET /entries/journals` lists visible journal names and `GET /entries?journal=` filters visible entries. No journal creation/rename/delete entity or route. |
| 16 | Owner policy creation | IMPLEMENTED | `POST /policies`, parses/compiles policy and supersedes previous active policy. |
| 17 | Active policy retrieval | IMPLEMENTED | `GET /policies/active`. |
| 18 | Policy freeze | IMPLEMENTED | `POST /policies/:policyId/freeze`; death-confirmation flow also freezes active policy. |
| 19 | Legacy access request | IMPLEMENTED | `POST /legacy/request`; transactional duplicate check and pending request. |
| 20 | Legacy request approval, denial, activation, revocation, cancellation | IMPLEMENTED | Five status-transition routes; service verifies actor and allowed prior state. |
| 21 | Legacy status | IMPLEMENTED | `GET /legacy/status/:ownerUid`. |
| 22 | Death reports and delayed automatic confirmation | PARTIALLY IMPLEMENTED | `POST /legacy/death-reports`; configurable confirmation delay, automatic confirmation path, transactional freeze/release. Not external identity verification. |
| 23 | AI question answering | IMPLEMENTED | `POST /ai/ask` uses Gemini; safe body on backend error. Requires server-side Gemini configuration. |
| 24 | AI policy enforcement | IMPLEMENTED | Candidate entries are gated through legacy grant, release date, hidden state, and policy evaluation before prompt construction. |
| 25 | AI citations | IMPLEMENTED | Citation service adds citations for selected permitted records; response also includes citation array. |
| 26 | Safe refusal for unauthorized access | IMPLEMENTED | Entry access returns `accessGranted:false`; AI returns denied answer if no permitted entries. Evaluation fails closed. |
| 27 | Activity and audit logging | PARTIALLY IMPLEMENTED | `GET /activity` lists the authenticated owner's existing activity events. Registration/death events are present in `activity`; not all lifecycle actions are logged, and AI use logs remain separate in `aiUseLogs`. |
| 28 | Firestore security rules | IMPLEMENTED | Owner-only profile/entry read, nested version owner reads, client writes denied, all unspecified paths default-denied. Admin SDK bypasses rules, so backend authorization remains essential. |
| 29 | Unit, Firestore-rules, integration emulator tests | PARTIALLY IMPLEMENTED | Jest suites, rules emulator suite, selected integration emulator suite exist. Latest command outcomes below. |
| 30 | Speech-to-text | NOT IMPLEMENTED | No transcription route/provider. |
| 31 | AI writing modes: verbatim, light fix, review | PARTIALLY IMPLEMENTED | Entry `writingMode` enum and text processing pipeline functions/tests exist. No corresponding dedicated writing-assistance controller route found. |
| 32 | Weekly summaries | NOT IMPLEMENTED | No generation or retrieval route. |
| 33 | Monthly summaries | NOT IMPLEMENTED | No generation or retrieval route. |
| 34 | Life-story summary | NOT IMPLEMENTED | No summary API. |
| 35 | On This Day | IMPLEMENTED (backend endpoint; frontend not connected) | `GET /entries/on-this-day` returns visible owner entries matching the reference month and day from prior years. |
| 36 | Mood calendar and analytics | PARTIALLY IMPLEMENTED | Entry stores mood integer 1–5; `GET /entries/mood-calendar` returns visible owner mood data grouped by date. Broader analytics are absent. |
| 37 | Notifications and reminders | PARTIALLY IMPLEMENTED | Profile settings include `reminderTime`; no scheduler, delivery or notification API. |
| 38 | Life-story builder | NOT IMPLEMENTED | No builder workflow/API. |
| 39 | Future messages | FUTURE SCOPE | No backend storage/API. |
| 40 | Bucket list | FUTURE SCOPE | No backend storage/API. |
| 41 | Final wishes | PARTIALLY IMPLEMENTED | `LetterOfWishes` model and policy parser support letter release text, but no complete persisted CRUD route/workflow. |
| 42 | Memory album | FUTURE SCOPE | No album implementation. |
| 43 | Face recognition login | NOT IMPLEMENTED | Authentication uses Firebase ID token; no face recognition. |
| 44 | Auto-lock | PARTIALLY IMPLEMENTED | Profile defaults contain `autoLockMinutes: 5`; no backend enforcement route. Likely client concern. |
| 45 | Constellation visuals | FUTURE SCOPE | No star/constellation API or representation. |
| 46 | Emotion symbols | FUTURE SCOPE | Mood number exists; no symbol mapping API. |
| 47 | Media attachments | NOT IMPLEMENTED | No upload, storage, attachment metadata, or media route found. |

No feature was labeled REMOVED FROM SCOPE: repository evidence did not establish an explicit removal decision.

## Implemented and partial API contracts

Unless noted, protected routes require `Authorization: Bearer <Firebase ID token>`. JSON dates/times are strings on input; Firestore `Date`/Timestamp response values serialize through the server JSON serializer. HTTP exceptions are normalized to `{statusCode,code,message}`; validation errors also include `errors` keyed by field. Some service-level outcomes intentionally remain HTTP-success result bodies as noted.

### Account and people

| Route | Request and validation | Success response | Errors / storage / tests |
|---|---|---|---|
| `POST /auth/register-owner` (public) | `{email,password,displayName}`. Email valid, max 254; password 6–128; displayName trimmed, nonempty, max 100. | HTTP 201 `{uid,role:"owner",name,handle}`. | 400 invalid email/password or validation; 409 duplicate email. Firebase auth + `users/{uid}` and `users/{uid}/activity/{id}`. `people-integration.test.ts`. |
| `GET /auth/me` | No body. Auth required. | HTTP 200 `{uid,role,name,handle,settings}`. | Missing profile currently returns HTTP-success `{error:"Register an Alaala profile first"}`. `users/{uid}`. People integration. |
| `PATCH /auth/me` | Auth required; owner role required. Strict allowed fields: `displayName?` trimmed non-empty string, max 100; `reminderTime?` 24-hour `HH:mm`; `autoLockMinutes?` integer 1â€“1440. At least one field is required; uid/role/email/unknown fields rejected. | HTTP 200 same profile shape as GET: `{uid,role,name,handle,settings:{reminderTime,autoLockMinutes,darkMode,...}}`. `displayName` maps to stored `name`; only supplied settings keys are merged. | 400 invalid/empty/extra fields, 403 recipient, 404 missing profile. Updates `users/{uid}` only. Covered by profile/journals emulator integration. |
| `POST /invites` | Strict `{handle,name}`; both trimmed non-empty strings, max 100; AuthGuard. | HTTP 201 `{inviteId,code,handle,name,expiresAt}`. Invite expires in seven days. | Invalid fields return normalized 400 validation response. `invites/{inviteId}`. People integration; rules tests. |
| `POST /auth/join` | Strict `{code,name}`; code trimmed/uppercased, 6–64 uppercase letters/digits/hyphens; name trimmed non-empty max 100; AuthGuard. | HTTP 201 `{uid,role:"recipient",ownerUid,name,handle}`. | Invalid fields return 400. Invalid/used/expired invite and existing profile continue to return inline `{error:"..."}` business results; creates `users/{uid}`, updates invite. People integration; rules tests. |
| `GET /people` | No body. AuthGuard. | HTTP 200 `{people:[{uid,role,ownerUid,name,handle}]}`. | Firestore query on `users` where `ownerUid` matches caller. People integration. |

### Diary

Create schema (`POST /entries`) and edit schema (`PATCH /entries/:entryId`) use Zod:

| Field | Create | Edit | Constraint/default |
|---|---|---|---|
| `title` | required | optional | string 1–200 |
| `originalText` | required | optional | string 1–20,000 |
| `journal` | required | optional | string 1–100 |
| `entryDate` | required | optional | `YYYY-MM-DD` regex |
| `entryTime` | required | optional | `HH:mm` regex |
| `releaseDate` | optional | optional | `YYYY-MM-DD` regex |
| `mood` | required | optional | integer 1–5 |
| `people`, `tags` | optional | optional | array of `^[a-z][a-z0-9_]{0,30}$`, default `[]` on create |
| `isFavorite` | optional | optional | boolean, default false; create service stores false |
| `isDraft` | optional | optional | boolean, default true |
| `writingMode` | optional | optional | `verbatim`, `lightfix`, `review`; the owner's policy default applies when omitted, and a per-entry request value overrides it (fallback `verbatim` when no policy default exists) |

| Route | Request | Success response | Errors / storage / tests |
|---|---|---|---|
| `POST /entries` | Required create schema above. AuthGuard. | HTTP 201 entry document: `entryId,ownerUid,title,originalText,journal,entryDate,entryTime,releaseDate?,mood,people,tags,isFavorite,isDraft,writingMode,finalText,isHidden,currentVersion,previousHash,entryHash,createdAt,updatedAt`; published create also `publishedAt,sequence`. | Zod 400 `{message:"Invalid request data",errors:{field:[messages]}}`; auth 401. `users/{uid}/entries/{entryId}`; published creates update user `lastSeq,lastHash`. Entry/hash tests. |
| `GET /entries` | Optional query `journal` (string, nonempty, max 100); AuthGuard. | HTTP 200 array of `{entryId,...storedFields}`, own visible entries ordered `createdAt` descending; exact journal filter when supplied. | Invalid/empty/oversize journal 400. `users/{uid}/entries`. Entry and profile/journals emulator tests. |
| `GET /entries/journals` | No body/query. AuthGuard. | HTTP 200 `{journals:string[]}`; unique names in newest-visible-entry order. Hidden entries and other users are excluded. | Auth 401. Reads `users/{uid}/entries`; no new collection/index. Profile/journals emulator integration. |
| `GET /entries/:entryId?ownerUid=&access=` | Optional `ownerUid`; `access` defaults `full` and accepts `existence|summary|full`; invalid values return normalized 400. | Owner: stored document `{entryId,...fields}`. Cross-user: existence `{accessGranted:true,exists:true}`; summary `{accessGranted:true,summary}`; full `{accessGranted:true,title,content,createdAt}`. | Privacy-safe denial may return HTTP-success `{accessGranted:false,message}`; guarded by legacy state, hidden/release checks, policy. Entries path. Policy access integration tests. |
| `PATCH /entries/:entryId` | Any subset of create fields (Zod partial). AuthGuard. | HTTP 200 `{entryId,currentVersion,updatedAt}`. | 400 schema; 403 non-owner; 404 missing; 409 published entry `{message:"Published entries cannot be edited because that would invalidate the hash chain.",error:"Conflict",statusCode:409}`. Creates snapshot in `users/{uid}/versions/{entryId}/versions/{versionId}`. Entry/hash tests. |
| `POST /entries/:entryId/publish` | No body. AuthGuard. | HTTP 201 `{entryId,previousHash,entryHash,sequence,publishedAt}`. | 403 non-owner; 404 draft not found. Entry path and user sequence/hash. Hash chain integration. |
| `PATCH /entries/:entryId/favorite` | Strict `{isFavorite:boolean}`; AuthGuard. | HTTP 200 `{entryId,isFavorite}`. | Invalid body 400; non-owner 403; missing 404. Entry path. Entry tests. |
| `DELETE /entries/:entryId` | No body. AuthGuard. | HTTP 200 `{entryId,isHidden:true}`. | 403 non-owner, 404 missing. Soft hide in entry path. Entry tests. |
| `GET /entries/:entryId/versions` | No body. AuthGuard. | HTTP 200 array of `{versionId,entryId,version,content,previousHash,entryHash,createdAt}`. | Uses caller UID path, so owner-scoped. Nested versions path above. Hash/version tests. |
| `GET /entries/mood-calendar` | Optional `startDate`, `endDate` (`YYYY-MM-DD` inclusive), and `journal` (exact, 1-100 chars); query is strict. | HTTP 200 `{days:[{date,entries:[{entryId,mood,journal,entryTime,createdAt}]}],totalEntries}`. Dates newest first; entries are derived only from visible owner entries; only integer moods 1-5 and valid entry dates are included. | AuthGuard + owner RoleGuard. Invalid date, reversed range, invalid journal, or unknown query key is normalized 400. `users/{uid}/entries`; mood calendar unit and profile/journal emulator test. |

### Policies and legacy lifecycle

| Route | Request | Success response | Errors / storage / tests |
|---|---|---|---|
| `POST /policies` | `{policyText}` trimmed, length 1–100000, Zod strict schema. | HTTP 201 `{policyId,ownerUid,policyText,compiledFacts,version:1,status:"active"}`. | Syntax errors from parser; 409 when owner deceased. Supersedes active policies transactionally. `users/{uid}/policies/{policyId}`; policy/parser/compiler/evaluator tests. |
| `GET /policies/active` | No body. | HTTP 200 stored policy object with `policyId` and document fields, or `null`. | AuthGuard; path `users/{uid}/policies`. Policy tests. |
| `POST /policies/:policyId/freeze` | No body. | HTTP 201 `{policyId,status:"frozen"}`. | 404 `{message:"Policy not found",error:"Not Found",statusCode:404}`. Policy path. Legacy lifecycle tests. |
| `POST /legacy/request` | Strict `{ownerUid}`; trimmed non-empty string, max 128. | HTTP 201 safe request fields: `requestId,status,decision,decisionAt,activatedAt,revokedAt,createdAt,updatedAt`. | Invalid body 400; self-request 400; duplicate 409. `users/{ownerUid}/legacyRequests/{requestId}`. Legacy integration/lifecycle/auth tests. |
| `GET /legacy/status/:ownerUid` | No body. | HTTP 200 safe request fields above or `{status:"not_requested"}`. | AuthGuard. Same path. Legacy tests. |
| `POST /legacy/requests/:requestId/approve` | No body. | HTTP 201 safe request result; status `approved`. | 403 wrong actor; 404 missing; 409 invalid transition. Same request path. Legacy tests. |
| `POST /legacy/requests/:requestId/deny` | No body. | HTTP 201 safe result; status `denied`. | Same error envelope/codes as approve. Legacy tests. |
| `POST /legacy/requests/:requestId/activate` | No body. | HTTP 201 safe result; status `active`. | Requires approved state; same transition errors. Legacy tests. |
| `POST /legacy/requests/:requestId/revoke` | No body. | HTTP 201 safe result; status `revoked`. | Requires approved/active/released state; same transition errors. Legacy tests. |
| `POST /legacy/requests/:requestId/cancel` | No body. | HTTP 201 safe result; status `cancelled`. | Requester-only, pending-only; same transition errors. Legacy tests. |
| `POST /legacy/death-reports` | Strict `{ownerUid}`; trimmed non-empty string, max 128; AuthGuard. | HTTP 201 service result with report/status fields. Exact fields are determined by `DeathVerificationService`; report is stored with delayed confirmation state. | Invalid body 400; business eligibility/lifecycle behavior unchanged. `users/{ownerUid}/deathReports/{reportId}`, policy and request transaction updates, activity event. Death-report integration tests. |

### AI, health, auth, and non-HTTP paths

`POST /ai/ask` has strict Zod request `{ownerUid,question,promptCategory?}`; ownerUid and question are trimmed nonempty strings, question max 4000, category max 100. Success HTTP 201 body: `{answer,status:"success",error:null,citations:[...],selectedEntryIds:[...],accessLevels:{entryId:level}}`. Denial response has `status:"denied"`, error code `NO_ACTIVE_LEGACY_GRANT` or `NO_PERMITTED_ENTRIES`, safe answer and empty citation/selection structures. Provider failure response is `status:"error"`, generic answer, error code such as `GEMINI_CONFIGURATION_MISSING`, `GEMINI_TIMEOUT`, `GEMINI_RATE_LIMITED`, `GEMINI_INVALID_RESPONSE`, or `GEMINI_PROVIDER_ERROR`, with generic message. Logs at `users/{uid}/aiUseLogs/{logId}`; reads candidates from `users/{ownerUid}/entries`. Tests: `ai/ai-access.test.ts`, `ai/gemini-verification.test.ts`, plus policy access tests.

`GET /health/database` has no auth requirement; it probes `health/connection`. Health tests/config tests exist. `AuthGuard` verifies tokens; invalid/missing bearer usually gives `{message:"Unauthorized",statusCode:401}`.

### Firestore paths and rules for implemented behavior

Paths found in code: `users/{uid}`, `users/{uid}/activity/{id}`, `users/{uid}/entries/{entryId}`, `users/{uid}/versions/{entryId}/versions/{versionId}`, `users/{uid}/policies/{policyId}`, `users/{uid}/legacyRequests/{requestId}`, `users/{uid}/deathReports/{reportId}`, `users/{uid}/aiUseLogs/{logId}`, `invites/{inviteId}`, `health/connection`. Firestore rules allow authenticated owner read of own profile and entries; nested version reads are owner-only. All client writes denied. Other paths and catch-all are denied. Backend Admin SDK operations bypass these rules.

## Gaps, scope guidance, and next tasks

Frontend blockers: actual Expo team origin has not been provided in this repository; CORS allows exact localhost Expo defaults in development and requires an explicit production allowlist. Business errors sometimes remain HTTP-success result bodies with error fields. No production URL or Firebase Web config exists in the repository. Owner profile update for the limited fields and journal list/filter are now available; journal administration, media attachment, summary/analytics, notification delivery, and speech transcription remain absent.

Do not build future messages, bucket-list workflow, memory album, constellation data, or emotion-symbol APIs until product confirms they are current scope. Keep cross-user access behind backend policy and legacy checks. The only backend behavior added in this update is owner profile settings patch and owner-scoped journal list/filter; existing rules, policy, legacy lifecycle, and death-report behavior are unchanged.

Recommended next three backend tasks:

1. Confirm the frontend team's actual Expo web origin and set it in `CORS_ALLOWED_ORIGINS` for each environment.
2. Publish deployment-specific API and Firebase Web configuration to the frontend team through the approved project channel.
3. Confirm product scope, then implement one current-scope feature vertical slice (for example, profile settings/reminders or mood analytics) with route/DTO/tests.

## Defense-in-depth role authorization (2026-11-29)

`AuthGuard` continues to authenticate Firebase ID tokens and set `request.uid`. A method-level `RoleGuard` now reads that UID's `users/{uid}` profile and checks its stored `role`. Missing/invalid/expired token remains 401; authenticated request with a wrong role is 403; missing profile on a role-protected route is 404. No role is inferred from client input or token custom claims. Registration and joining retain their existing roles and lifecycle.

| Role requirement | Routes |
|---|---|
| Owner | `PATCH /auth/me`; `POST /invites`; `GET /people`; `POST /entries`; `GET /entries`; `GET /entries/journals`; `PATCH /entries/:entryId`; `POST /entries/:entryId/publish`; `PATCH /entries/:entryId/favorite`; `DELETE /entries/:entryId`; `GET /entries/:entryId/versions`; all `POST /policies`, `GET /policies/active`, `POST /policies/:policyId/freeze`; `POST /legacy/requests/:requestId/approve`, `/deny`, `/activate`, `/revoke`. |
| Recipient | `POST /legacy/request`; `GET /legacy/status/:ownerUid`; `POST /legacy/requests/:requestId/cancel`; `POST /legacy/death-reports`. |
| Either registered role | `GET /entries/:entryId` and `POST /ai/ask`; existing owner self-access and recipient cross-owner authorization remain in their services. |
| No role guard | `POST /auth/register-owner` (public registration); `POST /auth/join` (creates recipient profile); `GET /auth/me` (profile retrieval); health routes. Authenticated routes still require Firebase authentication. |

`@RequireRoles` applies the guard and adds Swagger `x-required-roles` metadata plus documented 403 and profile 404 responses. Firestore rules and all service-level legacy/policy/death-report decisions are unchanged. Existing controller service checks remain in place as defense in depth.

Tests added: RoleGuard unit tests for allowed role, wrong role, and missing profile; role HTTP emulator tests for owner/recipient route matrix and 401 missing/invalid token. Existing emulator auth fixtures now seed the test user's role profile, and the policy-freeze integration expectation is 403 for a recipient calling an owner-only route. Existing lifecycle tests remain passing.

## Test outcomes

- `npm run build`: passed (`tsc`).
- `npm run start:dev`: passed; application initialized and listened on port 3000; stopped after confirming startup. Google Auth emitted a credentials deprecation warning.
- `npm test -- --runInBand --verbose`: passed; 26 suites passed, 1 skipped; 137 tests passed, 5 skipped (142 total).
- `npm run test:firestore`: passed; 1 suite and 5 tests passed. Emulator output included expected permission-denied warnings from rules assertions.
- `npm run test:integration:emulator`: passed; 6 suites and 52 tests passed. Includes activity pagination/owner-isolation checks, role matrix, lifecycle, and death-report coverage. Node emitted the experimental VM Modules warning and Google Auth emitted a credentials deprecation warning.
- Swagger role metadata is available on every guarded route via `x-required-roles`; `/api` and `/api-json` remain configured. No live HTTP docs smoke-check was performed because the development server was stopped after startup verification.

## Activity query endpoint (2026-11-29)

`GET /activity` requires a valid Firebase bearer token and owner profile role. Optional query parameters: `limit` (integer 1–100, default 20), `cursor` (nonempty activity ID up to 512 characters returned as `nextCursor`), and `action` (exact nonempty action name up to 100 characters). Unknown query keys and malformed values produce the existing normalized 400 validation envelope. An unknown cursor produces 400.

Response: `{items:[{activityId,action,actorUid?,createdAt,details}],nextCursor:string|null}`. `createdAt` is ISO 8601 or null for a legacy event without a readable timestamp. `details` contains event-specific fields after standard metadata is removed. Both existing `createdAt` and legacy registration `at` values are normalized; events are ordered newest-first, then by activity ID descending. Pagination uses the activity ID returned by the previous page. The endpoint reads only `users/{request.uid}/activity`; it creates no collection and does not alter event writers or Firestore rules. `activity.service.test.ts` covers normalization, filtering and cursor handling; `profile-journals.integration.test.ts` covers HTTP response, owner scoping, wrong role, validation, and pagination. Swagger documents query parameters, response example, bearer auth, role extension, and 400/403/404 responses.

Implementation note: the activity collection currently has mixed timestamp field names and no unified sort index. The service reads the authenticated owner's activity documents and sorts/paginates in memory. This preserves existing writers but means reads grow with that owner's activity log. If volume grows, a compatible timestamp/query strategy can be added while retaining this response contract.

## Mood calendar endpoint (2026-11-29)

`GET /entries/mood-calendar` is authenticated and owner-only. Optional strict query fields: inclusive `startDate`/`endDate` in real `YYYY-MM-DD` calendar format and exact `journal` (trimmed, 1-100 characters). Reversed date ranges and unknown query keys return the standard validation 400.

Response: `{days:[{date,entries:[{entryId,mood,journal,entryTime,createdAt}]}],totalEntries}`. Days are ordered by date descending; entries within the same date preserve the query's `createdAt` descending order. `journal`, `entryTime`, and `createdAt` are nullable when missing from legacy entry documents. Only entries with `isHidden === false`, valid date strings, and integer mood 1-5 are represented. No titles, text, tags, or other users' entries are returned. Storage path is `users/{authenticatedUid}/entries`; no new collection or writer change was made. Unit coverage is in `mood-calendar.service.test.ts`; HTTP emulator coverage is in `profile-journals.integration.test.ts`.

## Mood calendar verification (2026-11-29)

- `npm run build`: passed.
- `npm run start:dev`: passed; Nest started on port 3000 and mapped `GET /entries/mood-calendar`; stopped after verification. Google Auth emitted its existing credential deprecation warning.
- `npm test -- --runInBand --verbose`: passed; 27 suites passed, 1 skipped; 139 tests passed, 5 skipped (144 total).
- `npm run test:firestore`: passed; 1 suite, 5 tests. Expected permission-denied warnings occurred for negative rules assertions.
- `npm run test:integration:emulator`: could not start a second Firestore emulator because port 8080 was already occupied by an existing Java emulator process. To avoid stopping another process, ran `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:integration` against that emulator; passed with 6 suites and 53 tests. Existing Node VM Modules and Google Auth deprecation warnings appeared.

## On This Day endpoint (2026-11-29)

`GET /entries/on-this-day` requires Firebase bearer authentication and owner role. Its optional strict query parameter is `date` (`YYYY-MM-DD`, real calendar date); if omitted, the server's UTC calendar date is used. Unknown query keys and invalid dates return the normalized HTTP 400 validation response; token failures return 401 and non-owner profiles return 403.

HTTP 200 response: `{date,entries,totalEntries}`. Each entry has `{entryId,title,entryDate,entryTime,journal,mood,createdAt}`; title and metadata may be null when a legacy document lacks the field. Only documents in `users/{authenticatedUid}/entries` with `isHidden === false`, an entry date earlier than the reference date, and matching `MM-DD` are returned. Results are ordered by entry date descending (most recent year first). Entry body text is omitted. No collection or writer behavior changed. Unit coverage is in `mood-calendar.service.test.ts`; HTTP emulator coverage is in `profile-journals.integration.test.ts`.

### On This Day verification (2026-11-29)

- `npm run build`: passed (`tsc`).
- `npm run start:dev`: passed; Nest initialized on port 3000 and mapped `GET /entries/on-this-day`; stopped after startup verification. Google Auth emitted its existing credentials deprecation warning.
- `npm test -- --runInBand --verbose`: passed; 27 suites passed, 1 skipped; 140 tests passed, 5 skipped (145 total).
- `npm run test:firestore`: passed; 1 suite and 5 tests. Expected permission-denied warnings occurred for rules assertions.
- `npm run test:integration:emulator`: passed; 6 suites and 54 tests. Existing Node VM Modules and Google Auth credential deprecation warnings appeared.
