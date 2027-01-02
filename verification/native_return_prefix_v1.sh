#!/usr/bin/env bash
# Real NativeAOT compiler and actual standalone guest; CIL matrix separately counted.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '<int> • main() { return 42; }\n' > "$tmp/guest.atto"
bash scripts/publish-linux.sh "$tmp/guest.atto" artifacts/return-prefix
test "$(artifacts/return-prefix/linux-x64/oreslang-app)" = 42
compiler=artifacts/compiler/linux-x64/oresnet
pos=0; neg=0
for intro in '' 'fnc ' 'routine '; do
  for prefix in 'int <-' 'int•' '<int>' '<int> <-' '<int> •'; do
    printf '%s%s main() { return 42; }\n' "$intro" "$prefix" > "$tmp/guest.atto"
    for mode in compile compile-structured; do
      rm -f "$tmp/OresGenerated.dll"
      "$compiler" "$mode" "$tmp/guest.atto" --out "$tmp/OresGenerated.dll"
      test -s "$tmp/OresGenerated.dll"
      pos=$((pos+1))
    done
  done
done
for prefix in 'int < -' '<int> <- •' '<int> • <-' '<int> <- <-' '<int> • •' '<int> < -' '<int> *' '<>'; do
  printf 'fnc %s main() { return 42; }\n' "$prefix" > "$tmp/guest.atto"
  for mode in compile compile-structured; do
    rm -f "$tmp/OresGenerated.dll"
    if "$compiler" "$mode" "$tmp/guest.atto" --out "$tmp/OresGenerated.dll"; then exit 1; fi
    test ! -e "$tmp/OresGenerated.dll"
    neg=$((neg+1))
  done
done
printf 'pub <int> <- twice(int x) { return x * 2; } pub fnc main(): int { return twice(21); }\n' > "$tmp/guest.atto"
bash scripts/publish-linux.sh "$tmp/guest.atto" artifacts/return-prefix-structured --structured
test "$(artifacts/return-prefix-structured/linux-x64/oreslang-app)" = 42
printf 'NET_NATIVEAOT_GUESTS=2 CIL_ADMISSIONS=%s NEGATIVES_NO_ARTIFACT=%s\n' "$pos" "$neg"
