# Frontend Integration Guide

This guide describes the current backend contract. Deployment URLs and Firebase Web App values are project-specific and are not stored in this repository.

## Connected frontend snapshot (2026-11-29)

The current Expo source is in the sibling checkout `Eternita-frontend/eternita-frontend`. Project feedback says Firebase Authentication and API communication work. Source inspection shows the following call sites; this is not a claim that a complete real-device legacy journey has been verified.

| Journey | Screen / request | Body fields and authorization | UI result states | Status and remaining work |
|---|---|---|---|---|
| Sign in/token | `src/app/sign-in.tsx` -> `GET /auth/me` | Firebase email/password sign-in, then `Authorization: Bearer <getIdToken()>`; no body | Inline sign-in/profile error; owner route on success | Connected for owner. `owner.tsx` listens to `onIdTokenChanged`; test expiry and retry after 401. |
| Register/profile | `src/app/register.tsx` -> `POST /auth/register-owner` then Firebase sign-in and `GET /auth/me` | Public register `{email,password,displayName}`; profile call bearer token | Loading and inline error; route after profile success | Connected. No profile edit. Backend creates Firebase Auth user, so frontend should not call client `createUserWithEmailAndPassword` before this route. |
| Diary create/list/publish | `OwnerHomeScreen` -> `GET /entries`, `POST /entries`, `POST /entries/:entryId/publish` | All bearer; create fields in Diary section below; UI creates draft (`isDraft:true`) then explicitly publishes | Loading, load/save/publish errors, empty state; selected entry detail and publish action | Connected for this subset. |
| Entry get/edit/favorite/delete/versions | API wrappers exist in `features/diary/api.ts`, but no current screen action calls them | Bearer; use exact request schemas in Diary section | No corresponding connected UI states | Not connected. Wrapper response typings need correction: entry `entryId` vs expected `id`; favorite/hidden `entryId`; versions endpoint returns array, not `{versions}`. `GET /entries` array contract has been aligned in frontend source. |
| Invite and beneficiary join | Owner Legacy tab -> `POST /invites`; join wrapper exists but is not used by a screen | Invite bearer `{handle,name}`; join bearer `{code,name}` | Invite form shows result/error; no join screen | Invite creation connected. Beneficiary Firebase account creation/sign-in and join journey missing in UI. |
| People list | `GET /people` wrapper exists, no screen call | Bearer; no body | No list/loading/empty/error UI | Not connected. Frontend `Person` type includes `deceased`; backend response currently does not. |
| Policy, legacy request lifecycle, death report | No screen/API call | Existing routes and schemas described in API contract sections below | No connected success, pending, denial, transition, or failure states | Backend routes exist; UI is not connected. |
| Permitted entry and AI | Asker preview and owner Ask screen are static/mock; ask controls are disabled | Backend supports `GET /entries/:entryId?ownerUid=&access=` and `POST /ai/ask` | No API loading/error/citation/refusal rendering | Not connected. Do not treat mock content as API output. |
| CORS and normalized errors | Backend `src/main.ts` and exception filter; frontend API client parses errors | Actual browser origin must match allowlist; protected request bearer token | Entry screen maps API errors to user-facing generic messages | Development defaults are `http://localhost:8081` and `http://localhost:19006`; configure the actual Expo origin. No production URL is present in source. |

### Screen and navigation gaps

Current screens with static or preview-only content include Asker/Ask, Star/mood calendar, Legacy except invite creation, Vault, and face-check. There is no invite-code acceptance screen, beneficiary request/status screen, owner policy/request management screen, beneficiary entry reader, death-report submission/status screen, or citation display. Verify routes/navigation as those screens are connected. The diary has loading/error/empty feedback; static preview screens do not have backend loading/error states because they do not call the backend.

The frontend API client receives a token per request. The owner shell refreshes token state through `onIdTokenChanged`, and Firebase `getIdToken()` is used. No explicit retry/re-auth path after a protected API returns 401 was found. The client should refresh once with `getIdToken(true)` and retry only if the backend contract and UX are reviewed; never retry indefinitely or downgrade a 401 to success.

No service-account key, Gemini key, database credential, or backend secret was found in frontend source. `EXPO_PUBLIC_API_BASE_URL` and Firebase Web configuration are client settings; Firebase ID tokens remain credentials and must not be committed/logged. Keep backend-only `FIREBASE_KEY_PATH`, service-account JSON, and `GEMINI_API_KEY` on the server. Never put them in Expo `EXPO_PUBLIC_*` variables.

## Prioritized connected implementation plan

Use the tiered plan in [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) as the full task matrix, including backend/frontend work, Firestore impact, tests, complexity, dependencies, acceptance criteria, and authorization/legacy risk. The immediate order is: beneficiary join and people list; policy/request lifecycle screens; permitted-entry and AI citation/refusal UI; death-report pending/release experience; then complete owner entry actions and align wrapper types. Firestore paths and lifecycle constraints remain as documented below; these tasks must not weaken server authorization or rules.

## Contract comparison and newly available routes

The following are verified against the frontend wrappers under `src/features/` and backend controllers/DTOs. Backend contracts are documented here without silently reshaping existing responses for currently unused frontend wrappers.

| Item | Backend contract | Frontend contract | Integration action |
|---|---|---|---|
| Entry IDs | Persisted entry objects and mutation results identify entries with `entryId`. | `DiaryEntry` requires `id`; `entryId` is optional. The screen mapper accepts either. | Normalize in frontend API typing; do not change backend identifiers. |
| Versions | `GET /entries/:entryId/versions` returns `EntryVersion[]`, each with `versionId`. | Wrapper expects `{versions: EntryVersion[]}` and its type uses `id`. | Update frontend type to a raw array and `versionId`. |
| Favorite/hide | Responses `{entryId,isFavorite}` and `{entryId,isHidden}`. | Wrappers expect `{id,...}`. | Align wrapper return types. |
| People | `GET /people` returns `{people:[{uid,role,ownerUid,name,handle}]}`. | `Person` requires `deceased:boolean`. | Make frontend property optional/remove it. Backend omission is intentional; existing tests assert it stays omitted. |
| Profile update | Newly added `PATCH /auth/me`, bearer required, owner role only. Body is strict and accepts any nonempty subset of `displayName`, `reminderTime`, `autoLockMinutes`. | No wrapper/screen currently. | Request/response below. |
| Journal names/filter | Newly added `GET /entries/journals` and optional `GET /entries?journal=...`. | No wrapper/screen currently. | Request/response below. |
| AI | `POST /ai/ask` requires `ownerUid`, `question`, optional `promptCategory`; returns 201 with `answer,status,error,citations,selectedEntryIds,accessLevels`. | No wrapper or request is wired. | Treat `status` (`success`, `denied`, `error`) as authoritative; 201 alone is not success. |
| Cross-user entry | `GET /entries/:entryId?ownerUid=...&access=existence\|summary\|full`; allowed projection varies by access level. Safe denial is 200 `{accessGranted:false,message}`. | No cross-user wrapper/screen. | Add separate result union; do not expect the owner's full entry object on every projection. |
| Errors | HTTP failure: `{statusCode,code,message,errors?}`. Auth 401, forbidden 403, validation 400, missing 404, lifecycle conflict 409. Some business results remain 201 with `{error}`. | `ApiError` keeps message/status only, discarding `code` and validation `errors`; application `error` strings are recognized. | Preserve stable generic messaging but retain `code`/`errors` if the UI needs field handling. |
| Token refresh | Backend returns 401 for a missing/invalid/expired ID token. Firebase `getIdToken()` refreshes as needed; explicit forced refresh is `getIdToken(true)`. | `onIdTokenChanged` updates owner token state, but API client has no 401 retry. | Add a bounded frontend-only refresh/retry policy if desired; no backend auth change is needed. |

### Owner profile update

`PATCH /auth/me` requires `Authorization: Bearer <Firebase ID token>` and JSON. Allowed request fields:

```json
{
  "displayName": "Alaaya Santos",
  "reminderTime": "20:00",
  "autoLockMinutes": 10
}
```

All fields are optional individually, but at least one is required. `displayName` is trimmed and must contain 1â€“100 characters; `reminderTime` must be 24-hour `HH:mm`; `autoLockMinutes` must be an integer from 1 through 1440. Unknown fields such as `uid`, `role`, `email`, or Firebase Auth fields return 400. Recipients receive 403. Success is HTTP 200 and has the same shape as `GET /auth/me`: `{uid,role,name,handle,settings}`. `displayName` is returned as profile `name`; settings merge with existing settings. Firestore path: `users/{uid}`. Swagger describes the DTO and response.

### Owner journals and entry filter

`GET /entries/journals` requires bearer auth and returns `{ "journals": ["Personal", "Family"] }`. It derives unique journal labels from the authenticated owner's visible entries; list order follows the newest visible entry for each journal. It does not create a separate journal entity.

`GET /entries?journal=Personal` requires bearer auth and returns the same plain entry array as unfiltered `GET /entries`, filtered by exact journal-name match. Visible entries remain sorted newest first. `journal` must be a nonempty string of at most 100 characters; an unknown valid name returns `[]`. Both routes read only `users/{authenticatedUid}/entries`; no Firestore rule/index change was made.

## Base URLs

| Client | Base URL |
|---|---|
| Local development on the backend computer | `http://localhost:3000` |
| Android emulator | `http://10.0.2.2:3000` |
| Physical device on the same LAN | `http://<backend-computer-LAN-IPv4>:3000` |
| Expo web | `http://localhost:3000` (frontend origin must be in `CORS_ALLOWED_ORIGINS`) |
| Production | `<HTTPS backend URL>` |

Use the configured `PORT` if it differs from 3000. A physical device needs a reachable LAN address and firewall access. Do not use plain HTTP for production.

## Firebase sign-in and API authentication

The frontend needs the Firebase Web App configuration from Firebase Console → Project settings → Your apps → Web app. Set these frontend-only values in the frontend's own environment:

```dotenv
EXPO_PUBLIC_FIREBASE_API_KEY=<web-api-key>
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
EXPO_PUBLIC_FIREBASE_PROJECT_ID=<project-id>
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=<project-id>.firebasestorage.app
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=<sender-id>
EXPO_PUBLIC_FIREBASE_APP_ID=<web-app-id>
EXPO_PUBLIC_API_BASE_URL=http://localhost:3000
```

Enable the intended Firebase Authentication provider in the project. **For a new owner account, do not call Firebase client `createUserWithEmailAndPassword` first.** Send the registration request below to `POST /auth/register-owner`; the backend creates both the Firebase Auth account and Firestore owner profile. After it returns 201, sign in through Firebase client Auth and retrieve an ID token. For an existing account, use Firebase client sign-in directly:

```ts
const idToken = await auth.currentUser?.getIdToken();
if (!idToken) throw new Error("No signed-in Firebase user");
```

Send it on every protected backend request, refreshing it when Firebase reports expiration:

```http
Authorization: Bearer <Firebase ID token>
Content-Type: application/json
```

`POST /auth/register-owner` creates the Firebase Auth account and owner Firestore profile itself and is public. Its request body contains only `email`, `password`, and `displayName`; validate any password confirmation field in the UI and do not include it in the API body. Do not also create the Auth user from the client before calling this endpoint. After successful registration, sign in with Firebase client Auth to obtain the token. For normal sign-in, Firebase Auth is the source of the token; do not send a UID as authentication. The backend verifies the token with Firebase Admin and derives the caller UID from the verified token.

## Routes

All routes below require `Authorization: Bearer <token>` except `POST /auth/register-owner` and `GET /health/database`. Nest returns 201 for POST by default and 200 for GET/PATCH/DELETE. Request fields described as strict reject unknown fields.

### Account and people

**`POST /auth/register-owner`** (public), body:

```json
{"email":"owner@example.com","password":"<user-chosen-password>","displayName":"Owner Name"}
```

Email must be valid and at most 254 characters; password is 6–128 characters; displayName is trimmed, non-empty, max 100. Success 201:

```json
{"uid":"<firebase-uid>","role":"owner","name":"Owner Name","handle":"owner"}
```

**`GET /auth/me`**: no body; success is `{uid,role,name,handle,settings}`. If no profile exists, current behavior returns `{ "error": "Register an Alaala profile first" }`.

**`POST /invites`**, body (strict):

```json
{"handle":"maria_santos","name":"Maria Santos"}
```

Both fields are trimmed non-empty strings, max 100. Success 201: `{inviteId,code,handle,name,expiresAt}`. Invite expiry is seven days.

**`POST /auth/join`**, body (strict): `{"code":"ABC123","name":"Maria Santos"}`. Code is trimmed, uppercased, and must contain 6–64 uppercase letters, digits, or hyphens; name is trimmed non-empty, max 100. Success 201: `{uid,role:"recipient",ownerUid,name,handle}`. Invalid/expired/used invites and an existing profile remain business result bodies `{error:"..."}` under the current service contract.

**`GET /people`**: no body; success `{people:[{uid,role,ownerUid,name,handle}]}`.

### Diary entries

`POST /entries` body:

| Field | Requirement |
|---|---|
| `title` | required string, 1–200 chars |
| `originalText` | required string, 1–20,000 chars |
| `journal` | required string, 1–100 chars |
| `entryDate` | required `YYYY-MM-DD` pattern |
| `entryTime` | required `HH:mm` pattern |
| `mood` | required integer 1–5 |
| `releaseDate` | optional `YYYY-MM-DD` pattern |
| `people`, `tags` | optional arrays of strings matching `^[a-z][a-z0-9_]{0,30}$`; default `[]` |
| `isFavorite` | optional boolean |
| `isDraft` | optional boolean; default `true` |
| `writingMode` | optional `verbatim`, `lightfix`, or `review`; default `verbatim` |

Example:

```json
{"title":"A memory","originalText":"The original diary entry.","journal":"Personal","entryDate":"2026-11-28","entryTime":"14:30","mood":4,"people":[],"tags":[],"isDraft":true,"writingMode":"verbatim"}
```

Success 201 returns an entry object with `entryId,ownerUid,title,originalText,journal,entryDate,entryTime,mood,people,tags,isFavorite,isDraft,writingMode,finalText,isHidden,currentVersion,previousHash,entryHash,createdAt,updatedAt`; `releaseDate` is present if supplied. Published entries also have `publishedAt` and `sequence`.

**`GET /entries`**: no body or query; success 200 is an array of `{entryId,...storedEntryFields}`, newest first.

**`GET /entries/:entryId?ownerUid=<uid>&access=<level>`**: `ownerUid` is optional; `access` is optional and defaults to `full`. Its allowed values are `existence`, `summary`, `full`; other values return 400. Owner response is the stored entry plus `entryId`. Cross-user success varies by requested level: existence `{accessGranted:true,exists:true}`, summary `{accessGranted:true,summary}`, full `{accessGranted:true,title,content,createdAt}`. Privacy-preserving denials remain `{accessGranted:false,message}`.

Other entry routes:

| Method and route | Body | Success |
|---|---|---|
| `PATCH /entries/:entryId` | Any subset of create fields, with the same constraints | 200 `{entryId,currentVersion,updatedAt}`; only drafts can be edited |
| `POST /entries/:entryId/publish` | none | 201 `{entryId,previousHash,entryHash,sequence,publishedAt}` |
| `PATCH /entries/:entryId/favorite` | strict `{"isFavorite":true}`; boolean required | 200 `{entryId,isFavorite}` |
| `DELETE /entries/:entryId` | none | 200 `{entryId,isHidden:true}` (soft hide) |
| `GET /entries/:entryId/versions` | none | 200 array of `{versionId,entryId,version,content,previousHash,entryHash,createdAt}` |

### Policies and legacy access

**`POST /policies`** body `{"policyText":"..."}` (trimmed, 1–100000 chars); success 201 `{policyId,ownerUid,policyText,compiledFacts,version,status}`. **`GET /policies/active`** returns the active policy object or `null`. **`POST /policies/:policyId/freeze`** has no body; success 201 `{policyId,status:"frozen"}`.

**`POST /legacy/request`** body (strict) `{"ownerUid":"<uid>"}`; ownerUid is trimmed non-empty, max 128. Success 201 safe request fields: `{requestId,status,decision,decisionAt,activatedAt,revokedAt,createdAt,updatedAt}`. **`GET /legacy/status/:ownerUid`** returns those fields or `{status:"not_requested"}`.

Action routes (no body): `POST /legacy/requests/:requestId/approve`, `/deny`, `/activate`, `/revoke`, `/cancel`. Success 201 returns the safe request fields above. Existing actor and lifecycle rules remain enforced by the backend.

**`POST /legacy/death-reports`** body (strict) `{"ownerUid":"<uid>"}`; same ownerUid validation. Success 201 returns `{reportId,status,confirmAfter}`. Eligibility and delayed-confirmation lifecycle are backend-controlled.

### AI and health

**`POST /ai/ask`** strict body `{ownerUid,question,promptCategory?}`. ownerUid and question are required trimmed non-empty strings; question max 4000, optional promptCategory max 100. Success 201:

```json
{"answer":"...","status":"success","error":null,"citations":["..."],"selectedEntryIds":["..."],"accessLevels":{"<entryId>":"full"}}
```

Denial and provider-failure bodies use `status:"denied"` or `status:"error"`, safe generic answers, and structured error codes; the backend does not expose unauthorized entry content. **`GET /health/database`** is unauthenticated and returns database connectivity status.

## Errors

The global exception filter returns predictable errors as:

```json
{"statusCode":400,"code":"VALIDATION_ERROR","message":"Invalid request data","errors":{"field":["validation detail"]}}
```

Other normalized envelopes are `{statusCode,code,message}`. Stable generic messages:

| Status | Code | Message |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | `Invalid request data.` |
| 401 | `UNAUTHORIZED` | `Missing, invalid, or expired Firebase ID token.` |
| 403 | `FORBIDDEN` | `You are not authorized to perform this action.` |
| 404 | `NOT_FOUND` | `The requested resource was not found.` |
| 409 | `CONFLICT` | `The request conflicts with the current resource state.` |
| 500 | `INTERNAL_SERVER_ERROR` | `Internal server error.` |

Some service-level failures intentionally remain HTTP-success result bodies, including invite errors and cross-user access denials. Consume both HTTP status and response JSON. Do not treat a denial body as access granted.

## CORS and environment

`CORS_ALLOWED_ORIGINS` is a comma-separated exact-origin allowlist. Development defaults in `src/main.ts` are `http://localhost:8081` and `http://localhost:19006`; set the actual Expo web origin if it differs. For example, `http://localhost:8081,http://localhost:19006`. In production, configure explicit HTTPS origins; an unset allowlist permits no browser origins and `*` is rejected. Native Expo requests are not governed by browser CORS.

Backend settings are documented in [`.env.example`](../.env.example): `APP_ENV`, `PORT`, `FIREBASE_PROJECT_ID`, `FIREBASE_KEY_PATH` or `GOOGLE_APPLICATION_CREDENTIALS`, `FIRESTORE_EMULATOR_HOST`, `GEMINI_API_KEY`, `CORS_ALLOWED_ORIGINS`, and `DEATH_REPORT_CONFIRMATION_DELAY_MINUTES`. The frontend uses `EXPO_PUBLIC_API_BASE_URL` and Firebase Web configuration values above.

Never expose Firebase Admin credentials or service-account JSON, Gemini API keys, database credentials, backend `.env` secrets, or Firebase ID tokens. Firebase Web App configuration is client configuration; it is not an Admin credential. `.gitignore` excludes `.env` and service-account JSON filename patterns.

## OpenAPI

Swagger UI: `/api`. OpenAPI JSON: `/api-json`. Both are served by the backend and document bearer authentication.
