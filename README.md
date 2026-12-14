# Eternita

Eternita is a privacy-controlled personal diary mobile app built with Expo and React Native. It connects to a NestJS API, which authenticates users with Firebase, stores diary data in Cloud Firestore, evaluates owner-defined access policies, and can provide grounded AI answers.

## Team

The project materials identify four team members:

1. Arianne R. Evasco — Backend
2. Lea Marie B. Gozarin — UI/UX Designer
3. Lyza Gwen B. Guatno — Quality Assurance
4. Lovely E. Montaño — Frontend

## Requirements

- Git with submodule support.
- Node.js 22.x and npm.
- For a physical phone: Expo Go installed on an Android or iOS device. For Android emulator development: Android Studio and an Android emulator. For iOS Simulator development: macOS and Xcode.
- A Firebase project with Email/Password Authentication and Cloud Firestore enabled.
- A Firebase Admin service-account JSON file or Application Default Credentials for the backend.
- A Firebase Web App configuration for the frontend.
- A Gemini API key for live AI answers (optional for running the basic app).
- Firebase CLI and a Java runtime for Firestore-emulator integration tests.
- Cloudinary credentials only if testing constellation-photo uploads.

Keep credentials outside source control. Never commit `.env` files, service-account keys, API keys, passwords, or Firebase ID tokens.

## Clone the project

Clone the root repository and its frontend submodule:

```sh
git clone --recurse-submodules https://github.com/arianneevasco/Eternita.git
cd Eternita
```

If you already cloned without submodules, initialize them with:

```sh
git submodule update --init --recursive
```

The frontend package is nested at `Eternita-frontend/eternita-frontend`.

## Configure Firebase

1. In Firebase Console, create or select a project.
2. Enable **Authentication > Email/Password** and create a **Cloud Firestore** database.
3. Add a Firebase Web App and keep its web configuration values handy.
4. Create a Firebase Admin service-account key for local backend development. Store it outside the repository. Alternatively, configure Application Default Credentials on your machine.

Use the same Firebase project for the frontend and backend. For local app use, the backend needs a reachable Firestore database and the frontend uses Firebase Authentication.

### Configure the custom password-reset page

The Forgot Password email is handled by the frontend route `Eternita-frontend/eternita-frontend/src/app/reset-password.tsx`, which verifies Firebase's reset code and asks the user to enter and confirm a new password. To use it, set the **Password reset** email template's action URL in Firebase Console to the hosted frontend's `/reset-password` route, and add that host to Authentication's **Authorized domains**. For local testing, the Expo web server must be running and reachable at the same host and port used in the action URL. A deployed app should use its HTTPS URL.

## Install and configure the backend

Open a terminal at the repository root:

```powershell
Set-Location .\eternita-backend
npm ci
Copy-Item .env.example .env
```

On macOS/Linux, use `cp .env.example .env` instead of `Copy-Item`.

Edit `eternita-backend/.env` and replace the example placeholders:

- `FIREBASE_PROJECT_ID`: your Firebase project ID.
- `FIREBASE_KEY_PATH`: absolute path to the Firebase Admin service-account JSON. If using Application Default Credentials, leave this empty and configure ADC.
- `GEMINI_API_KEY`: server-side key for AI answers; optional for non-AI features.
- `CORS_ALLOWED_ORIGINS`: include the exact frontend web origin, normally `http://localhost:8081`.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`: optional; required only for constellation-photo uploads.

Do not leave placeholder values such as `<FIREBASE_PROJECT_ID>` in the active `.env`.

## Install and configure the frontend

Open a second terminal at the repository root:

```powershell
Set-Location .\Eternita-frontend\eternita-frontend
npm ci
```

Create `Eternita-frontend/eternita-frontend/.env` with the Firebase Web App configuration and backend URL:

```dotenv
EXPO_PUBLIC_API_BASE_URL=http://localhost:3000
EXPO_PUBLIC_FIREBASE_API_KEY=your-web-api-key
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=your-auth-domain-from-console
EXPO_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=your-storage-bucket-from-console
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
EXPO_PUBLIC_FIREBASE_APP_ID=your-web-app-id
```

Replace each placeholder with the exact value shown for the Firebase Web App in Firebase Console. The `EXPO_PUBLIC_` values are client-side Firebase configuration, not Admin credentials. Never place the service-account JSON or Gemini key in the frontend.

Set `EXPO_PUBLIC_API_BASE_URL` for the device running the app: use `http://localhost:3000` for web or the iOS Simulator, `http://10.0.2.2:3000` for the Android emulator, or `http://<computer-LAN-IP>:3000` for a physical phone. For a phone, the phone and computer must be on the same network and the backend port must be reachable. Restart Expo after editing `.env`.

## Run the mobile app

Start the backend in the first terminal:

```powershell
Set-Location .\eternita-backend
npm run start:dev
```

The API listens on `http://localhost:3000`. Open `http://localhost:3000/api` for Swagger UI or `http://localhost:3000/health/database` to check Firestore connectivity.

In the second terminal, start Expo:

```powershell
Set-Location .\Eternita-frontend\eternita-frontend
npm start
```

For a physical phone, open Expo Go, scan the QR code, and keep the phone and development computer on the same network. For an Android emulator, start the emulator and press `a` in the Expo terminal (or run `npm run android`). For iOS Simulator, start it on macOS and press `i` (or run `npm run ios`). Register an owner account in the app, then sign in.

The browser version is an optional preview, not the primary target. Start it with `npm run web` and open the URL shown by Expo. To use protected endpoints in Swagger, obtain a Firebase ID token for the account and paste it into Swagger's **Authorize** control as a Bearer token.

## Load the fictional QA dataset and sample policy

[`Test_Plan/Test_Data.json`](./Test_Plan/Test_Data.json) contains fictional QA scenarios for owner Elias Navarro and trusted person Maria Santos. It is a reference dataset, **not** a Firestore import file: IDs such as `OWNER-001` are labels, and `visibility` is descriptive rather than an API field. There is no bulk-import command. Use disposable Firebase test accounts and create records through the app or authenticated API so the backend generates IDs and maintains the entry hash chain. Do not use real diary data for this exercise.

1. Register a disposable owner and recipient account. Complete the invitation join flow so the recipient has a real Firebase UID linked to the owner. Use these generated UIDs, not the fixture IDs.
2. Create the ordinary entries from the JSON one at a time with `POST /entries` in Swagger. Map `date` to `entryDate`, `time` to `entryTime`, and `content` to `originalText`; include `title`, `journal`, and `tags`. The API requires `mood` from 1 to 5, which the fixture omits; use a clearly synthetic value such as `3`. Set `isDraft` to `false` for entries intended to be published. `people` and `tags` values must be lowercase identifiers containing letters, digits, or underscores; normalize fixture values such as `Mira` and `future-message` to `mira` and `future_message`. The policy, not `visibility`, controls access.
3. Create scheduled messages with `POST /entries/future-messages`, using the actual recipient UID as `recipientId` and the fixture's `release_date` as `releaseDate`. Future messages must remain drafts until deliberately published with `POST /entries/future-messages/{entryId}/publish`.
4. Submit [`eternita-backend/test/policy/sample-policy.txt`](./eternita-backend/test/policy/sample-policy.txt) with `POST /policies`, using the owner's Bearer token and JSON body `{ "policyText": "<complete file contents>" }`. The sample policy targets the handle `maria` and transfers custody to `juan`; use matching registered handles or edit the policy for the accounts in your test.
5. Create the policy before triggering simulated death. The fixture describes a fired death trigger and frozen policy; use a separate disposable owner for those scenarios because policy freezing is not a normal setup step and may be irreversible.

For example, from `eternita-backend` in PowerShell, submit the sample policy:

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

For a REST sign-in to obtain an ID token, use the Firebase Web API key from the Firebase Web App configuration and a disposable test account:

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

## Run tests

Backend checks (run from `eternita-backend`):

```sh
npm run build
npm test -- --runInBand
npm run test:speech
```

Firestore integration tests use the emulator configuration in the repository root. Install Firebase CLI and a supported Java runtime first. For example, install Firebase CLI with `npm install --global firebase-tools`. Then run from `eternita-backend`:

```sh
npm run test:integration:emulator
```

Frontend checks (run from `Eternita-frontend/eternita-frontend`):

```sh
npm run lint
npx tsc --noEmit
```

## Further documentation

- [`eternita-backend/docs/FRONTEND_INTEGRATION.md`](./eternita-backend/docs/FRONTEND_INTEGRATION.md) — API contracts.
- [`eternita-backend/docs/AI_TOOL_DESIGN.md`](./eternita-backend/docs/AI_TOOL_DESIGN.md) — AI tools and behavior.
- [`eternita-backend/docs/policy-grammar.ebnf`](./eternita-backend/docs/policy-grammar.ebnf) — policy-language grammar.
- [`Test_Plan/Access_Test_Cases.md`](./Test_Plan/Access_Test_Cases.md) — fictional access-control scenarios.
