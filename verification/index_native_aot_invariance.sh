#!/usr/bin/env bash
# Real full Native AOT compiler and guest, same source and output paths.
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
src="$work/main.atto"
cp contracts/atto-parity-v1/add.atto "$src"
test "$(git hash-object --no-filters "$src")" = 015f8b0f79aafa796a148d2adeff1574e8d6c491
sha256sum "$src" > "$work/source.sha"
app=artifacts/index-native-invariance/linux-x64/oreslang-app
compiler=artifacts/compiler/linux-x64/oresnet
cil=artifacts/generated/linux-x64/OresGenerated.dll
publish() {
  bash scripts/publish-linux.sh "$src" artifacts/index-native-invariance
  test -x "$app" && test -x "$compiler" && test -s "$cil"
  bash verification/assert-linux-native-release.sh "$app"
  timeout 10 "$app" > "$work/actual" 2> "$work/stderr"
  printf '42\n' > "$work/expected"
  cmp "$work/expected" "$work/actual"
  test ! -s "$work/stderr"
}
publish
cp "$cil" "$work/baseline.dll"
cp "$app" "$work/baseline.elf"
for unit in logical 'src/日本😀'; do
  "$compiler" --index-cfg-v1 "$src" "$unit" > "$work/cfg.json"
  "$compiler" --index-facts-v1 "$src" "$unit" > "$work/facts.jsonl"
  python3 - "$work" "$src" "$unit" <<'PY'
import sys,json,hashlib,pathlib
root,src,unit=sys.argv[1:]
root=pathlib.Path(root)
a=json.loads((root/"cfg.json").read_bytes())
b=json.loads((root/"facts.jsonl").read_bytes().splitlines()[0])
digest=hashlib.sha256(pathlib.Path(src).read_bytes()).hexdigest()
if a["unit"]!=unit or b["unit"]!=unit or a["source_sha256"]!=digest or b["source_sha256"]!=digest:
    raise SystemExit("index identity mismatch")
PY
done
if "$compiler" --index-cfg-v1 "$src" '../bad' > "$work/denied" 2> "$work/reject"; then
  echo "invalid unit accepted" >&2; exit 1
fi
test ! -s "$work/denied"
publish
sha256sum -c "$work/source.sha"
cmp "$work/baseline.dll" "$cil"
cmp "$work/baseline.elf" "$app"
echo "NET_INDEX_NATIVE_AOT_PASS cil_pairs=1 native_elf_pairs=1 guest_calls=2 identity_pairs=2 negative_controls=1"
