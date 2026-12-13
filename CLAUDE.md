# Job Tracker

Scrapes company career pages into `jobs.json` and shows the results on a static GitHub Pages site.

## Commands

- `npm start`: run the scraper, which updates `public/jobs.json`
- `npm run serve`: serve `public/` on port 8000
- `npm run dev`: scrape, then serve

There are no tests or linter.

## Layout

- `src/config.js`: target sites and title keywords
- `src/scraper.js`: scraper, with one function per target type (`workday`, `html`)
- `public/`: frontend in plain ES modules, with no build step
- `.github/workflows/scrape.yml`: scrapes and deploys on pushes to `main`, every two days, and from the site's Sync button

## Branches

- `main` is production. It only accepts PRs from `develop`, and every merge deploys.
- `develop` is for testing. Ticket branches start from it and their PRs go back into it.
- Each ticket gets its own branch, created from the up-to-date `develop`.
- Name it `<type>/<short-name>`: the change type (`feat`, `fix`, `test`, `docs`, `refactor`), then a few hyphenated words, for example `feat/move-saves-out-of-app`.
- If the ticket has an `app:*` label, put it first without the prefix: `<app>/<type>/<short-name>`.
- Create it with `gh issue develop <issue> --name <branch> --base develop` so it links to the issue.
- Merge `develop` into `main` with a merge commit, because squashing makes the two branches diverge.
- `jobs-data` holds the live `jobs.json`, written by the workflow. Never merge it. The copy in `public/` is only for local use.

## Comments

- Comment only where it is needed. If the code is already clear, add nothing.
- Explain why, not what: constraints, trade-offs, workarounds and surprising behaviour.
- Keep comments short and concise.
