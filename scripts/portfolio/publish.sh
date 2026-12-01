#!/usr/bin/env bash
set -euo pipefail

review_branch=automation/portfolio-projects
mode="$(node -p 'require("./projects.config.json").publish')"
base_commit="$(git rev-parse HEAD)"
remote_base="$(git ls-remote origin "refs/heads/$BASE_BRANCH" | cut -f1)"
if [[ "$remote_base" != "$base_commit" ]]; then
  echo 'The default branch advanced during synchronization. Rerun from the new revision.'
  exit 1
fi

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add -- index.html projects.json
git commit -m 'Update other projects catalog'
if [[ "$mode" == automatic ]]; then
  git push origin "HEAD:refs/heads/$BASE_BRANCH"
  exit
fi

remote_review="$(git ls-remote origin "refs/heads/$review_branch" | cut -f1)"
if [[ -n "$remote_review" ]]; then
  git fetch --no-tags origin "refs/heads/$review_branch"
  # Skip pushes when the pending PR already contains the exact generated files.
  if git diff --quiet FETCH_HEAD HEAD -- index.html projects.json; then
    same_catalog=true
  fi
fi
if [[ "${same_catalog:-false}" == false ]]; then
  git push --force-with-lease="refs/heads/$review_branch:$remote_review" origin "HEAD:refs/heads/$review_branch"
fi
if [[ -z "$(gh pr list --head "$review_branch" --base "$BASE_BRANCH" --state open --json number --jq '.[0].number')" ]]; then
  gh pr create --head "$review_branch" --base "$BASE_BRANCH" \
    --title 'Update other projects catalog' \
    --body 'Updates the static Other Projects catalog from public GitHub repositories. Review new descriptions and links before merging. Projects that need more evidence appear in the sync run summary.'
fi
