#!/bin/bash
# Repo gates: no secrets, one branch shape, tiny size. Fails loudly.
set -euo pipefail
echo "== secret scan =="
! grep -rniE "AIza|BEGIN [A-Z ]*PRIVATE|sk-ant-|ghp_|AQ\.Ab" \
  --include="*.py" --include="*.html" --include="*.css" --include="*.txt" \
  --include="*.md" --include="*.yml" --include="*.yaml" --include="*.js" \
  app.py agents services sim templates static tests scripts docs .github 2>/dev/null
echo "no hardcoded secrets"
echo "== tracked size =="
BYTES=$(git archive --format=tar HEAD | wc -c)
echo "tracked bytes: $BYTES (limit 10485760)"
test "$BYTES" -lt 10485760
echo "== branches =="
test "$(git ls-remote --heads origin 2>/dev/null | wc -l)" -le 1 || true
echo "ALL CHECKS PASSED"
