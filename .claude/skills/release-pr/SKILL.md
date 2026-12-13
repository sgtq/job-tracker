---
name: release-pr
description: Create the release pull request from develop into main, with a title and body built from the tickets marked "Merged to Develop". Once it has merged, verify the deploy and that every ticket landed on main and is Done. Use when the user asks to open, create, or finish a release PR, or to cut a release.
argument-hint: '[finish]'
---

# Release PR: develop into main

Follow `CLAUDE.md` and `CLAUDE.local.md`: plain language, no em dashes, ask when something is unclear. This PR uses a
`Release: ...` title instead of the usual `<type>: <summary> (#<issue>)`.

Merging it deploys the live site. `main` only accepts PRs from `develop`, so every PR into `main` is a release.

## 0. Decide which phase to run

- `gh pr list --base main --state open --json number,title,url`: if one is open, this release is already out for
  review. Tell the user and stop, unless they ask to finish or check it (go to step 5).
- If the argument is `finish`, go to step 5 with the last merged release:
  `gh pr list --base main --state merged -L 1 --json number,title,mergedAt`.
- Otherwise, start a new release at step 1.

## 1. Find what is in the release

- `git fetch origin develop main`, then `git log origin/main..origin/develop --oneline`. If it is empty, there is
  nothing to release: say so and stop.
- List the merged PRs with
  `gh pr list --base develop --state merged -L 100 --json number,title,headRefName,mergeCommit`. Keep those whose merge
  commit is in `git rev-list origin/main..origin/develop`.
- Run the board query in `.claude/skills/project-board.md`. The items with Status Merged to Develop are the candidate
  tickets.

## 2. Check the tickets against the code

For each candidate ticket `<n>`:

- Get its branch with `gh issue develop <n> --list`, and its merged PR with
  `gh pr list --head <branch> --state merged --json number,baseRefName,mergeCommit`.
- `git merge-base --is-ancestor <sha> origin/develop` must succeed. A sub-issue's PR merges into its parent's branch,
  so for a sub-issue check that its PR is merged, then use the merge commit of the parent's PR into `develop`.
- If the check fails, the Status is wrong. Leave the ticket out, tell the user, and suggest fixing its Status.

Then look the other way. If a merged PR from step 1 belongs to a ticket that is not a candidate, its Status was
probably never updated. Tell the user and ask whether to include it. PRs with no ticket are listed by their PR number.

Keep a record per ticket: number, title, label, PR number, and merge commit. Step 5 needs it.

## 3. Write the title and body

Group the tickets by label: `bug` is Fixes, `enhancement` is Features, `refactor` is Refactors, `documentation` is
Docs. Ask about anything else. Each ticket gets one bullet: a short plain description of what it does, not its raw
title.

Title: `Release: ` and a short phrase for each highlight, for example
`Release: saved settings fix and a Globant filter`. Keep it under about 120 characters. With many tickets, name the two
or three biggest and add "and N more".

Body, leaving out groups with no tickets:

```
## Summary

Merges everything on `develop` since the last release into `main`.

### Highlights

**Fixes**
- <description> (#<issue>)

**Features**
- <description> (#<issue>)

## Test plan

- [ ] The `from-develop` check passes
- [ ] The site works locally from `develop` (`npm run serve`)
- [ ] After merging, the "Scrape Jobs & Deploy Pages" run passes and the live site loads

Closes #<issue>
Closes #<sub-issue>
```

The `Closes` lines matter: only a PR into `main` closes issues. Add one line per ticket, parents and sub-issues
included. End with the attribution footer from the session's system reminder.

## 4. Confirm, then create

Show the full draft (title and body) in chat and wait for approval. Then write the body to a temp file in the
scratchpad and run `gh pr create --base main --head develop --title "<title>" --body-file <file>`.

Leave every ticket at Merged to Develop. Tell the user which issues will close when this merges, and that they can run
this skill with `finish` afterwards. Do not merge it unless they ask.

## 5. Finish a merged release

- `gh pr view <n> --json state,mergedAt,mergeCommit,body`. If it is still open, say so and stop. If it was closed
  without merging, ask what to do and change no ticket.
- Check the deploy with
  `gh run list --workflow scrape.yml --commit <merge commit> --json databaseId,status,conclusion`, then check that
  https://sgtq.github.io/job-tracker/ loads. If the run failed, report why. Do not rerun it without asking.
- `git fetch origin main`. For each ticket in the `Closes` lines, find its merge commit as in step 2 and run
  `git merge-base --is-ancestor <sha> origin/main`.
  - If it succeeds, the issue should be closed and its Status Done. Fix whichever one is not.
  - If it fails, the ticket did not reach `main`. Tell the user it still needs a release. If the PR closed it anyway,
    ask before reopening it.
- Report the deploy result, which tickets are Done, and which, if any, are not.
