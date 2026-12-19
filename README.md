# Eternita (Alaala)

Eternita (Alaala) is a privacy-controlled personal AI diary built with Expo and React Native. The owner can write diary entries, define privacy policies, and choose what information trusted people may access. The NestJS backend verifies Firebase identities, stores diary data in Cloud Firestore, evaluates owner-defined Prolog access rules with an in-process Prolog engine, and sends only authorized diary context to the AI model (`openai/gpt-oss-20b` via Groq when `AI_PROVIDER=groq`, Gemini otherwise).

> **Deployed Android build (APK):** [Download the preview build](https://expo.dev/artifacts/eas/g5dktv8_IOtGXg2htFrqMpxfQlIiqi3lDBFdrdvLw1A.apk)
>
> This is a preview build, not a final release. Some features are incomplete or not working yet; see [Known Limitations](#known-limitations).

## Team Members

1. **Arianne R. Evasco** — Backend
2. **Lea Marie B. Gozarin** — UI/UX Designer
3. **Lyza Gwen B. Guatno** — Quality Assurance
4. **Lovely E. Montaño** — Frontend & Documentator

## Repository Structure

```text
Eternita/
├── .gitignore
├── README.md
├── docs/
│   ├── ai-design-note.md
│   ├── ai-use-log.md
│   ├── extra-feature-approval-process.md
│   ├── extra-features.md
│   └── uml/
├── eternita-backend/           # (Located on the `backend` branch)
│   ├── docs/
│   │   ├── AI_TOOL_DESIGN.md
│   │   ├── FRONTEND_INTEGRATION.md
│   │   ├── FRONTEND_INTEGRATION_CHECKLIST.md
│   │   ├── IMPLEMENTATION_STATUS.md
│   │   └── policy-grammar.ebnf
│   ├── prolog/
│   │   └── access_rules.pl
│   ├── scripts/
│   │   ├── get-token.mjs
│   │   ├── prolog-smoke.ts
│   │   └── verify-gemini.ts
│   ├── src/
│   │   ├── account/
│   │   ├── activity/
│   │   ├── ai/
│   │   ├── auth/
│   │   ├── bucket-list/
│   │   ├── common/
│   │   ├── config/
│   │   ├── diary/
│   │   ├── domain/
│   │   ├── health/
│   │   ├── legacy/
│   │   ├── models/
│   │   ├── people/
│   │   ├── pipeline/
│   │   ├── policy/
│   │   ├── speech/
│   │   └── storage/
│   ├── test/
│   ├── package.json
│   └── tsconfig.json
├── eternita-frontend/          # (Located on the `frontend` branch)
│   ├── assets/
│   ├── docs/
│   ├── src/
│   │   ├── api/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   │   ├── account/
│   │   │   ├── activity/
│   │   │   ├── bucket-list/
│   │   │   ├── diary/
│   │   │   ├── legacy/
│   │   │   ├── people/
│   │   │   ├── speech/
│   │   │   └── api-auxiliary.ts
│   │   └── screens/
│   │       ├── asker/
│   │       └── owner/
│   ├── app.json
│   ├── eas.json
│   ├── package.json
│   └── tsconfig.json
├── grammar/
│   └── policy-grammar.md
└── Test_Plan/
    ├── Access_Test_Cases.md
    ├── AI_Use_Logs.md
    ├── Resources_And_References.md
    ├── Test_Data.json
    ├── Test_Execution_Log.md
    └── Test_Plan.md
```

| Folder | Purpose |
| --- | --- |
| `docs/` | Shared AI design notes, extra-feature approvals, and UML diagrams |
| `eternita-backend/` | NestJS API, Prolog policy engine and access rules, and backend tests (`backend` branch) |
| `eternita-frontend/` | Expo and React Native app for Android, iOS, and Web (`frontend` branch) |
| `grammar/` | Policy-language grammar reference |
| `Test_Plan/` | Test cases, fictional QA dataset, execution logs, and references |

## Requirements

- **Git**
- **Node.js 22.x** and `npm`
- **SWI-Prolog** (optional; only for the `npm run prolog-smoke` check. Runtime policy evaluation runs on `tau-prolog` inside the backend, so the API works without it)
- **Firebase project** with **Email/Password Authentication** and **Cloud Firestore** enabled
- **Firebase Admin service-account JSON** (or Application Default Credentials) for the backend
- **Firebase Web App configuration** for the frontend
- **Groq API key** (`openai/gpt-oss-20b`) for AI answers when `AI_PROVIDER=groq` (optional for running non-AI features)
- **Gemini API key** (required for speech-to-text and memory summaries, and the default provider for AI answers)
- **Cloudinary credentials** (optional; required only for constellation-photo uploads)
- **Firebase CLI & Java runtime** (for Firestore emulator integration tests; those tests also need `firebase.json` and `firestore.rules`, which are not in the repository yet)
- **Expo Go** on a physical phone, or Android Studio / Xcode for emulators

## Clone the Project

The backend and frontend code are stored in separate branches (`backend` and `frontend`). Clone the repository and switch to the branch you want to work on:

```bash
git clone https://github.com/arianneevasco/Eternita.git
cd Eternita
```

### Switch to the Backend Branch

```bash
git checkout backend
```

### Switch to the Frontend Branch

```bash
git checkout frontend
```

> **Tip:** To run both the backend and frontend **at the same time** in separate terminals without switching branches back and forth, clone them into two separate folders:
>
> ```bash
> # Terminal 1 (Backend)
> git clone -b backend https://github.com/arianneevasco/Eternita.git Eternita-backend
> cd Eternita-backend
>
> # Terminal 2 (Frontend)
> git clone -b frontend https://github.com/arianneevasco/Eternita.git Eternita-frontend
> cd Eternita-frontend
> ```

## Configure Firebase

1. In the Firebase Console, create or select your project.
2. Enable **Authentication > Email/Password** and create a **Cloud Firestore** database.
3. Add a **Firebase Web App** and copy its web configuration values.
4. Generate a **Firebase Admin service-account key** JSON for the backend and store it outside version control (or configure Application Default Credentials).
5. Use the **same Firebase project** for both frontend and backend.

### Custom Password-Reset Page

The Forgot Password email is handled by the frontend route `src/app/reset-password.tsx`. To use it:

- Set the **Password reset** email template's action URL in Firebase Console to your hosted frontend's `/reset-password` route.
- Add that host to Authentication's **Authorized domains**.

## Backend Setup & Development

Make sure you are on the `backend` branch, then open the backend directory:

```bash
cd eternita-backend
npm ci
cp .env.example .env
```

*(On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.)*

Edit `eternita-backend/.env` and replace the placeholder values:

- `APP_ENV`: `development` locally. `production` removes the default CORS origins.
- `FIREBASE_PROJECT_ID`: Your Firebase project ID.
- `FIREBASE_KEY_PATH`: Absolute path to the Firebase Admin service-account JSON (e.g., `firebase/serviceAccountKey.json`). Leave empty if using ADC.
- `GEMINI_API_KEY`: Required for speech-to-text (`POST /speech/transcribe`) and the weekly, monthly, and life-story memory summaries. Also the provider for AI answers when Groq is not selected.
- `AI_PROVIDER`: Set to `groq` to answer questions with Groq. Leave it unset to use Gemini. This is a switch, not a fallback: if Groq fails, the request fails.
- `GROQ_API_KEY`: Server-side Groq API key for AI answers using `openai/gpt-oss-20b`.
- `GROQ_MODEL_ID`: Optional model override; defaults to `openai/gpt-oss-20b`.
- `CORS_ALLOWED_ORIGINS`: Exact frontend web origin (normally `http://localhost:8081`).
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: Optional, for constellation-photo uploads.
- `DEATH_REPORT_CONFIRMATION_DELAY_MINUTES`: Optional; how long a death report waits before it counts (defaults to 2 minutes).

### Run the Backend

```bash
npm run start:dev
```

- API Base URL: `http://localhost:3000`
- Swagger UI: `http://localhost:3000/api`
- Firestore Health Check: `http://localhost:3000/health/database`

## Frontend Setup & Development

Make sure you are on the `frontend` branch, open a second terminal, and navigate to the frontend directory:

```bash
cd eternita-frontend
npm ci
```

Create `.env` from the template and fill it in:

```bash
cp .env.example .env
```

*(On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.)*

```dotenv
EXPO_PUBLIC_API_BASE_URL=http://localhost:3000
EXPO_PUBLIC_FIREBASE_API_KEY=your-web-api-key
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=your-auth-domain-from-console
EXPO_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=your-storage-bucket-from-console
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
EXPO_PUBLIC_FIREBASE_APP_ID=your-web-app-id
```

Set `EXPO_PUBLIC_API_BASE_URL` depending on where you run the app:

- **Web / iOS Simulator:** `http://localhost:3000`
- **Android Emulator:** `http://10.0.2.2:3000`
- **Physical Phone:** `http://<computer-LAN-IP>:3000` *(phone and computer must be on the same network)*

Restart Expo after editing `.env`.

### Run the Mobile App

```bash
npm start
```

- **Physical phone:** Open Expo Go and scan the QR code.
- **Android emulator:** Press `a` (or run `npm run android`).
- **iOS simulator (macOS):** Press `i` (or run `npm run ios`).
- **Web preview:** Press `w` (or run `npm run web`).

### Frontend Routes

Routes are files in `eternita-frontend/src/app/` (Expo Router).

| Route | Screen | Purpose |
| --- | --- | --- |
| `/` | `WelcomeScreen` | Intro animation, then redirects by auth and profile state |
| `/sign-in` | `SignInScreen` | Email and password sign-in |
| `/register` | `RegisterScreen` | Owner registration, or trusted-person join with an invite code |
| `/verify-email` | `VerifyEmailScreen` | Resend and check the Firebase email verification link |
| `/forgot-password` | `ForgotPasswordScreen` | Sends the Firebase password-reset email |
| `/reset-password` | inline | Reads the reset link (`oobCode`) and sets a new password |
| `/owner` | `OwnerHomeScreen` | Owner diary, entry composer, and the seven-tab dock |
| `/asker` | `AskerHomeScreen` | Trusted-person view; links an invite code when not yet linked |
| `/assistant` | inline | AI assistant chat with citations |
| `/profile` | inline | Name, reminder time, owner auto-lock, and password change |
| `/face-check` | `FacePreviewScreen` | Face-scan animation only; no camera or face data is used |
| `/second-user-preview` | `SecondUserPreviewScreen` | Creates an invite code for a second user |
| `/ui-preview` | `OwnerHomeScreen` | Local preview with hard-coded entries; makes no backend calls. It is not gated by `__DEV__`, so it is also reachable in a deployed build |

Both home screens use a bottom dock with **Diary**, **Write**, **Bucket**, **Ask**, **Star**, **Legacy**, and **Vault**. Owner tabs turn pages with `BookPageFlip`, and the owner area re-locks after the configured idle time.

### Frontend Feature Folders

| Path | Purpose |
| --- | --- |
| `src/features/account/` | Registration, profile calls, and Firebase web/native auth setup |
| `src/features/activity/` | `/activity` client; no screen reads it yet |
| `src/features/bucket-list/` | Bucket-list create, list, update, delete, and the shared view |
| `src/features/diary/` | Entry create, list, edit, publish, favorite, hide, versions, constellation photos |
| `src/features/legacy/` | Letters of wishes, final wishes, death-trigger status, legacy requests |
| `src/features/people/` | Invites, joining with a code, and trusted-person settings |
| `src/features/speech/` | Audio upload to `/speech/transcribe` |
| `src/features/api-auxiliary.ts` | Ask, policies, mood calendar, and on-this-day calls |
| `src/components/` | `EternitaButton`, `EternitaFrame`, `EternitaIntro`, `BookPageFlip`, `AssistantLauncher` |
| `src/screens/` | Welcome, auth, owner (diary, legacy, bucket list), and asker screens |
| `src/api/client.ts` | Shared request wrapper; attaches the Firebase ID token and retries on 401 |

### What the App Supports

- **Diary entries:** write, edit, publish drafts, favorite, and version history. Deleting hides an entry and keeps its hash-chain record.
- **Trusted people:** generate an invite code, join as a recipient, set a death reporter, and grant bucket-list access.
- **Privacy policies:** write a policy in the text grammar, save or update it, freeze it, and see parse errors with line and column.
- **Letters of wishes and final wishes:** schedule a release date, publish, and read them from the Legacy tab.
- **Constellation:** per-person star map of entries with optional Cloudinary-hosted photos.
- **Mood insight:** monthly mood calendar and "On This Day".
- **Bucket list:** owner CRUD, plus a read-only shared list for people granted access.
- **Speech to text:** record a diary entry with `expo-audio` and transcribe it through the backend.
- **Assistant:** ask questions in the app; answers cite permitted entries only.
- **Vault:** "Check My Records" verifies the entry hash chain; "Test Protection" is a client-side demo on sample data.
- **Face recognition:** not wired up. The face-check route is a UI preview only.

## Extra Features

These features were approved as additions to the original scope. Approval notes are in `docs/extra-features.md` and `docs/extra-feature-approval-process.md`.

| Feature | Status | Where it lives |
| --- | --- | --- |
| **Constellation** | Implemented | Owner **Star** tab: per-person star map of entries, with optional Cloudinary-hosted photos |
| **Mood Insight** | Implemented | Owner **Star** tab: monthly mood calendar and "On This Day" |
| **Speech to Text** | Implemented | Owner **Write** tab: `expo-audio` recording uploaded to `POST /speech/transcribe` (needs `GEMINI_API_KEY`) |
| **Letter to Wish** | Implemented | **Legacy** tab: letters of wishes with a release date, plus final wishes sealed until the death trigger |
| **Bucket List** | Implemented | **Bucket** tab: owner create, edit, and delete, plus a read-only shared view for people granted access |
| **Face Recognition** | Not implemented | `/face-check` is an animated UI preview only; no camera or face API is used |

## Known Limitations

The deployed APK is a preview build. These items are known to be incomplete or not working yet:

- **Face recognition is not implemented.** `/face-check` plays an animation and uses no camera or face data, while the welcome screen still says "Enroll and verify your face".
- **Demo route is reachable in the build.** `/ui-preview` has no `__DEV__` guard, so it opens with hard-coded sample entries in a deployed app.
- **Constellation photo upload may fail on a device.** `expo-image-picker` is not listed in the `app.json` plugins and no camera or photo-library permission strings are declared.
- **Speech-to-text and memory summaries need `GEMINI_API_KEY`.** Without it those endpoints return errors even when Groq answers questions.
- **Vault "Test Protection" is a client-side demo.** It alters a sample copy only and does not tamper with real diary data. "Check My Records" is the real hash-chain check.
- **Ask tab has demo scaffolding.** The owner auxiliary Ask tab contains hard-coded dates and a hard-coded suggestion.
- **Firestore emulator tests cannot run as written.** `firebase.json` and `firestore.rules` are missing from the repository.
- **The app needs both branches.** The backend lives on `backend` and the frontend on `frontend`, so a full run uses two clones.

## Deployment Documentation

### Deployed Build (APK)

A preview Android build is available here:

- **APK:** https://expo.dev/artifacts/eas/g5dktv8_IOtGXg2htFrqMpxfQlIiqi3lDBFdrdvLw1A.apk

> **Note:** This build was produced under time pressure. Several features are incomplete or not working yet, so it is a demo of the current UI and access flow rather than a final release. The full list is in [Known Limitations](#known-limitations).

### 1. Pre-Deployment Checklist & GitHub Upload

Before deploying, push the latest clean code to GitHub (on the appropriate branch: `backend` or `frontend`). Verify that sensitive files are listed in `.gitignore` and are **not** committed:

```text
.env
firebase/serviceAccountKey.json
*.pem
*.jks
*.keystore
ID tokens
API keys
```

> **Note:** `eas.json` is safe and **should** be committed to GitHub because it only contains build profiles and no secret keys.

Push your changes to GitHub:

```bash
git status
git add .
git commit -m "chore: prepare app for deployment"
git push origin main
```

### 2. Mobile App Deployment (Expo EAS)

Deployment and cloud builds for the Expo mobile app use **`eas-cli`** (not `npx expo eas`).

**Step 1: Install EAS CLI (one-time setup)**

```bash
npm install -g eas-cli
```

**Step 2: Log in to your Expo account**

```bash
eas login
```

**Step 3: Navigate to the frontend directory & configure EAS**

```bash
cd eternita-frontend
eas build:configure
```

*(This generates or updates `eas.json`.)*

**Step 4: Build the app**

- **Android APK (for direct testing / installation):**

```bash
eas build -p android --profile preview
```

- **Production build (Play Store `.aab` / App Store `.ipa`):**

```bash
eas build --platform android
eas build --platform ios
# or build both at once:
eas build --platform all
```

**Step 5: Submit to Google Play / App Store**

```bash
eas submit --platform android
eas submit --platform ios
```

**Step 6: Push Over-the-Air (OTA) updates**

For minor JavaScript/UI updates that do not add new native libraries, you can update without rebuilding:

```bash
eas update
```

*(Note: If you prefer not to install `eas-cli` globally, prefix commands with `npx eas-cli`, e.g., `npx eas-cli build -p android --profile preview`.)*

## Run Tests

### Backend Tests (from `eternita-backend`)

```bash
npm run build
npm test -- --runInBand
npm run test:speech
```

Other backend checks:

```bash
npm run test:integration      # integration tests (needs the Firestore emulator)
npm run test:firestore        # Firestore rules tests
npm run verify:gemini         # checks the Gemini key and model id
npm run prolog-smoke          # runs prolog/access_rules.pl through SWI-Prolog
```

Firestore emulator integration tests (requires Firebase CLI and Java):

```bash
npm install --global firebase-tools
npm run test:integration:emulator
```

> `test:integration:emulator` and `test:firestore` run `firebase emulators:exec`, which needs `firebase.json` and `firestore.rules` at the repository root. Neither file is committed, and `test/firestore-rules.emulator.test.ts` loads `../../firestore.rules`, so both commands fail until those files are added.

### Frontend Checks (from `eternita-frontend`)

```bash
npm run lint
npx tsc --noEmit
```

## Load the Fictional QA Dataset & Sample Policy

`Test_Plan/Test_Data.json` contains fictional QA scenarios for owner Elias Navarro and trusted person Maria Santos. It is a reference dataset, **not** a Firestore import file.

1. Register a disposable owner and recipient account, then complete the invitation join flow.
2. Create entries using `POST /entries` in Swagger (`date` → `entryDate`, `time` → `entryTime`, `content` → `originalText`, synthetic `mood` `1–5`, lowercase `people`/`tags` using letters, digits, or underscores).
3. Create scheduled messages using `POST /entries/future-messages` with the recipient's real UID and publish them via `POST /entries/future-messages/{entryId}/publish`.
4. Submit `eternita-backend/test/policy/sample-policy.txt` via `POST /policies` using the owner's Bearer token.

Example (PowerShell from `eternita-backend`):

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

## Security Rules

- The mobile app must **not** access Firestore directly; all access goes through the backend.
- The backend verifies Firebase ID tokens before processing requests.
- The policy compiler converts owner privacy policies into Prolog facts.
- Access is **denied by default**; a matching denial overrides an allow rule.
- Diary entries with any denied topic must **not** be sent to the AI provider (Groq `openai/gpt-oss-20b` or Gemini).
- Never commit `.env`, Firebase service-account keys, `.pem` files, API keys, or ID tokens.

## Branching & Commit Conventions

Use short-lived branches and merge into `main` (or the respective `backend`/`frontend` branch) via Pull Request. Do not commit directly to `main`.

| Branch | Purpose |
| --- | --- |
| `main` | Stable, integrated version |
| `backend` | NestJS API, Prolog policy engine, and backend tests |
| `frontend` | Expo & React Native mobile app |
| `develop` | Integration branch for completed features |
| `feature/<short-description>` | New feature work |
| `fix/<short-description>` | Bug fixes |
| `docs/<short-description>` | Documentation updates |
| `test/<short-description>` | Test improvements |

Commit message format: `<type>: <short description>` (`feat`, `fix`, `docs`, `test`, `refactor`, `chore`).

## Further Documentation

**Backend**

- `eternita-backend/docs/FRONTEND_INTEGRATION.md` — API contracts
- `eternita-backend/docs/FRONTEND_INTEGRATION_CHECKLIST.md` — frontend integration checklist
- `eternita-backend/docs/AI_TOOL_DESIGN.md` — AI tools and behavior
- `eternita-backend/docs/IMPLEMENTATION_STATUS.md` — implementation status
- `eternita-backend/docs/policy-grammar.ebnf` — policy-language grammar
- `eternita-backend/AUDIT.md` — backend audit notes

**Frontend**

- `eternita-frontend/AGENTS.md` — frontend coding notes
- `eternita-frontend/docs/ai-design-note.md` — AI design note
- `eternita-frontend/docs/ai-use-log.md` — AI usage log
- `eternita-frontend/docs/design-report-outline.md` — design report outline
- `eternita-frontend/docs/Kaneo-integration-issues.md` — task-tracker integration issues

**Shared**

- `grammar/policy-grammar.md` — policy-language grammar reference
- `docs/uml/` — use case, sequence, and class diagrams
- `docs/extra-features.md` and `docs/extra-feature-approval-process.md` — extra-feature scope and approval
- `docs/ai-design-note.md` and `docs/ai-use-log.md` — AI design and usage notes
- `Test_Plan/Access_Test_Cases.md` — access-control test scenarios
