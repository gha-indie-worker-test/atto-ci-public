#!/usr/bin/env bash
# Focused gate: run exactly the tests named in atto-ci/tests (one selector per line).
set -u; out=atto-ci-out; mkdir -p "$out"; cat atto-ci/meta > "$out/meta"
tests=$(grep -v '^\s*$' atto-ci/tests | paste -sd, -)
if [ -f atto-ci/kind-java ]; then
  mvn -B -ntp -Dstyle.color=never -Dmaven.test.failure.ignore=true -Dsurefire.failIfNoSpecifiedTests=false "-Dtest=$tests" test > "$out/mvn.log" 2>&1; s=$?
  grep -aE 'Tests run:.*in |Tests run: [0-9]+, Failures: [0-9]+, Errors: [0-9]+, Skipped: [0-9]+$' "$out/mvn.log" > "$out/summary.txt"
  cp -r target/surefire-reports "$out/" 2>/dev/null
  grep -aE '^\[ERROR\] +[A-Za-z]' "$out/mvn.log" > "$out/fail.txt" || true
  echo "mvn=$s" >> "$out/summary.txt"
elif [ -f atto-ci/kind-rust ]; then
  args=$(grep -v "^\s*$" atto-ci/tests | sed "s/^/--test /" | paste -sd" " -)
  cargo test --release $args > "$out/cargo.log" 2>&1; s=$?
  grep -aE "^test |^test result|Running tests/" "$out/cargo.log" > "$out/summary.txt"; echo "cargo=$s" >> "$out/summary.txt"
elif [ -f atto-ci/kind-net ]; then
  dotnet run --project verification/Ores.Net.Tests -c Release > "$out/dotnet.log" 2>&1; s=$?
  grep -E 'SUITE_LEDGER|^PASS .*('"$(echo "$tests" | tr , '|')"')' "$out/dotnet.log" > "$out/summary.txt"; echo "dotnet=$s" >> "$out/summary.txt"
fi
exit 0
