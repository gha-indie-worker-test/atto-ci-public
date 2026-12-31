import test from 'node:test';
import assert from 'node:assert/strict';
import { verify } from './check-ownership-arrow-v1.mjs';

const stdout = `copy_preserves_source UNSAT
unsat
move_consumes_source UNSAT
unsat
commit_installs_rhs UNSAT
unsat
failed_rhs_preserves_destination UNSAT
unsat
rejected_transfer_unchanged UNSAT
unsat
no_owned_duplicate_after_commit UNSAT
unsat
retire_only_live_owned_destination UNSAT
unsat
bad_authority_never_commits UNSAT
unsat
copy_success_reachable SAT
sat
owned_replacement_reachable SAT
sat
failed_rhs_reachable SAT
sat
mutant_eager_write_on_failure SAT
sat
mutant_move_keeps_source SAT
sat
mutant_retire_on_failure SAT
sat
`;
const good = {signal:null,status:0,stderr:'',stdout};
test('accepts the complete reference receipt',()=>verify(good));
for(const [name,overrides] of [
  ['empty output',{stdout:''}],
  ['wrong result',{stdout:stdout.replace('\nunsat\n','\nsat\n')}],
  ['unknown result',{stdout:stdout.replace('\nsat\n','\nunknown\n')}],
  ['extra output',{stdout:stdout+'sat\n'}],
  ['truncated output',{stdout:stdout.split('\n').slice(0,-3).join('\n')}],
  ['duplicate label',{stdout:stdout.replace('copy_preserves_source','move_consumes_source')}],
  ['nonzero exit',{status:1}],
  ['signal',{signal:'SIGTERM'}],
  ['stderr',{stderr:'error'}],
  ['missing solver',{error:new Error('missing solver')}],
]) test(`rejects ${name}`,()=>assert.throws(()=>verify({...good,...overrides})));
