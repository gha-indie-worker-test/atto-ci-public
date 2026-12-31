import assert from 'node:assert/strict';
// Abstract atomic publication model, not a durable storage implementation.
export function publish(current, expected, candidate, verified, interrupt) {
  if (current !== expected || !verified || interrupt) return current;
  return candidate;
}
let cases=0;
for(let current=0;current<16;current++) for(let expected=0;expected<16;expected++) for(let candidate=0;candidate<16;candidate++) for(const verified of [false,true]) for(const interrupt of [false,true]) {
 const next=publish(current,expected,candidate,verified,interrupt);
 if(current!==expected || !verified || interrupt) assert.equal(next,current);
 else assert.equal(next,candidate);
 cases++;
}
console.log(`${cases} abstract publication cases passed`);
