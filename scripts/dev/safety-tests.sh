#!/bin/sh
# Runs the safety tests of safety-tests.txt. Vitest says nothing about a path that is gone, so a moved or
# deleted file stops it here.
files=$(sed 's/\r$//' scripts/dev/safety-tests.txt | grep -v '^#' | grep .)
[ -n "$files" ] || { echo "safety-tests.txt names no tests"; exit 1; }
for f in $files; do
  [ -f "$f" ] || { echo "safety-tests.txt names a test that is gone: $f"; exit 1; }
done
exec npx vitest run --reporter=dot $files
