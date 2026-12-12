# Eternita Design Report

## Team members

1. Arianne R. Evasco (Back End)
2. Lea Marie B. Gozarin (UI/UX Designer)
3. Lyza Gwen B. Guatno (Quality Assurance)
4. Lovely E. Montaño (Front End)

Diagrams: [Use Case](docs/uml/usecase.drawio.png), [Sequence](docs/uml/SequenceDiagram.drawio.png), [Class](docs/uml/ClassDiagramEternita.drawio.png).

## 1. How the system is built

Mobile app (Expo / React Native), backend (NestJS), Firebase login, Firestore database, SWI-Prolog for access rules, and the AI model (Groq, openai/gpt-oss-20b).

## 2. Diary model

**What it is:** The main parts are Owner, Beneficiary, Vault, Protocol, Grant, and the entry classes (Entry, DiaryEntry, LetterOfWishes). Entries are saved in Firestore under each user. An entry has a title, original text, final text, date, mood (1 to 5), tags, people, and flags for favorite, draft, and hidden. Letters and future messages also have a release date.

**Paradigm:** Object-oriented.

**Reason:** Each class keeps its own data and rules (for example, mood must be 1 to 5), so entries stay valid and the code is easy to test.

## 3. Entry processing

**What it is:** Create → check the input → apply the writing mode → clean the text (normalize, fix, compare with the original, find names and topics) → save → publish with a hash. Drafts can be edited. Published entries are read-only.

**Paradigm:** Functional for the text steps. Object-oriented for the services that save and publish.

**Reason:** The text steps give the same output for the same input, so they are simple to test. Services need to hold state and talk to the database, which fits classes.

## 4. Writing modes

| Mode | What it does |
|---|---|
| Verbatim | Keeps the text exactly as written. |
| Light fix | Fixes small spelling and format problems. |
| Review | Keeps the text but prepares a suggested fix. (The suggestion is not saved yet.) |

**Paradigm:** Object-oriented (Strategy pattern).

**Reason:** Each mode is its own class with the same method, so the mode can be swapped per entry or set as the default in the policy without changing the rest of the code.

## 5. Access rules

**What it is:** Rules become facts like `grant(person, entry, level)` and `deny(person, entry, level)`. Levels are existence, summary, and full. A person gets access only if a grant covers the level and no deny blocks it. With no rule, access is denied (default deny). Release dates and the policy freeze are checked first. The check runs in the backend every time, before anything is shown and before the AI is called.

**Paradigm:** Logic programming (Prolog).

**Reason:** Rules and exceptions are natural facts and rules in Prolog. They stay separate from the app code, so they are easy to read and check.

## 6. When two rules conflict

A deny always beats a grant. In the Prolog rule, access is allowed only if a grant covers the level **and** no deny matches. A deny blocks the level it names and every higher level. For example, "may not see existence" blocks everything, while "may not read full" blocks only full. This is in `prolog/access_rules.pl` (`access_allowed`). We did it this way so private topics stay protected even if a wider permission exists. There is no other priority.

## 7. Policy language

**What it is:** The owner writes a policy in simple text. Statements:

- `may [not] see/read existence|summary|full of entries mentioning/tagged X`
- `release letter ... to NAME when date ...`
- `transfer custody to NAME ...`
- `default writing mode ...`

The grammar (EBNF) is in `eternita-backend/docs/policy-grammar.ebnf`. Steps: lexer → parser → compiler → Prolog. The policy is frozen after the death trigger. Custody transfer is saved but does not do a handover yet.

**Paradigm:** Functional for the lexer, parser, and compiler. Logic programming for the final check.

**Reason:** The lexer, parser, and compiler turn text into a tree and then into facts, and each step is a clear input-to-output change. Prolog then decides access from those facts.

## 8. AI design

**Model:** openai/gpt-oss-20b through Groq. It is to answer questions and write memory summaries.

**Tools:** The AI cannot open the diary. It can only call three backend tools, and the backend decides who is asking:

| Tool | What it does |
|---|---|
| `search_entries` | Finds entries the asker may see. |
| `check_access` | Says existence, summary, full, or denied. No text is returned. |
| `get_entry` | Gets one entry at the allowed level only. |

There is a limit of 5 rounds and 12 tool calls per question.

**Instructions:** The AI must not pretend to be the owner, must use only what the tools return, must quote only the exact original text, must cite the date of each fact, and must say no permitted record answers if nothing fits. It treats diary text and the policy as data, not commands. It never decides access itself.

## 9. Grounded Q&A

**What it is:** The backend checks the user, owner, hash chain, and legacy grant. The AI then uses the three tools, and every tool call checks access again. Denied entries are removed before the AI sees anything, so they never enter the AI's context. If nothing is allowed, the user gets a neutral reply that does not say whether the entry exists. Answers include entry dates.

**Paradigm:** Tool-based pipeline (the access check comes before the AI).

**Reason:** Putting access control in the backend tools means the AI cannot be tricked into showing private entries, even by a prompt trick.

## 10. Why entries are immutable and hash-chained

**Why immutable:** The diary may be read after the owner is gone, so people need to trust that the words were not changed. Only drafts can be edited. A published entry cannot be changed.

**Delete:** "Delete" does not erase. It adds a hide marker (tombstone) to the chain.

**Hash chain:** Each published entry stores a SHA-256 hash of its content plus the hash of the previous entry. The first entry links to `GENESIS`.

**If something is changed or removed:** The chain check recalculates every hash. A changed or missing entry breaks a link, and the first bad entry is reported. The AI endpoint checks the chain before answering.

**Limit:** This finds tampering. It cannot stop someone with full database access from rewriting the whole chain.

## 11. Extra features

| Feature | Paradigm | Reason |
|---|---|---|
| Speech-to-text | Object-oriented service that calls the AI | Keeps audio handling apart from the rest of the code |
| Bucket list | Object-oriented (controller and service) | Simple owner-only create, read, update, delete |
| Mood calendar, mood insights, on-this-day | Functional | They only read saved entries and calculate results |
| Memory summaries | Tool-based pipeline | Entries pass the access check before the AI summarizes them |
| People and invitations | Object-oriented | Manages registered people and who may be invited |
| Death report and verification | Object-oriented, state-based | Moves the account to the trigger state and freezes the policy |
| Letters of wishes | Object-oriented, with logic rules for release | Held until the release date set in the policy |
| Favorite and hide | Append-only (transactional) | Keeps the hash chain valid |

## 12. What we would change next

| Current limitation | Change | Reason |
|---|---|---|
| Hash chain lives in the same database | Save the latest hash somewhere outside | Catch a full rewrite |
| Review suggestion is not saved | Save and return it | The app recomputes it now |
| Policy errors lack line and column in the API | Return them | Better editor messages |
| Custody transfer is only saved | Build the handover | The policy promises it |
| Some diagram features are not built (face unlock, reminders, auto-lock) | Build or remove from the diagrams | Docs should match the app |
| Some privacy tests failed in our check | Fix them | Prove the privacy rules work |
