#!/usr/bin/env bash
# Rebuild repos.js from GitHub, so every public repository gets a city.
# Skips archived repositories, forks, private repositories and the profile repo `bborbe`. Needs gh and jq.
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
{
  echo '// Cities on the planet: [repository, language]. Regenerate with ./update-repos.sh'
  printf 'window.REPOS = '
  gh api --paginate 'users/bborbe/repos?per_page=100&type=owner' \
    | jq -sc 'add | map(select((.private | not) and (.visibility == "public") and (.archived | not) and (.fork | not) and (.name != "bborbe"))) | sort_by(.name) | map([.name, (.language // "")])'
} > "$tmp"
grep -q '\["' "$tmp"
cat "$tmp" > repos.js
echo "repos.js: $(grep -o '\["' repos.js | wc -l | tr -d ' ') repositories"
