import test from 'node:test';
import assert from 'node:assert/strict';

// Finite quotient of a single service. Replace and restart can repeat without
// bound. Evidence is current or absent. This abstraction assumes fresh,
// non-reusable identities and atomic comparison at the point of use.
const start = {phase:'build', user:false, port:null, checked:false, owner:'builder', grant:false};
const actions = ['user','order','port','zero','validate','grant','revoke',
  'publish','cancel','fail','close','recover','restart','foreign','stale'];
function step(s,a,omit) {
  if (s.phase === 'cleanup' && a === 'recover') return {...s,phase:'closed',owner:null};
  if (s.phase === 'closed' && a === 'restart') return start;
  if (s.phase === 'live' && a === 'close') return {...s,phase:'cleanup',owner:'cleanup'};
  if (s.phase !== 'build') return;
  switch (a) {
    case 'user': if (!s.user) return {...s,user:true}; break;
    case 'port': case 'zero': return {...s,port:a === 'port' ? 8080 : 0,checked:false};
    case 'validate': if (s.port > 0) return {...s,checked:true}; break;
    case 'grant': return {...s,grant:true};
    case 'revoke': return {...s,grant:false};
    case 'cancel': case 'fail': return {...s,phase:'cleanup',owner:'cleanup',grant:false};
    case 'foreign': case 'stale': case 'publish':
      if ((a === 'publish' || omit === a) && (s.grant || omit === 'grant') &&
          (s.user || omit === 'user') && (s.checked || omit === 'checked'))
        return {...s,phase:'live',owner:'actor',grant:false};
  }
}

function closure() {
  const states = new Map([[JSON.stringify(start),start]]);
  for (const s of states.values()) for (const a of actions) {
    const t = step(s,a);
    if (t && !states.has(JSON.stringify(t))) states.set(JSON.stringify(t),t);
  }
  return [...states.values()];
}
const states = closure();
test('01 representation: live payload is complete and a wrong brand never initializes', () => {
  assert.ok(states.some(s => s.phase === 'live'));
  for (const s of states) {
    if (s.phase === 'live') assert.ok(s.user && s.port === 8080);
    assert.equal(step(s,'order'),undefined);
  }
});
test('02 construction: normal publication requires a final identity set once', () => {
  for (const s of states) {
    if (s.user) assert.equal(step(s,'user'),undefined);
    if (!s.user) assert.equal(step(s,'publish'),undefined);
  }
});
test('03 transition: cleanup takes the permit before reuse, including failure and cancellation', () => {
  const owner = {build:'builder',live:'actor',cleanup:'cleanup',closed:null};
  for (const s of states) {
    assert.equal(s.owner,owner[s.phase]);
    if (s.phase !== 'closed') assert.equal(step(s,'restart'),undefined);
    if (s.phase !== 'build') assert.equal(step(s,'publish'),undefined);
    if (s.phase === 'build') for (const a of ['cancel','fail']) {
      const t = step(s,a);
      assert.equal(t.owner,'cleanup');
      assert.equal(step(step(t,'recover'),'restart'),start);
    }
  }
});
test('04 capability: scoped current caller only, revocation wins before publication', () => {
  for (const s of states) {
    for (const a of ['foreign','stale']) assert.equal(step(s,a),undefined);
    if (s.phase === 'build') {
      assert.equal(step(step(s,'revoke'),'publish'),undefined);
      assert.equal(Boolean(step(s,'publish')),s.user && s.checked && s.grant);
    }
  }
});
test('05 verification: all replacements invalidate evidence, even equal values', () => {
  for (const s of states) {
    if (s.checked) assert.equal(s.port,8080);
    if (s.phase === 'build') for (const a of ['port','zero'])
      assert.equal(step(step(s,a),'publish'),undefined);
  }
});
test('each omitted publication check admits an unauthorized edge', () => {
  for (const omit of ['foreign','stale','grant','user','checked']) {
    const a = ['foreign','stale'].includes(omit) ? omit : 'publish';
    assert.ok(states.some(s => !step(s,a) && step(s,a,omit)),omit);
  }
});
