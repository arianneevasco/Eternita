# Policy grammar

This document mirrors the productions and parser constraints in
[`eternita-backend/docs/policy-grammar.ebnf`](../eternita-backend/docs/policy-grammar.ebnf)
and `eternita-backend/src/policy/parser.ts`. Productions describe the parser's
token stream; spaces, tabs, CR, and LF are discarded, and statements have no
terminators.

```ebnf
Policy = Protocol, { Protocol }, EOF ;
Protocol = "protocol", Name, ":", Statement, { Statement } ;
Statement = SeeStatement | ReleaseStatement | CustodyStatement | ModeStatement ;

SeeStatement = "may", [ "not" ], AccessVerb, InformationKind,
               "of", "entries", TopicCondition, TopicValue ;
AccessVerb = "see" | "read" ;
InformationKind = "existence" | "summary" | "full" ;
TopicCondition = "mentioning" | "tagged" ;
TopicValue = Name | StringToken ;

ReleaseStatement = "release", "letter", ReleaseTitle,
                   "to", Name, "when", "date", [ ">=" ], Date ;
ReleaseTitle = ReleaseTitleToken, { ReleaseTitleToken } ;

CustodyStatement = "transfer", "custody", "to", Name,
                   [ "if", "trustee", "unavailable", "for", NumberToken, "days" ] ;
ModeStatement = "default", "writing", "mode", [ ":" ], WritingMode ;
WritingMode = "verbatim" | "lightfix" | "light_fix" | "review" ;

Name = Identifier ;
Identifier = LowercaseLetter, { LowercaseLetter | Digit | "_" } ;
(* Identifier must be 1..31 characters. *)
StringToken = '"', { any character except '"' }, '"' ;
Date = DATE token (lexical YYYY-MM-DD shape; calendar validity is not checked) ;
NumberToken = Digit, { Digit } ;
```

## Parser details

- Keywords are case-insensitive during lexing, but parser keyword checks compare
  the preserved token value case-sensitively. A keyword token may also serve as
  a `Name` if its value matches the identifier rule. `not` is checked by value
  and is not a lexer keyword.
- Topic values may be identifier tokens or quoted string tokens. The parser
  strips the quotes; quoted values may contain spaces.
- The release comparator `>=` is optional; release title tokens are collected
  until the first `to`, word, `when` delimiter. The recipient must match the
  enclosing protocol name.
- Custody condition syntax (`if trustee unavailable for N days`) is parsed and
  retained in the AST. The compiler does not enforce this condition yet; it
  currently emits the custody transfer as an unconditional declaration. A
  custody declaration does not itself grant entry access.
- The colon after `default writing mode` is optional. `light_fix` is accepted
  as an alias and normalized to the AST mode `lightfix`.
- A policy must contain at least one protocol; every protocol must contain at
  least one statement; protocol names must be unique. Identifiers match
  `[a-z][a-z0-9_]{0,30}`. Release dates are checked for their token shape only.

For the complete token-level specification, examples, and parser semantic
constraints, see `eternita-backend/docs/policy-grammar.ebnf`.
