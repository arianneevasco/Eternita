% Facts in this file use the same shape as src/policy/compiler.ts:
%   protocol(Person).
%   grant(Person, Entry, Level).
%   deny(Person, Entry, Level).
%
% A protocol declaration identifies a policy principal; it does not itself
% grant access. Permissions are keyed directly by that person's identity.

% Sample compiler-shaped facts.
protocol(ana).
grant(ana, entry_1, existence).
grant(ana, entry_2, summary).
grant(ana, entry_3, full).

% Access levels are hierarchical: full includes summary and existence;
% summary includes existence. A deny at or above the requested level wins.
access_level_rank(existence, 1).
access_level_rank(summary, 2).
access_level_rank(full, 3).

% Policies without any deny facts must still evaluate as a normal denial check.
deny(_, _, _) :-
    fail.

denies_at_or_above(Person, Entry, Level) :-
    deny(Person, Entry, DeniedLevel),
    access_level_rank(DeniedLevel, DeniedRank),
    access_level_rank(Level, RequestedRank),
    DeniedRank =< RequestedRank.

grants_at_or_above(Person, Entry, Level) :-
    grant(Person, Entry, GrantedLevel),
    access_level_rank(GrantedLevel, GrantedRank),
    access_level_rank(Level, RequestedRank),
    GrantedRank >= RequestedRank.

access_allowed(Person, Entry, Level) :-
    grants_at_or_above(Person, Entry, Level),
    \+ denies_at_or_above(Person, Entry, Level).

% Compatibility predicates used by the Prolog smoke script and older callers.
access(Person, Entry, Level) :-
    access_allowed(Person, Entry, Level).

deny_access(Person, Entry) :-
    \+ access_allowed(Person, Entry, existence),
    \+ access_allowed(Person, Entry, summary),
    \+ access_allowed(Person, Entry, full).

can_view_existence(Person, Entry) :-
    access_allowed(Person, Entry, existence).

can_view_summary(Person, Entry) :-
    access_allowed(Person, Entry, summary).

can_view_full(Person, Entry) :-
    access_allowed(Person, Entry, full).
