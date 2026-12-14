# Eternita UML Update: Differences and Acceptance Criteria

This note covers the Class Diagram and the two Sequence Diagrams (Owner and Asker). It compares them with the first versions in the repository (`uml-final` branch) and with the code on the `backend` branch.

## What was added

**Class diagram**

- Services: `SpeechService`, `GeminiService`, `AiToolsService`, `PolicyEvaluationService`, `HashChainService`.
- Writing modes: `WritingModeStrategy` (interface), `VerbatimWritingMode`, `LightFixWritingMode`, `ReviewWritingMode`, and `WritingModeResult`.
- Mood, on-this-day and star: `DiaryService` (`listMoodCalendar`, `getMoodInsights`, `listOnThisDay`, `setFavorite`) with `MoodCalendarResult`, `MoodInsights` and `OnThisDayResult`. The star is the `isFavorite` field already on `DiaryEntryDocument`.
- Constellation: only `ConstellationPhotoMetadata` is shown, as requested. It was already in the diagram.
- Extra: `TranscriptResult` and `DiaryService` were added because the requested classes need them.

**Sequence diagrams** (added as new pages in the same files, original pages untouched)

- Owner file: Speech transcription (`POST /speech/transcribe`) and Policy save and freeze (`/policies`).
- Asker file: Death report (`POST /legacy/death-reports`) and Legacy release (worker confirms the report, then the beneficiary reads final wishes).

## Differences from the first versions, with reasons

### Class diagram

| First version | Final version | Reason |
| --- | --- | --- |
| `User`, `Owner`, `TrustedPerson` | `UserProfile` with `role` (owner or recipient) | The code stores one `users/{uid}` document and tells people apart by role. |
| `FaceRecognitionService` | Removed | Face unlock is not implemented in the backend. |
| `TextEntry`, `VoiceEntry` | `DiaryEntryDocument` | Voice is only turned into text, then saved as a normal entry. No audio is stored. |
| `EntryVersion` only | `EntryVersion` and `EntryTombstone` | Hiding an entry adds a tombstone to the hash chain instead of deleting it. |
| `HashChainService` | Kept, but marked deprecated | The live chain uses `calculateEntryHash` and `calculateVersionedEntryHash` in `entry-hash.ts`. `HashChainService` is still registered but no code calls it. |
| `SpeechToTextService` | `SpeechService` and `GeminiService.transcribeAudio` | Renamed. Gemini does the transcription. |
| `VerbatimMode`, `LightFixMode`, `ReviewMode` | `VerbatimWritingMode`, `LightFixWritingMode`, `ReviewWritingMode` behind `WritingModeStrategy` | Names follow the code. One interface lets the service pick a mode. |
| `DefaultWritingModeRule` | `CompiledPolicy.defaultMode` | The default comes from the owner's policy. If missing or broken, it falls back to verbatim. |
| `PrivacyProtocol`, `AccessGrant` | `PolicyDocument`, `CompiledPolicy` (plus the `Protocol` and `Grant` domain classes) | Policies are stored as text with compiled facts. |
| `PolicyCompiler`, `PrologAccessEvaluator` | Functions used by `PolicyEvaluationService` | They are not separate classes in the code. |
| `PermittedContextService` | `AiToolsService` and `ContextFilterService` | The model calls `search_entries`, `check_access` and `get_entry`. Each call is checked again. |
| `LegacyAccessService` | `LegacyService`, `DeathVerificationService`, `LegacyItemService` | The work was split into grants, death reports and letters or final wishes. |
| `ConstellationStar`, `Person` | `ConstellationPhotoMetadata` only | Constellation lists come from entries by person handle. Only the photo metadata is stored. |
| `MoodInsight` | `DiaryService` methods and result classes | Mood data is worked out from entries when asked. Nothing is stored. |
| `MemoryAlbum` | Not built | Favorites (`isFavorite`) feed the monthly and life-story summaries instead. |
| `Notification` | `UserSettings.reminderTime` | Only the reminder time setting exists. There is no notification class. |
| `ActivityLog` | `ActivityEvent` | Renamed. |
| `CustodyRule` | `CustodyDeclaration`, `TrusteeUnavailableCondition` | The policy can declare custody, but nothing transfers custody yet. |
| (none) | `AiUseLog`, `BucketListItem`, `LegacyItem`, `DeathReport`, `UserSettings` | New features added while building. |
| `GeminiService` only | `GeminiService` with an optional Groq switch | Set `AI_PROVIDER=groq` to use Groq for asker questions. |

### Sequence diagrams

| First version | Final version | Reason |
| --- | --- | --- |
| Owner unlocks the diary with a face scan | Removed | Face recognition is not implemented. |
| Lifelines `Mobile App`, `Backend API`, `Writing Mode Service`, `Entry Pipeline`, `Entry Service`, `Hash Chain Service`, `Diary Vault` | `Expo App`, `NestJS API`, `AuthGuard`, `DiaryController / DiaryService`, `PolicyStorageService`, `Firestore` | Names follow the real modules. |
| Entry saved and hashed in one step | Saved as a draft, then published with a hash-chain check | The hash is only added when the entry is published. |
| Speech-to-text inside the entry flow | Separate request, `POST /speech/transcribe` | The owner reviews the transcript, then saves a normal entry. |
| Asker flow: `Legacy Access Service`, `Privacy Protocol`, `Policy Compiler`, `Prolog Access Evaluator`, `Permitted Context Service` | `AiController`, `LegacyService`, `AiToolsService`, `PolicyEvaluationService`, `GeminiService` | The model asks for entries through tools, and each tool call is checked again. |
| Asker simply asks | Invite, join, then ask | Askers need an owner invitation and a released grant first. |
| No AI log | `AiUseLogService` writes a log on success and on denial | Added for the AI use log requirement. |
| No death or release flow | Death report and legacy release pages | These flows now exist in the code. |

