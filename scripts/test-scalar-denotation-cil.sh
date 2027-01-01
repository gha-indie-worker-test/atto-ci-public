#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p artifacts
test ! -e artifacts/AttoGuest.dll && test ! -L artifacts/AttoGuest.dll
trap 'rm -f "$PWD/artifacts/AttoGuest.dll"; rm -rf "$work"' EXIT
dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release
compiler=compiler/Atto.Cil.Compiler/bin/Release/net8.0/Atto.Cil.Compiler.dll
host=tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj
positive=0
native=0
negative=0
for kind in int bool; do
  for shape in direct chain reverse; do
    case "$shape" in
      direct) pre="denote type LocalScalar = $kind;" ;;
      chain) pre="denote type BaseScalar = $kind; denote type LocalScalar = BaseScalar;" ;;
      reverse) pre="denote type LocalScalar = BaseScalar; denote type BaseScalar = $kind;" ;;
    esac
    if [[ "$kind" == int ]]; then
      body='fnc identity(LocalScalar x): LocalScalar { return x; } pub fnc main(): int { return identity(42); }'
    else
      body='fnc identity(LocalScalar x): LocalScalar { return x; } pub fnc main(): int { if identity(false) then return 1; fi if identity(true) then return 42; fi return 0; }'
    fi
    printf '%s\n%s\n' "$pre" "$body" > "$work/guest.atto"
    dotnet "$compiler" --typed-scalar-v1 "$work/guest.atto" artifacts/AttoGuest.dll
    test -s artifacts/AttoGuest.dll
    dotnet build "$host" -c Release -t:Rebuild -o "$work/managed-$kind-$shape"
    cmp artifacts/AttoGuest.dll "$work/managed-$kind-$shape/AttoGuest.dll"
    rc=0
    timeout 30s dotnet "$work/managed-$kind-$shape/Atto.Cil.Guest.Host.dll" >"$work/stdout" 2>"$work/stderr" || rc=$?
    test "$rc" = 42 && test ! -s "$work/stdout" && test ! -s "$work/stderr"
    if [[ "${QUALIFY_NATIVE_AOT:-0}" == 1 ]]; then
      digest=$(sha256sum artifacts/AttoGuest.dll)
      dotnet publish "$host" -c Release -r linux-x64 -p:PublishAot=true -t:Rebuild -o "$work/native-$kind-$shape"
      test "$(sha256sum artifacts/AttoGuest.dll)" = "$digest"
      app="$work/native-$kind-$shape/Atto.Cil.Guest.Host"
      bash verification/assert-linux-native-release.sh "$app"
      rc=0
      timeout 30s "$app" >"$work/stdout" 2>"$work/stderr" || rc=$?
      test "$rc" = 42 && test ! -s "$work/stdout" && test ! -s "$work/stderr"
      native=$((native+1))
      echo "DENOTE_NATIVEAOT_GUEST_PASS $kind $shape"
    fi
    rm artifacts/AttoGuest.dll
    positive=$((positive+1))
    echo "DENOTE_CIL_GUEST_PASS $kind $shape"
  done
done
reject() {
  local expected="$1" source="$2" rc=0
  printf '%s\n' "$source" > "$work/reject.atto"
  test ! -e "$work/reject.dll" && test ! -L "$work/reject.dll"
  dotnet "$compiler" --typed-scalar-v1 "$work/reject.atto" "$work/reject.dll" >"$work/stdout" 2>"$work/stderr" || rc=$?
  test "$rc" = 2 && test ! -s "$work/stdout" && test ! -e "$work/reject.dll"
  grep -F "$expected" "$work/stderr"
  negative=$((negative+1))
}
reject E_DENOTE_UNKNOWN 'denote type LocalScalar = Missing; pub fnc main(): int { return 42; }'
reject E_DENOTE_CYCLE 'denote type LocalScalar = BaseScalar; denote type BaseScalar = LocalScalar; pub fnc main(): int { return 42; }'
reject E_DENOTE_DUPLICATE 'denote type LocalScalar = int; denote type LocalScalar = bool; pub fnc main(): int { return 42; }'
reject E_TYPE 'denote type LocalScalar = bool; fnc identity(LocalScalar x): LocalScalar { return x; } pub fnc main(): int { if identity(1) then return 42; fi return 0; }'
reject E_RETURN_TYPE 'denote type LocalScalar = int; fnc identity(LocalScalar x): LocalScalar { return true; } pub fnc main(): int { return identity(42); }'
test "$positive" = 6 && test "$negative" = 5
if [[ "${QUALIFY_NATIVE_AOT:-0}" == 1 ]]; then test "$native" = 6; fi
echo "DENOTE_CIL_PASS positive=$positive negative=$negative native=$native"
