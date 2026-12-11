# Integration Issues for Kaneo

## Frontend integration completed
- Policy editor uses create/update API calls and renders line/column when the backend supplies those fields.
- The owner write screen loads the policy default mode, previews original and processed/suggested text, and shows a diff.
- Ask citations appear as dates and open only projections already authorized by the backend.
- Ask denied, not-yet-released, loading, and error states display the corresponding response.
- Owner and recipient route guards are present in the local frontend.

## Backend items to confirm before calling the flow complete
- The current exception filter returns a generic policy syntax message and omits the parser's line and column. The frontend cannot display the exact location until the backend response includes those numeric fields.
- The active-policy endpoint returns no policy after its status changes to `frozen`. The frontend can detect a confirmed trigger from the owner profile, but cannot retrieve authoritative frozen policy text unless the backend exposes it.
- Review suggestions are computed by the backend writing-mode strategy but are not returned or persisted by the current API. The frontend previews the same deterministic text transformation locally; confirm this remains identical to backend output.
- Verify sign-in, asker access, denied/release-date states, and citations end-to-end against the shared fictional dataset and running Firebase/backend services.

## Kaneo handoff
Attach this file to the integration task and link the design outline, grammar, and sample programs. No Kaneo connector is available in this workspace to create the external task directly.
