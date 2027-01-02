#!/usr/bin/env bash
# Compiles and runs the programs that all compilers share, each described by its
# first lines. atto-source.cranelift and atto-source.llvm run the same programs
# with scripts/test-native-programs.sh.
#
#   ci/test-shared-programs.sh COMPILER_DIR RUNTIME_DIR SUITE[/NAME]...
#
# scripts/compile-shared-program.sh says how to build both folders. SUITE is a
# folder of fixtures/. Its pass/ programs start with any of
#   // flags: --carriers 1     options of the program; several lines are several runs
#   // exit: 1                 the exit status, 42 without this line
#   // order: a | b | c        these lines are printed, in this order
#   // says: text              some line contains this
#   // never: text             no line contains this
#   // threads: own:Busy=2     while it runs, so many of its threads have this
#                              name (on Linux, where others can see the names)
#   // before: command         runs in a new empty folder, in which the program then starts
#   // after: command          has to succeed there when the program has ended
#   // stop: text              it gets SIGTERM once it has printed this line
# and its reject/ programs start with the error that the compiler must give:
#   // expect: text
#
# ATTO_TEST_JOBS: programs at once, 4 by default.
set -euo pipefail
if [[ $# -lt 3 ]]; then printf 'usage: %s COMPILER_DIR RUNTIME_DIR SUITE[/NAME]...\n' "$0" >&2; exit 2; fi
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
compiler="$(cd "$1" && pwd -P)"
runtime="$(cd "$2" && pwd -P)"
shift 2
output="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$output"' EXIT
mkdir "$output/failed"

fail() { # fail NAME REASON [LOG]
    printf 'FAIL %s: %s\n' "$1" "$2"
    if [[ $# -gt 2 && -f "$3" ]]; then tail -n 40 "$3"; fi
    : > "$output/failed/${1//\//-}"
}
said() { sed -n "s#^// $1: ##p" "$2"; } # said WORD FILE: what the program's lines say
alive() { kill -0 "$1" 2>/dev/null; }
in_order() { # in_order LOG 'a | b | c'
    awk -v want="$2" 'BEGIN { n = split(want, line, / \| /); at = 1 }
        at <= n && $0 == line[at] { at++ }
        END { if (at <= n) { print line[at]; exit 1 } }' "$1"
}
settings() { # settings FLAGS: the variables that mean the same on .NET
    local word want=
    for word in $1; do
        case "$want" in
            --carriers) printf 'ATTO_ROOT_CARRIERS=%s\n' "$word"; want=; continue ;;
            --isolated-actors) printf 'ATTO_ISOLATED_ACTORS=%s\n' "$word"; want=; continue ;;
            --threads) printf 'ATTO_THREADS=%s\n' "$word"; want=; continue ;;
        esac
        want="$word"
    done
    printf 'ATTO_TEST_PROGRAM=1\n'
}

permissions() { # permissions FLAGS: the options that are the same on .NET
    local word
    for word in $1; do
        case "$word" in --allow-read=* | --allow-write* | --deny-read* | --deny-write*) printf '%s\n' "$word" ;; esac
    done
}

run_once() { # run_once NAME FILE PROGRAM LOG FLAGS
    local name="$1" file="$2" log="$4" flags="$5" status=0 pid end want seen count text
    local folder="$4.folder"
    mkdir "$folder"
    if ! (cd "$folder" && bash -euo pipefail -c "$(said before "$file")") > "$log" 2>&1; then
        fail "$name" 'its folder could not be made' "$log"
        return
    fi
    # shellcheck disable=SC2046
    (cd "$folder" && exec env $(settings "$flags") "$3" $(permissions "$flags")) > "$log" 2>&1 &
    pid=$!
    end=$((SECONDS + 120))
    want="$(said threads "$file")"
    if [[ -n "$want" && -d "/proc/$pid/task" ]]; then
        seen=
        while alive "$pid" && ((SECONDS < end)); do
            count="$(cat "/proc/$pid/task/"*/comm 2>/dev/null | grep -cxF "${want%=*}" || true)"
            if [[ "$count" == "${want##*=}" ]]; then seen=yes; break; fi
            sleep 0.01
        done
        if [[ -z "$seen" ]]; then fail "$name" "never had the threads $want, last $count" "$log"; fi
    fi
    text="$(said stop "$file")"
    if [[ -n "$text" ]]; then
        until grep -qxF "$text" "$log" || ! alive "$pid" || ((SECONDS >= end)); do sleep 0.02; done
        sleep 0.1
        kill -TERM "$pid" 2>/dev/null || true
    fi
    while alive "$pid"; do
        if ((SECONDS >= end)); then
            kill -KILL "$pid" 2>/dev/null || true
            wait "$pid" 2>/dev/null || true
            fail "$name" "still running after 120 seconds ($flags)" "$log"
            return
        fi
        sleep 0.05
    done
    wait "$pid" || status=$?
    want="$(said exit "$file")"
    if ((status != ${want:-42})); then
        fail "$name" "exit $status, expected ${want:-42} ($flags)" "$log"
        return
    fi
    while IFS= read -r want; do
        if [[ -n "$want" ]] && ! text="$(in_order "$log" "$want")"; then
            fail "$name" "no line '$text' in its place ($flags)" "$log"
            return
        fi
    done <<< "$(said order "$file")"
    while IFS= read -r want; do
        if [[ -n "$want" ]] && ! grep -qF "$want" "$log"; then
            fail "$name" "it did not print '$want' ($flags)" "$log"
            return
        fi
    done <<< "$(said says "$file")"
    while IFS= read -r want; do
        if [[ -n "$want" ]] && grep -qF "$want" "$log"; then
            fail "$name" "it printed '$want' ($flags)" "$log"
            return
        fi
    done <<< "$(said never "$file")"
    if ! (cd "$folder" && bash -euo pipefail -c "$(said after "$file")") >> "$log" 2>&1; then
        fail "$name" "its folder is not as expected afterwards ($flags)" "$log"
    fi
}

one() { # one SUITE KIND NAME
    local name="$1/$3" file="$root/fixtures/$1/$2/$3.atto" at="$output/$1/$2" expected flags run=0 emit
    mkdir -p "$at"
    at="$at/$3"
    if [[ "$2" == reject ]]; then
        expected="$(said expect "$file")"
        emit=(emit-owned-nominal-csharp "$file")
        if grep -q "^import " "$file"; then emit=(emit-owned-nominal-modules-csharp "$file" --root "$(dirname "$file")"); fi
        if "${DOTNET:-dotnet}" "$compiler/oresnet.dll" "${emit[@]}" --out "$at.cs" > "$at.log" 2>&1; then
            fail "$name" 'the compiler accepted it'
        elif [[ -z "$expected" ]] || ! grep -qF "$expected" "$at.log"; then
            fail "$name" "it was refused without: $expected" "$at.log"
        else
            printf 'ok   %s\n' "$name"
        fi
        return
    fi
    "$root/scripts/compile-shared-program.sh" "$compiler" "$runtime" "$file" "$at" > "$at.log" 2>&1 ||
        { fail "$name" 'the compiler refused it' "$at.log"; return 0; }
    while IFS= read -r flags; do
        run=$((run + 1))
        run_once "$name" "$file" "$at" "$at-$run.log" "$flags"
    done <<< "$(said flags "$file")"
    if [[ ! -e "$output/failed/${name//\//-}" ]]; then printf 'ok   %s (%s runs)\n' "$name" "$run"; fi
}

count=0
for wanted in "$@"; do
    suite="${wanted%%/*}"
    only=
    if [[ "$wanted" == */* ]]; then only="${wanted#*/}"; fi
    for kind in pass reject; do
        for file in "$root/fixtures/$suite/$kind"/*.atto; do
            [[ -e "$file" ]] || continue
            name="$(basename "$file" .atto)"
            if [[ -n "$only" && "$only" != "$name" ]]; then continue; fi
            count=$((count + 1))
            while (($(jobs -rp | wc -l) >= ${ATTO_TEST_JOBS:-4})); do sleep 0.1; done
            one "$suite" "$kind" "$name" &
        done
    done
done
if ((count == 0)); then printf 'no such program: %s\n' "$*" >&2; exit 2; fi
wait
failed="$(find "$output/failed" -type f | wc -l | tr -d ' ')"
printf '%s programs, %s failed\n' "$count" "$failed"
[[ "$failed" == 0 ]]
