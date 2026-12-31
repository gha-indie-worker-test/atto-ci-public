// Full Atto only; independent integer oracle; no guest claim.
function generate(){
 const MAX=(1n<<63n)-1n,MIN=-(1n<<63n),P=1n<<62n;
 const low=n=>{let p=1n;while(n%(p*2n)===0n)p*=2n;return p};
 const base=n=>{if(n<0n||n>P)return null;let p=1n;while(p<n)p*=2n;return p};
 const valid=b=>b>0n&&b<=P&&base(b)===b;
 const evalCase=(name,a)=>{
  let [b,n,x]=a;
  switch(name){
   case "time_fenwick_prefix_next":case "time_fenwick_update_next":if(b<=0n||n<=0n||n>b)return null;return name.endsWith("prefix_next")?n-low(n):(n+low(n)>b?0n:n+low(n));
   case "time_segment_leaf_base":return base(b);
   case "time_segment_leaf_position":return valid(b)&&n>=0n&&n<=b&&x>=0n&&x<n?b+x:null;
   case "time_segment_parent":return valid(b)&&n>0n&&n<=2n*b-1n?n/2n:null;
   case "time_segment_child":return valid(b)&&n>0n&&n<b?2n*n+(x?1n:0n):null;
   default:throw Error(name);
  }
 };
 const vectors=[
 ["time_fenwick_prefix_next",[[1n,1n],[7n,7n],[8n,8n],[MAX,MAX],[MAX,P],[0n,1n],[MAX,MIN],[3n,4n]]],
 ["time_fenwick_update_next",[[1n,1n],[7n,3n],[8n,4n],[MAX,P],[MAX,MAX],[MAX,P-1n],[0n,0n],[3n,4n]]],
 ["time_segment_leaf_base",[[MIN],[-1n],[0n],[1n],[3n],[4n],[5n],[P-1n],[P],[P+1n],[MAX]]],
 ["time_segment_leaf_position",[[1n,1n,0n],[4n,3n,2n],[P,P,P-1n],[3n,3n,0n],[4n,5n,0n],[4n,0n,0n],[4n,3n,-1n],[4n,3n,3n]]],
 ["time_segment_parent",[[1n,1n],[4n,7n],[P,MAX],[P,P],[3n,1n],[4n,8n],[4n,0n]]],
 ["time_segment_child",[[1n,1n,false],[4n,1n,false],[4n,3n,true],[P,P-1n,true],[P,P-1n,false],[P,P,false],[3n,1n,true],[4n,0n,false]]]
 ];
 const cases=vectors.flatMap(([name,rows])=>rows.map(args=>({name,args:args.map(String),expected:evalCase(name,args)?.toString()??null})));
 let suffix=`\n// Shared tree-coordinate guest: failure is the case number; success 100.\nfnc tree_expect_some(Option<int> value, int expected) -> bool {\n  return match value over\n    on Some(item) -> { return item eq expected; }\n    on None -> { return false; }\n  end;\n}\nfnc tree_expect_none(Option<int> value) -> bool {\n  return match value over\n    on Some(item) -> { return false; }\n    on None -> { return true; }\n  end;\n}\npub fnc main() -> int {\n`;
 cases.forEach((c,i)=>{const call=c.name+"("+c.args.join(", ")+")";suffix+="  if "+(c.expected===null?"tree_expect_none("+call+")":"tree_expect_some("+call+", "+c.expected+")")+" eq false then return "+(i+1)+"; fi\n"});
 suffix+="  return 100;\n}\n";return {cases,suffix};
}
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../fixtures/time-index-tree-coordinates-v1/',import.meta.url);
const k=readFileSync(new URL('kernels.atto',dir));
assert.equal(createHash('sha1').update('blob '+k.length+'\0').update(k).digest('hex'),'f48da3b9a16c1bfbc413a2281ca4d95c14c569df');
const got=generate();
assert.equal(got.cases.length,50);
assert.deepEqual(got.cases,JSON.parse(readFileSync(new URL('vectors.json',dir),'utf8')));
assert.equal(got.suffix,readFileSync(new URL('main-suffix.atto',dir),'utf8'));
console.log('TREE_COORDINATE_REFERENCE_PASS cases='+got.cases.length);
