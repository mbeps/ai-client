#!/usr/bin/env bash
set -euo pipefail

EXCLUDES=(
  "__tests__"
  "**/__tests__"
  "**/__tests__/**"
  "*.lock"
  "package-lock.json"
  "yarn.lock"
  "pnpm-lock.yaml"
  "dist/**"
  "build/**"
)

usage() {
  echo "Usage: $0 <commit-hash>" >&2
  exit 1
}

if [[ $# -ne 1 ]]; then
  usage
fi

COMMIT="$1"

git rev-parse --verify --quiet "${COMMIT}^{commit}" >/dev/null || {
  echo "Error: invalid commit hash '$COMMIT'" >&2
  exit 1
}

if git rev-parse --verify --quiet "${COMMIT}^^{commit}" >/dev/null; then
  DIFF_RANGE=("${COMMIT}^" "${COMMIT}")
else
  # Root commit fallback
  EMPTY_TREE="$(git hash-object -t tree /dev/null)"
  DIFF_RANGE=("${EMPTY_TREE}" "${COMMIT}")
fi

PATHSPECS=("--")
for pattern in "${EXCLUDES[@]}"; do
  PATHSPECS+=(":!${pattern}")
done

read -r ADDED REMOVED < <(
  git diff --numstat "${DIFF_RANGE[@]}" "${PATHSPECS[@]}" | awk '
    $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ {
      added += $1
      removed += $2
    }
    END {
      printf "%d %d\n", added + 0, removed + 0
    }
  '
)

NET=$((ADDED - REMOVED))

printf "Commit:  %s\n" "$(git rev-parse --short "${COMMIT}")"
printf "Added:   +%d\n" "$ADDED"
printf "Removed: -%d\n" "$REMOVED"
printf "Net:     %+d\n" "$NET"
