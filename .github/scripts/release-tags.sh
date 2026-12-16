#!/usr/bin/env bash
# Lists the version tags that release commits should carry, one per line:
#   <tag name> TAB <commit> TAB <tag message>
# Usage: release-tags.sh <commit>...
# A release commit is one whose subject starts "Release Axis 2 <version>". It gets
# axis2-v<version>, plus <folder>-v<version> for every module whose package.json it changes.
# Commits that are not releases are skipped, so a whole push range can be passed in.
set -euo pipefail
export LC_ALL=C.UTF-8

# "Jörmungandr" -> "jormungandr", "Angel Saga" -> "angelsaga": how a display name matches a folder.
fold() { iconv -f UTF-8 -t ASCII//TRANSLIT <<<"$1" | tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]'; }

for commit in "$@"; do
  commit=$(git rev-parse "$commit^{commit}")
  subject=$(git log -1 --format=%s "$commit")
  [[ $subject =~ ^Release\ Axis\ 2\ ([0-9]+\.[0-9]+\.[0-9]+) ]] || continue
  axis=${BASH_REMATCH[1]}
  root=$(git show "$commit:package.json" | jq -r .version)
  if [[ $root != "$axis" ]]; then
    echo "::warning::$commit says Axis 2 $axis but package.json has $root; using $axis" >&2
  fi
  printf 'axis2-v%s\t%s\tAxis 2 %s\n' "$axis" "$commit" "$axis"

  # The names in brackets: "Heimdall 0.0.58, Runar 0.0.2".
  names=""
  [[ $subject =~ \((.*)\)$ ]] && names=${BASH_REMATCH[1]}

  git diff-tree --no-commit-id --name-only -r "$commit" -- '*/package.json' |
    while read -r file; do
      folder=${file%/package.json}
      [[ $folder == */* ]] && continue # packages/* are not versioned on their own
      version=$(git show "$commit:$file" | jq -r .version)
      # Without a name in brackets, the name starts the description: "Heimdall, the Axis 2 sign-in service".
      name=$(git show "$commit:$file" | jq -r '.description // ""' | sed 's/ *[—,:].*$//')
      if [[ $(fold "$name") != "$folder" ]]; then
        name=${name%% *} # "Fafnir Personal Finances" -> "Fafnir"
        [[ $(fold "$name") == "$folder" ]] || name=$folder
      fi
      message="$name $version"
      if [[ -n $names ]]; then
        while read -r entry; do
          entry=$(sed 's/^ *//; s/ *$//' <<<"$entry")
          if [[ $entry == *" $version" && $(fold "${entry% "$version"}") == "$folder" ]]; then
            message=$entry
            break
          fi
        done < <(tr ',' '\n' <<<"$names")
      fi
      printf '%s-v%s\t%s\t%s\n' "$folder" "$version" "$commit" "$message"
    done
done
