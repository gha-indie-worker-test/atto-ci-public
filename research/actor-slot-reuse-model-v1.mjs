// Bounded host model only. No real pointers, scheduler, allocator or guest code.
import assert from 'node:assert/strict';
const MAX = 2; // deliberately tiny nonwrapping generations
const init = {g:0, live:false, pin:false, root:false, swept:false, old:0};
const key = s => JSON.stringify(s);
function* steps(s, mutant) {
  if (!s.live && s.g < MAX) yield ['allocate', {...s,g:s.g+1,live:true,pin:false,root:true,swept:false}];
  if (s.live) {
    if (s.root) yield ['drop_root', {...s,root:false}];
    if (s.root && !s.pin) yield ['pin', {...s,pin:true}];
    if (s.pin) yield ['unpin', {...s,pin:false}];
    if (!s.root && (!s.pin || mutant === 'ignore_pin')) {
      yield ['sweep', {...s,live:false,swept:true,old:s.g}];
    }
  }
  if (!s.live && s.g === MAX && mutant === 'wrap') yield ['wrap', {...s,g:1,live:true,root:true,pin:false,swept:false}];
}
function explore(mutant = '') {
  const pending = [[init, []]], seen = new Set([key(init)]);
  let transitions = 0, retired = 0;
  while (pending.length) {
    const [s, trace] = pending.shift();
    if ((!s.live && (s.pin || s.root)) || (s.live && s.g <= s.old)) return {mutant, rejected:true, trace};
    if (!s.live && s.g === MAX) retired++;
    for (const [op,t] of steps(s, mutant)) {
      transitions++;
      // Generation identity is independent of the current slot address.
      if (op === 'allocate') assert.ok(t.g > s.old);
      const k = key(t);
      if (!seen.has(k)) {seen.add(k);pending.push([t,[...trace,op]]);}
    }
  }
  return {mutant,rejected:false,states:seen.size,transitions,retired};
}
const good=explore();
assert.equal(good.rejected,false);
assert.ok(good.retired>0);
const mutants=['ignore_pin','wrap'].map(explore);
for (const m of mutants) assert.equal(m.rejected,true);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY',good,mutants}));
