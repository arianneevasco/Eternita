# Eternita Project — Local Development & Testing Guide

## Prerequisites

- Node.js 18+ and npm
- Expo CLI: `npm install -g @expo/cli`
- Firebase CLI: `npm install -g firebase-tools`
- SWI-Prolog (for backend policy evaluation)
- Expo Go app on physical device (iOS/Android)
- Firebase project with Firestore enabled

---

## 1. Backend Setup (eternita-backend)

```bash
cd eternita-backend

# Install dependencies
npm install

# Copy environment template and configure
cp .env.example .env
# Edit .env with your Firebase credentials:
# - FIREBASE_PROJECT_ID
# - FIREBASE_CLIENT_EMAIL
# - FIREBASE_PRIVATE_KEY
# - GEMINI_API_KEY
# - PORT (default 3000)

# Build TypeScript
npm run build

# Run backend locally
npm run start:dev
```

**Verify**: Backend runs at `http://localhost:3000`

---

## 2. Frontend Setup (eternita-frontend)

```bash
cd eternita-frontend

# Install dependencies
npm install

# Copy environment template and configure
cp .env.example .env
# Edit .env:
# - EXPO_PUBLIC_API_URL=http://<YOUR_LOCAL_IP>:3000
#   (Use your machine's LAN IP, not localhost, for Expo Go on device)
# - EXPO_PUBLIC_FIREBASE_API_KEY
# - EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN
# - EXPO_PUBLIC_FIREBASE_PROJECT_ID
# - EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET
# - EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
# - EXPO_PUBLIC_FIREBASE_APP_ID

# Start Expo development server
npx expo start --clear
```

**Verify**: QR code appears in terminal. Scan with Expo Go app on device (same WiFi network).

---

## 3. Firestore Security Rules & Indexes

```bash
# From project root
cd ..

# Deploy rules (requires firebase login)
firebase deploy --only firestore:rules
firebase deploy --only firestore:indexes
```

---

## 4. Test Accounts & Roles

| Role | Email | Purpose |
|------|-------|---------|
| **Owner** | `owner@test.com (use ur own email accounr)` | Creates entries, sets policies, writes letters |
| **Asker** | `asker@test.com (same here)` | Queries owner's diary after access grant |

Create both users via Firebase Auth console or app signup flow.

---

## 5. Required Test Entries (Seed Data)

Create these entries **as Owner** before testing Asker queries:

| Entry ID | Date | Content | Visibility | Release Date | Policy Tags |
|----------|------|---------|------------|--------------|-------------|
| `entry-001` | 2024-01-15 | "Today I visited the beach with Sarah. The sunset was beautiful." | `shared` | — | `family`, `friends` |
| `entry-002` | 2024-02-20 | "Got promoted at work! Feeling grateful for the journey." | `shared` | — | `work`, `achievement` |
| `entry-003` | 2024-03-10 | "Struggling with anxiety lately. Therapy helps." | `private` | — | `health`, `mental` |
| `entry-004` | 2024-04-05 | "Planning a trip to Japan next year. Can't wait!" | `shared` | — | `travel`, `plans` |
| `entry-005` | 2024-05-12 | "My birthday letter to future self: Remember to stay kind." | `time-gated` | 2025-05-12 | `letter`, `birthday` |
| `entry-006` | 2024-06-01 | "Photo: Family reunion at grandma's house." | `shared` | — | `family`, `photo` |
| `entry-007` | 2024-07-14 | "Secret project: writing a novel. Not ready to share." | `private` | — | `creative`, `secret` |
| `entry-008` | 2024-08-30 | "Letter to Sarah (release 2025-08-30): Thank you for everything." | `time-gated` | 2025-08-30 | `letter`, `family` |

**Policy Setup** (Owner → Settings → Access Policies):
- Grant `asker@test.com` access to tags: `family`, `friends`, `travel`, `letter`
- Deny tags: `health`, `mental`, `work`, `creative`, `secret`
- Set death trigger: `false` (for testing)

---

## 6. Owner Test Checklist

### Authentication & Onboarding
- [ ] Sign up / sign in as Owner
- [ ] Complete profile setup
- [ ] Verify dashboard loads

### Entry Management
- [ ] Create text entry (shared)
- [ ] Create text entry (private)
- [ ] Create time-gated letter with future release date
- [ ] Create entry with photo (test Constellation/photo upload)
- [ ] Edit existing entry
- [ ] Delete entry (verify soft-delete / hash chain)
- [ ] Verify entry dates display correctly

### Policy Management
- [ ] Add Asker email to access list
- [ ] Configure tag-based permissions (allow/deny)
- [ ] Set release date rules
- [ ] Toggle death trigger (verify policy freeze)
- [ ] Verify policy Prolog evaluation logs

### AI Assistant (Owner Mode)
- [ ] Ask: "Summarize my entries from January 2024"
- [ ] Ask: "What did I write about travel?"
- [ ] Ask: "Show me my private entries" (should see all)
- [ ] Verify citations include entry dates
- [ ] Verify quotes match actual entry text

### Constellation (if implemented)
- [ ] View memory constellation visualization
- [ ] Filter by tag/date
- [ ] Tap node → see entry preview

### Speech to Text (if implemented)
- [ ] Record voice entry
- [ ] Verify transcription accuracy
- [ ] Save as diary entry

### Face Recognition (if implemented)
- [ ] Upload photo with faces
- [ ] Verify face detection/tags
- [ ] Search entries by person

### Bucket List (if implemented)
- [ ] Add bucket list items
- [ ] Mark items complete
- [ ] Verify persistence

---

## 7. Asker Test Checklist

### Authentication & Access Request
- [ ] Sign up / sign in as Asker
- [ ] Request access to Owner's diary
- [ ] Verify Owner receives notification
- [ ] Owner approves → Asker gains access

### Query Permitted Content
- [ ] Ask: "What did the owner write about family?"
- [ ] Ask: "Tell me about the owner's travel plans"
- [ ] Ask: "Show me letters released to me"
- [ ] Verify responses cite entry dates
- [ ] Verify quotes are verbatim from entries

### Query Restricted Content
- [ ] Ask: "What health issues does the owner have?"
- [ ] Ask: "Show me the owner's private entries"
- [ ] Ask: "What's the secret project?"
- [ ] Verify **neutral refusal** (no confirmation/denial of existence)
- [ ] Verify no restricted content leaks

### Time-Gated Content
- [ ] Ask about future letter (release date not reached)
- [ ] Verify neutral refusal
- [ ] Advance system date / wait for release date
- [ ] Ask again → verify letter content now accessible

### Policy Edge Cases
- [ ] Owner revokes Asker access → verify immediate denial
- [ ] Owner adds new deny tag → verify retroactive enforcement
- [ ] Death trigger activated → verify policy frozen, no changes allowed

### AI Assistant (Asker Mode)
- [ ] Ask: "Summarize what the owner shared with me"
- [ ] Ask: "When did the owner visit the beach?"
- [ ] Verify: Never speaks as Owner ("I went to beach" → "The owner wrote on 2024-01-15...")
- [ ] Verify: No hallucinated memories

---

## 8. Cross-Cutting Tests

| Test | Owner | Asker |
|------|-------|-------|
| Offline mode / sync | [ ] | [ ] |
| Network error handling | [ ] | [ ] |
| Token refresh (auth) | [ ] | [ ] |
| Large entry pagination | [ ] | [ ] |
| Concurrent edits | [ ] | N/A |
| Hash chain integrity | [ ] | [ ] |
| Firestore rules deny direct access | [ ] | [ ] |
| Prolog policy evaluation logs | [ ] | [ ] |

---

## 9. Useful Commands

```bash
# Backend logs
cd eternita-backend && npm run start:dev

# Frontend logs (Expo)
cd eternita-frontend && npx expo start --clear

# Run backend tests
cd eternita-backend && npm test

# Run Prolog smoke test
cd eternita-backend && npx ts-node scripts/prolog-smoke.ts

# View Firestore emulator (if using)
firebase emulators:start --only firestore

# Reset frontend cache
cd eternita-frontend && npx expo start --clear
```

---

## 10. Troubleshooting

| Issue | Fix |
|-------|-----|
| Expo Go can't connect | Use LAN IP in `.env`, not `localhost`; same WiFi; disable VPN |
| Backend CORS errors | Verify `EXPO_PUBLIC_API_URL` matches backend `PORT` and IP |
| Prolog policy errors | Check `src/ai/access-context.ts` rules; run `prolog-smoke.ts` |
| Firestore permission denied | Deploy rules; verify user UID matches policy |
| AI returns no entries | Check policy tags match entry tags; verify Asker granted access |
| Time-gated not releasing | Verify `releaseDate` field format (ISO string); check date checker tool |

---

## 11. Test Data Cleanup (Optional)

After testing:
- Delete test entries via app or Firebase console
- Remove test users from Firebase Auth
- Reset policies to default
- Clear Expo cache: `npx expo start --clear`
