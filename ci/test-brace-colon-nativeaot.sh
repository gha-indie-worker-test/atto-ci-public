#!/usr/bin/env bash
# Bounded brace-colon Record capture: native compiler AND native guest, not a no-GC runtime proof.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]]
root="$(pwd -P)"
[[ "$(realpath -m -- "$root/artifacts")" == "$root/artifacts" ]]
mkdir -p artifacts
[[ "$(realpath -e -- "$root/artifacts")" == "$root/artifacts" ]]
outroot="$(mktemp -d artifacts/record-capture-gate-XXXXXXXX)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch" "$outroot"' EXIT
compiler=artifacts/compiler/linux-x64/oresnet
printf '42\n' > "$scratch/expected"
cat > "$scratch/capture.atto" <<'ATTO'
fnc main():int{
    const int v=8;
    const int w=5;
    const a={:,v,w};
    const b={:,:v,:w};
    const c={:,v,:w};
    const Record<infer R> r={:,v,w};
    const Record<R> s={v:v,w:w};
    const Record empty={:};
    return a.v+b.w+c.v+r.w+s.v+s.v;
}
ATTO
# Each of the five Record bindings contributes; 8+5+8+5+8+8 = 42.
bash scripts/publish-linux.sh "$scratch/capture.atto" "$outroot/capture" --structured
app="$outroot/capture/linux-x64/oreslang-app"
for artifact in "$compiler" "$app"; do
    [[ -f "$artifact" && ! -L "$artifact" && -x "$artifact" && -s "$artifact" ]]
    bash verification/assert-linux-native-release.sh "$artifact"
done
for i in 1 2 3; do
    env -i PATH=/usr/bin:/bin "$app" > "$scratch/stdout" 2> "$scratch/stderr"
    cmp "$scratch/expected" "$scratch/stdout"
    [[ ! -s "$scratch/stderr" ]]
done
echo "BRACE_COLON_NATIVE_AOT_GUEST source_blob=$(git hash-object "$scratch/capture.atto")"
sha256sum "$compiler" "$app"
negative=0
for case in \
    'Undefined local|const r={:,missing};return 0;' \
    'E_DUPLICATE_FIELD|const int v=42;const r={:,v,:v};return 0;' \
    'E_RECORD_CAPTURE|val int v=42;const r={:,v};return 0;' \
    'E_LITERAL_KIND|const r={:,};return 0;'; do
    diagnostic=${case%%|*}
    body=${case#*|}
    printf 'fnc main():int{%s}\n' "$body" > "$scratch/negative.atto"
    out="$scratch/negative-$negative.dll"
    status=0
    "$compiler" compile-structured "$scratch/negative.atto" --out "$out" \
        > "$scratch/stdout" 2> "$scratch/stderr" || status=$?
    [[ "$status" == 1 && ! -e "$out" && ! -L "$out" && ! -s "$scratch/stdout" && -s "$scratch/stderr" ]]
    grep -Fq -- "$diagnostic" "$scratch/stderr"
    echo "BRACE_COLON_NATIVE_AOT_NO_ARTIFACT source_blob=$(git hash-object "$scratch/negative.atto") diagnostic=$diagnostic"
    negative=$((negative+1))
done
[[ "$negative" == 4 ]]
echo 'BRACE_COLON_NATIVE_AOT_PASS positive=1 repetitions=3 negatives=4'
