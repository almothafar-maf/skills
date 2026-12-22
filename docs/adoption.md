# Who uses the skills

Each skill that posts to GitHub or Jira leaves a tag in what it posts, so a search shows who has run it, where and when. The tag holds only the skill's name, and nothing is sent anywhere: it is one line in the review, description or Jira comment that the run posts anyway.

| Skill | Tag | Where |
| --- | --- | --- |
| [post-findings](post-findings.md) | `<!-- agent-skill post-findings -->` | The last line of each review it posts |
| [verify-fixes](verify-fixes.md) | `<!-- agent-skill verify-fixes -->` | The last line of each review it posts |
| [pr-evidence](pr-evidence.md) | `<!-- agent-skill pr-evidence -->` | The last line of the PR description |
| [review-ci](review-ci.md) | `<!-- agent-skill review-ci -->` | The last line of each PR it opens |
| [sync-jira](sync-jira.md) | `_Posted with the sync-jira agent skill._` | The last line of its QA and release comments in Jira |

GitHub does not show an HTML comment, but its search finds the words in it. Jira has no hidden text, so sync-jira's line shows.

## Count on GitHub

This lists each tagged review and description in the repositories of `<owner>` that you can see, posted on or after `<since>`, one line each: the skill, who ran it, the date of the review or of the PR, and the link. Then it counts them by skill and person. A failed call, such as an expired `gh` sign-in, stops it with an error and no count, so a failure never reads as nobody using the skills.

```bash
owner=<owner> since=<yyyy-mm-dd>
(
  set -euo pipefail
  for skill in post-findings verify-fixes pr-evidence review-ci; do
    export SKILL=$skill TAG="<!-- agent-skill $skill -->"
    gh search prs --owner "$owner" "\"agent-skill $skill\"" --updated ">=$since" --limit 1000 \
      --json repository,number --jq '.[] | "\(.repository.nameWithOwner)/pulls/\(.number)"' |
    while read -r pr; do
      gh api --paginate "repos/$pr/reviews" \
        --jq '.[] | select(.body // "" | split("\n") | any(rtrimstr("\r") == env.TAG)) | [env.SKILL, .user.login, .submitted_at[:10], .html_url] | @tsv' < /dev/null
      gh api "repos/$pr" \
        --jq 'select(.body // "" | split("\n") | any(rtrimstr("\r") == env.TAG)) | [env.SKILL, .user.login, .created_at[:10], .html_url] | @tsv' < /dev/null
    done
  done | awk -F '\t' -v since="$since" '$3 >= since' | tee skill-use.tsv
  cut -f1,2 skill-use.tsv | sort | uniq -c | sort -rn
)
```

A tag counts only on a line of its own, as the skills write it, so a review or description that only quotes a tag in its text is not counted. A new review or a description edit updates its PR, so the search finds every PR with a post since `<since>`, and each row is then kept by its own date. A search returns at most 1,000 PRs per skill; a later `<since>` keeps a busy owner under that. The tag has no colon, since `gh` refuses a colon inside a quoted phrase.

## Count in Jira

Search with this JQL, adding `project = <KEY> AND` before it for one project:

```text
comment ~ "\"sync-jira agent skill\"" ORDER BY updated DESC
```

Each issue it returns has a comment with the phrase, usually the line a run posted. JQL cannot show who wrote a comment, or tell the line from a comment that only quotes it, so to count by person, run this with your Atlassian email in `JIRA_EMAIL` and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) in `JIRA_API_TOKEN`. It lists each tagged comment posted on or after `<since>`: the skill, who posted it, the date and the ticket, then counts them by person, and stops with an error and no count when a call fails.

```bash
site=https://<site>.atlassian.net since=<yyyy-mm-dd>
(
  set -euo pipefail
  jql='comment ~ "\"sync-jira agent skill\""'
  next=
  while :; do
    page=$(curl -sSf -u "$JIRA_EMAIL:$JIRA_API_TOKEN" -G "$site/rest/api/3/search/jql" \
      --data-urlencode "jql=$jql" -d fields=key -d maxResults=100 ${next:+--data-urlencode "nextPageToken=$next"})
    jq -r '.issues[].key' <<< "$page"
    next=$(jq -r '.nextPageToken // empty' <<< "$page")
    [ -n "$next" ] || break
  done |
  while read -r key; do
    start=0
    while [ -n "$start" ]; do
      page=$(curl -sSf -u "$JIRA_EMAIL:$JIRA_API_TOKEN" "$site/rest/api/3/issue/$key/comment?startAt=$start&maxResults=100" < /dev/null)
      jq -r --arg key "$key" '
        def text: if .type == "text" then .text elif .type == "hardBreak" then "\n" else [.content[]? | text] | join("") end;
        .comments[]
        | select(any(.body | if type == "string" then . else .content[]? | select(.type == "paragraph") | text end
            | split("\n")[] | sub("^\\s+"; "") | sub("\\s+$"; "") | ltrimstr("_") | rtrimstr("_");
            . == "Posted with the sync-jira agent skill."))
        | ["sync-jira", .author.displayName, .created[:10], $key] | @tsv' <<< "$page"
      start=$(jq '(.startAt + (.comments | length)) as $n | select(.comments != [] and $n < .total) | $n' <<< "$page")
    done
  done | awk -F '\t' -v since="$since" '$3 >= since' | tee jira-skill-use.tsv
  cut -f1,2 jira-skill-use.tsv | sort | uniq -c | sort -rn
)
```

As on GitHub, the line counts only on a line of its own, so a comment that quotes it in a sentence or a quote block is not counted. It reads every page of each ticket's comments.

## What it misses

- A run that posts nothing, such as a review-ci run that ends at its plan, a sync-jira run that posts no QA or release comment, or a self review with nothing to note.
- More than one pr-evidence run on a PR: the description holds one tag. Its row names the PR's author, who usually runs it, and the date the PR was opened, so a PR opened before `<since>` and given its evidence later is left out.
- A tag someone deleted, and anything posted before the skills began to tag.
- Repositories and Jira projects you cannot see.
