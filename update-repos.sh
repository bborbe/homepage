#!/usr/bin/env bash
# Rebuild repos.js from GitHub, so every public repository gets a city. Needs gh and jq.
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
{
  echo '// Cities on the planet: [repository, language]. Regenerate with ./update-repos.sh'
  printf 'window.REPOS = '
  gh api --paginate 'users/bborbe/repos?per_page=100&type=owner' \
    | jq -sc 'add | map(select(.archived | not)) | sort_by(.name) | map([.name, (.language // "")])'
} > "$tmp"
grep -q '\["' "$tmp"
cat "$tmp" > repos.js
echo "repos.js: $(grep -o '\["' repos.js | wc -l | tr -d ' ') repositories"
