// node tests/regex-llvm-jit.mjs PATH_TO_JS. Requires Python and LLVM 19 on x86-64.
import {dispatchPrograms} from './regex-dispatch-ir.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const {programs,count}=await dispatchPrograms(process.argv[2]);
function lower({bounds,rows,flags,values},i){
  const result=flags[0].map((_,q)=>values[flags.findIndex(f=>f[q])]);
  const array=a=>'['+a.length+' x i32] ['+a.map(x=>'i32 '+x).join(', ')+']';
  // The default column is the last interval. Select progressively smaller
  // columns for lower scalar values. Reject surrogate codes before lookup.
  const body=[];
  let col=String(bounds.length-1);
  for(let j=bounds.length-2;j>=0;j--){
    body.push('  %le'+j+' = icmp ule i32 %cp, '+bounds[j][1],
              '  %col'+j+' = select i1 %le'+j+', i32 '+j+', i32 '+col);
    col='%col'+j;
  }
  return `@rows${i} = private constant ${array(rows)}
@out${i} = private constant ${array(result)}
define i32 @classify${i}(ptr %data, i32 %n, i32 %budget) {
entry:
  br label %loop
loop:
  %q = phi i32 [ 0, %entry ], [ %next, %advance ]
  %k = phi i32 [ 0, %entry ], [ %inc, %advance ]
  %done = icmp eq i32 %k, %n
  br i1 %done, label %finish, label %check
check:
  %limit = icmp eq i32 %k, %budget
  br i1 %limit, label %exhausted, label %read
read:
  %addr = getelementptr i32, ptr %data, i32 %k
  %cp = load i32, ptr %addr
  %off = sub i32 %cp, 55296
  %surrogate = icmp ult i32 %off, 2048
  %high = icmp ugt i32 %cp, 1114111
  %bad = or i1 %surrogate, %high
  br i1 %bad, label %invalid, label %advance
advance:
${body.join('\n')}
  %base = mul i32 %q, ${bounds.length}
  %index = add i32 %base, ${col}
  %p = getelementptr i32, ptr @rows${i}, i32 %index
  %next = load i32, ptr %p
  %inc = add i32 %k, 1
  br label %loop
finish:
  %r = getelementptr i32, ptr @out${i}, i32 %q
  %v = load i32, ptr %r
  ret i32 %v
invalid:
  ret i32 -2
exhausted:
  ret i32 -1
}`;
}
const ir=programs.map(lower).join('\n');
const vectors=programs.map(p=>p.cases.map(([n,v])=>[p.dynamic?Array.from(String(n),c=>c.codePointAt(0)):p.cps,v]));
const driver=fileURLToPath(new URL('./regex-llvm-jit.py',import.meta.url));
const output=execFileSync('python3',[driver],{input:JSON.stringify({ir,vectors}),encoding:'utf8',timeout:30000});
assert.equal(output.trim(),String(count));
console.log('LLVM verified and executed',count,'cases');
