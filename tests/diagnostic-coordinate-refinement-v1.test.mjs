import test from 'node:test';
import assert from 'node:assert/strict';

// Independent bounded reference, not a proof of backend lexer refinement.
function byteOffset(source,line,column,mode){
  if(!Number.isSafeInteger(line)||!Number.isSafeInteger(column)||line<1||column<1)return null;
  const lines=source.split('\n');
  if(line>lines.length)return null;
  const prefix=lines.slice(0,line-1).map(s=>s+'\n').join('');
  const current=lines[line-1];
  if(mode==='scalar'){
    const scalars=Array.from(current);
    if(column-1>scalars.length)return null;
    return Buffer.byteLength(prefix+scalars.slice(0,column-1).join(''));
  }
  if(mode!=='utf16'||column-1>current.length)return null;
  const index=column-1;
  if(index>0&&index<current.length&&/[\uD800-\uDBFF]/.test(current[index-1])&&/[\uDC00-\uDFFF]/.test(current[index]))return null;
  return Buffer.byteLength(prefix+current.slice(0,index));
}
const alphabet=['a','é','界','😀','\t','\r\n','\n'];
function* prefixes(n,p=''){
  yield p;
  if(n>0)for(const c of alphabet)yield* prefixes(n-1,p+c);
}
test('bounded scalar and UTF-16 coordinate refinement to original UTF-8 bytes',()=>{
  let cases=0,splitSurrogates=0;
  for(const prefix of prefixes(4)){
    const subject='missing',source=prefix+subject;
    const lines=prefix.split('\n'),line=lines.length,tail=lines.at(-1);
    const want=Buffer.byteLength(prefix);
    for(const [mode,column] of [['scalar',Array.from(tail).length+1],['utf16',tail.length+1]]){
      const actual=byteOffset(source,line,column,mode);
      assert.equal(actual,want);
      assert.equal(Buffer.from(source).subarray(actual,actual+subject.length).toString(),subject);
      cases++;
    }
    for(let i=1;i<tail.length;i++)if(/[\uD800-\uDBFF]/.test(tail[i-1])&&/[\uDC00-\uDFFF]/.test(tail[i])){
      assert.equal(byteOffset(source,line,i+1,'utf16'),null);splitSurrogates++;
    }
    assert.equal(byteOffset(source,line+1,1,'scalar'),null);
    assert.equal(byteOffset(source,line,0,'utf16'),null);
  }
  assert.equal(cases,5602);
  assert.ok(splitSurrogates>0);
  console.log(`COORDINATE_REFERENCE cases=${cases} split_surrogate_rejections=${splitSurrogates}`);
});
