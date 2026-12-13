---
name: create-ticket
description: Create a GitHub issue for a new ticket. Writes a clear title and body, picks the type label, and adds the issue to the Job Tracker project. Use when the user asks to create, file, open, or write a ticket or issue.
argument-hint: '<short description of the work>'
---

# Create a ticket

Tickets are GitHub issues in `sgtq/job-tracker`. Follow `CLAUDE.md` and `CLAUDE.local.md`. Use plain language, no em
dashes, and ask the user when something is unclear instead of guessing.

## 1. Understand the request

- Read the user's description. Look at the code it touches so the ticket names real files and areas.
- If the scope or the expected result is unclear, ask before drafting.
- Check for duplicates and related issues: `gh issue list --search "<keywords>" --state all -L 10`. If a duplicate
  exists, tell the user and ask what to do.

## 2. Pick the label and Type

- Type label (exactly one): `bug` (something broken), `enhancement` (new feature or improvement), `documentation`,
  `refactor`, or `accessibility`. Use the labels that exist: `gh label list`.
- Issue Type (exactly one), picked from the label:

  | Label                       | Type      |
  | --------------------------- | --------- |
  | `bug`                       | `Bug`     |
  | `enhancement`               | `Feature` |
  | `documentation`, `refactor` | `Task`    |

  With `accessibility`, pick from the ticket: something broken is `Bug`, a new ability is `Feature`, other work is
  `Task`. Ask if it is unclear.

## 3. Write the title

A short summary with no prefix, for example `Use storage.js for saved settings`. Start with a verb or the thing
affected, keep it under about 70 characters, and do not add a ticket number.

## 4. Write the body

Use these sections. Skip a section only when it has nothing useful to say.

```
## Summary
One or two sentences: what is needed and why.

## Context
What exists today, where it lives (files or areas), and any constraint or decision that matters.

## Acceptance criteria
- [ ] Observable results that show the work is done, one per line.

## Out of scope
Related work this ticket does not cover.

Depends on: #N
```

Write for someone who has not seen this conversation. Describe behavior, not a full design. Include tests and docs in
the acceptance criteria when the change needs them. Add `Depends on: #N` only when there is a real dependency.

## 5. Confirm, then create

The repo is public, so anyone can read its issues. Leave out tokens, personal details, and anything private. Create
nothing before approval. Show the full draft in chat (title, label, Type, body, Status, Priority, board position, and
any parent or dependencies) and wait. Then:

1. Write the body to a temp file in the scratchpad and run
   `gh issue create --title "<title>" --label "<label>" --type <Type> --body-file <file>`, with the relationship flags
   from step 6.
2. Add it to the board, then set Status and Priority, with the commands in `.claude/skills/project-board.md`. Status
   is Todo, or Backlog when the user says it is not ready to start. Always set a Priority, because `next-ticket` sorts
   by it. If the user gave none, propose one in the draft.
3. Move it to the right place on the board (see step 7).
4. Report the issue number, URL, label, Type, Priority, and board position.

## 6. Relationships to other issues

Propose the links in the draft and wait for approval. Use GitHub's real relationships, not only `#N` text:

- **Parent:** when the ticket is a piece of a larger one, add `--parent <number>`.
- **Blocked by and blocking:** when work must happen first, add `--blocked-by <numbers>` or `--blocking <numbers>`.
  Keep the `Depends on: #N` line in the body too, because `work-ticket` reads it.
- **Related only:** mention `Related: #N` in the Context section. There is no formal link for it.

Verify with `gh api repos/sgtq/job-tracker/issues/<number>/parent` or `.../dependencies/blocked_by`. If a link fails,
say which one and ask the user to add it in the issue sidebar.

## 7. Board order

`next-ticket` reads the board order within each priority, so a new item has to sit where it belongs. Propose the
position in the draft.

- Read the order with the board query in `.claude/skills/project-board.md`.
- Within its priority, place the item after every issue it is blocked by, and before every issue it blocks. If it has
  neither, put it after the last Todo item of the same priority, unless the user says it is more urgent. Say which
  ticket it sits after.
- Move it with "Move an item" in that file, then check the order with the board query. If the move fails, ask the user
  to drag the card on the board.
