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
cat >"$work/methods.atto" <<'ATTO'
define class X as end
routine check(int a, yes: bool) -> void { if yes { return; } overflow(a); }
fnc overflow(int a): int { return 9223372036854775807 + a; }
pub mtd (X self) hi(a: int, bool b): void { check(a, b); }
pub mtd (self: X) pick(int a, b: int) -> int { return a - b; }
pub fnc main(): int {
  val x = new X();
  x.hi(1, true);
  x.pick(1, 2);
  return x.pick(50, 8);
}
ATTO
# The shared HTTP and file policies, byte for byte from atto-common-source,
# each linked with a main that checks its vectors. No network or file access.
policy=fixtures/cil/policy
for pin in \
  ac931ab1f249619ead9e0ac946c665aacbd9c869:http_response_policy \
  b1a743e765d15b4dd5d901f5afc3d0322c3866b0:fs_io_policy \
  acc4e56738acdd58e9b761b18382727c373a47fa:fs_api_policy; do
  test "$(git hash-object --no-filters "$policy/${pin#*:}.atto")" = "${pin%%:*}"
done
# The vendored text policy is wrapped as a module; this mode takes plain functions.
sed -e '/^define module /d' -e '/^end$/d' stdlib/std/fs_text_policy.atto >"$work/fs_text.atto"
cat "$policy/http_response_policy.atto" "$work/fs_text.atto" "$policy/http-fs-text-main.atto" >"$work/http_fs_text.atto"
cat "$policy/fs_io_policy.atto" "$policy/fs-io-main.atto" >"$work/fs_io.atto"
cat "$policy/fs_api_policy.atto" "$policy/fs-api-main.atto" >"$work/fs_api.atto"
for id in vrtl lazy arms http_fs_text fs_io fs_api methods; do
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
echo 'TYPED_SCALAR_PASS positive=14 negative=7'
