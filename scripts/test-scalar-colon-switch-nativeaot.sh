#!/usr/bin/env bash
# Actual structured Atto -> verified CFG/direct CIL -> statically linked NativeAOT.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]]
root="$(pwd -P)"
mkdir -p artifacts
[[ "$(realpath -e -- "$root/artifacts")" == "$root/artifacts" ]]
outroot="$(mktemp -d artifacts/switch-gate-XXXXXXXX)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work" "$outroot"' EXIT
printf '42\n' > "$work/expected.stdout"
compiler=artifacts/compiler/linux-x64/oresnet
positive=0
negative=0
for form in do braced predicate mask_min mask_max mask_sparse; do
  case "$form" in
    do) printf '%s\n' 'pub fnc main(): int { do switch 8 over case 7, 8: return 42; case -1: return 17; default: return 23; end; }' ;;
    braced) printf '%s\n' 'pub fnc main(): int { switch -1 over { case 7, 8: return 0; case -1: return 42; default: return 0; } }' ;;
    predicate) printf '%s\n' 'pub fnc main(): int { let int v = 7; do switch v over case v >= 5: return 42; case 7, 8: return 0; default: return 0; end; }' ;;
    mask_min) printf '%s\n' 'pub fnc main(): int { do switch -9223372036854775744 over case -9223372036854775808, -9223372036854775807, -9223372036854775801, -9223372036854775777, -9223372036854775745, -9223372036854775744, -9223372036854775713, -9223372036854775681: return 42; default: return 0; end; }' ;;
    mask_max) printf '%s\n' 'pub fnc main(): int { switch 9223372036854775679 over { case 9223372036854775680, 9223372036854775681, 9223372036854775687, 9223372036854775711, 9223372036854775743, 9223372036854775744, 9223372036854775775, 9223372036854775807: return 0; default: return 42; } }' ;;
    mask_sparse) printf '%s\n' 'pub fnc main(): int { do switch 256 over case -9223372036854775808, -128, -64, 0, 64, 128, 256, 9223372036854775807: return 42; default: return 0; end; }' ;;
  esac > "$work/input.atto"
  bash scripts/publish-linux.sh "$work/input.atto" "$outroot/$form" --structured
  app="$outroot/$form/linux-x64/oreslang-app"
  test -x "$app"
  env -i PATH=/usr/bin:/bin "$app" > "$work/stdout" 2> "$work/stderr"
  test ! -s "$work/stderr"
  cmp "$work/expected.stdout" "$work/stdout"
  sha256sum "$compiler" "$app"
  echo "SCALAR_SWITCH_NET_NATIVEAOT form=$form output=42"
  positive=$((positive+1))
done
for bad in \
  'pub fnc main(): int { switch 7 over case 7: return 42; default: return 0; end; }' \
  'pub fnc main(): int { do switch 7 over case 7, 7: return 42; default: return 0; end; }' \
  'pub fnc main(): int { do switch 7 over case 7: return 42; end; }' \
  'pub fnc main(): int { switch 7 over { case 7: return 42; default: return 0; end; } }' \
  'pub fnc main(): int { do switch 7 over case 7: return 42; default: return true; end; }'; do
  printf '%s\n' "$bad" > "$work/input.atto"
  rm -f "$work/rejected.dll"
  status=0
  "$compiler" compile-structured "$work/input.atto" --out "$work/rejected.dll" > "$work/stdout" 2> "$work/stderr" || status=$?
  if [[ "$status" != 1 || -e "$work/rejected.dll" || -L "$work/rejected.dll" || -s "$work/stdout" || ! -s "$work/stderr" ]]; then
    echo "FAIL rejection status=$status source=$bad" >&2
    cat "$work/stdout" "$work/stderr" >&2
    exit 1
  fi
  cat "$work/stderr"
  negative=$((negative+1))
done
echo "SCALAR_SWITCH_NET_NATIVEAOT_PASS positive=$positive negative=$negative"
test "$positive" = 6 && test "$negative" = 5
