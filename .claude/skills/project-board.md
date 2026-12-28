# Job Tracker project board

Shared by the ticket and release skills. Tickets are issues in `sgtq/job-tracker`, on one project: `Job Tracker`,
number 9, owner `sgtq`.

Do not run `gh project item-list`: it prints far more than the queries below. Run them with the Bash tool, since
PowerShell 5.1 breaks the double quotes inside them.

- Status: Backlog, Todo, In Progress, In Review, Merged to Develop, Done
- Priority: High, Medium, Low

Fields are set by name, so only the project id is needed: `PVT_kwHOAOokiM4BvoyJ`.

Issues stay open until `develop` is merged into `main`, so an open issue can already be finished. Check its Status.

## One issue: item id, status, and priority

No output means the issue is not in the project.

```bash
gh api graphql -F n=<number> -f query='
query($n: Int!) {
  repository(owner: "sgtq", name: "job-tracker") {
    issue(number: $n) {
      projectItems(first: 5) {
        nodes {
          id
          project { number }
          s: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          p: fieldValueByName(name: "Priority") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        }
      }
    }
  }
}' --jq '.data.repository.issue.projectItems.nodes[]
  | select(.project.number == 9) | [.id, (.s.name // "-"), (.p.name // "-")] | @tsv'
```

## The board in order

One tab-separated line per issue that is not Done, in board order: item id, status, priority, issue number, state, open
blockers, closed/total sub-issues, parent, title.

```bash
gh api graphql --paginate -f query='
query($endCursor: String) {
  user(login: "sgtq") {
    projectV2(number: 9) {
      items(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          s: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          p: fieldValueByName(name: "Priority") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          content {
            ... on Issue {
              number title state
              parent { number }
              issueDependenciesSummary { blockedBy }
              subIssuesSummary { total completed }
            }
          }
        }
      }
    }
  }
}' --jq '.data.user.projectV2.items.nodes[]
  | select(.content.number and .s.name != "Done")
  | [.id, (.s.name // "-"), (.p.name // "-"), .content.number, .content.state,
     .content.issueDependenciesSummary.blockedBy,
     "\(.content.subIssuesSummary.completed)/\(.content.subIssuesSummary.total)",
     (.content.parent.number // "-"), .content.title]
  | @tsv'
```

## Add an issue

Prints the new item id.

```bash
gh project item-add 9 --owner sgtq --url <issue url> --format json --jq .id
```

## Set a field

```bash
gh project item-edit 9 --owner sgtq --url <issue url> --field Status --value "In Progress"
gh project item-edit 9 --owner sgtq --url <issue url> --field Priority --value High
```

## Move an item

Omit `-f a=...` to move the item to the top.

```bash
gh api graphql -f p=PVT_kwHOAOokiM4BvoyJ -f i=<item id> -f a=<after item id> -f query='
mutation($p: ID!, $i: ID!, $a: ID) {
  updateProjectV2ItemPosition(input: {projectId: $p, itemId: $i, afterId: $a}) { clientMutationId }
}'
```
