#!/usr/bin/env bash
set -euo pipefail
compiler=$(realpath "$1")
corpus=$(realpath "$2")
probe=$(realpath "$3")
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
cd "$temp"
for name in private-helper arity family-over-free index-binder-does-not-leak scoped-shadow-does-not-leak sibling-branch-shadow; do
  dotnet "$compiler" "$corpus/$name.atto" "$name.dll"
  dotnet "$probe" "$name.dll" 42
done
reject() {
  local code=$1 input=$2 rc=0
  rm -f rejected.dll
  dotnet "$compiler" "$input" rejected.dll >out 2>err || rc=$?
  cat err
  test "$rc" = 2
  test ! -s out
  test ! -e rejected.dll
  grep -q "^$code:" err
}
reject E_RECEIVER_ARITY "$corpus/wrong-arity-no-free-fallback.atto"
for name in shadowed-parameter nested-branch-shadow scoped-shadow-in-branch index-binder-shadows-in-loop; do
  reject E_RECEIVER_SHADOW "$corpus/$name.atto"
done
cat > independent.atto <<'EOF'
define class Measure as
  let int offset = 31;
  let int delta = 8;
  pub answer(int n): int { return self.add(n) + self.delta; }
  add(int n): int { return self.offset + n; }
end
pub fnc main(): int {
  let Measure obj = new Measure();
  return obj.answer(12);
}
EOF
dotnet "$compiler" independent.atto independent.dll
dotnet "$probe" independent.dll 51
sed 's/obj.answer/obj.add/' independent.atto > denied.atto
reject E_PRIVATE denied.atto
sed 's/pub answer/add/' independent.atto > duplicate.atto
reject E_DUPLICATE duplicate.atto
sed 's/new Measure/new Other/' independent.atto > invalid.atto
reject E_PARSE invalid.atto
sed 's/self.offset/self.missing/' independent.atto > missing.atto
reject E_RECEIVER_VALUE missing.atto
