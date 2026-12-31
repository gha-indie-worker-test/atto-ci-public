// Ordered B-tree v1 executable scalar reference; NOT a compiler or fixed allocation proof.
// Keys and values are safe integers, null is absence, all operations exclusive.
// Run: node tests/ordered-btree-reference-v1.mjs
function check(x,msg){if(!x)throw new Error(msg)}

function node(){return {e:[],c:[]}}

class Tree{
 constructor(t,limit){check(Number.isInteger(t)&&t>=2&&Number.isInteger(limit)&&limit>=0,"config");this.t=t;this.limit=limit;this.root=node();this.size=0}
 index(n,k){let i=0;while(i<n.e.length&&n.e[i][0]<k)i++;return i}
 find(k,n=this.root){let i=this.index(n,k);if(n.e[i]?.[0]===k)return [n,i];return n.c.length?this.find(k,n.c[i]):null}
 get(k){const p=this.find(k);return p?p[0].e[p[1]][1]:null}
 split(n,i){const a=n.c[i],b=node(),t=this.t,mid=a.e[t-1];b.e=a.e.splice(t);a.e.pop();if(a.c.length)b.c=a.c.splice(t);n.e.splice(i,0,mid);n.c.splice(i+1,0,b)}
 insert(k,v){const p=this.find(k);if(p){const old=p[0].e[p[1]][1];p[0].e[p[1]]=[k,v];return ["replace",old]}if(this.size===this.limit)return ["full"];if(this.root.e.length===2*this.t-1){const r=node();r.c.push(this.root);this.root=r;this.split(r,0)}let n=this.root;while(n.c.length){let i=this.index(n,k);if(n.c[i].e.length===2*this.t-1){this.split(n,i);if(k>n.e[i][0])i++}n=n.c[i]}n.e.splice(this.index(n,k),0,[k,v]);this.size++;return ["insert"]}
 merge(n,i){let a=n.c[i],b=n.c[i+1];a.e.push(n.e.splice(i,1)[0],...b.e);a.c.push(...b.c);n.c.splice(i+1,1);return a}
 extreme(n,last){while(n.c.length)n=n.c[last?n.c.length-1:0];return n.e[last?n.e.length-1:0]}
 erase(n,k){const t=this.t;let i=this.index(n,k);if(n.e[i]?.[0]===k){if(!n.c.length){n.e.splice(i,1);return}if(n.c[i].e.length>=t){const p=this.extreme(n.c[i],true);n.e[i]=p;this.erase(n.c[i],p[0]);return}if(n.c[i+1].e.length>=t){const p=this.extreme(n.c[i+1],false);n.e[i]=p;this.erase(n.c[i+1],p[0]);return}this.erase(this.merge(n,i),k);return}
 check(n.c.length,"missing existing key");let a=n.c[i];if(a.e.length===t-1){if(i>0&&n.c[i-1].e.length>=t){const b=n.c[i-1];a.e.unshift(n.e[i-1]);n.e[i-1]=b.e.pop();if(b.c.length)a.c.unshift(b.c.pop())}else if(i+1<n.c.length&&n.c[i+1].e.length>=t){const b=n.c[i+1];a.e.push(n.e[i]);n.e[i]=b.e.shift();if(b.c.length)a.c.push(b.c.shift())}else if(i+1<n.c.length)a=this.merge(n,i);else a=this.merge(n,i-1)}this.erase(a,k)}
 remove(k){const p=this.find(k);if(!p)return ["absent"];const old=p[0].e[p[1]][1];this.erase(this.root,k);if(!this.root.e.length&&this.root.c.length)this.root=this.root.c[0];this.size--;return ["remove",old]}
 entries(n=this.root){const out=[];for(let i=0;i<n.e.length;i++){if(n.c.length)out.push(...this.entries(n.c[i]));out.push(n.e[i])}if(n.c.length)out.push(...this.entries(n.c[n.e.length]));return out}
 validate(){let leaf=-1,count=0;const seen=new Set();const visit=(n,lo,hi,d,root)=>{check(!seen.has(n),"cycle or alias");seen.add(n);check(n.e.length<=2*this.t-1&&n.e.length>=(root?(n.c.length?1:0):this.t-1),"occupancy");check(!n.c.length||n.c.length===n.e.length+1,"child arity");let prev=lo;for(const [k,v] of n.e){check(Number.isSafeInteger(k)&&Number.isSafeInteger(v)&&k>prev&&k<hi,"order or bounds");prev=k;count++}if(!n.c.length){if(leaf<0)leaf=d;check(leaf===d,"uneven leaf depth")}else for(let i=0;i<n.c.length;i++)visit(n.c[i],i?n.e[i-1][0]:lo,i<n.e.length?n.e[i][0]:hi,d+1,false)};visit(this.root,-Infinity,Infinity,0,true);check(count===this.size&&count<=this.limit,"size or capacity")}
}

function run(){let transitions=0,full=0,controls=0;const eq=(a,b)=>check(JSON.stringify(a)===JSON.stringify(b),"oracle mismatch");function step(t,m,op,k,v){const before=JSON.stringify(t.root);let expected;if(op===0){expected=m.has(k)?["replace",m.get(k)]:m.size===t.limit?["full"]:["insert"];eq(t.insert(k,v),expected);if(expected[0]==="full"){full++;check(before===JSON.stringify(t.root),"full changed tree")}else m.set(k,v)}else{expected=m.has(k)?["remove",m.get(k)]:["absent"];eq(t.remove(k),expected);if(!m.delete(k))check(before===JSON.stringify(t.root),"absent changed tree")}t.validate();eq(t.entries(),Array.from(m).sort((a,b)=>a[0]-b[0]));for(let j=-2;j<=4;j++)eq(t.get(j),m.has(j)?m.get(j):null);transitions++}
 for(const cap of [0,1,2,3]){function walk(seq,depth){if(depth===0)return;for(let op=0;op<2;op++)for(let k=0;k<3;k++){const t=new Tree(2,cap),m=new Map();for(let j=0;j<seq.length;j++){const [a,b]=seq[j];step(t,m,a,b,j)}step(t,m,op,k,seq.length);walk([...seq,[op,k]],depth-1)}}walk([],5)}
 let rng=137;const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng};for(const degree of [2,3,6,16]){const t=new Tree(degree,64),m=new Map();for(let j=0;j<128;j++)step(t,m,0,j,j);for(let j=0;j<64;j++)step(t,m,1,j,j);for(let j=0;j<6000;j++)step(t,m,(next()>>>24)%2,(next()>>>16)%96,next()|0);for(const k of [...m.keys()])step(t,m,1,k,0);check(t.root.e.length===0&&!t.root.c.length,"root did not contract")}
 function mutant(change){const t=new Tree(2,20);for(let k=0;k<12;k++)t.insert(k,k);change(t);let caught=false;try{t.validate()}catch{caught=true}check(caught,"mutation escaped");controls++}
 mutant(t=>t.size++);mutant(t=>t.root.c.pop());mutant(t=>t.root.c[0]=t.root);mutant(t=>t.root.e[0][0]=999);mutant(t=>t.root.c[1]=t.root.c[0]);mutant(t=>t.root.c[0].e=[]);
 return {transitions,capacityRejections:full,mutationControls:controls,backendGuest:"NOT_EXECUTED"}}
console.log(JSON.stringify(run()));
