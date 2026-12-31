#!/usr/bin/env bash
# Exercise the gate independently of solver installation, not the proof itself.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cat > "$tmp/solver" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
    */flattened-line-layout-v1.smt2) stage=first; n=10; m=4;;
    */flattened-machine-refinement-v1.smt2) stage=second; n=7; m=3;;
    *) exit 2;;
esac
if [[ $stage == "$TARGET" ]]; then
    case "$FAULT" in
        missing) n=$((n-1));;
        extra) m=$((m+1));;
        unknown) echo unknown; n=$((n-1));;
        wrong_order) echo sat; m=$((m-1));;
        stderr) echo warning >&2;;
        nonzero) exit 1;;
        timeout) exit 124;;
        good) :;;
        *) exit 2;;
    esac
fi
for ((i=0; i<n; i++)); do echo unsat; done
for ((i=0; i<m; i++)); do echo sat; done
STUB
chmod +x "$tmp/solver"
TARGET=first FAULT=good Z3="$tmp/solver" bash "$root/ci/check-flattened-proof-transcripts.sh" > "$tmp/receipt" 2>&1
grep -qx HOST_MODEL_ONLY_NOT_COMPILER_PARITY "$tmp/receipt"
for stage in first second; do
    for fault in missing extra unknown wrong_order stderr nonzero timeout; do
        if TARGET=$stage FAULT=$fault Z3="$tmp/solver" bash "$root/ci/check-flattened-proof-transcripts.sh" > "$tmp/receipt" 2>&1; then
            printf 'unexpected pass: %s/%s\n' "$stage" "$fault" >&2
            exit 1
        fi
        if grep -q HOST_MODEL_ONLY_NOT_COMPILER_PARITY "$tmp/receipt"; then
            printf 'false receipt: %s/%s\n' "$stage" "$fault" >&2
            exit 1
        fi
        printf 'rejected: %s/%s\n' "$stage" "$fault"
    done
done
printf '%s\n' 'PASS: one valid transcript pair and fourteen rejected fault controls'
