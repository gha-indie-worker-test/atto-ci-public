#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
project=compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj
host=tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj
dotnet build "$project" -c Release
compiler=compiler/Atto.Cil.Compiler/bin/Release/net8.0/Atto.Cil.Compiler.dll
fixture=contracts/atto-parity-v1/vrtl_admission.atto
test "$(git hash-object --no-filters "$fixture")" = 87cbbdcabc55fb25ffda29c54519769fd7f0a339
cat "$fixture" >"$work/vrtl.atto"
printf '\n%s\n' 'pub fnc main(): int { return vrtl_fixture(); }' >>"$work/vrtl.atto"
cat >"$work/lazy.atto" <<'ATTO'
fnc choose(bool gate, int x): bool {
  if !gate then return false; fi
  return x <= 42 && x >= 42;
}
pub fnc main(): int {
  if false && (9223372036854775807 + 1 eq 0) then return 1; fi
  if !(true || (9223372036854775807 + 1 eq 0)) then return 2; fi
  if !choose(true,42) then return 3; fi
  if choose(false,42) then return 4; fi
  if true neq true then return 5; fi
  if 3 < 2 then return 6; fi
  return 42;
}
ATTO
mkdir -p artifacts
cat >"$work/arms.atto" <<'ATTO'
fnc pick(int x): int {
  const int value = if x < 0 then 9223372036854775807 + 1
                    elif x eq 0 then const int a = 20; a * 2 + 2;
                    else 0 fi;
  return value;
}
pub fnc main(): int {
  if false do return 0; elif true do return pick(0); else do return 1; fi
}
ATTO
for id in vrtl lazy arms; do
  test ! -e artifacts/AttoGuest.dll && test ! -L artifacts/AttoGuest.dll
  dotnet "$compiler" --typed-scalar-v1 "$work/$id.atto" artifacts/AttoGuest.dll
  test -s artifacts/AttoGuest.dll
  digest="$(sha256sum artifacts/AttoGuest.dll)"
  dotnet build "$host" -c Release -t:Rebuild -o "$work/managed-$id"
  test "$(sha256sum artifacts/AttoGuest.dll)" = "$digest"
  cmp artifacts/AttoGuest.dll "$work/managed-$id/AttoGuest.dll"
  rc=0
  timeout 30s dotnet "$work/managed-$id/Atto.Cil.Guest.Host.dll" >"$work/stdout" 2>"$work/stderr" || rc=$?
  test "$rc" = 42 && test ! -s "$work/stdout" && test ! -s "$work/stderr"
  echo "TYPED_SCALAR_GUEST profile=coreclr fixture=$id result=42"
  dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true -t:Rebuild -o "$work/native-$id"
  test "$(sha256sum artifacts/AttoGuest.dll)" = "$digest"
  app="$work/native-$id/Atto.Cil.Guest.Host"
  bash verification/assert-linux-native-release.sh "$app"
  rc=0
  timeout 30s "$app" >"$work/stdout" 2>"$work/stderr" || rc=$?
  test "$rc" = 42 && test ! -s "$work/stdout" && test ! -s "$work/stderr"
  echo "TYPED_SCALAR_GUEST profile=nativeaot fixture=$id result=42"
  rm artifacts/AttoGuest.dll
done
reject() {
  local id="$1" expected="$2"; shift 2
  local rc=0
  dotnet "$compiler" "$@" "$work/$id.atto" "$work/$id.dll" >"$work/stdout" 2>"$work/stderr" || rc=$?
  test "$rc" = 2 && test ! -e "$work/$id.dll" && test ! -L "$work/$id.dll"
  test ! -s "$work/stdout"
  grep -F "$expected" "$work/stderr"
  echo "TYPED_SCALAR_REJECT $id"
}
cp "$work/vrtl.atto" "$work/legacy.atto"
reject legacy 'E_LEX: unsupported source character at 516'
printf '%s\n' 'pub fnc main(): int { if 1 then return 42; fi return 1; }' >"$work/condition.atto"
printf '%s\n' 'pub fnc main(): int { if true then return false; fi return 42; }' >"$work/return.atto"
printf '%s\n' 'pub fnc main(): int { if true && 1 then return 42; fi return 1; }' >"$work/operand.atto"
printf '%s\n' 'fnc f(bool x): int { return 42; } pub fnc main(): int { return f(1); }' >"$work/argument.atto"
printf '%s\n' 'pub fnc main(): int { if true then return 42; return 1; }' >"$work/missing-fi.atto"
printf '%s\n' 'pub fnc main(): int { return missing; }' >"$work/undefined.atto"
for id in condition return operand argument; do reject "$id" E_TYPE --typed-scalar-v1; done
reject missing-fi E_PARSE --typed-scalar-v1
reject undefined E_SYMBOL --typed-scalar-v1
echo 'TYPED_SCALAR_PASS positive=6 negative=7'
