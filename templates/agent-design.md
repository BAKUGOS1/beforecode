# Agent Design

## Goal and Stop Conditions

<!-- How does the agent know that it is finished? Without an answer it stops too early and says "done", or it runs all night. -->

- Finished when: TBD
- Proof it must show: TBD
- Gives up when: TBD

## Hard Limits

<!-- What it must never do comes from the open questions. Below it, say what enforces each limit: a missing permission, a check in code, or only the prompt. A limit that stands only in the prompt will be broken one day. -->

{{block:answer-agent-never}}

## Tools

<!-- List reading and writing as separate tools. Mark every tool that returns text from strangers, such as a web page or an email: that text can hold instructions, and the agent must treat it as data. -->

| Tool | May do | Needs approval | Never |
|---|---|---|---|
| TBD | TBD | TBD | TBD |

## Memory and Data

<!-- A wrong fact in memory is repeated in every later run. Who can see it and remove it? -->

- Remembers between runs: TBD
- Forgets after: TBD
- Must not reach the model or the logs: TBD
- One user's data stays away from another's by: TBD

## Cost and Step Limits

<!-- The code must count, not the model. Think of a loop that calls the same failing tool again and again. -->

| Limit | Value | What happens when it is reached |
|---|---|---|
| Steps for one task | TBD | TBD |
| Time for one task | TBD | TBD |
| Cost of one task | TBD | TBD |
| Cost of one day, all users together | TBD | TBD |

## Human Handover

<!-- An approval that shows only "Continue?" gets a yes every time. Show the exact action and what it changes. -->

- Asks a person when: TBD
- The person sees: TBD
- Nobody answers: TBD
- Half-done work is finished or undone by: TBD
