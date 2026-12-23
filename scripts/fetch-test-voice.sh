#!/usr/bin/env bash
# Downloads the Linux Piper runtime and one CC0 voice that `pnpm test:voice`
# reads with. Every file is pinned to the checksum Cave ships.
set -euo pipefail
folder="${1:?Usage: fetch-test-voice.sh <folder>}"
mkdir -p "$folder"
voices=https://huggingface.co/rhasspy/piper-voices/resolve/0d907f158acc877ddeebcbf827659ee13bea8bcd/en/en_US/joe/medium

fetch() { # url, sha256, name
  local file="$folder/$3"
  if ! echo "$2  $file" | sha256sum --check --status 2>/dev/null; then
    curl --fail --location --retry 3 --silent --show-error "$1" --output "$file"
    echo "$2  $file" | sha256sum --check --status || { echo "Checksum mismatch for $3" >&2; exit 1; }
  fi
}

fetch https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz \
  a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992 piper.tar.gz
fetch "$voices/en_US-joe-medium.onnx" \
  58afce0321b8d9c46d7cdf9c16500cc55a793b4220212dba6b70fb788b3baf06 voice.onnx
fetch "$voices/en_US-joe-medium.onnx.json" \
  3d6d5410b3795cb1950595247ef8f06190719e6fdbfa3a2356d8ec368e1aad33 voice.onnx.json
tar -xzf "$folder/piper.tar.gz" -C "$folder"
