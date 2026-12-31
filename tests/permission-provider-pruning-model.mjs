// Abstract two-resource permission and provider-pruning model.
// Each permission category is modeled separately, with a shared provider
// retained if ANY category requires it. No concrete backend is certified.
import test from 'node:test';
import assert from 'node:assert/strict';

const masks = [0, 1, 2, 3]; // two resource identities
const ALL = 3;
const effective = (artifact, host, launch, tenant, delegated, deny) =>
  artifact & host & launch & tenant & delegated & (ALL ^ deny);

function needs_provider(reachable, artifact, known, denial_stub, init_safe) {
  if (!known || !init_safe) return true;
  if (reachable === 0) return false;
  return (reachable & artifact) !== 0 || !denial_stub;
}

test('exhaustive two-resource model: pruning never removes an authorized operation', () => {
  let checked = 0;
  for (const artifact of masks)
    for (const host of masks)
      for (const launch of masks)
        for (const tenant of masks)
          for (const delegated of masks)
            for (const deny of masks)
              for (const reachable of masks)
                for (const known of [false, true])
                  for (const stub of [false, true])
                    for (const init of [false, true]) {
                      const authority = effective(artifact, host, launch, tenant, delegated, deny);
                      const retained = needs_provider(reachable, artifact, known, stub, init);
                      assert.equal(authority & (ALL ^ artifact), 0);
                      assert.equal(authority & deny, 0);
                      if (!retained) {
                        assert.equal(reachable & authority, 0);
                        assert.ok(known && init && (reachable === 0 || stub));
                      }
                      checked++;
                    }
  assert.equal(checked, 131072);
});

test('launch narrowing cannot introduce authority or change the artifact provider set', () => {
  for (const artifact of masks)
    for (const launch of masks)
      for (const narrower of masks)
        for (const reachable of masks) {
          if ((narrower & launch) !== narrower) continue;
          assert.equal((effective(artifact, ALL, narrower, ALL, ALL, 0)
            & (ALL ^ effective(artifact, ALL, launch, ALL, ALL, 0))), 0);
          // Provider retention depends on artifact ceiling, not launch flags.
          if (!needs_provider(reachable, artifact, true, true, true))
            assert.equal(reachable & effective(artifact, ALL, narrower, ALL, ALL, 0), 0);
        }
});

test('negative controls: scope, unknown effects, init, denial and shared providers', () => {
  // An absent launch grant is not a build-time pruning proof: a later launch
  // can authorize a resource within the artifact ceiling.
  assert.equal(needs_provider(1, 1, true, true, true), true);
  assert.equal(effective(1, ALL, 1, ALL, ALL, 0), 1);
  // Partial scope still admits resource 2; whole-provider pruning is wrong.
  assert.equal(needs_provider(3, 2, true, true, true), true);
  assert.equal(needs_provider(1, 0, false, true, true), true);
  assert.equal(needs_provider(1, 0, true, false, true), true);
  assert.equal(needs_provider(0, 0, true, true, false), true);
  assert.equal(needs_provider(1, 0, true, true, true), false);
  const categories = [needs_provider(1, 0, true, true, true),
    needs_provider(2, 2, true, true, true)];
  assert.equal(categories.some(Boolean), true);
});
