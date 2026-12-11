# Eternita Design Report Outline

## 1. Introduction
- Purpose: preserve an owner's entries and provide controlled, policy-based access to registered askers.
- Scope: authentication, entry writing, append-only publishing, policy editing, legacy access, and cited AI answers.
- Fictional data and privacy assumptions.

## 2. Requirements and approved design
- Owner and registered asker user journeys.
- Approved Figma screens and interaction states.
- Acceptance criteria for writing modes, policy editing, cited answers, and role protection.

## 3. Architecture
- Expo/React Native frontend, NestJS API, Firebase Authentication, and Firestore.
- Authenticated request flow using Firebase ID tokens.
- Role guards and policy-controlled entry projections.
- Append-only publishing and hash-chain verification.

## 4. Components, paradigms, and rationale

| Component | Paradigm | Reason |
| --- | --- | --- |
| Expo screens and shared UI | Functional, component-based | Screen state and reusable presentation compose from small React components. |
| NestJS controllers and services | Object-oriented, dependency-injected | Controllers expose API boundaries while services isolate business rules and can be replaced in tests. |
| Policy lexer, parser, and compiler | Functional | Token and AST transformations are deterministic and straightforward to validate. |
| Policy access evaluation | Logic programming (Prolog) | Access grants, denials, and precedence are expressed as facts and rules. |
| Entry writing modes | Object-oriented Strategy pattern | Verbatim, Light Fix, and Review share one interface while keeping transformations separate. |
| Diary persistence and publishing | Transactional, append-only data model | Drafts can be saved while publication preserves a verifiable sequence and hash chain. |
| AI tools and citation filtering | Tool-oriented pipeline | The model can use only entries returned by authorization-aware backend tools. |

## 5. Policy language
- EBNF: [`../../eternita-backend/docs/policy-grammar.ebnf`](../../eternita-backend/docs/policy-grammar.ebnf).
- Grammar notes: [`../../grammar/policy-grammar.md`](../../grammar/policy-grammar.md).
- Three valid team programs: `../../eternita-backend/test/fixtures/policy-programs/team-program-1.policy` through `team-program-3.policy`.
- Parser/compiler results and invalid case: `../../eternita-backend/test/policy-team-fixtures.test.ts`.

## 6. Security and privacy
- Firebase ID token verification and registered role checks.
- Owner-only policy editing and entry management.
- Recipient projections limited to policy-granted access.
- Neutral denied and not-yet-released responses.
- Fictional test accounts/data; no secrets in source control.

## 7. Testing and evaluation
- Lexer/parser/compiler tests and three team fixtures.
- API integration tests for auth, role enforcement, policy access, and entry lifecycle.
- Frontend type checks and manual responsive checks on laptop and phone sizes.
- Remaining integration issues and limitations.

## 8. Conclusion and future work
- Results against acceptance criteria.
- Deployment, monitoring, usability, and accessibility follow-up.

## Kaneo handoff
Add links to this outline, the EBNF, and the three fixture programs to the Kaneo project page. This workspace has no Kaneo connector, so the files are prepared here for linking.
