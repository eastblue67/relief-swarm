#!/bin/bash
# MediPath local gate. Mirrors .github/workflows/ci.yml. Fails loudly.
set -euo pipefail

echo "== typecheck =="
npx tsc --noEmit

echo "== tests =="
npm test

echo "== build =="
npm run build

echo "== secret scan =="
! grep -rniE "AIza|BEGIN [A-Z ]*PRIVATE|sk-ant-|ghp_|AQ\\.Ab" \
  --include="*.ts" --include="*.tsx" --include="*.css" \
  --include="*.html" --include="*.sql" --include="*.md" \
  --include="*.yml" --include="*.yaml" --include="*.json" \
  src tests index.html schema.sql README.md SECURITY.md package.json docs scripts
echo "no hardcoded secrets"

echo "== tracked size =="
BYTES=$(git archive --format=tar HEAD | wc -c)
echo "tracked bytes: $BYTES (limit 10485760)"
test "$BYTES" -lt 10485760

echo "ALL CHECKS PASSED"
