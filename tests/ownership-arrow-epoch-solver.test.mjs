import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyReceipt,expectedReceipt} from '../proofs/check-ownership-arrow-epoch.mjs';
const stdout=expectedReceipt('ownership-arrow-epoch-u64.smt2');
const good={status:0,signal:null,stderr:'',stdout};
test('complete exact receipt',()=>verifyReceipt(good,stdout));
for (const [name,overrides] of [
  ['zero output',{stdout:''}],
  ['wrong status',{status:1}],
  ['signal',{signal:'SIGTERM'}],
  ['diagnostic stderr',{stderr:'error'}],
  ['unknown',{stdout:stdout.replace('\nunsat\n','\nunknown\n')}],
  ['false SAT',{stdout:stdout.replace('\nunsat\n','\nsat\n')}],
  ['truncation',{stdout:stdout.slice(0,-4)}],
  ['duplicate',{stdout:stdout+stdout}],
  ['missing solver',{error:new Error('ENOENT')}],
]) test('rejects '+name,()=>assert.throws(()=>verifyReceipt({...good,...overrides},stdout)));
