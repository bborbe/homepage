#!/usr/bin/env bash
# Rebuild the cities of the planet and the list "All projects".
#
#   tools/update-repos.sh             fetch the repositories from GitHub, then build
#   tools/update-repos.sh --offline   only build, from what was fetched last time
#
# content/cities.json    edited by hand: first city, order, groups, what to leave out
# content/fetched.json   written here: every public repository, its language, what it depends on
# site/cities.js         written here: the data the page and the planet read
# site/index.html        written here: only the list between the two "all projects" markers
#
# A connection is a direct dependency in a go.mod file. Fetching needs gh (logged in) and takes
# about half a minute, building needs only jq.
set -euo pipefail
cd "$(dirname "$0")/.."
choices=content/cities.json fetched=content/fetched.json data=site/cities.js page=site/index.html
fail() { echo "$choices: $*" >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

case "${1:-}" in ''|--offline) ;; *) echo "usage: tools/update-repos.sh [--offline]" >&2; exit 2 ;; esac
problem="$(jq empty "$choices" 2>&1)" || fail "not valid JSON: $problem"

# ---------- check the shape of the hand-made file, so that a typing error does not vanish silently ----------
problems="$(jq -r '
  def known($where; $keys): (keys_unsorted - $keys)[] | "unknown setting \"\(.)\"\($where)";
  known(""; ["owner", "url", "first", "tour", "groups", "rest", "leaveOut", "cities"]),
  (if (.owner | type) == "string" and (.owner | test("^[A-Za-z0-9-]+$")) then empty else "owner must be a GitHub account name" end),
  (if (.url | type) == "string" and (.url | test("^https://.*\\{name\\}")) then empty else "url must start with https:// and contain {name}" end),
  (if (.first | type) == "string" then empty else "first must be the name of a repository" end),
  (if (.rest | type) == "string" then empty else "rest must be the title for everything without a group" end),
  (.groups[]? | known(" in group \"\(.id)\""; ["id", "title", "prefixes", "names"]), (if .id and .title then empty else "every group needs an id and a title" end)),
  (.cities // {} | to_entries[] | .key as $k | .value | known(" for city \"\($k)\""; ["url", "label", "note"]),
    (if .url and (.url | test("^https://") | not) then "address of \"\($k)\" must start with https://" else empty end))
' "$choices")" || fail "a setting has the wrong type"
[ -z "$problems" ] || fail "$problems"

# ---------- fetch ----------
if [ "${1:-}" != --offline ]; then
  owner="$(jq -r .owner "$choices")"; export tmp owner
  mkdir "$tmp/mod" "$tmp/get"
  gh api --paginate "users/$owner/repos?per_page=100&type=owner" \
    | jq -sc 'add | map(select(.visibility == "public" and (.archived or .fork | not)))
        | sort_by(.name) | map([.name, (.language // "")])' > "$tmp/repos.json"

  # a repository without go.mod answers 404 and simply has no connections; any other failure must not look like that
  jq -r '.[][0]' "$tmp/repos.json" | xargs -P 8 -I{} sh -c '
    if gh api -H "Accept: application/vnd.github.raw" "repos/$owner/$1/contents/go.mod" > "$tmp/get/$1" 2> "$tmp/get/$1.error"; then
      grep -v -e "// indirect" -e "^module" -e "=>" "$tmp/get/$1" \
        | grep -oE "github\.com/$owner/[A-Za-z0-9_.-]+" | sed "s|.*/|$1 |" > "$tmp/mod/$1" || true
    elif ! grep -q "HTTP 404" "$tmp/get/$1.error"; then
      echo "go.mod of $1: $(head -1 "$tmp/get/$1.error")" >&2; exit 1
    fi' _ {} || { echo "GitHub did not answer for every repository, nothing was changed" >&2; exit 1; }

  cat "$tmp"/mod/* | sort -u | jq -Rn --slurpfile repos "$tmp/repos.json" '
    $repos[0] as $r
    | ($r | map({(.[0]): true}) | add) as $known
    | (reduce (inputs | split(" ")) as [$from, $to] ({};
        if $from != $to and $known[$to] then .[$from] += [$to] else . end)) as $uses
    | $r | map(. + [$uses[.[0]] // []])' > "$tmp/fetched.json"
  [ "$(jq length "$tmp/fetched.json")" -gt 0 ] || { echo "GitHub returned no repositories" >&2; exit 1; }
  # one repository per line keeps the diff readable
  jq -r '"[\n" + (map("  " + tojson) | join(",\n")) + "\n]"' "$tmp/fetched.json" > "$fetched"
fi
[ -f "$fetched" ] || { echo "$fetched is missing: run tools/update-repos.sh once without --offline" >&2; exit 1; }

# ---------- check the names ----------
problems="$(jq -r --slurpfile fetched "$fetched" '
  ($fetched[0] | map(.[0])) as $all | (.leaveOut // []) as $out
  | def missing($where): select(. as $n | $all | index($n) | not) | "unknown repository \"\(.)\" in \($where)";
    def gone($where): select(. as $n | $out | index($n)) | "\"\(.)\" is in \($where) and in leaveOut";
  (.first | missing("first"), gone("first")),
  (.tour[]? | missing("tour"), gone("tour")),
  ($out[] | missing("leaveOut")),
  (.cities // {} | keys[] | missing("cities")),
  (.groups[]? | .id as $id | .names[]? | missing("group \($id)")),
  (.groups[]? | .id as $id | .prefixes[]? | . as $p | select($all | any(startswith($p)) | not) | "nothing starts with \"\($p)\" in group \($id)")
' "$choices")"
[ -z "$problems" ] || fail "$problems"

# ---------- build ----------
jq -c --slurpfile fetched "$fetched" '
  . as $c | (.leaveOut // []) as $out
  | ($fetched[0] | map(select(.[0] as $n | $out | index($n) | not))) as $repos
  | ($repos | to_entries | map({(.value[0]): .key}) | add) as $id
  # a full name decides before a prefix, otherwise the first group wins
  | def group: . as $n | first(($c.groups[]? | select(.names // [] | index($n)) | .id), ($c.groups[]? | select(.prefixes // [] | any(. as $p | $n | startswith($p))) | .id), "");
    def trim: if length > 3 and (.[-1] == null or .[-1] == []) then .[:-1] | trim else . end;
  {first, tour: (.tour // []), url, places: ($repos | map(. as [$name, $language, $uses] | ($c.cities[$name] // {}) as $own
    | [$name, $own.note // $language, ($name | group), ($uses | map($id[.] | values) | sort), $own.url, $own.label] | trim))}
' "$choices" > "$tmp/data.json"
{
  echo '// What the planet shows. Generated by tools/update-repos.sh from content/cities.json and GitHub, do not edit.'
  echo '//   first, tour  names of the places to show without being asked, in this order'
  echo '//   url          address of a place, {name} is replaced by its name'
  echo '//   places       [name, note, group, [positions in this list of the places it uses], address, label]'
  echo '//                empty values at the end are left out; address and label only where they differ'
  printf 'window.CITIES = '
  jq -r '"{\n\"first\": \(.first | tojson),\n\"tour\": \(.tour | tojson),\n\"url\": \(.url | tojson),\n\"places\": [\n" + (.places | map(tojson) | join(",\n")) + "\n]};"' "$tmp/data.json"
} > "$tmp/cities.js"

# the same information as plain links, for everyone who cannot or does not want to use the planet
jq -r --slurpfile choices "$choices" '
  $choices[0] as $c | .url as $url | .places as $p
  | (reduce ($p[] | .[3] // [] | .[]) as $i ({}; .[$i | tostring] += 1)) as $used
  | ($p | to_entries | map(.key as $i | .value | {name: .[0], group: .[2], uses: (.[3] // [] | length), used: ($used[$i | tostring] // 0),
      label: (.[5] // .[0]), url: (.[4] // ((.[0] | @uri) as $n | $url | sub("\\{name\\}"; $n)))})) as $all
  | "      <details class=\"all\">",
    "        <summary>All \($p | length) projects</summary>",
    (($c.groups // []) + [{id: "", title: $c.rest}] | .[] | .id as $id | .title as $title | $all | map(select(.group == $id)) | select(length > 0)
      | "        <h3>\($title | @html)</h3>", "        <ul>",
        (.[] | ([(select(.used > 0) | "used by \(.used)"), (select(.uses > 0) | "uses \(.uses)")] | join(", ")) as $ties
          | "<li><a href=\"\(.url | @html)\" data-city=\"\(.name | @html)\">\(.label | @html)</a>\(if $ties == "" then "" else " <small>\($ties)</small>" end)</li>"),
        "        </ul>"),
    "      </details>"
' "$tmp/data.json" > "$tmp/list.html"
for mark in '<!-- all projects:' '<!-- /all projects -->'; do
  [ "$(grep -cF -- "$mark" "$page")" = 1 ] || { echo "$page: the marker \"$mark\" must be there exactly once" >&2; exit 1; }
done
awk -v list="$tmp/list.html" '
  index($0, "<!-- /all projects -->") { while ((getline line < list) > 0) print line; skip = 0 }
  !skip { print }
  index($0, "<!-- all projects:") { skip = 1 }' "$page" > "$tmp/index.html"

# projects written by hand in the page point to cities too
for name in $(grep -oE 'data-city="[^"]*"' "$tmp/index.html" | cut -d'"' -f2 | sort -u); do
  jq -e --arg n "$name" 'any(.places[]; .[0] == $n)' "$tmp/data.json" > /dev/null || { echo "$page: data-city=\"$name\" is not a known city" >&2; exit 1; }
done

cp "$tmp/cities.js" "$data"
cmp -s "$tmp/index.html" "$page" || cp "$tmp/index.html" "$page"
echo "$data: $(jq '.places | length' "$tmp/data.json") cities, $(jq '[.places[][3] // [] | length] | add' "$tmp/data.json") connections"
