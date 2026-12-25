# Decision Record: Let the database decide who sees a record

## Decision

Postgres row-level security decides which rows a person can read and write. The route handlers check the role too, but only to give a better message.

## Status

Accepted in the first planning week by the product owner and the tech lead.

## Context

Many companies share one database, and a coding agent writes most of the code. One forgotten filter in one query would show a company the leads of another one. That must be impossible, not only unlikely.

## Options Considered

| Option | Pros | Cons |
|---|---|---|
| Check only in the route handlers | Simple, all rules in one language | One forgotten check is a data leak |
| Row-level security, and a check in the handlers | A forgotten check in a handler returns nothing instead of a leak | Policies are harder to read, and need tests of their own |
| One database per company | Strongest separation | Every migration runs many times, too much work for a small team |

## Consequences

- Every new table needs a policy and an access test before it gets data.
- Handlers use the session of the person. The service key would skip all policies, so it only sends invitations.
- Row-level security cannot hide a column. That is why viewers read `leads_masked` instead of `leads`.
- `leads_masked` is the exception to this decision. The view skips the policies of `leads`, so a forgotten filter in it is a leak. It checks the organization, the role and the active profile itself, and TC-002 tries to cross it like a table.
- A slow policy makes every list slow, so TC-013 measures with policies on.
