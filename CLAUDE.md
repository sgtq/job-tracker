# Job Tracker

Scrapes company career pages into `jobs.json` and shows the results on a static GitHub Pages site.

## Commands

- `npm start`: run the scraper, which updates `public/jobs.json`
- `npm run serve`: serve `public/` on port 8000
- `npm run dev`: scrape, then serve
- `npm test`: run every `*.test.js` file with Node's built-in test runner. Use `node --test <file>` for one file

Tests must never call the real career sites, so replace `axios.get` and `axios.post` with fakes. There is no linter.

## Layout

- `src/config.js`: target sites and title keywords
- `src/scraper.js`: scraper, with one function per target type (`workday`, `successfactors`, `html`)
- `public/`: frontend in plain ES modules, with no build step
- `.claude/skills/`: skills for tickets, PRs, and releases
- `.github/workflows/test.yml`: runs the tests on PRs into `develop` and `main`
- `.github/workflows/scrape.yml`: scrapes and deploys on pushes to `main`, every two days, and from the site's Sync
  button

## Where new files go

- `docs/` is for planning notes, drafts, and assets, not for code.
- Unit tests go next to the source file they cover, for example `scraper.test.js` beside `scraper.js`.
- Scraper code goes in `src/`. New target sites and keywords go in `src/config.js`, not in the scraper.
- In `public/js/`, `app.js` holds rendering and event handling, network requests go in `api.js`, and `localStorage`
  access goes in `storage.js`. `app.js` doesn't use `storage.js` yet, and the two use different keys.
- Everything in `public/` is published with the site, so keep notes and private data out of it. Test files are the
  exception: the deploy removes `*.test.js` before publishing.

## Styling

- All styles go in `public/css/styles.css`. It is plain CSS with no framework or build step. Don't add inline `style`
  attributes.
- Use the variables in `:root` for colors and corner radius, and reuse existing classes such as `btn-primary` before
  adding new ones.
- The `*` reset clears all margins and padding, so new elements must set their own spacing.

## Tickets and PRs

- Tickets are GitHub issues in this repo, tracked on the Job Tracker project. Titles are a short summary with no prefix.
- PR titles use `<type>: <summary> (#<issue>)`, for example `feat: move saves out of app (#8)`. Types are the same as
  for branches.
- The PR body has `Closes #<issue>`.
- Before committing, show the draft commit message in chat and wait for approval.
- Before creating a PR, show the full draft (title and body) in chat and wait for approval.
- PRs from `develop` into `main` are releases. Use the `release-pr` skill, which has its own title and body format.

## Branches

- `main` is production. It only accepts PRs from `develop`, and every merge deploys.
- `develop` is for testing. Ticket branches start from it and their PRs go back into it.
- Each ticket gets its own branch, created from the up-to-date `develop`.
- Name it `<type>/<short-name>`: the change type (`feat`, `fix`, `test`, `docs`, `refactor`), then a few hyphenated
  words, for example `feat/move-saves-out-of-app`.
- Create it with `gh issue develop <issue> --name <branch> --base develop` so it links to the issue.
- Merge `develop` into `main` with a merge commit, because squashing makes the two branches diverge.
- The PR from `develop` into `main` repeats the `Closes #<issue>` line of every issue it carries, sub-issues included,
  because GitHub only closes issues from PRs into the default branch.
- `jobs-data` holds the live `jobs.json`, written by the workflow. Never merge it. The copy in `public/` is only for
  local use.

## Parent issues and sub-issues

Before starting a ticket, check whether it is a parent (it has sub-issues) or a sub-issue (it has a parent).

- A parent gets its own feature branch from the up-to-date `develop`, named and linked as in "Branches".
- A sub-issue gets its branch from its parent's branch, not from `develop`:
  `gh issue develop <issue> --name <branch> --base <parent branch>`. If the parent has no branch yet, create it first.
- For a sub-issue that is also a parent, the base is its own parent's branch, and its children branch from it.
- A sub-issue's PR targets its parent's branch, never `develop`, and is merged into it.
- The parent branch is finished by its own PR into `develop`, opened once all its sub-issues are merged into it. That
  PR carries all of them, so its body has `Closes #<parent>` and a `Closes #<sub-issue>` line for every sub-issue.

## Documentation

- Keep `README.md` in step with the code. When a change alters behavior, access rules, setup steps, environment
  variables, or workflows, update it in the same commit.
- Remove or reword statements the change makes false, such as "there is no X" or "only admins can Y".
- Keep Spanish copies in step too. When a README, user manual, or runbook has a Spanish (es-419) copy, update that
  copy in the same commit as the English change.

## Comments

- Comment only where it is needed. If the code is already clear, add nothing.
- Explain why, not what: constraints, trade-offs, workarounds and surprising behaviour.
- Keep comments short and concise.
