# Frontend Integration Guide

This guide describes the current backend contract. Deployment URLs and Firebase Web App values are project-specific and are not stored in this repository.

## Connected frontend snapshot (2026-12-13)

The current Expo source is in the sibling checkout `Eternita-frontend/eternita-frontend`. Project feedback says Firebase Authentication and API communication work. Source inspection shows the following call sites; this is not a claim that a complete real-device legacy journey has been verified.

| Journey | Screen / request | Body fields and authorization | UI result states | Status and remaining work |
|---|---|---|---|---|
| Sign in/token | `src/app/sign-in.tsx` -> Firebase Auth, then `GET /auth/me` | Firebase email/password sign-in, then `Authorization: Bearer <verified ID token>`; no body | Unverified accounts go to the verify-email screen; verified accounts route by profile role | Connected. Protected API routes reject unverified ID tokens; `POST /auth/join` is the only pre-verification exception. |
| Register/profile | `src/app/register.tsx` -> owner registration or Firebase recipient registration, then `src/app/verify-email.tsx` | Owner registration `{email,password,displayName}`; recipient redeems invite with a Firebase bearer token before email verification | Firebase sends a verification email; verification screen supports resend, automatic status checking on app return, and manual checking | Connected. After verifying, the client reloads Firebase user state, refreshes the ID token, loads the profile, and routes by role. |
| Diary create/list/publish | `OwnerHomeScreen` -> `GET /entries`, `POST /entries`, `POST /entries/:entryId/publish` | All bearer; create fields in Diary section below; UI creates draft (`isDraft:true`) then explicitly publishes | Loading, load/save/publish errors, empty state; selected entry detail and publish action | Connected for this subset. |
| Entry get/edit/favorite/delete/versions | API wrappers exist in `features/diary/api.ts`, but no current screen action calls them | Bearer; use exact request schemas in Diary section | No corresponding connected UI states | Not connected. Wrapper response typings need correction: entry `entryId` vs expected `id`; favorite/hidden `entryId`; versions endpoint returns array, not `{versions}`. `GET /entries` array contract has been aligned in frontend source. |
| Invite and beneficiary join | Owner Legacy tab -> `POST /invites`; recipient registration and `src/app/asker.tsx` redeem invitations | Invite bearer `{handle,name}`; join bearer `{code,name}` | Invitation errors appear inline; after joining, the recipient must verify email before app access | Connected. `POST /auth/join` is the only protected route that accepts an unverified ID token so a new recipient can link to the owner. |
| People list | `GET /people` wrapper exists, no screen call | Bearer; no body | No list/loading/empty/error UI | Not connected. Frontend `Person` type includes `deceased`; backend response currently does not. |
| Policy, legacy request lifecycle, death report | No screen/API call | Existing routes and schemas described in API contract sections below | No connected success, pending, denial, transition, or failure states | Backend routes exist; UI is not connected. |
| Permitted entry and AI | Asker preview and owner Ask screen are static/mock; ask controls are disabled | Backend supports `GET /entries/:entryId?ownerUid=&access=` and `POST /ai/ask` | No API loading/error/citation/refusal rendering | Not connected. Do not treat mock content as API output. |
| CORS and normalized errors | Backend `src/main.ts` and exception filter; frontend API client parses errors | Actual browser origin must match allowlist; protected request bearer token | Entry screen maps API errors to user-facing generic messages | Development defaults are `http://localhost:8081` and `http://localhost:19006`; configure the actual Expo origin. No production URL is present in source. |
| Constellation and emotion symbols | Owner Star screen -> owner entries, people, and `/entries/:entryId/constellation-photo` | Authenticated owner; photo upload is multipart `photo`, JPEG/PNG/WebP, max 5 MiB | Select entry stars, linked people, image-picker upload, and mood-symbol filter | Connected. Photos use Cloudinary authenticated delivery and an owner-authenticated backend image proxy; photo metadata remains outside the hash-chained entry document. |
| Final Wishes | Owner Legacy screen -> `/legacy/items/final-wishes`; Asker Legacy screen -> `/legacy/items/final-wishes/for-owner/:ownerUid` | Owner creates/publishes before trigger; recipient read requires confirmed death, released grant, and policy allow | Separate sealed-item composition and recipient view | Connected. Final Wishes are not date-scheduled Letters of Wishes. |

### Screen and navigation gaps

Current screens with static or preview-only content include Asker/Ask, Vault, and face-check. The Star screen uses real published entries and mood data; Legacy includes the owner/recipient Final Wishes flows. Verify routes/navigation as remaining screens are connected. The diary has loading/error/empty feedback; static preview screens do not have backend loading/error states because they do not call the backend.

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
| AI | `POST /ai/ask` requires `ownerUid`, `question`, optional `promptCategory`; returns HTTP 201 with `answer,status,error,citations,selectedEntryIds,accessLevels` for success, denial, and handled AI errors. | No wrapper or request is wired. | Clients must read `status` (`success`, `denied`, `error`) as authoritative; denials intentionally return HTTP 201, so HTTP status 201 alone is not success. |
| Memory summaries | `POST /entries/summaries/weekly` `{ownerUid?,weekOf}`, `POST /entries/summaries/monthly` `{ownerUid?,month}`, and `POST /entries/summaries/life-story` `{ownerUid?}`. Bearer required; owner UID defaults to the caller. Week is Monday-Sunday and periods use Asia/Manila calendar dates. | New routes; no frontend caller yet. | All outcomes use HTTP 201, following `/ai/ask`'s POST status convention. Clients must read `status`: `success`, `nothing_to_summarize`, or `error`. Unknown owner, recipient no-access, and no-content responses use the same fixed no-content result. |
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

### Email verification

Email verification is handled by Firebase Authentication on the client; the backend does not send the verification email. Enable Email/Password sign-in and configure the Firebase email verification template. New owners are created by `POST /auth/register-owner`, then the client signs them in and sends the verification email. New recipients create a Firebase account and redeem the owner's invite before verification so the account can be linked.

The client blocks unverified users at sign-in and waits on the verify-email screen. The user opens the email link and returns to the app; the screen reloads Firebase user state automatically on app launch or return to the foreground. It then forces a fresh ID token before loading the profile and routing by role. A manual check remains available as a fallback. All protected backend routes require the verified-email claim; only `POST /auth/join` permits an unverified token, solely for invite redemption. Existing unverified accounts can sign in to resend the email and retry verification.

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

Example:

```json
{"title":"A memory","originalText":"The original diary entry.","journal":"Personal","entryDate":"2026-11-28","entryTime":"14:30","mood":4,"people":[],"tags":[],"isDraft":true}
```

Success 201 returns an entry object with `entryId,ownerUid,title,originalText,journal,entryDate,entryTime,mood,people,tags,isFavorite,isDraft,finalText,isHidden,currentVersion,previousHash,entryHash,createdAt,updatedAt`; `releaseDate` is present if supplied. The owner's policy default writing mode is used when the request does not supply `writingMode`; a valid per-entry request value overrides that default. Published entries also have `publishedAt` and `sequence`.

**`GET /entries`**: no body or query; success 200 is an array of `{entryId,...storedEntryFields}`, newest first.

Future messages are `LETTERENTRY` subtypes in this same collection. Their list objects include subtype fields `entryType:"LETTERENTRY"`, `recipientId`, `releaseDate`, and `isReleased`. `isReleased` is a display cache and never grants access. The frontend may create/manage these through the dedicated routes below; existing regular-entry objects keep their current fields.

**`GET /entries/:entryId?ownerUid=<uid>&access=<level>`**: `ownerUid` is optional; `access` is optional and defaults to `full`. Its allowed values are `existence`, `summary`, `full`; other values return 400. Owner response is the stored entry plus `entryId`. Cross-user success varies by requested level: existence `{accessGranted:true,exists:true}`, summary `{accessGranted:true,summary}`, full `{accessGranted:true,title,content,createdAt}`. Privacy-preserving denials remain `{accessGranted:false,message}`.

Other entry routes:

| Method and route | Body | Success |
|---|---|---|
| `PATCH /entries/:entryId` | Any subset of create fields, with the same constraints | 200 `{entryId,currentVersion,updatedAt}`; only drafts can be edited |
| `POST /entries/:entryId/publish` | none | 201 `{entryId,previousHash,entryHash,sequence,publishedAt}` |
| `PATCH /entries/:entryId/favorite` | strict `{"isFavorite":true}`; boolean required | 200 `{entryId,isFavorite}` |
| `DELETE /entries/:entryId` | none | 200 `{entryId,isHidden:true}` (soft hide) |
| `GET /entries/:entryId/versions` | none | 200 array of `{versionId,entryId,version,content,previousHash,entryHash,createdAt}` |

### Bucket list

Owner write and management routes require a Firebase bearer token and the authenticated profile must have the `owner` role. Items are scoped to the caller; clients do not send an `ownerId`.

**`POST /bucket-list`** creates an open item. Strict JSON body:

```json
{"title":"Visit Japan","notes":"Plan a spring trip"}
```

`title` is required, trimmed, and 1–200 characters. Optional `notes` is at most 2,000 characters. Success is HTTP 201 with `{id,ownerId,title,notes?,status:"open",createdAt,updatedAt,completedAt:null}`; dates are ISO strings.

**`GET /bucket-list`** returns the caller's items as an array, newest first. Optional `?status=open` or `?status=done` filters by status; other query fields or status values are invalid.

**`PATCH /bucket-list/:id`** accepts a strict, nonempty subset of `title`, `notes`, and `status` (`"open"` or `"done"`), with the same title/notes limits. Success is HTTP 200 and returns the complete item. Marking done sets `completedAt`; changing back to open clears it.

**`DELETE /bucket-list/:id`** returns HTTP 200 `{id,deleted:true}`. Another owner's item ID and a nonexistent ID both return the same normalized 404 response. Missing/invalid token is 401; a non-owner role is 403; invalid input is 400. After the death trigger, create/update/delete return 409 while list remains available.

Bucket-list sharing is controlled separately from diary policies. **`PATCH /people/:personUid/bucket-list-access`** requires the owner role and a strict `{"enabled":true}` or `{"enabled":false}` body. It updates `canViewBucketList` for a recipient linked to that owner; owners cannot change it after the death trigger. **`GET /people`** includes the current `canViewBucketList` boolean for each linked person.

**`GET /bucket-list/shared/:ownerUid`** requires the recipient role. It returns `{accessGranted:false,items:[]}` unless the authenticated recipient is linked to that owner and the owner has enabled bucket-list access. When access is granted, it returns `{accessGranted:true,items:[...]}` with the owner's items newest first. Shared access is read-only; recipient write routes remain forbidden.

### Speech transcription

**`POST /speech/transcribe`** requires a Firebase bearer token and the `owner` role. Send `multipart/form-data` with one file field named `audio`; there is no JSON request body. Maximum file size is 10 MiB. Accepted media types are `audio/webm`, `audio/ogg`, `audio/mpeg`, `audio/mp3`, `audio/wav`, `audio/mp4`, and `audio/x-m4a`.

Success is HTTP 201 with the strict response shape `{"transcript":"...","language":"en"}`. Both values are nonempty strings; whitespace is trimmed. The endpoint returns a transcript only and does not persist the audio or transcript.

Missing/invalid authentication returns 401; a non-owner role returns 403. Missing/empty audio or an unsupported media type returns 400, an oversized upload returns 413, and transcription-provider or invalid-result failures return a generic 500. Error responses use the normalized `{statusCode,code,message}` envelope; they do not include provider details or transcript content.

### Future messages

`POST /entries/future-messages` creates a `LETTERENTRY` draft. Body fields are the ordinary entry fields (`title`, `originalText`, `journal`, `entryDate`, `entryTime`, `mood`, optional `people`, `tags`, `writingMode`) plus required `recipientId` and optional date-only `releaseDate`. A missing release date means the message is never released. Creation is always a draft; publish separately. Duplicate title-recipient pairs return HTTP 409 with `{statusCode:409,code:"DUPLICATE_LETTER_TITLE_RECIPIENT",message}`.

`GET /entries/future-messages` lists the authenticated owner's future messages. `PATCH /entries/future-messages/:entryId` edits a draft; `POST /entries/future-messages/:entryId/publish` publishes it into the existing append-only entry hash chain. Recipient reads use the existing `GET /entries/:entryId?ownerUid=<ownerUid>&access=<level>` route and policy-checked projection; the caller must be the stored recipient and have an active grant plus explicit policy allow. Hidden, draft, revoked, frozen-policy-denied, and not-yet-released messages remain unavailable.

For `LETTERENTRY` and Letter of Wishes only, `YYYY-MM-DD` release dates mean midnight in `Asia/Manila` (UTC+8). Release is effective at or after that instant and uses backend time. The effective date is the later of the item's `releaseDate` and a matching named-letter policy date. A scheduled policy date is a gate and does not itself authorize reading. Regular entry release dates retain their existing UTC behavior.

### Letter of Wishes

`POST /legacy/items/letters-of-wishes` creates a draft. Body: `{title,content,releaseDate?,recipientIds,people?,tags?}`. A Letter of Wishes may have multiple recipients. `PATCH /legacy/items/letters-of-wishes/:itemId` edits drafts and recipient links; `POST /legacy/items/letters-of-wishes/:itemId/publish` requires strict body `{"acknowledged":true,"disclaimerVersion":"v1"}`. Publishing without acknowledgement or with a stale version returns HTTP 400. Duplicate title-recipient pairs return the same clear HTTP 409 code described above. `DELETE /legacy/items/letters-of-wishes/:itemId` hides the item.

Owners list items at `GET /legacy/items/letters-of-wishes`. Recipients list policy-checked accessible items at `GET /legacy/items/letters-of-wishes/for-owner/:ownerUid`, or read one through `GET /legacy/items/letters-of-wishes/:itemId?ownerUid=<ownerUid>`. Recipient reads require an active grant, active recipient link, released date, and explicit policy allow; deny overrides allow. Every Letter of Wishes response contains `disclaimer` and `disclaimerVersion`; clients should display the disclaimer before publish acknowledgement and must not substitute their own wording. Hidden/draft items are never returned to recipients or AI. Direct Firestore client access remains denied.

### Final Wishes and constellation photos

Final Wishes use the separate `FINALWISHES` type in `users/{ownerUid}/legacyItems`; they do not accept a release date. Owners create and publish them before the death trigger using `POST /legacy/items/final-wishes` and `POST /legacy/items/final-wishes/:itemId/publish` (the same `acknowledged` and `disclaimerVersion` acknowledgement is required). Owner list/read routes are `GET /legacy/items/final-wishes` and `GET /legacy/items/final-wishes/:itemId?ownerUid=<ownerUid>`. Recipient list/read routes are `GET /legacy/items/final-wishes/for-owner/:ownerUid` and `GET /legacy/items/final-wishes/:itemId?ownerUid=<ownerUid>`. Recipient access requires a published, visible item; an active recipient link; a confirmed-deceased owner; a released legacy grant; and a full-read policy allow from the frozen policy. A scheduled-letter date is never used as a substitute for death confirmation. Responses include the personal-message/legal disclaimer.

Constellation photo routes are owner-only: `GET /entries/:entryId/constellation-photo` returns whether a photo exists, `GET /entries/:entryId/constellation-photo/image` streams it after Firebase bearer-token authorization, multipart `POST /entries/:entryId/constellation-photo` accepts field `photo` (JPEG/PNG/WebP, max 5 MiB), and `DELETE /entries/:entryId/constellation-photo` removes the attached photo. Each route requires a published, visible entry. Cloudinary assets use authenticated delivery; the Cloudinary URL is signed and fetched only by the backend, never returned to the client. Image responses are `private, no-store`. Configure backend-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`; never put the API secret in Expo variables. The API key also needs permission to delete assets in the app's Cloudinary folder for the remove action. Existing photo metadata from Firebase Storage requires uploading those photos again. No Firestore client rule is opened for photo metadata.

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

Backend settings are documented in [`.env.example`](../.env.example): `APP_ENV`, `PORT`, `FIREBASE_PROJECT_ID`, `FIREBASE_KEY_PATH` or `GOOGLE_APPLICATION_CREDENTIALS`, `FIRESTORE_EMULATOR_HOST`, the Cloudinary credentials for constellation photos, `GEMINI_API_KEY`, `CORS_ALLOWED_ORIGINS`, and `DEATH_REPORT_CONFIRMATION_DELAY_MINUTES`. The frontend uses `EXPO_PUBLIC_API_BASE_URL` and Firebase Web configuration values above. `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` is part of Firebase Web app configuration only; photo uploads no longer use Firebase Storage.

Never expose Firebase Admin credentials or service-account JSON, Gemini API keys, database credentials, backend `.env` secrets, or Firebase ID tokens. Firebase Web App configuration is client configuration; it is not an Admin credential. `.gitignore` excludes `.env` and service-account JSON filename patterns.

## OpenAPI

## Tier 1 owner-beneficiary integration contract (source audit 2026-11-29)

Current frontend source has an API wrapper for invites, joining, and people, but the current screens call only invite creation. There are no frontend API wrappers/calls for policy, legacy request lifecycle, cross-user entry access, AI, or death reports. The Asker and Legacy panels are currently preview/local-state UI. The table below is the contract the frontend should wire against; it does not imply that these flows are already connected.

### Shared rules for all protected routes

- Send `Authorization: Bearer <current Firebase ID token>` and `Content-Type: application/json` for JSON bodies. Retrieve/refresh using Firebase client Auth (`await currentUser.getIdToken()`; a bounded retry may use `getIdToken(true)` after a 401). No backend route accepts Firebase passwords except owner registration.
- Protected route auth failures are HTTP 401 with `{statusCode:401,code:"UNAUTHORIZED",message:"Missing, invalid, or expired Firebase ID token."}`. Normalized exception errors use `{statusCode,code,message,errors?}`. Codes include `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, and `INTERNAL_SERVER_ERROR`; field-level `errors` may be present on 400.
- All POST endpoints below use Nest's default HTTP 201 unless called out; GET routes use 200. An HTTP 201 is not sufficient to declare success for `/auth/join` or `/ai/ask`; inspect body `error`/`status`. An entry-access denial is HTTP 200 and must be handled via `accessGranted:false`.
- Do not read cross-user entries, policies, invites, requests, death reports, or AI logs directly from Firestore. Backend Admin SDK authorization is the access-control boundary. Root [`firestore.rules`](../../firestore.rules) intentionally denies client access to those records and all unmatched data.
- Current API helper only retains an error message/status; it drops normalized error `code` and `errors`. Add typed parsing before relying on code-specific recovery or field errors.

### Exact flow contract and frontend acceptance

| # / flow | Route, method, headers, request and validation | Success / error contract | Firestore and backend authorization | UI, common mistake, pass criterion |
|---|---|---|---|---|
| 1. Beneficiary Firebase account setup/sign-in | Firebase client Auth `createUserWithEmailAndPassword` then `signInWithEmailAndPassword`; no backend route for beneficiary credential creation. Then call join flow with its ID token. | Firebase SDK returns authenticated user; call `getIdToken()` for bearer. Firebase errors are client SDK errors, not backend envelopes. | Firebase Auth account exists independently until `/auth/join` writes `users/{uid}`. | Separate account-created, signed-in, and profile-joined states. Never send email/password to `/auth/join` or hardcode token. Pass: token UID is the beneficiary Firebase UID used by join. Current frontend has no beneficiary setup screen. |
| 2. Join invite | `POST /auth/join`; bearer + JSON; `{code,name}`. Both trimmed; code uppercased and must match `^[A-Z0-9-]{6,64}$`; name 1–100 chars. | 201 `{uid,role:"recipient",ownerUid,name,handle}`. Invalid/used code, expired code, or existing profile currently return 201 `{error:string}`. Malformed body is 400 normalized validation envelope; missing token 401. | Reads `invites` by code/status; transaction creates `users/{uid}` and marks `invites/{inviteId}` used with `usedByUid/usedAt`. Caller UID comes only from verified token. | Show join success only when expected `role`, `ownerUid`, and no `error`; show business failure despite 201. Common mistake: assuming HTTP 201 means joined. Pass: one-use code links current Firebase UID to invited owner. Existing wrapper exists, but no screen uses it. |
| 3. Owner trusted people | `GET /people`; bearer; no body. | 200 `{people:[{uid,role,ownerUid,name,handle}]}`; 401 auth error. | Query `users` where `ownerUid == authenticated UID`; returns a limited projection, no `deceased`. Route has `AuthGuard` but no explicit role guard; scope is still the token UID. | Implement loading/empty/error/retry; don't require `deceased` or treat listed people as active grants. Pass: only linked profiles are listed. Existing wrapper is unused; frontend `Person` type incorrectly requires `deceased:boolean`. |
| 4. Create policy | `POST /policies`; bearer + JSON `{policyText}`. Trimmed nonempty string, max 100,000 chars. | 201 `{policyId,ownerUid,policyText,compiledFacts,version:1,status:"active"}`. 400 validation; policy parser/compile errors may be thrown as an exception (confirm exact status through actual invalid-policy case; no stable parser-specific code documented); normalized 401/500 otherwise. | Reads `users/{uid}/entries`, writes/supersedes `users/{uid}/policies/{policyId}` transactionally; checks `users/{uid}.deceased !== true`. Owner UID is authenticated UID. Route has `AuthGuard`, but no explicit profile-role check. | Show submitting/validation/server error/saved state; display compiled facts returned by server. Common mistake: local “Compile” preview is mistaken for saved server policy. Pass: `GET /policies/active` returns the created ID and active status. Current policy editor is local-only. |
| 5. Read active policy | `GET /policies/active`; bearer; no body. | 200 policy document with `policyId` plus stored policy fields (`ownerUid,policyText,compiledFacts,compiledPolicy,version,status,createdAt,updatedAt`), or JSON `null` when none. 401 auth. | Reads latest active `users/{uid}/policies`; only caller's UID scope. Rules deny direct client reads. | Distinguish null (no active policy) from load failure. Avoid displaying compiled internals as proof of authorization. Pass: only current owner's active record or null is shown. No frontend wrapper/call. |
| 6. Freeze policy | `POST /policies/:policyId/freeze`; bearer; no body. | 201 `{policyId,status:"frozen"}`. 404 normalized if missing. 401 auth. (The current route does not check deceased status or lifecycle state before update; UI should avoid assuming other lifecycle semantics.) | Reads/updates `users/{authenticatedUid}/policies/{policyId}`. UID is taken from token; document cannot be selected under another owner. | Confirm action; show success and refresh active policy (expected `null`). Common mistake: only hiding policy editor locally. Pass: own policy becomes frozen; no frontend direct Firestore write. No frontend call. |
| 7. Beneficiary requests access | `POST /legacy/request`; bearer + JSON `{ownerUid}`; trimmed nonempty string max 128. Self-request returns normalized 400. | 201 safe shape `{requestId,status:"pending",decision:null,decisionAt:null,activatedAt:null,revokedAt:null,createdAt,updatedAt}` (timestamps serialize as Firestore timestamp objects/JSON). Duplicate pending/approved/active request is 409; other errors normalized. | Transaction writes `users/{ownerUid}/legacyRequests/{requestId}` with requester UID from token and server timestamps. No direct grant is created until activation. | Show pending and retain request ID; handle duplicate conflict by refresh status. Common mistake: treating request creation as access granted. Pass: status pending and beneficiary still cannot read until owner activates. No frontend integration. |
| 8. Beneficiary request status | `GET /legacy/status/:ownerUid`; bearer; no body. | 200 `{status:"not_requested"}` or safe request fields `{requestId,status,decision,decisionAt,activatedAt,revokedAt,createdAt,updatedAt}`. No owner/requester UIDs are returned. | Reads only request matching caller UID in `users/{ownerUid}/legacyRequests`; rules deny direct read. | Poll with backoff/refresh, handle `not_requested`. Common mistake: expecting list of all requests or death-report state. Pass: requester sees only their latest state. No frontend call. |
| 9. Owner approve / deny / activate / revoke | `POST /legacy/requests/:requestId/{approve|deny|activate|revoke}`; bearer; no body. | Each returns 201 safe request shape as in #8. Valid transitions: pending→approved or denied; approved→active; approved/active/released→revoked. Invalid state 409, wrong actor 403, missing request 404 (normalized). | Finds request by collectionGroup `legacyRequests`; verifies token UID equals `ownerUid`; updates `users/{ownerUid}/legacyRequests/{requestId}`. | Render actions by current state; refresh returned state; show 403/409 generically and refetch. Common mistake: allowing beneficiary to call owner actions or skipping approve before activate. Pass: only owner UID can apply an allowed transition. No frontend wiring. |
| 10. Beneficiary cancels pending request | `POST /legacy/requests/:requestId/cancel`; bearer; no body. | 201 safe request shape with `status:"cancelled"`; only pending allowed; wrong actor 403, invalid state 409, missing request 404. | Same collectionGroup lookup; verifies caller UID equals `requesterUid`; updates request document. | Offer only while pending; show cancellation and refresh. Pass: request is cancelled and cannot be treated as grant. No frontend wiring. |
| 11. Permitted entry access | `GET /entries/:entryId?ownerUid=<ownerUid>&access=<existence|summary|full>`; bearer; no body. `ownerUid` optional (defaults to token UID); access optional, defaults `full`, invalid value 400. | 200 granted projection: existence `{accessGranted:true,exists:true}`; summary `{accessGranted:true,summary}`; full `{accessGranted:true,title,content,createdAt}`. Denial is 200 `{accessGranted:false,message}` (message varies by reason); 401 auth, 400 invalid access. | Reads `users/{ownerUid}/entries/{entryId}` via Admin SDK; cross-user checks hidden state, active/released grant, release date, and policy; owner path is caller UID. Rules allow owner raw reads only and deny recipient reads. | Loading, empty/refused, and granted states. Only render when `accessGranted === true`; render only the projection's fields. Common mistake: trusting query `ownerUid`, requested `access`, local policy, or Firestore rules. Pass: unauthorized and future-dated entries yield no content. No frontend wrapper/screen. |
| 12. AI question | `POST /ai/ask`; bearer + JSON `{ownerUid,question,promptCategory?}`. Required ownerUid nonempty; question trimmed 1–4,000 chars; optional category max 100 chars. | 201 result union; success `{answer,status:"success",error:null,citations:string[],selectedEntryIds:string[],accessLevels:Record<entryId,"existence"|"summary"|"full">}`. Denials/error in #14. Unknown owner is 404 normalized; invalid body 400; auth 401. | Scans all visible owner entries up to a hard ceiling of 500 (501st probe fails closed; it does not silently truncate), applies grant, policy, hidden-state, and release checks server-side; logs scan size plus prompt hash/length, never raw prompt or diary text, to `users/{requesterUid}/aiUseLogs/{logId}`. | Submit/loading, answer, denied, provider error, retry states. Clients must read body `status`; denials return HTTP 201, so 201 alone is not success. No frontend API wrapper. |
| 13. Citations and selected entries | Same `/ai/ask` request/response as #12; no separate citation endpoint. | On success citations are strings and `selectedEntryIds` are IDs; `accessLevels` maps each selected ID. Answer text gets missing citations appended. | Citation metadata is built only for policy-permitted entries; AI log stores selected IDs/access levels. | Display citation chips/links only for IDs in response and resolve details through authorized entry endpoint; never fetch raw document by client Firestore. Common mistake: treating model prose as citation proof or showing full content for `existence` access. Pass: every selected ID is permitted and every displayed detail matches its granted projection. No UI connected. |
| 14. Safe AI denial | Same `POST /ai/ask`. No grant, no protocol, an unpermitted topic, or a pre-release letter not explicitly named for the asker all use the identical neutral response; an explicitly named pre-release letter may reveal only its opening date. | HTTP 201 result with unchanged keys `{answer,status:"denied",error:{code:"NO_PERMITTED_ENTRIES",message:<same safe text>},citations:[],selectedEntryIds:[],accessLevels:{}}` for neutral denials. Provider/scan-ceiling failures use status `error`, generic answer/message, code `AI_BACKEND_ERROR` or provider-defined `GeminiServiceError.code`. | No denied content reaches Gemini; scan size and permitted selection metadata only are logged. Log-write failures are best-effort and do not replace/block the response. | Render safe denial distinctly from API failure; read body `status`, not HTTP 201. |
| 15. Death report | `POST /legacy/death-reports`; bearer + JSON `{ownerUid}`; same `ownerUid` trim/nonempty/max 128 validation. | 201 `{reportId,status:"pending",confirmAfter}`. 403 if caller is owner or has no active/released grant; 409 if already deceased or an active report exists; normalized error body only. | Transaction writes `users/{ownerUid}/deathReports/{reportId}` and `users/{ownerUid}/activity/{eventId}`. Requires an active/released request with `requesterUid` caller. | Confirm irreversible-seeming action; show pending with server `confirmAfter`, explain delay. Do not offer owner-self report. Common mistake: assume request approval alone qualifies; a grant must be active/released. Pass: eligible beneficiary gets pending report and no report data is directly queried. |
| 16. Release status display | No death-report status route. Use `GET /legacy/status/:ownerUid` for the beneficiary's request status; bearer, no body. | Before release it returns request status (e.g. `active`); after delayed confirmation an active request changes to `released`. It never returns report `confirmAfter`, report ID, or confirmed timestamp. | Backend scheduler confirms due `users/{ownerUid}/deathReports` and changes active request docs to released; frozen policies are retained; rules deny client reads. | UI may retain submitted `confirmAfter` locally and refresh status with bounded backoff. Label `released` as access state, not a report detail. Common mistake: polling Firestore or inventing `/legacy/death-reports/:id`. Pass: show released only when status endpoint says so. |
| 17. Release-date-gated entry | Same `GET /entries/:entryId?ownerUid=...&access=...`; AI path is #12. Date is in entry created by owner as `releaseDate` `YYYY-MM-DD`; it is not an access request field. | Before release date: 200 `{accessGranted:false,message:"Entry is not available yet."}`. On/after date: only granted projection if the active/frozen policy and grant permit. AI selected IDs likewise exclude it before date. | Date check uses backend time. Entry in `users/{ownerUid}/entries/{entryId}`; active/released grant and policy are evaluated server-side. | Show unavailable/release date without locally unlocking. Common mistake: device clock check or revealing summary/content before date. Pass: test before/on/after date against server response; no client override can grant access. |

### Contract gaps and frontend security guardrails

1. Owner and recipient route roles are enforced by the backend from `users/{uid}.role`; see the role matrix below. Keep role-specific controls in the UI for clarity, but never treat client-side hiding as authorization. A recipient calling an owner-only endpoint receives 403, before service logic runs.
2. The absence of a death-report status/details endpoint means report-pending UI can only use the POST response cached locally and infer completion from `released` request status. If exact report status is a product requirement, define a privacy-safe contract as a separate future decision; do not query Firestore directly.
3. **Unclear/fragile response contracts:** join failure uses HTTP 201 `{error:string}`; AI outcomes all use HTTP 201 and body `status`; entry denial uses HTTP 200 with `accessGranted:false`; GET active policy may return JSON `null`; timestamps serialize differently depending on Firestore Date/Timestamp serialization. Add wrapper discriminated unions and fixture tests on the frontend.
4. **Missing stable domain error codes:** global exception codes exist for normal HTTP errors, but join business failures have no `code`; entry refusals have no `code`; AI provider-specific codes need not be stable. Frontend should branch on documented fields and treat unknown codes safely.
5. **Security misconceptions to remove:** UI copy currently claims ID-digit/face verification occurs; no backend verification route was found. Local policy “compile” state is not server authorization. A trusted-person list is not an active grant. A requested access level (`full`) does not mean it is granted.
6. **Bypass risks:** never access another owner's `users/{uid}/entries` from Firebase client SDK; never read/write policy, invite, request, death-report, or AI-log collections; never use UI policy text/local clocks to make access decisions; never render requested entry fields before checking `accessGranted`; never treat an HTTP 200/201 alone as approval/success.
7. Error codes from normalized exceptions: `VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `INTERNAL_SERVER_ERROR` 500. Error message is sanitized/generic for 401/403/404/409/500. Validation envelope may contain field-keyed `errors`; client currently discards that map.

Swagger UI: `/api`. OpenAPI JSON: `/api-json`. Both are served by the backend and document bearer authentication.

### Backend role requirements

Every protected call still requires `Authorization: Bearer <Firebase ID token>`. The backend verifies the token, loads `users/{uid}`, and reads its `role`; do not send a role value from the frontend. Owner-only endpoints: `PATCH /auth/me`, `POST /invites`, `GET /people`, owner diary create/list/journals/edit/publish/favorite/delete/version routes, all policy routes, and legacy request approve/deny/activate/revoke. Recipient-only endpoints: legacy request/status/cancel and death-report submission. Entry retrieval and AI ask accept either a registered owner or recipient; service authorization still determines whether the requested data is visible. Join and owner registration keep their existing setup flows. The API document exposes each route's role requirement as `x-required-roles` and documents 403/404.

Expected auth/role errors: missing, invalid, or expired token → 401 `UNAUTHORIZED`; wrong role → 403 `FORBIDDEN`; profile required by a role-guarded route but missing → 404 `NOT_FOUND`. A wrong-role response means the request did not enter the endpoint's service logic. A recipient remains unable to gain access by changing `ownerUid`, `access`, or client Firestore rules.

### Activity feed

`GET /activity` lists only the authenticated owner's activity events. Send `Authorization: Bearer <Firebase ID token>`; no request body is used. The caller must have role `owner`. Optional query parameters: `limit` integer 1–100 (default 20), `cursor` (the previous response's `nextCursor` activity ID), and `action` (exact event action filter, 1–100 characters). Unknown query keys, invalid values, and unknown cursors return normalized HTTP 400. Wrong role returns 403; token errors return 401.

Success is HTTP 200 with `{ "items": [{ "activityId": "activity-id", "action": "deathReportSubmitted", "actorUid": "recipient-uid", "createdAt": "2026-11-29T12:00:00.000Z", "details": { "reportId": "report-id" } }], "nextCursor": null }`. `actorUid` is optional; `createdAt` is ISO 8601 or null for an unreadable legacy timestamp; `details` holds event-specific data. Registration events use `at`; newer lifecycle events use `createdAt`; the API normalizes both and orders newest-first. Request the next page with `?limit=20&cursor=<nextCursor>`. Data is read only from `users/{authenticatedUid}/activity`; never pass another user's UID or query Firestore directly. The current implementation scans the owner's activity subcollection to sort mixed timestamp fields, so backend reads grow with the log.

### Memory summaries

The authenticated owner or recipient may call `POST /entries/summaries/weekly` with `{ownerUid?,weekOf}`, `POST /entries/summaries/monthly` with `{ownerUid?,month}`, or `POST /entries/summaries/life-story` with `{ownerUid?}`. Owners may omit `ownerUid` to use their own profile; recipients must provide the target owner. `weekOf` is a real `YYYY-MM-DD` date identifying a Monday-Sunday week in Asia/Manila; `month` is `YYYY-MM`. Life-story uses favorite entries only. Candidates must be published (`isDraft:false`) and visible (`isHidden:false`), then pass grant, release, and per-entry policy checks before any text reaches Gemini. Only `full` access entries are used. No summaries are cached. Scans fail closed above 500 candidates. Monthly selection prioritizes favorites and then spreads other selections across dates, with at most 30 entries sent to Gemini. A life story with no permitted favorites returns without calling Gemini.

Every route uses HTTP 201 for success, no-content/denial, and handled AI errors, matching `POST /ai/ask`. The response body's `status` is authoritative; clients must distinguish `success`, `nothing_to_summarize`, and `error`. No-access, unknown-owner, and no-content cases return the same fixed result (`summary:"Nothing to summarize."`, `status:"nothing_to_summarize"`, `error:null`, `citations:[]`) with the requested period (`null` for life story). Success returns `{summary,status:"success",error:null,citations,period}`; citations contain entry dates. AI-use logs include operation/period and scan/selection/model/token metadata, not prompts, diary text, or generated summaries.

### Mood calendar

`GET /entries/mood-calendar` requires a valid bearer token for an owner profile. Optional query parameters are inclusive `startDate` and `endDate` in real `YYYY-MM-DD` format, plus exact `journal` (trimmed, 1–100 characters). Unknown query fields, malformed dates, `startDate > endDate`, and invalid journal values return HTTP 400. A recipient receives 403; missing/invalid token receives 401.

HTTP 200 response: `{ "days": [{ "date": "2026-11-29", "entries": [{ "entryId": "entry-123", "mood": 4, "journal": "Personal", "entryTime": "20:30", "createdAt": "2026-11-29T12:30:00.000Z" }] }], "totalEntries": 1 }`. Days are newest date first; entries for each date follow newest-created-first order. `journal`, `entryTime`, and `createdAt` may be null for legacy records missing those fields. The endpoint returns mood/date metadata only, reads the authenticated owner's `users/{uid}/entries`, excludes hidden entries, and does not expose entry text or other users' data. No client Firestore read is needed.

### On This Day

`GET /entries/on-this-day` requires `Authorization: Bearer <Firebase ID token>` for an owner profile. The optional query parameter `date` is a real calendar date in `YYYY-MM-DD` format; omit it to use the backend server's UTC calendar date. Invalid dates and unknown query fields return HTTP 400. Recipient role returns 403; missing/invalid/expired token returns 401.

HTTP 200 response: `{ "date": "2026-11-29", "entries": [{ "entryId": "entry-123", "title": "A family memory", "entryDate": "2024-11-29", "entryTime": "20:30", "journal": "Personal", "mood": 4, "createdAt": "2024-11-29T12:30:00.000Z" }], "totalEntries": 1 }`. `title`, `entryTime`, `journal`, `mood`, and `createdAt` may be null if absent in a legacy entry. The endpoint includes only visible entries dated before the reference date with the same month/day, sorted most recent year first. It reads `users/{authenticatedUid}/entries`, excludes hidden records, omits entry body text, and never accepts an owner UID. Call it when rendering the Star/On This Day view; do not read Firestore directly.
