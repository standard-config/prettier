#!/bin/sh

set -eu

## Usage: publish.sh DESTINATION ARCHIVE...
usage() {
  cat << EOF_USAGE
Usage: ${0##*/} DESTINATION ARCHIVE...

Download each archive from the configured mirror.
# The destination must already exist.
EOF_USAGE
}

if [ "$#" -lt 2 ]; then
  usage >&2
  exit 2
fi

destination=$1
shift

if [ ! -d "$destination" ]; then
  printf 'No such directory: %s\n' "$destination" >&2
  exit 1
fi

# Stage each archive on the destination’s file system so the final rename is
# atomic even when the temporary directory is on another disk.
staging=$(mktemp -d "$destination/.publish.XXXXXXXX")

cleanup() {
  rm -rf -- "$staging"
}

trap cleanup EXIT

download() {
  # shellcheck disable=SC2154
  curl --fail \
    --retry 3 \
    --header "Accept: application/zip" \
    --output "$2" \
    "$mirror/$1"
}

publish() (
  name="${1##*/}"
  staged="$staging/$name"

  # Keep the existing archive available while the download runs. A failed
  # transfer must leave readers with a complete copy.
  if ! download "$1" "$staged"; then
    printf 'Could not download %s\n' "$1" >&2
    return 1
  fi

  if ! unzip -tq "$staged"; then
    printf 'Invalid archive: %s\n' "$1" >&2
    return 1
  fi

  chmod 644 "$staged" || return 1
  # Replace the previous version only after checking every file in the
  # downloaded archive.
  mv "$staged" "$destination/$name"
)

failures=0
for archive in "$@"; do
  if ! publish "$archive"; then
    failures=$((failures + 1))
  fi
done

if [ "$failures" -gt 0 ]; then
  printf '%d archive(s) failed\n' "$failures" >&2
  exit 1
fi
