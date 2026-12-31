import assert from 'node:assert/strict';
import {assertScalarOverflowWitness} from '../scripts/leading-lambda-v2-overflow-witness.mjs';
const good="define i64 @main() {\nentry:\n  %r = call i64 @\"$atto_leading_scalar$0\"(i64 42)\n  ret i64 %r\n}\ndefine internal i64 @\"$atto_leading_scalar$0\"(i64 %x) {\nentry:\n  %checked = call { i64, i1 } @llvm.sadd.with.overflow.i64(i64 %x, i64 1)\n  %value = extractvalue { i64, i1 } %checked, 0\n  %overflow = extractvalue { i64, i1 } %checked, 1\n  br i1 %overflow, label %add.trap, label %add.ok\nadd.trap: ; preds = %entry\n  call void @llvm.trap()\n  unreachable\nadd.ok: ; preds = %entry\n  ret i64 %value\n}\n";
assert.deepEqual(assertScalarOverflowWitness(good,'main'),{functions:2,checkedTraps:1});
const named=good.replaceAll('%r','%call.result').replace('entry:\n  %call.result','entry:\n  ; call @unrelated() is only a comment\n  %call.result');
assert.deepEqual(assertScalarOverflowWitness(named,'main'),{functions:2,checkedTraps:1});
const edits=[s=>s.replace("br i1 %overflow","br i1 false"),
s=>s.replace("label %add.trap, label %add.ok","label %add.ok, label %add.trap"),
s=>s.replace("%checked, 1","%checked, 0"),
s=>s.replace("call void @llvm.trap()","call void @unrelated()"),
s=>s.replace("ret i64 %value","unreachable"),
s=>s.replace("call i64 @\"$atto_leading_scalar$0\"","call i64 @unresolved"),
s=>s.replace("@llvm.sadd.with.overflow.i64","@llvm.uadd.with.overflow.i64"),
s=>s.replace("ret i64 %r","br label %add.trap"),
s=>s.replace('call i64 @"$atto_leading_scalar$0"','call i64 %callee'),
s=>s.replace('call i64 @"$atto_leading_scalar$0"','call i64 asm "nop", ""'),
s=>s.replace('call i64 @"$atto_leading_scalar$0"','call i64 bitcast (ptr @unresolved to ptr)')];
for(const edit of edits)assert.throws(()=>assertScalarOverflowWitness(edit(good),'main'));
// LLVM names SSA values %call, %call.1, etc. Neither those names nor
// comments are call instructions; indirect call instructions still fail.
const namedCall=good.replaceAll('%r','%call').replace('entry:\n  %call','entry:\n  ; call comment\n  %call');
assert.deepEqual(assertScalarOverflowWitness(namedCall,'main'),{functions:2,checkedTraps:1});
assert.throws(()=>assertScalarOverflowWitness(namedCall.replace('call i64 @"$atto_leading_scalar$0"(i64 42)','call i64 %target(i64 42)'),'main'));
console.log(JSON.stringify({positive:3,mutationsRejected:edits.length,scope:'synthetic IR witness, not compiler execution'}));
