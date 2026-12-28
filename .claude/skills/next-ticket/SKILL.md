---
name: next-ticket
description: Pick the next ticket from the Job Tracker GitHub project, by priority and then board order, and ask the user to confirm before starting it. Use when the user asks for the next ticket, what to work on next, or to take the next issue.
---

# Next ticket

Pick the next issue to work on from the project board, show it, and wait for the user to confirm. Only then hand it to
the `work-ticket` skill. Follow `CLAUDE.md` and `CLAUDE.local.md`: plain language, no em dashes, ask when something is
unclear.

## 1. Read the board order

Run the board query in `.claude/skills/project-board.md`. It returns the items in the same order as the cards on the
board. Do not sort by issue number.

- Items In Progress are already started. Report them first and ask whether to continue one of them instead of starting
  a new ticket.
- Candidates are the items with Status Todo. Every other Status is either not ready to start or already built.
- Order the candidates by Priority: High, then Medium, then Low, then no priority. Items with the same priority keep
  their board order.

## 2. Find the eligible issues

Walk the candidates in that order and keep the first three that pass these checks:

- Open: the state is `OPEN`.
- A leaf, not a parent: the closed and total sub-issue counts are equal. Skip a parent with open sub-issues. Its
  sub-issues are on the board themselves.
- Not blocked: the open blockers count is `0`. If it is higher, list the open blockers with
  `gh api repos/sgtq/job-tracker/issues/<n>/dependencies/blocked_by --jq '.[] | select(.state == "open") | .number'`
  and look up their Status in the board query. An open blocker does not count when its work is already on the branch
  this ticket would start from:
  - its Status is Merged to Develop, and this ticket starts from `develop`, or
  - both issues have the same parent, and the blocker's PR is merged into the parent's branch.

  Skip the ticket if any other blocker is left, and say what blocks it.

## 3. Suggest and confirm

Show the first eligible issue as the suggestion, with its number, title, and a one-line reason ("High priority" or "top
of Todo"). Show the next two as alternatives. Ask the user which one to take, and wait for the answer. Never start work
before the user confirms.

If nothing is eligible, say so and list what is blocking the first few candidates.

## 4. Hand off

Once the user confirms, run the `work-ticket` skill with that issue number. It sets the status, picks the branch, and
carries on from there.
