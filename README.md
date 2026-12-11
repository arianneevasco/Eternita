# Eternita

Eternita is a privacy-controlled personal diary backend. It exposes an authenticated API for diary entries, policy management, legacy access, and grounded AI questions. This README covers the runnable backend API in `eternita-backend`.

The backend package is in `eternita-backend`; run npm commands from that directory. The command is `npm run start:dev` (there is no `npm run start` script).

## Team members

The repository currently lists these four team members:

1. Arianne R. Evasco — Back End
2. Lea Marie B. Gozarin — UI/UX Designer
3. Lyza Gwen B. Guatno — Quality Assurance
4. Lovely E. Montaño — Front End

## Requirements

- Node.js 22 or newer and npm.
- A Firebase project with Authentication and Cloud Firestore enabled.
- Firebase Admin credentials: a service-account JSON file, or Application Default Credentials.
- A Gemini API key to use live AI endpoints.
- Firebase CLI for Firestore-emulator integration tests.

Keep credentials outside source control. Never commit `.env`, service-account files, API keys, or Firebase ID tokens.

## Install and configure

From the repository root, enter the backend directory and install the locked dependencies:

```powershell
Set-Location .\eternita-backend
npm ci
Copy-Item .env.example .env
```

On macOS or Linux, replace the last command with `cp .env.example .env`.

Edit `eternita-backend/.env` and set:

- `FIREBASE_PROJECT_ID` to the Firebase project ID.
- Either `FIREBASE_KEY_PATH` to an absolute path to the Firebase Admin service-account JSON, or configure Application Default Credentials. `GOOGLE_APPLICATION_CREDENTIALS` is an alternative credential-file path.
- `GEMINI_API_KEY` for live AI requests.
- `PORT` if port 3000 is already in use.

The `.env.example` file contains placeholders only. Do not copy real credentials into the repository.

## Run the backend

From `eternita-backend`:

```powershell
npm run start:dev
```

By default, the API listens at `http://localhost:3000`. Open `http://localhost:3000/api` for the Swagger UI, or `http://localhost:3000/api-json` for the OpenAPI document. Use a Firebase ID token with Swagger's **Authorize** control for protected routes.

To register an owner, use `POST /auth/register-owner`. The endpoint creates the Firebase Authentication user and owner profile; sign in through Firebase Authentication to obtain an ID token for subsequent API calls. Create test recipient accounts in Firebase Authentication, invite them with `POST /invites`, and complete the invitation with `POST /auth/join`.

For a REST sign-in from PowerShell, get the Firebase Web API key from Firebase Console > Project settings > General, then use the email and password registered for the test account:

```powershell
$firebaseWebApiKey = Read-Host "Firebase Web API key"
$email = Read-Host "Test account email"
$password = Read-Host "Test account password"
$auth = Invoke-RestMethod `
  -Uri "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=$firebaseWebApiKey" `
  -Method Post `
  -ContentType "application/json" `
  -Body (@{ email = $email; password = $password; returnSecureToken = $true } | ConvertTo-Json)
$idToken = $auth.idToken
```

Paste `$idToken` into Swagger's **Authorize** dialog as a Bearer token. Repeat sign-in for each recipient account when completing invitations.

## Load the fictional QA dataset

The fictional source data is [`Test_Plan/Test_Data.json`](./Test_Plan/Test_Data.json). It is a QA scenario file, not a Firestore export: its IDs such as `OWNER-001` are labels, and its `visibility` field is descriptive rather than an API field. Use the API to create records so the backend generates IDs and maintains the entry hash chain. Do not import the JSON directly into Firestore.

1. Register a disposable owner and sign in to obtain an owner ID token. Create and join the fictional recipient account for Maria Santos. Use the real Firebase UIDs returned by Authentication; do not use the fixture's placeholder IDs.
2. In Swagger, create each ordinary entry with `POST /entries`. Map `date` to `entryDate`, `time` to `entryTime`, and `content` to `originalText`; also supply `title`, `journal`, and `tags`. The API requires `mood` from 1 to 5, which the dataset does not provide; use a synthetic test value such as `3`. Set `isDraft` to `false` for entries intended to be published. Tags must be lowercase identifier values; replace spaces or hyphens with underscores (for example, `new-year` becomes `new_year`). The policy, not the fixture's `visibility` field, controls access.
3. Load scheduled messages separately through `POST /entries/future-messages`, supplying the recipient's actual Firebase UID. Publish them with `POST /entries/future-messages/{entryId}/publish` when the test scenario requires publication. Use the fixture's `release_date` as `releaseDate`.
4. Create a second registered test person with handle `juan` if you want to use the sample policy unchanged; the policy contains `transfer custody to juan`. Ensure the Maria profile has handle `maria`.
5. Submit the sample policy from [`eternita-backend/test/policy/sample-policy.txt`](./eternita-backend/test/policy/sample-policy.txt) using `POST /policies` with the owner token and a JSON body containing the complete text as `policyText`. Do this before firing the death trigger because it freezes policy changes.

For example, from PowerShell in `eternita-backend`, submit the sample policy with:

```powershell
$ownerToken = Read-Host "Paste the disposable owner's Firebase ID token"
$policyText = Get-Content .\test\policy\sample-policy.txt -Raw
$body = @{ policyText = $policyText } | ConvertTo-Json
Invoke-RestMethod `
  -Uri "http://localhost:3000/policies" `
  -Method Post `
  -Headers @{ Authorization = "Bearer $ownerToken" } `
  -ContentType "application/json" `
  -Body $body
```

The dataset includes a fired death-trigger state for some scenarios. Reproduce that state only after creating the entries and policy, or use a separate disposable owner for death-trigger tests.

## Run tests

From `eternita-backend`:

```powershell
npm run build
npm test -- --runInBand
```

The Firestore-backed integration suite uses the local emulator configured in the repository's root `firebase.json`:

```powershell
npm run test:integration:emulator
```

This command requires the Firebase CLI. Use only disposable Firebase projects and fictional test data.

## Useful project files

- [`eternita-backend/docs/FRONTEND_INTEGRATION.md`](./eternita-backend/docs/FRONTEND_INTEGRATION.md) — API request and response contracts.
- [`eternita-backend/docs/AI_TOOL_DESIGN.md`](./eternita-backend/docs/AI_TOOL_DESIGN.md) — AI model, tools, and instructions.
- [`eternita-backend/docs/policy-grammar.ebnf`](./eternita-backend/docs/policy-grammar.ebnf) — policy-language grammar.
- [`Test_Plan/Access_Test_Cases.md`](./Test_Plan/Access_Test_Cases.md) — fictional access-control scenarios.
