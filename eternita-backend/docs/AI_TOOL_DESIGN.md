# AI Vault Tool Design

## Trust boundary

Gemini receives no Firestore credentials and cannot select an owner or asker. The authenticated controller creates an `AiToolContext` from the verified request UID and requested owner UID, checks the owner's profile and chain, and verifies a legacy grant before starting the model call. Every model function call is validated and dispatched through `AiToolsService`; unknown functions and invalid arguments are rejected. Tool failures return a neutral tool error or cause the AI endpoint to fail closed. The model is limited to five function-call rounds and twelve tool invocations per request.

Before searching entries or calling Gemini, the controller checks names in the question against the owner's registered people. Ambiguous matches raise `AmbiguousName` and return a neutral clarification message without searching or sending entries to the model.

The model does not receive an entry list at the beginning of a request. It receives only the results of tools which enforce visibility, publication and release-date rules, legacy grant state, chain integrity, and the active or released frozen Prolog policy. Trusted identity values are never function arguments.

## Model, tools, and instructions

- **Model:** Gemini generates a grounded answer and may request one of the declared functions. It has no direct Firestore access.
- **Tools:** `AiToolsService` validates calls, binds identity from the authenticated server context, and returns only the projection authorized by the backend.
- **Instructions:** `buildGeminiSystemInstruction` in `src/ai/gemini-prompt.ts` supplies the standing system instructions separately from the Gemini request loop. The AI controller supplies the owner's active policy, or the frozen policy for the owner / a released beneficiary. The policy is reference context only; tool and Prolog checks remain authoritative.

The instructions prohibit owner impersonation, require answers and citations to be grounded in permitted tool results, and require direct quotations to match the exact `originalText` field. Full-access tool results include `originalText`; lower access levels never expose it. The model must not quote if that field is absent.

## Callable tools

### `search_entries`

Input: `{ query?: string, limit?: number, aboutAsker?: boolean }` (`limit` defaults to 20; both the input schema and model declaration constrain it to 1–50). The search independently scans up to 500 visible, published candidates. Its returned `entries` array is capped by `limit`, but the permitted-entry count and scan-size metadata remain based on the complete filtered candidate set (up to 500), not the result cap. The query is evaluated only against the projection the asker may see. `aboutAsker` is a server-supported identity match which returns only policy-permitted entries.

Output: `{ entries: PermittedEntry[] }`. An existence-level result contains only its entry ID, date, access level, and citation; summary-level results add title and summary; full-level results add content, the exact `originalText`, and the fields allowed for full access. Hidden, draft, unreleased, denied, and un-evaluable candidates are omitted.

### `check_access`

Input: `{ entryId: string }`.

Output: `{ entryId: string, accessLevel: "existence" | "summary" | "full" | "denied", citation?: string, entryDate?: string }`. Every denial is exactly `{ entryId, accessLevel: "denied" }`, including when the entry is absent, hidden, draft, unreleased, not granted, or denied by policy. The tool calls `PolicyEvaluationService.evaluateAccess`, which evaluates the compiled policy through the Prolog evaluator. It tries full, then summary, then existence. This operation returns no entry body.

### `get_entry`

Input: `{ entryId: string }`.

Output: `{ entryId, accessLevel, citation, entryDate?, title?, summary?, content?, originalText? }`, projected to the strongest level allowed by a fresh access check. `originalText` is returned only at full access and is the only permitted source for direct quotations. If the entry does not exist or access is not allowed, the result is exactly `{ entryId, accessLevel: "denied" }`. It calls the diary viewer access gate after checking policy, so content is never returned on a denial or an authorization race.

## Ask flow

`POST /ai/ask` validates owner and grant state, then invokes Gemini with only the three declarations above. The server validates and executes each function call, appends its structured result to the model conversation, and repeats with strict turn/call limits. Only entries actually returned by an authorized search or fetch are eligible for response citations and IDs. If no permitted record was retrieved, the endpoint returns its existing neutral denial envelope. Provider errors keep the existing generic error envelope.

The `/ai/ask` request and response shapes are unchanged. Memory-summary endpoints remain a separate server-side flow: they filter candidates through the same policy evaluation before sending only full-access projections to Gemini; they do not expose the vault to model-initiated tool calls.

## Verification

- `test/ai/ai-tools.test.ts` covers the registry, Prolog access-level checks, summary-only fetching, denied fetches, filtered search output, untrusted owner arguments, and unknown tools.
- `test/ai/gemini-tools.test.ts` covers model tool declarations, server-side dispatch, active system instructions and owner-policy inclusion, tool-result round-tripping, and the no-permitted-record safe response.
- `test/policy/policy-evaluation-denials.test.ts` verifies active and released-frozen policy text selection for the prompt.
- Existing AI access and integration tests cover policy projections, grant gates, hidden/draft/release rules, and neutral endpoint behavior.
