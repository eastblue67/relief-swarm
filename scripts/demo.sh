#!/bin/bash
# 60-second demo: health -> reset -> 1 order -> tick until delivered -> 1:1 check.
set -u
BASE="${1:-http://127.0.0.1:8080}"
echo "== health =="; curl -sf "$BASE/health"; echo
echo "== reset =="; curl -sf -X POST "$BASE/reset" -o /dev/null -w "reset %{http_code}\n"
echo "== order =="; curl -sf -F "shelter_id=sh-river" -F "items=water:200, food:100" "$BASE/orders" -o /dev/null -w "order %{http_code}\n"
for i in $(seq 1 10); do curl -sf -X POST "$BASE/tick" -o /dev/null; done
echo "== board =="; curl -sf "$BASE/" | grep -oE "(delivered|RW-[A-Z0-9]{5})" | sort | uniq -c
