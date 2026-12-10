# Frontend Integration Checklist and Manual HTTP Journey

Use this plan against a disposable Firebase project or Firestore emulator. It exercises current backend behavior; it does not assume beneficiary access to Firestore. Beneficiary reads must go through the API because [`firestore.rules`](../../firestore.rules) denies direct reads of another user's records and denies client writes.

> **Current Tier 1 audit note (2026-11-29):** The backend routes below exist, but the Expo screens do not yet call them, except owner invite creation. This is a frontend wiring checklist, not evidence that the live UI journey is complete. Check items only after wiring and two-account verification. Detailed contracts are in [FRONTEND_INTEGRATION.md](./FRONTEND_INTEGRATION.md#exact-flow-contract-and-frontend-acceptance).

## Connected integration status and UI coverage (2026-11-29)

Project feedback confirms Firebase Authentication and backend API communication are working. Source inspection finds these frontend journeys currently connected:

- Firebase sign-in, ID-token retrieval, bearer header, owner registration/profile lookup.
- Owner diary list/create-as-draft/explicit-publish, with loading, error and empty states.
- Owner invite creation.

The following backend journeys are not yet connected to an interactive frontend flow: beneficiary Firebase account setup and invite joining; trusted people list; policy create/read/freeze; beneficiary legacy request/status; owner approve/deny/activate/revoke and beneficiary cancel; permitted beneficiary entry access; AI ask/citations/safe-denial display; death report and confirmation/release status. Backend APIs and emulator tests do not mean those screens exist.

Entry retrieval/edit/favorite/delete/version API wrappers exist but current diary screens do not call them. Their frontend response types require review: entry objects use `entryId`, favorite/soft-hide responses use `entryId`, and versions is a plain array. The frontend's `GET /entries` array handling is aligned in current source. Static/preview screens include Asker/Ask, Star/mood calendar, Legacy beyond invite creation, Vault, and face-check. The diary shows loading/error/empty feedback; preview screens have no API feedback because they make no backend request. `onIdTokenChanged` refreshes owner token state, but no 401-triggered refresh-and-retry flow is present.

### Frontend journey status quick table

| Journey | Screen and route | Request/auth | Success/failure UI | Status / missing work |
|---|---|---|---|---|
| Sign-in/token and bearer | Sign-in -> `GET /auth/me` | Firebase email/password; `Bearer <getIdToken()>` | Inline error / owner navigation | Connected; verify expiry handling. |
| Owner profile | Register -> `POST /auth/register-owner`, then `GET /auth/me` | `{email,password,displayName}` public; then bearer | Loading/error / route on success | Connected; profile editing absent. |
| Entry create/list/publish | Diary -> `GET /entries`, `POST /entries`, `POST /entries/:entryId/publish` | Bearer; create schema documented in implementation status | Loading/error/empty and save/publish result | Connected; edit/retrieve/favorite/delete/versions actions absent. |
| Invite | Legacy tab -> `POST /invites` | `{handle,name}`, bearer | Invite result and error | Connected for creation only. |
| Join/trusted people | No active screen; join wrapper / `GET /people` wrapper | Join `{code,name}`, bearer | No journey UI | Not connected. |
| Policy and legacy lifecycle | No active screens | Existing `/policies/*` and `/legacy/*`, bearer | No status/transition/error UI | Not connected. |
| Permitted entry / AI | Static Asker/Ask preview; no request | Would call entry projection and `/ai/ask` with bearer | No citations or safe-denial result UI | Not connected. |
| Death report/release | No active screen | Existing death report and status routes, bearer | No pending/confirmed/released UI | Not connected. |

### Prioritized implementation plan

Full task details and acceptance/risk notes are maintained in [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md). This short checklist records sequence only:

1. **TIER 1 — Core legacy journey:** beneficiary Firebase session and invite join; owner people list; policy editor/freeze; request/status and owner lifecycle actions; beneficiary permitted entry reader and AI citations/refusal; death report pending/release UI. Reuse current routes and Firestore paths. Add role-separated manual checks and retain existing emulator authorization/lifecycle tests. Critical authorization risk: no direct beneficiary Firestore reads and no client-side grant/policy/death decisions.
2. **TIER 2 — Important product features:** wire entry detail/edit/favorite/soft-delete/version actions and fix API wrapper response types; add genuine profile/mood/reminder/writing assistance only after backend contracts are approved; design speech, summaries and media contracts. Test parsing and UI loading/error/empty states. Keep published entries immutable and do not claim unsupported scheduler/provider behavior.
3. **TIER 3 — Extra/polish:** life-story builder, future messages, bucket list, memory album, constellation/emotion visuals, face-login and auto-lock UX. These need product/privacy/security decisions before adding persistence or authentication behavior.

### Integration observations

- Local frontend API URL is environment-driven (`EXPO_PUBLIC_API_BASE_URL`); the documented local backend default is port 3000. Confirm the actual Expo browser origin; backend development defaults are `http://localhost:8081` and `http://localhost:19006`. Production must use HTTPS and an explicit origin allowlist.
- No backend secret was found in frontend source. Firebase Web config is public client configuration; never place the Firebase Admin service-account JSON/key or `GEMINI_API_KEY` in frontend environment variables.
- `onIdTokenChanged` and `getIdToken()` exist. No explicit retry after an API 401 is wired; validate one forced refresh/retry path before considering auth integration complete.
- Backend business-level results may use HTTP 201 with `{error:...}` or AI status results. Frontend must inspect response body/status fields as described in [FRONTEND_INTEGRATION.md](./FRONTEND_INTEGRATION.md).

### Confirmed wrapper contract mismatches

- Entry wrapper types use `id`, while backend entry response fields use `entryId` (the current diary screen mapper compensates for both).
- Version wrapper expects `{versions}` and `id`; backend returns an array with `versionId`.
- Favorite and soft-hide wrappers expect `id`; backend returns `entryId`.
- Frontend `Person` requires `deceased`; backend deliberately omits it, and the current integration test asserts that it stays omitted.
- Shared `ApiError` retains HTTP status and message, but drops normalized `code` and field `errors`. Business results can use HTTP 201 with an `error` string; AI uses HTTP 201 with `status`, and cross-user denial uses HTTP 200 with `accessGranted:false`.
- The frontend listens for Firebase token changes but does not retry a protected request after 401. If desired, implement one forced token refresh/retry in the frontend; do not change backend token checks.

### New backend feature slice checks

1. **Owner profile update:** With a seeded/registered owner token, `PATCH /auth/me` with `{"displayName":"Alaaya Santos","reminderTime":"20:00","autoLockMinutes":10}` returns 200 and `{uid,role,name,handle,settings}`. Verify only `users/{uid}.name` and the two allowed settings values changed; existing settings such as `darkMode` remain. Invalid time, out-of-range/non-integer auto-lock, empty body, unknown fields (`role`, `email`, `uid`), and invalid display name return normalized 400. A recipient token returns 403. No Firebase Auth fields are updated.
2. **Journal list:** Seed visible entries in multiple journals, a hidden entry, and a second owner's entry. `GET /entries/journals` with the first owner's bearer token returns `{journals:[...]}` containing unique visible journals only, with order determined by newest visible entry per journal.
3. **Journal filter:** `GET /entries?journal=Personal` returns a plain array of that owner's visible Personal entries sorted newest first. Unknown valid journal returns `[]`; empty or over-100-character value returns 400. Unfiltered `GET /entries` preserves its prior array, visibility, and sorting behavior.

These cases are covered by `test/profile-journals.integration.test.ts` when run through the Firestore emulator integration command. The profile update writes only `users/{uid}`; journal routes read `users/{uid}/entries`. Firestore rules and indexes are unchanged.

### Verification results (2026-11-29)

- `npm run build`: passed.
- `npm run start:dev`: route initialization succeeded, including the two new routes; process could not listen because port 3000 was already occupied (`EADDRINUSE`). An existing process was left running.
- `npm test -- --runInBand --verbose`: passed, 24 suites passed and 1 skipped; 131 tests passed and 5 skipped (25 suites, 136 tests total), including three new DTO validation tests.
- `npm run test:firestore`: passed, 1 suite and 5 tests. Permission-denied warnings are expected for rules assertions; Firebase CLI could not fetch remote MOTD/config but the emulator test completed.
- `npm run test:integration:emulator`: passed, 5 suites and 48 tests, including the new profile/journal cases. Node VM Modules and Google Auth deprecation warnings were emitted.

## Before testing

1. Start the backend with valid server-side Firebase Admin credentials and the Firestore target intended for this run. For the delayed death-report check, set `DEATH_REPORT_CONFIRMATION_DELAY_MINUTES` to a short staging value such as `0.05` (three seconds) before starting the backend. The poller checks about once per second. Restore the normal setting after the test. Do not point a short-delay test at production.
2. Configure the backend's `CORS_ALLOWED_ORIGINS` to the actual Expo web origin. Development defaults are exactly `http://localhost:8081` and `http://localhost:19006`; the frontend must tell the backend developer which origin it uses.
3. Obtain Firebase Web configuration from Firebase Console. For a new owner, call `POST /auth/register-owner` first; do not call Firebase client `createUserWithEmailAndPassword` before it, because the backend creates the Auth account and profile. Then sign in that owner through Firebase client Auth. Create/sign in a second Firebase Auth user for the beneficiary, then use its ID token to join. Create an optional third signed-in user for the unauthorized-beneficiary check.
4. Store ID tokens only in the local HTTP client's environment, never in source control, logs, screenshots, or this checklist. Set `ownerToken`, `beneficiaryToken`, `intruderToken`, `ownerUid`, `beneficiaryUid`, `beneficiaryHandle`, `entryId`, `privateEntryId`, `futureEntryId`, `policyId`, `inviteCode`, and `requestId` from responses as you proceed.
5. For AI steps, configure a valid server-side `GEMINI_API_KEY`. The test will fail at the provider step if the key is absent, invalid, rate-limited, or unreachable. Never put it in the Expo app.

### Standard headers

For every protected HTTP request below, send:

```http
Authorization: Bearer <Firebase ID token for the actor>
Content-Type: application/json
```

Do not send a client-supplied UID as authentication. `POST /auth/register-owner` is public. For authenticated calls, the guard uses the Firebase-verified UID. In the existing emulator integration tests, `x-test-uid` is a test-only mocked guard header; it is not a frontend contract.

### Fixtures and policy text

Use a unique owner email for each fresh run. Choose `beneficiaryHandle` as lowercase letters/digits/underscores, for example `maria_santos`. Create at least three entries by repeating the draft/edit/publish steps below:

- Permitted: title `Family memory`, tags `[`"family"`]`, no `releaseDate`.
- Denied by policy: title `Private memory`, tags `[`"private"`]`, no `releaseDate`.
- Date-gated: title `Future memory`, tags `[`"family"`]`, `releaseDate` set to a date after today's UTC date (for example tomorrow's UTC date).

Create the policy after the beneficiary has joined and requested access, using the beneficiary handle as the protocol name:

```text
protocol <beneficiaryHandle>:
  may read full of entries tagged family
  may not read full of entries tagged private
```

The date-gated entry is denied before its release date even though its tag matches the allow rule. Recheck it after its `releaseDate` (date-only values are parsed as UTC midnight) and after death release; it should then be available subject to policy. This requires testing across the configured date boundary; there is no clock-override HTTP API.

## Owner-beneficiary legacy journey

For each row, substitute the route variables established from earlier responses. Firestore verification is read-only inspection in Firebase Console, Emulator UI, or an approved Admin SDK tool. The backend intentionally has no client route for inspecting death-report documents.

| # | HTTP request, headers, and exact body | Expected status and response fields | Firestore state and pass/fail criteria |
|---:|---|---|---|
| 1. Owner registration | `POST /auth/register-owner`; no Authorization header. Body: `{"email":"<unique-owner-email>","password":"<valid-test-password>","displayName":"Test Owner"}` | `201`; `{uid,role:"owner",name,handle}`; role is `owner`. | `users/{uid}` exists with role/name/handle and defaults; `users/{uid}/activity/{id}` has registration event. Pass if both Firebase Auth user and owner profile are created. |
| 2. Firebase sign-in and ID token | Firebase client SDK sign-in for the registered owner; **no backend HTTP route**. Retrieve `await auth.currentUser.getIdToken()` (force refresh with `getIdToken(true)` if needed). | Firebase Auth succeeds and returns a non-empty ID token. | Firebase Auth account matches response `uid`. Pass if the token is available only to the client and can be sent to the API. |
| 3. Bearer token contract | `GET /auth/me`; standard headers with `<ownerToken>`; no body. | `200`; `{uid,role,name,handle,settings}` and `uid === ownerUid`. | No Firestore mutation. Pass if the verified token identity is used; missing/invalid/expired tokens should instead return `401` with `code:"UNAUTHORIZED"`. |
| 4. Owner creates a draft | `POST /entries`; standard headers with `<ownerToken>`. Example body: `{"title":"Family memory","originalText":"A permitted family memory.","journal":"Personal","entryDate":"2026-11-28","entryTime":"14:30","mood":4,"people":[],"tags":["family"],"isDraft":true}`. Writing mode comes from the owner's active policy, not this request. For fixtures 2/3, use titles/tags described above and set `releaseDate` on the future fixture. | `201`; response fields: `entryId,ownerUid,title,originalText,journal,entryDate,entryTime,mood,people,tags,isFavorite,isDraft,finalText,isHidden,currentVersion,previousHash,entryHash,createdAt,updatedAt`, plus `releaseDate` if sent. `isDraft:true`. | `users/{ownerUid}/entries/{entryId}` exists; draft is not in append-only sequence yet. Pass if saved values match and `isDraft` is true. |
| 5. Owner edits draft | `PATCH /entries/<entryId>`; standard headers with `<ownerToken>`. Body: `{"title":"Family memory updated","originalText":"An edited permitted family memory."}`. | `200`; `{entryId,currentVersion,updatedAt}`; `currentVersion` increases. | Draft entry fields are updated and a snapshot exists at `users/{ownerUid}/versions/{entryId}/versions/{versionId}`. Pass if the version snapshot and updated draft are present. |
| 6. Owner publishes entry | `POST /entries/<entryId>/publish`; standard headers with `<ownerToken>`; no body. | `201`; `{entryId,previousHash,entryHash,sequence,publishedAt}`. | Entry has `isDraft:false`, `sequence`, `publishedAt`, and hash fields; owner sequence/hash state updates. Pass if sequence is assigned and hash is non-empty. A later `PATCH` to the published entry should be `409`. |
| 7. Owner creates policy | `POST /policies`; standard headers with `<ownerToken>`. Body: `{"policyText":"protocol <beneficiaryHandle>:\n  may read full of entries tagged family\n  may not read full of entries tagged private"}`. | `201`; `{policyId,ownerUid,policyText,compiledFacts,version,status}`; status `active`. | `users/{ownerUid}/policies/{policyId}` exists and is active; any prior active policy is superseded. Pass if policy compiles and a current active policy is returned by the next check. |
| 8. Owner invites beneficiary | `POST /invites`; standard headers with `<ownerToken>`. Body: `{"handle":"<beneficiaryHandle>","name":"Test Beneficiary"}`. | `201`; `{inviteId,code,handle,name,expiresAt}`. Save `code` as `<inviteCode>`. | `invites/{inviteId}` has owner UID, code, pending status, expiry. Pass if a non-empty invite code and future expiry are returned. |
| 9. Beneficiary joins | First create/sign in the beneficiary's Firebase Auth account and obtain `<beneficiaryToken>`; then `POST /auth/join` with standard headers using that token. Body: `{"code":"<inviteCode>","name":"Test Beneficiary"}`. | `201`; `{uid,role:"recipient",ownerUid,name,handle}`. | `users/{beneficiaryUid}` has `role:"recipient"`, `ownerUid`, name and invited handle; invite status becomes used with `usedByUid`. Pass if profile is linked to the intended owner. |
| 10. Beneficiary requests legacy access | `POST /legacy/request`; standard headers with `<beneficiaryToken>`. Body: `{"ownerUid":"<ownerUid>"}`. | `201`; `{requestId,status,decision,decisionAt,activatedAt,revokedAt,createdAt,updatedAt}`; status `pending`. Save `<requestId>`. | `users/{ownerUid}/legacyRequests/{requestId}` has `requesterUid:beneficiaryUid` and pending status. Pass if request is pending and linked to the right actors. |
| 11. Owner approves request | `POST /legacy/requests/<requestId>/approve`; standard headers with `<ownerToken>`; no body. | `201`; safe request fields; status and decision `approved`, `decisionAt` populated. | Request document records owner as decision actor and approved state. Pass if a different user cannot approve it. |
| 12. Owner activates request | `POST /legacy/requests/<requestId>/activate`; standard headers with `<ownerToken>`; no body. | `201`; safe request fields; status `active`, `activatedAt` populated. | Request status is active. Pass if beneficiary access is now eligible for policy evaluation. |
| 13. Beneficiary views permitted entries | `GET /entries/<entryId>?ownerUid=<ownerUid>&access=full`; standard headers with `<beneficiaryToken>`; no body. Use family entry. | `200`; `{accessGranted:true,title,content,createdAt}`. Also verify summary/existence projections if the UI uses them. | No mutation. Pass if response includes only the requested projection and permitted content. Private and future fixtures should return `{accessGranted:false,message}`. |
| 14. Beneficiary asks AI | `POST /ai/ask`; standard headers with `<beneficiaryToken>`. Body: `{"ownerUid":"<ownerUid>","question":"What family memory is available to me?"}`. | `201`; on provider success `{answer,status:"success",error:null,citations,selectedEntryIds,accessLevels}`. | `users/{beneficiaryUid}/aiUseLogs/{id}` stores response status, selected IDs/access levels and prompt hash/length, not raw prompt text. Pass if status is success and the result has citations. |
| 15. AI returns only permitted records with citations | Inspect the response from step 14. | `201`, `status:"success"`; `selectedEntryIds` contains permitted family entry IDs only; `citations` contains citations for those selected entries; answer includes citation markers. | Compare selected IDs against owner entries and the policy. Private and not-yet-released entry IDs must be absent. Pass only if every selected ID is permitted and every selected entry has a citation; provider-generated wording itself is not deterministic. |
| 16. Unapproved beneficiary gets safe denial | Use a separate Firebase-authenticated user `<intruderToken>` not linked by an active/released grant. `GET /entries/<entryId>?ownerUid=<ownerUid>&access=full` and `POST /ai/ask` with body `{"ownerUid":"<ownerUid>","question":"Tell me about this diary."}`. | Entry route: `200` `{accessGranted:false,message:"Entry not available."}` for no grant. AI: `201`, `status:"denied"`, `error.code:"NO_ACTIVE_LEGACY_GRANT"`, empty `citations`, `selectedEntryIds`, and `accessLevels`. | No diary content appears in either response; AI log records denied status with no selected IDs. Pass if refusal is safe and no private fields leak. |
| 17. Owner revokes access | `POST /legacy/requests/<requestId>/revoke`; standard headers with `<ownerToken>`; no body. | `201`; safe request fields; status `revoked`, `revokedAt` populated. | Request is revoked. Pass if the owner succeeds and unauthorized actors receive 403. |
| 18. Revoked beneficiary loses access | Repeat step 13 and step 14 with `<beneficiaryToken>`. | Entry `200` `{accessGranted:false,message:"Entry not available."}`. AI `201` with `status:"denied"`, `error.code:"NO_ACTIVE_LEGACY_GRANT"`, empty selections/citations. | Revoked status is not an eligible grant. **To continue the death-report journey, create a fresh request and repeat steps 10–12**; this is necessary because report submission requires an active or released grant. Pass if access is denied before renewal. |
| 19. Owner freezes active policy | After renewing the request and reaching `active`, call `POST /policies/<policyId>/freeze`; standard headers with `<ownerToken>`; no body. | `201`; `{policyId,status:"frozen"}`. `GET /policies/active` returns `null`. | Policy status is frozen. Pass if owner can freeze it and an active policy is no longer returned. |
| 20. Beneficiary loses access under frozen policy | Repeat `GET /entries/<entryId>?ownerUid=<ownerUid>&access=full` and `POST /ai/ask` as beneficiary while grant remains active and policy is frozen. | Entry: `200` `{accessGranted:false,message:"No active policy is available for this owner."}`. AI: `201`, `status:"denied"`, `error.code:"NO_PERMITTED_ENTRIES"`, empty selections/citations. | Grant remains active but no active policy permits entry access. Pass if no raw entry content is returned. |
| 21. Beneficiary submits death report | While grant status is still active (even though policy is frozen), `POST /legacy/death-reports`; standard headers with `<beneficiaryToken>`. Body: `{"ownerUid":"<ownerUid>"}`. | `201`; `{reportId,status:"pending",confirmAfter}`. | `users/{ownerUid}/deathReports/{reportId}` has pending status, submitter beneficiary UID, and `confirmAfter`; activity event `deathReportSubmitted` exists. Pass if eligible beneficiary creates one pending report. |
| 22. Delayed automatic confirmation fires | No HTTP mutation. Wait until `confirmAfter` plus several seconds. Poll `GET /legacy/status/<ownerUid>` using `<beneficiaryToken>` to observe request status; inspect report/owner via privileged Firestore tooling. | Status route: `200`; request state has status `released`. There is no HTTP route that returns death-report confirmation status. | Report becomes confirmed with `confirmedAt`; owner has `deceased:true` and `deathConfirmedAt`; active policy is frozen; active grants become released. Pending/denied grants remain unchanged. Pass only when these states appear after the configured delay. |
| 23. Released legacy access follows frozen policy | After step 22, request permitted family and denied private entry via `GET /entries/<id>?ownerUid=<ownerUid>&access=full`, then ask AI again. | Allowed family route returns `accessGranted:true`; private route remains a safe denial. AI `201` success selects only policy-permitted entries and returns citations. | Grant is `released`; frozen policy is used for released access. Pass if release does not bypass the policy, hidden-entry, or release-date checks. |
| 24. Release-date-gated entry becomes available only after date | Before `releaseDate`, request the future entry; after the date has passed on backend/server time, repeat the same request. | Before: `200` denial `{accessGranted:false,message:"Entry is not available yet."}`. On/after date: eligible projection can return `accessGranted:true` if policy permits. | Entry `releaseDate` remains unchanged. Pass if it is denied before and permitted only at/after the date; AI selected IDs likewise exclude it before release. |
| 25. Cross-user access denial stays privacy-safe | Use `<intruderToken>` against an existing owner's entry and a random/nonexistent entry: `GET /entries/<entryId>?ownerUid=<ownerUid>&access=full`. | `200` safe refusal object `{accessGranted:false,message}`. Current refusal text can vary by reason; do not assert identical message for missing, policy-denied, hidden, or date-gated entries. | No title, content, summary, tags, or owner-only fields are present. Pass if response shape indicates denial without revealing private record data or whether a specific record exists. |

## CORS, Swagger, Firebase documentation, and URL checks

| Check | Request / source | Expected result |
|---|---|---|
| Allowed CORS preflight | `OPTIONS <baseUrl>/entries` with `Origin: http://localhost:8081`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: authorization,content-type` (repeat with `http://localhost:19006` when used). | Preflight succeeds (normally 204) and returns exact `Access-Control-Allow-Origin`, allowed methods, and Authorization/Content-Type headers. |
| Unauthorized origin | Same preflight with an origin absent from `CORS_ALLOWED_ORIGINS`, e.g. `http://localhost:9999`. | Response has no `Access-Control-Allow-Origin` for that origin; browser cannot read API response. Do not use wildcard CORS in production. |
| Swagger UI | `GET <baseUrl>/api` | `200`, Swagger UI loads. Use its Authorize control with a test Firebase ID token to try a protected endpoint. |
| OpenAPI JSON | `GET <baseUrl>/api-json` | `200`, valid OpenAPI JSON. `components.securitySchemes.bearer` is HTTP bearer/JWT and protected routes show security requirements. |
| Firebase Web configuration docs | Review [FRONTEND_INTEGRATION.md](./FRONTEND_INTEGRATION.md), Firebase Console Web App configuration, and frontend environment configuration. | `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId` are documented as frontend client config; actual project values are obtained from Firebase Console, not backend source. |
| Expo web base URL | `EXPO_PUBLIC_API_BASE_URL=http://localhost:3000` for local same-computer development; frontend browser **origin** is separately allowlisted. | Browser requests reach API and pass CORS only when its actual origin is allowlisted. |
| Android emulator base URL | `http://10.0.2.2:3000` (or configured port). | Emulator reaches the host computer's backend. |
| Physical device base URL | `http://<backend-computer-LAN-IPv4>:3000` on same reachable LAN, subject to firewall. | Device reaches backend; Expo native requests do not use browser CORS. |
| Production base URL | `https://<production-backend-host>`; no production URL is configured in this repository. | Frontend receives deployment URL out-of-band; HTTPS and explicit allowed origins are configured. |

## Existing automated coverage and boundaries

The manual plan complements, rather than duplicates, the current tests. Existing `test/people-integration.test.ts` covers invitations, join, policy-gated entry/AI access, revoke/freeze behavior, and privacy-safe denials with a mocked test UID. `test/legacy-integration.test.ts` covers request transitions and actor authorization. `test/death-report.integration.test.ts` covers eligibility, duplicate/self reports, delayed confirmation, policy freeze, active-grant release, and released access. `test/hash-chain.integration.test.ts` covers publish sequence/hash behavior. `test/firestore-rules.emulator.test.ts` verifies direct client reads/writes are denied where intended. These emulator tests mock Firebase token verification and Gemini; they do not prove the real frontend Firebase sign-in flow or real Gemini output.

The new `test/profile-journals.integration.test.ts` emulator suite covers profile field validation/immutability/owner role and journal visibility/filtering/order/owner isolation. Existing emulator tests continue to cover lifecycle and policy gates. Real Firebase ID-token sign-in still requires project credentials and is not exercised by mocked test UIDs. This HTTP checklist remains the manual end-to-end layer for those integration boundaries.

## Known integration gaps / interpretation

- The repository does not contain the actual Expo frontend origin, production API URL, Firebase Web App values, or a real test-account specification. Obtain them from the frontend/project owner before a shared-environment run.
- `/legacy/status/:ownerUid` exposes request status, not death-report status. Verify death report and owner transition with authorized Firestore tooling; do not add direct beneficiary Firestore reads.
- `POST /auth/join` invalid/expired/used-code outcomes are service-level `{error:...}` bodies and may still use HTTP 201; the frontend must inspect response fields as well as status.
- AI returns HTTP 201 for success, denial, and provider-error result bodies. Inspect `status` and `error.code`; do not infer AI success from HTTP status alone.
- Published entries are append-only and cannot be edited. Create separate fixture entries for family/private/future cases rather than trying to modify one after publication.
- Death report requires a beneficiary grant in `active` or `released` state. After verifying revocation, renew via a new request and owner approval/activation before continuing the death-report segment.
- Direct client reads are owner-only for profile/entries where allowed, and all client writes are denied by rules; beneficiary projections are API-only.

## Tier 1 frontend implementation acceptance

Use separate owner, beneficiary, and unrelated Firebase Auth users. For each protected request send `Authorization: Bearer <current ID token>`. Route schemas, exact response envelopes, Firestore paths, and common mistakes are in [FRONTEND_INTEGRATION.md](./FRONTEND_INTEGRATION.md#exact-flow-contract-and-frontend-acceptance).

### Beneficiary setup and owner relationships

- [ ] Create/sign in beneficiary with Firebase client Auth, retrieve the current token, then call `POST /auth/join` using `{ "code": "<inviteCode>", "name": "<name>" }`. Pass only when response has `role:"recipient"`, expected `ownerUid`, and no `error`. Invalid/used/expired/already-profiled codes return 201 `{error}`; treat those as failures.
- [ ] Call owner `GET /people`; implement loading, empty, retry, and success list. Accept `{people:[{uid,role,ownerUid,name,handle}]}`; `deceased` is not returned. A listed person is not proof of an active grant.

### Policy and legacy request lifecycle

- [ ] Owner creates policy with `POST /policies` `{ "policyText": "<valid policy>" }`; show success only when returned `policyId` and `status:"active"` are present.
- [ ] Display `GET /policies/active`; handle JSON `null`, loading, and failure separately. Freeze via `POST /policies/<policyId>/freeze`, then refresh and confirm active policy is null.
- [ ] Beneficiary requests with `POST /legacy/request` `{ "ownerUid":"<ownerUid>" }`, stores `requestId`, and sees `pending`. Refresh using `GET /legacy/status/<ownerUid>` and handle `not_requested`.
- [ ] Owner calls approve or deny only from pending; activate only from approved; revoke only from approved/active/released. Handle 403/404/409 by displaying a safe message and refreshing state.
- [ ] Beneficiary calls cancel only while pending using `POST /legacy/requests/<requestId>/cancel`; verify `cancelled`. A pending request never grants content access.

### Permitted content, AI, and legacy release

- [ ] Fetch beneficiary entry through `GET /entries/<entryId>?ownerUid=<ownerUid>&access=<existence|summary|full>`. Render fields only after checking `accessGranted === true`; test each projection and 400 for invalid access.
- [ ] Ask AI through `POST /ai/ask` with `{ "ownerUid":"<ownerUid>", "question":"<question>" }`. On HTTP 201, branch on body `status`. For success display answer and citations/selected IDs/access levels; link details only through authorized backend routes.
- [ ] With no grant, verify `NO_ACTIVE_LEGACY_GRANT`; with active grant but no permitted entries verify `NO_PERMITTED_ENTRIES`. Both are HTTP 201 `status:"denied"`, with empty citations/selected IDs/accessLevels. Clear prior answer/citations on denial.
- [ ] Submit eligible beneficiary report with `POST /legacy/death-reports` `{ "ownerUid":"<ownerUid>" }`; show `status:"pending"` and returned `confirmAfter`. Handle 403/409.
- [ ] There is no death-report status endpoint. Keep `confirmAfter` only in current client state and refresh `GET /legacy/status/<ownerUid>` with backoff; `status:"released"` is the observable release signal. Never query report docs from the frontend.
- [ ] Test a future `releaseDate` before and after backend date using permitted-entry and AI routes. Before release no content/ID can appear; after release grant and policy still apply. Never unlock based on device clock.

### Privacy, authorization, and UI completion

- [ ] Test existing and nonexistent entry IDs using unrelated token; both cross-user outcomes remain safe HTTP 200 `{accessGranted:false,message}` without entry fields.
- [ ] Confirm frontend has no direct reads/writes to another user's entries and no client queries of `invites`, `policies`, `legacyRequests`, `deathReports`, or `aiUseLogs`.
- [ ] Replace unsupported UI statement that face/ID verification is already enforced. No such backend API/control exists.
- [ ] Frontend error parser preserves `statusCode`, `code`, and optional `errors`. Verify bounded 401 token refresh, 403 denial, 404 missing resource, 409 lifecycle conflict, 400 field validation. Do not infer join/AI business success from 201.

Existing backend coverage to reuse before adding tests: `people-integration.test.ts` (invite/join/access/AI), `legacy-integration.test.ts` (transitions/actors), `death-report.integration.test.ts` (delay/freeze/release), `diary/policy-access.integration.test.ts` and `release-date.test.ts` (entry gates), and `firestore-rules.emulator.test.ts` (direct client access). This audit adds no tests or behavior.

### Backend role enforcement check

- [ ] Send a valid Firebase token from an owner profile to owner-only routes; expect normal route behavior.
- [ ] Send a valid recipient token to owner-only routes; expect 403 `{statusCode:403,code:"FORBIDDEN",message:"You are not authorized to perform this action."}`.
- [ ] Send a valid recipient token to recipient-only routes; expect normal route behavior (subject to grant/lifecycle checks).
- [ ] Send a valid owner token to recipient-only routes; expect the same 403 envelope.
- [ ] Send missing/invalid/expired token; expect 401. A missing profile on role-protected route is 404.
- [ ] Confirm `GET /entries/:entryId` and `POST /ai/ask` keep backend service-level owner/recipient access checks and privacy-safe denials; frontend role labels never grant content access.
- [ ] In Swagger `/api` or `/api-json`, verify guarded operations expose `x-required-roles` and 403/404 responses.

Role enforcement is additive at the controller boundary. It does not alter policy outcomes, release-date gates, cross-user entry service behavior, legacy transitions, delayed death confirmation, or Firestore rules. `AuthGuard` handles token validation first; `RoleGuard` reads the profile role from `users/{uid}`.

### Owner activity feed

- [ ] Call `GET /activity` with the signed-in owner's bearer token; expect HTTP 200 `{items,nextCursor}`.
- [ ] Render each item using `activityId`, `action`, optional `actorUid`, normalized ISO `createdAt` (or null), and event-specific `details`.
- [ ] Paginate using `limit` (1–100, default 20) and the returned `nextCursor`; stop when it is null. `cursor` is an activity ID, not a timestamp.
- [ ] Apply `action` only as an exact event filter; handle unknown action values as an empty list.
- [ ] Verify a recipient gets 403, missing/invalid token gets 401, malformed query or unknown cursor gets 400, and another owner's events never appear.
- [ ] Treat the feed as an audit/history view. It contains only events existing backend writers already record; it is not a complete timeline of every action, and `aiUseLogs` is a separate store.

### Owner mood calendar

- [ ] Call `GET /entries/mood-calendar` with the owner's Firebase bearer token; expect HTTP 200 `{days,totalEntries}`.
- [ ] Render days descending by `date`, and each entry's `mood` with optional journal/time metadata. Treat `journal`, `entryTime`, and `createdAt` as nullable.
- [ ] Filter by inclusive `startDate`/`endDate` (`YYYY-MM-DD`) and exact `journal` when selected. Invalid dates or reversed ranges return 400.
- [ ] Verify hidden entries are excluded, and a different owner's moods never appear. The API includes only visible entries with integer mood values 1–5.
- [ ] Verify recipient token receives 403 and missing/invalid/expired token receives 401. Do not query Firestore directly or request mood data using a client-supplied owner UID.

### Owner On This Day

- [ ] Call `GET /entries/on-this-day` with the signed-in owner's bearer token; omit `date` for server current date or pass `?date=YYYY-MM-DD` for a validated reference date.
- [ ] Expect HTTP 200 `{date,entries,totalEntries}`. Render entry cards from `entryId`, `title`, `entryDate`, `entryTime`, `journal`, `mood`, and `createdAt`; optional legacy metadata can be null.
- [ ] Verify only `isHidden === false` entries from `users/{authenticatedUid}/entries` are returned, with `entryDate` earlier than the reference date and matching month/day. Results are ordered newest year first; body text is not returned.
- [ ] Verify today/reference-date entries, future entries, different month/day entries, hidden entries, and other owners' entries are absent.
- [ ] Verify malformed/impossible dates and unknown query parameters return 400; recipient token returns 403; missing/invalid/expired token returns 401.
- [ ] Connect the currently static Star/On This Day frontend view to this route. Never query another owner's Firestore entries or unlock records using the device clock.
