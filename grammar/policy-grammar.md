program = protocol , { protocol } ;

protocol = "protocol" , identifier , ":" , statement , { statement } ;

statement = permission
| letter_release
| custody_transfer
| default_writing_mode ;

permission = "may" , [ "not" ] , access_verb , information_type ,
"of" , "entries" , topic_condition ;

access_verb = "see" | "read" ;

information_type = "existence" | "summary" | "full" ;

topic_condition = "mentioning" , identifier
| "tagged" , identifier ;

letter_release = "release" , "letter" , title_words , "to" , identifier ,
"when" , "date" , date ;

title_words = title_word , { title_word } ;

title_word = word ;

custody_transfer = "transfer" , "custody" , "to" , identifier ;

default_writing_mode = "default" , "writing" , "mode" , writing_mode ;

writing_mode = "verbatim" | "lightfix" | "review" ;

identifier = lowercase_letter , { lowercase_letter | digit | "_" } ;

lowercase_letter = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i"
| "j" | "k" | "l" | "m" | "n" | "o" | "p" | "q" | "r"
| "s" | "t" | "u" | "v" | "w" | "x" | "y" | "z" ;

uppercase_letter = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I"
| "J" | "K" | "L" | "M" | "N" | "O" | "P" | "Q" | "R"
| "S" | "T" | "U" | "V" | "W" | "X" | "Y" | "Z" ;

word = letter , { letter | digit | "\_" } ;

letter = lowercase_letter | uppercase_letter ;

digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" ;

date = year , "-" , month , "-" , day ;

year = digit , digit , digit , digit ;

month = digit , digit ;

day = digit , digit ;

## Grammar explanation

A policy must contain at least one protocol. Each protocol must contain at least one statement. Protocol names must be unique.

A permission statement starts with `may` or `may not`. The Owner can choose `see` or `read`, followed by `existence`, `summary`, or `full`. Therefore, the parser accepts six permission combinations: `see existence`, `see summary`, `see full`, `read existence`, `read summary`, and `read full`.

A permission can select entries by a person mentioned in the entry or by a tag. For example, `mentioning maria` selects entries that mention Maria. `tagged family` selects entries tagged `family`.

A letter release records a letter title, recipient, and release date. The title does not require quotation marks because the parser accepts unquoted titles. The recipient must match the protocol name.

A custody transfer records the intended custody recipient. It does not include a condition in the current parser. It is a declaration only and does not automatically grant the recipient access to diary entries.

A default writing mode records the Owner’s preferred writing mode. The supported modes are `verbatim`, `lightfix`, and `review`. The default is used only when the Owner does not choose a writing mode for a specific entry.

The parser rejects an empty policy, an empty protocol, duplicate protocol names, invalid identifiers, unsupported statements, invalid dates, and unsupported writing modes. When the policy is saved, protocol principals, custody recipients, and people named by `mentioning` conditions are resolved against registered people; unknown people are rejected with a line-specific error. A letter recipient must match its surrounding protocol.

## Interpreter facts and statement meanings

The interpreter emits facts in source/entry order. `protocol(Person)` records a declared policy principal; by itself it does not grant access. Each matching permission creates `grant(Person, Entry, Level)` or `deny(Person, Entry, Level)`, where `Level` is `existence`, `summary`, or `full`. A denied permission remains a deny fact and is not discarded when an allow also matches.

`letter_release(LetterId, Recipient, Date)` records the SHA-256 identifier of the trimmed letter title, the resolved recipient, and the ISO date. The evaluator uses this declaration as a release gate; it is not itself a general entry-access grant. `custody_transfer(Recipient)` records the designated custodian only and does not grant entry access. `default_writing_mode(Mode)` records the policy-wide mode; when omitted, the interpreter emits `default_writing_mode(verbatim)`. Repeated identical mode declarations collapse to one fact; conflicting modes are rejected.

## Handout sample policy

protocol maria:
may see existence of entries mentioning maria
may read summary of entries tagged family
may read full of entries tagged travel
may not read summary of entries tagged health
release letter To my daughter to maria when date 2040-05-01
transfer custody to juan
default writing mode verbatim

## Derivation

program
→ protocol

protocol
→ "protocol" maria ":" statement { statement }

statement 1
→ permission
→ may see existence of entries mentioning maria

statement 2
→ permission
→ may read summary of entries tagged family

statement 3
→ permission
→ may read full of entries tagged travel

statement 4
→ permission
→ may not read summary of entries tagged health

statement 5
→ letter_release
→ release letter To my daughter to maria when date 2040-05-01

statement 6
→ custody_transfer
→ transfer custody to juan

statement 7
→ default_writing_mode
→ default writing mode verbatim
