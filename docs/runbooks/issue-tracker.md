---
type: runbook
description: Read when creating, labelling, or triaging issues.
version: 3.0.0
---

# Foundry issue tracker

Work lives in Linear: workspace `appelent`, team AppElent (key `APP`), project
Foundry, label `app:foundry`. Requests and PRDs are Linear issues, not GitHub
issues. Map and child-issue conventions come from the wayfinder skill when
running that workflow.

Some older GitHub issues are linked to a Linear issue through Linear's GitHub
sync. Such a GitHub issue is a mirror, not a second tracker: closing it on
GitHub also cancels the Linear issue (observed on APP-14, 2026-11-12). Change
status in Linear.

**PRs as a request surface: no.** External PRs are not triaged as feature requests.
PRs live on this checkout's GitHub remote.

## Triage labels

Skill role names map to Linear statuses and open questions, not to labels:

| Role | In Linear | Meaning |
| --- | --- | --- |
| `needs-triage` | Status `Triage` | The issue still has to be sharpened |
| `needs-info` | Status `Triage`, plus a comment naming the missing information; when only Eric can answer, an open Helm item or T3 question instead of the comment | Waiting on Eric or the reporter |
| `ready-for-agent` | Status `Todo` | Sharp, testable acceptance criteria and a blast radius; an agent can pick it up |
| `ready-for-human` | An open Helm item or T3 question linked to the issue; the status stays where the work is | Eric must do or decide something |
| `wontfix` | Status `Canceled`, with a comment saying why | Will not be actioned |

Every issue also carries `app:foundry` and a blast radius (`low`, `med`, or
`high`). See the Factory workflow in [AGENTS.md](../../AGENTS.md#factory-workflow).
