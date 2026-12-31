#!/usr/bin/env bash
# Exact byte pinning and ordered SMT verdict comparison. Unknown, timeout,
# solver errors, extra/missing verdicts and modified model bytes fail closed.
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
z3 --version
total=0
check() {
  local file="$1" blob="$2" u="$3" s="$4" i
  test "$(git hash-object -- "$root/$file")" = "$blob"
  : > "$tmp/expected"
  for ((i=0;i<u;i++)); do printf '%s\n' unsat >> "$tmp/expected"; done
  for ((i=0;i<s;i++)); do printf '%s\n' sat >> "$tmp/expected"; done
  z3 -T:30 "$root/$file" > "$tmp/actual" 2> "$tmp/stderr"
  if test -s "$tmp/stderr"; then cat "$tmp/stderr" >&2; return 1; fi
  diff -u "$tmp/expected" "$tmp/actual"
  printf 'PASS %s %s: %s UNSAT, %s SAT\n' "$file" "$blob" "$u" "$s"
  total=$((total+u+s))
}
check checked-first-fault.smt2 d2a27002fe62f993f7b99951de2ec3c734864047 3 3
check binary64-truncation.smt2 77beafaa84e5c290dbb341ecaa853cced351b637 9 4
check arithmetic-refinement.smt2 d1fd975a258cb577b67ccb289f998ca57720c6ce 7 5
check outcome-refinement.smt2 7040423081312d78afd616e5174ef00d0e7bfd16 8 4
check typed-effects.smt2 1c6ff39cbaecbb9a4590e3d4197d32c2c582b221 10 5
test "$total" -eq 58
printf 'PASS %s ordered model verdicts\n' "$total"
