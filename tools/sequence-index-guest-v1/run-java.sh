#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 3 ]]; then echo 'usage: run-java.sh compiler-dir expected-head expected-tree' >&2; exit 2; fi
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
compiler="$(cd "$1" && pwd)"
head="$2"
tree="$3"
fixture="$root/fixtures/sequence-index-guest-v1"
[[ "$head" =~ ^[0-9a-f]{40}$ && "$tree" =~ ^[0-9a-f]{40}$ ]]
test "$(git -C "$compiler" rev-parse HEAD)" = "$head"
test "$(git -C "$compiler" rev-parse 'HEAD^{tree}')" = "$tree"
test -z "$(git -C "$compiler" status --porcelain --untracked-files=all)"
test "$(git hash-object "$fixture/manifest.json")" = 0fa88805ab0d5a84046a2fee1d5dec70e7cb526e
node --test "$root/tests/sequence-index-guest-v1-source.test.mjs"
dest="$compiler/src/test/java/dev/oreslang/SharedSequenceIndexCorpusTest.java"
test ! -e "$dest"
report="$compiler/target/surefire-reports/TEST-dev.oreslang.SharedSequenceIndexCorpusTest.xml"
test ! -e "$report"
trap 'rm -f -- "$dest"' EXIT
cp "$root/tools/sequence-index-guest-v1/SharedSequenceIndexCorpusTest.java" "$dest"
(
 cd "$compiler"
 mvn -B -ntp -Dores.runtime.carriers=native -DfailIfNoTests=true -Dsurefire.failIfNoSpecifiedTests=true -Dtest=SharedSequenceIndexCorpusTest -Datto.sequence.fixture.dir="$fixture" test
)
test -s "$report"
node - "$report" <<'NODE'
const fs = require('node:fs');
const report = fs.readFileSync(process.argv[2], 'utf8');
const suite = report.match(/<testsuite\b[^>]*>/)?.[0];
if (!suite) throw Error('missing suite');
for (const [k,v] of Object.entries({tests:24,failures:0,errors:0,skipped:0})) {
  if (!suite.includes(k+'="'+v+'"')) throw Error('unexpected '+k);
}
if ((report.match(/<testcase\b/g)||[]).length !== 24) throw Error('case count mismatch');
console.log('SHARED_SEQUENCE_INDEX_JAVA_PASS cases=12 executions=24 direct=12 optimized=12');
NODE
rm -f -- "$dest"
trap - EXIT
test "$(git -C "$compiler" rev-parse HEAD)" = "$head"
test "$(git -C "$compiler" rev-parse 'HEAD^{tree}')" = "$tree"
git -C "$compiler" diff --exit-code HEAD --
git -C "$compiler" log -1 --format='JAVA_SOURCE_HEAD_TREE_AFTER %H %T'
