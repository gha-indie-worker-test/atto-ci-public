// Candidate verification IR for one linear session and at most one active
// loan. No source syntax or backend support implied. Edge zero is success.
// Acquire is implicit at entry. Failure and cancellation keep the obligation.
// External freshness checks occur at use, including after resumption.
const arity = new Map([
  ['branch',2],['borrow',1],['release',1],['await',3],['authorize',2],
  ['send',2],['revoke',1],['transfer',2],['settle',1],['exit',0]
]);

export function verify(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) throw Error('empty cfg');
  for (let i=0; i<blocks.length; i++) {
    const row = blocks[i];
    if (!Array.isArray(row) || !arity.has(row[0]) || row.length !== arity.get(row[0])+1)
      throw Error('bad instruction at '+i);
    for (const target of row.slice(1))
      if (!Number.isSafeInteger(target) || target < 0 || target >= blocks.length)
        throw Error('bad edge at '+i);
  }

  const incoming = new Map();
  const pending = [[0,'owned',false]];
  for (const [pc,owner,authorized] of pending) {
    const fail = reason => {throw Error(reason+' at '+pc)};
    const old = incoming.get(pc);
    if (old) {
      if (owner !== old.owner) fail('ownership join');
      // Meet can only weaken. Recheck downstream blocks after a backedge.
      if (!old.authorized || authorized) continue;
    }
    incoming.set(pc,{owner,authorized});
    const [op,...out] = blocks[pc];
    const emit = (edge,state=owner,grant=authorized) => pending.push([out[edge],state,grant]);
    if (op === 'exit') {
      if (owner !== 'disposed') fail('live obligation');
    } else if (op === 'branch') {
      emit(0); emit(1);
    } else if (op === 'release') {
      if (owner !== 'borrowed') fail('no loan');
      emit(0,'owned',false);
    } else {
      if (owner !== 'owned') fail('exclusive owner required');
      switch (op) {
        case 'borrow': emit(0,'borrowed',false); break;
        case 'revoke': emit(0,owner,false); break;
        case 'authorize': emit(0,owner,true); emit(1,owner,false); break;
        case 'await': for (const i of [0,1,2]) emit(i,owner,false); break;
        case 'settle': emit(0,'disposed',false); break;
        case 'send':
        case 'transfer':
          if (!authorized) fail('missing authority');
          // Runtime rejects a stale session atomically. Only successful
          // transfer relinquishes ownership. Every attempt kills the grant.
          emit(0,op === 'transfer' ? 'disposed' : owner,false);
          emit(1,owner,false);
          break;
        default: fail('unknown operation');
      }
    }
  }
  return incoming.size;
}
