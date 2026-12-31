#!/usr/bin/env bash
set -euo pipefail
: "${ORESC:?Set ORESC to the absolute native oresc executable}"
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sed 's/+ mail.value/- mail.value/' counter.atto > "$work/sub.atto"
for profile in cranelift llvm; do
    flag=--checkpoint-v1
    if [[ $profile == llvm ]]; then flag=--checkpoint-llvm-v1; fi
    for op in add sub; do
        input=counter.atto
        defs=()
        if [[ $op == sub ]]; then input=$work/sub.atto; defs=(--cfg subtract); fi
        obj="$work/$profile-$op.o"
        if [[ $profile == llvm ]]; then
            "$ORESC" "$flag" "$input" "$work/$op.ll"
            clang -O2 -c "$work/$op.ll" -o "$obj"
        else
            "$ORESC" "$flag" "$input" "$obj"
        fi
        rustc --edition=2021 -O -D warnings "${defs[@]}" probe.rs -C "link-arg=$obj" -o "$work/check"
        echo "$profile $op"
        timeout 15 "$work/check"
    done
    for mutation in missing_effect.atto inside_critical.atto 's/checkpoint! self;/checkpoint! other;/' 's/critical-write/critical-read/' 's/return;/return; checkpoint! self;/'; do
        if [[ $mutation == *.atto ]]; then cat "$mutation"; else sed "$mutation" counter.atto; fi > "$work/invalid.atto"
        if timeout 15 "$ORESC" "$flag" "$work/invalid.atto" "$work/invalid.out" 2>"$work/err"; then
            echo "unexpected acceptance of $mutation" >&2
            exit 1
        else
            test "$?" = 1
        fi
        grep -q 'E_CHECKPOINT_' "$work/err"
        test ! -e "$work/invalid.out"
    done
    echo "PASS $profile 5 rejected sources"
done
