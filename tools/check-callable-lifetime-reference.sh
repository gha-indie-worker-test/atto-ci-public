#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
output=$(node formal/callable-lifetime-model.mjs)
printf '%s\n' "$output"
printf '%s\n' "$output" | node --input-type=module -e '
import assert from "node:assert/strict";
import fs from "node:fs";
const r=JSON.parse(fs.readFileSync(0,"utf8"));
assert.deepEqual(r.baseline,{states:216,transitions:451,rejected:2573,bad:null});
assert.equal(r.detected.length,8);
assert.deepEqual(r.detected.map(x=>x.mutation).sort(),["escape-stack","drop-loaned","duplicate-owner","early-scope-end","partial-drop","resume-after-drop","cross-actor-borrow","unpinned-suspend"].sort());
for(const m of r.detected){assert.ok(m.bad);assert.ok(m.trace.length>1)}
console.log("CALLABLE_LIFETIME_REFERENCE_PASS states=216 transitions=451 mutations=8");
'
