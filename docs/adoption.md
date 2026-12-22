# Who uses the skills

Each skill leaves a tag in what it posts, so a search shows who has run it, where and when. The tag holds only the skill's name, and nothing is sent anywhere: it is one line in the review, description or Jira comment that the run posts anyway.

| Skill | Tag | Where |
| --- | --- | --- |
| [post-findings](post-findings.md) | `<!-- agent-skill post-findings -->` | The last line of each review it posts |
| [verify-fixes](verify-fixes.md) | `<!-- agent-skill verify-fixes -->` | The last line of each review it posts |
| [pr-evidence](pr-evidence.md) | `<!-- agent-skill pr-evidence -->` | The last line of the PR description |
| [review-ci](review-ci.md) | `<!-- agent-skill review-ci -->` | The last line of each PR it opens |
| [sync-jira](sync-jira.md) | `_Posted with the sync-jira agent skill._` | The last line of its QA and release comments in Jira |

GitHub does not show an HTML comment, but its search finds the words in it. Jira has no hidden text, so sync-jira's line shows.

## Count on GitHub

This lists each tagged review and description in the repositories of `<owner>` that you can see, one line each: the skill, who ran it, the date of the review or of the PR, and the link. Then it counts them by skill and person.

```bash
owner=<owner>
for skill in post-findings verify-fixes pr-evidence review-ci; do
  export SKILL=$skill TAG="<!-- agent-skill $skill -->"
  gh search prs --owner "$owner" "\"agent-skill $skill\"" --limit 1000 \
    --json repository,number --jq '.[] | "\(.repository.nameWithOwner)/pulls/\(.number)"' |
  while read -r pr; do
    gh api --paginate "repos/$pr/reviews" \
      --jq '.[] | select(.body | contains(env.TAG)) | [env.SKILL, .user.login, .submitted_at[:10], .html_url] | @tsv' < /dev/null
    gh api "repos/$pr" \
      --jq 'select(.body // "" | contains(env.TAG)) | [env.SKILL, .user.login, .created_at[:10], .html_url] | @tsv' < /dev/null
  done
done | tee skill-use.tsv
cut -f1,2 skill-use.tsv | sort | uniq -c | sort -rn
```

A search returns at most 1,000 PRs; add `--updated ">=<yyyy-mm-dd>"` to it to count a recent period. The tag has no colon, since `gh` refuses a colon inside a quoted phrase.

## Count in Jira

Search with this JQL, adding `project = <KEY> AND` before it for one project:

```text
comment ~ "\"sync-jira agent skill\"" ORDER BY updated DESC
```

Each issue it returns has a comment that ends with the line, and that comment's author ran the skill.

## What it misses

- A run that posts nothing, such as a review-ci run that ends at its plan, a sync-jira run that posts no QA or release comment, or a self review with nothing to note.
- More than one pr-evidence run on a PR: the description holds one tag, and the count names the PR's author, who usually runs it.
- A tag someone deleted, and anything posted before the skills began to tag.
- Repositories and Jira projects you cannot see.
