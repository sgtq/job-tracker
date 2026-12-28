---
name: work-ticket
description: Work a ticket from start to a ready commit. Reads the ticket from its GitHub issue, by issue number or URL. Plans the change, builds it with tests and docs, and verifies it. Use when the user asks to work, start, build, or implement a ticket.
argument-hint: '<ticket number or URL>'
model: sonnet
---

# Work a ticket

Take one ticket and carry it through. Follow `CLAUDE.md` and `CLAUDE.local.md` the whole way. Use plain language and no
em dashes.

Never guess. Whenever something about the ticket is in doubt (scope, expected behavior, wording, data, or a choice
between two fair options), stop and ask the user before acting. This holds at every step, not only during planning.

## 1. Find the ticket

Tickets are GitHub issues in `sgtq/job-tracker`.

- Read it with `gh issue view <number or url>` (add `--comments` when the discussion matters). Do not list or dump
  every issue body.
- If there is no argument, or the issue does not exist, say so and ask. Do not pick a ticket yourself.
- Read the issues in its "Depends on: #N" line when they matter, and any notes in `docs/` about the same area.
- Find out whether the ticket is a parent, a sub-issue, or both (see "Parent issues and sub-issues" in `CLAUDE.md`).
  `gh api repos/sgtq/job-tracker/issues/<number>/parent` gives the parent (404 means none).
  `gh api repos/sgtq/job-tracker/issues/<number>/sub_issues --jq '.[] | {number, title, state}'` lists the children.
  Steps 3 and 8 depend on the answer.

Read the full ticket text. If it is vague, has open choices, or touches scope you cannot judge from the code, ask
before planning.

## 2. Check the state of the work

- If the issue is closed, tell the user it is already done and ask if they still want to continue.
- If it is assigned to someone other than `sgtq`, tell the user and ask before taking it over.
- Read its Status with the one-issue query in `.claude/skills/project-board.md`:
  - In Progress: look at its branch, recent commits, and related code to see what is already built. Report that and
    continue only the remaining part.
  - In Review: a PR exists. Tell the user and ask whether to continue before changing anything.
  - Merged to Develop: the work is done and waiting for a release. Tell the user and ask.
- Read the code the ticket touches.

## 3. Get on the right branch

Never work on `develop` or `main`. Check `git branch --show-current` and `git status`, then run `git fetch origin`. If
the current branch already belongs to this ticket and the tree is clean, use it.

- **Regular ticket or parent:** the base is `develop`.
- **Sub-issue:** the base is its parent's branch. Find it with `gh issue develop <parent> --list`. If the parent has
  none, create it first, move the parent to In Progress, and assign it to `sgtq`.
- **Parent whose sub-issues are all merged into its branch:** there is no code left to write unless the ticket says so.
  Go to step 8 and draft the parent PR.

Name the branch as in "Branches" in `CLAUDE.md`. Then create it on GitHub, link it to the issue, and switch to it:
`gh issue develop <number> --name <branch> --base <base> --checkout`.

If the tree has uncommitted changes that do not belong to this ticket, never stash, reset, or switch over them. Use a
worktree, and ask first only when it is unclear whether the changes belong to this ticket:

1. Run the command above without `--checkout`, then `git fetch origin`.
2. Run `git worktree add ../job-tracker-<slug> <branch>`. Do not use `-b`, which would make a second branch that is not
   linked to the issue.
3. Copy `CLAUDE.local.md` there, since it is gitignored, and run `npm ci`. Do all the work in that folder.

If a fetch fails with an SSL certificate error on Windows, retry with
`git -c http.sslBackend=schannel fetch origin`.

Once on the new branch, right away:

- Move the ticket to In Progress (see step 7).
- Give the user the rename command from "Session name" in `CLAUDE.local.md`.
- Assign it to `sgtq` if it is not already: `gh issue edit <number> --add-assignee sgtq`.
- Set its issue Type if it has none (`gh issue view <number> --json issueType`), with
  `gh issue edit <number> --type <Type>`. Pick it from the label table in the `create-ticket` skill. If it already has
  a Type that does not match the label, leave it and tell the user.

## 4. Plan, then confirm

Give the user a short plan before writing code:

- What the ticket asks for, in one or two sentences.
- The files and areas you expect to change (scraper, config, frontend, workflows).
- The validation the change needs (see step 5), or that none is needed and why.
- Anything the ticket leaves open, as questions. Wait for answers.

Wait for the user to agree when the plan has real choices, or when it changes a workflow or the shape of `jobs.json`.
Saved jobs on `jobs-data` keep the old shape, so the code must still read them. For a small, clear change, say the plan
and continue.

## 5. Build it

- Check every input the change touches: blank or whitespace-only text, trimming, formats (URLs, dates), and missing
  fields. Inputs are the settings form, `CUSTOM_TARGETS`, `src/config.js`, and the scraped pages.
- Scraped text and links are untrusted. Anything put into `innerHTML` goes through `escapeHtml`.
- One failing target must not stop the others from being scraped.
- Before you report a missing validation as a bug, confirm the bad value can really get through.

Keep the change inside the ticket. If you find a related problem that is out of scope, mention it at the end instead of
fixing it.

## 6. Verify

- Run the checks under "Checks before a commit" in `CLAUDE.local.md`.
- If the change is visible on the site, run `npm run serve` and check it works. Say plainly if you could not.
- `npm start` scrapes the real sites and rewrites `public/jobs.json`. Do not commit that file unless the ticket is
  about it.
- `scrape.yml` only deploys from `main`, so a change to it is not fully tested until the release. Say so in the report.

## 7. Update the ticket status

Set it with "Set a field" in `.claude/skills/project-board.md`. If the issue is not on the board, skip this and say so.

- **In Progress:** as soon as the branch is ready, before planning or coding. Leave it there if the work stops half
  way, and say what remains.
- **In Review:** right after the PR is created, not before. If review asks for changes, move it back to In Progress
  while you work, then to In Review again after the push.
- **Merged to Develop:** once its PR is merged into `develop`. `release-pr` relies on this. A sub-issue stays In Review
  after its own PR is merged, and moves here together with its parent.
- **Done:** never set it here, and never close the issue by hand. The release PR into `main` does both.

## 8. Commit and open the PR

`CLAUDE.md` requires approval before committing. Show the draft commit message and wait. Start it with a short summary
line that has the issue number (`#N`), and end it with the attribution line from the session's system reminder. Do not
push or open a PR unless the user asks.

If they ask for a PR, show the full draft (title, label, and body) and wait for approval first:

- Base: `develop`, or the parent's branch for a sub-issue.
- Title: `<type>: <summary> (#<issue>)`, for example `feat: move saves out of app (#8)`.
- Body: `Closes #<issue>`, what changed and why, and how it was verified.
- Label: the ticket's type label. If it has none, map it from `<type>`: `feat` is `enhancement`, `fix` is `bug`, `docs`
  is `documentation`, and `refactor` is `refactor`. `test` has no label, so ask.

Create it with:

```bash
gh pr create --base <base> --title "<title>" --label "<label>" --project "Job Tracker" --body-file <file>
```

The PR card on the board needs no Status. Check that `gh issue develop <issue> --list` shows the branch. If it does
not, ask the user to link the PR in the issue sidebar. Then move the ticket to In Review.

A parent's PR into `develop` is opened only after all its sub-issues are merged into the parent branch. Compare the
`sub_issues` list from step 1 with `gh pr list --base <parent branch> --state all`. If any is unmerged, tell the user
and stop. Its body has `Closes #<parent>`, one `Closes #<sub-issue>` line for every sub-issue (and for their own
children), and what each one changed.

## 9. Report back

Give a short summary: the ticket (number and title), what changed, tests added, how you verified it, the branch name,
and anything you could not do or verify. List out-of-scope findings and open questions last.
