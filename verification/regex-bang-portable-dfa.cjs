"use strict";
function portableDfaModel(){
  const MAX_STATES=4096, MAX_CLASSES=4096, MAX_CELLS=1048576;
  const int=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
  const invalid=()=>{throw Error("INVALID_PROGRAM")};
  const budget=()=>{throw Error("BUDGET")};
  function validate(p){
    if(!p||p.version!==1||p.profile!=="scalar-full-v1"||!Array.isArray(p.classes)||!Array.isArray(p.rows)||!Array.isArray(p.accept))invalid();
    const n=p.rows.length,k=p.classes.length;
    if(!int(n,1,MAX_STATES)||!int(k,2,MAX_CLASSES)||n*k>MAX_CELLS)budget();
    if(!int(p.start,0,n-1)||p.accept.length!==n)invalid();
    let expected=0;
    const classes=[];
    for(const c of p.classes){
      if(!Array.isArray(c)||c.length!==2||!int(c[0],0,0x10ffff)||!int(c[1],c[0],0x10ffff)||c[0]!==expected||(c[0]<0xe000&&c[1]>=0xd800))invalid();
      classes.push(Object.freeze([c[0],c[1]]));
      expected=c[1]===0xd7ff?0xe000:c[1]+1;
    }
    if(expected!==0x110000)invalid();
    const rows=[];
    for(const row of p.rows){
      if(!Array.isArray(row)||row.length!==k)invalid();
      const copy=[];
      for(let i=0;i<k;i++){if(!int(row[i],0,n-1))invalid();copy.push(row[i]);}
      rows.push(Object.freeze(copy));
    }
    const accept=[];
    for(let i=0;i<n;i++){if(typeof p.accept[i]!=="boolean")invalid();accept.push(p.accept[i]);}
    return Object.freeze({version:1,profile:"scalar-full-v1",start:p.start,classes:Object.freeze(classes),rows:Object.freeze(rows),accept:Object.freeze(accept)});
  }
  function execute(p,input,limit){
    if(typeof input!=="string")return {kind:"DOMAIN"};
    if(!int(limit,0,Number.MAX_SAFE_INTEGER))return {kind:"BUDGET"};
    let q=p.start,used=0;
    for(const ch of input){
      const cp=ch.codePointAt(0);
      if(cp>=0xd800&&cp<=0xdfff)return {kind:"INVALID_INPUT"};
      if(used===limit)return {kind:"BUDGET"};
      used++;
      let lo=0,hi=p.classes.length-1;
      while(lo<=hi){const mid=(lo+hi)>>1,[a,b]=p.classes[mid];if(cp<a)hi=mid-1;else if(cp>b)lo=mid+1;else{q=p.rows[q][mid];break;}}
      if(lo>hi)throw Error("validated alphabet incomplete");
    }
    return {kind:p.accept[q]?"MATCH":"NO_MATCH",used};
  }
  const base={version:1,profile:"scalar-full-v1",start:0,classes:[[0,96],[97,97],[98,0xd7ff],[0xe000,0x10ffff]],rows:[[0,1,0,0],[1,1,1,1]],accept:[false,true]};
  let words=[""];for(let i=0;i<3;i++)for(const w of words.filter(x=>Array.from(x).length===i))for(const c of ["a","b","😀"])words.push(w+c);
  let cases=0,budgets=0;
  for(let m=0;m<16;m++)for(let f=0;f<4;f++){
    const d=[[m&1,(m>>1)&1],[(m>>2)&1,(m>>3)&1]],accept=[!!(f&1),!!(f&2)];
    const p=validate({...base,rows:d.map(([a,b])=>[b,a,b,b]),accept});
    for(const w of words){
      let q=0;for(const c of w)q=d[q][c==="a"?0:1];
      const length=Array.from(w).length;
      const r=execute(p,w,length);
      if(r.kind!==(accept[q]?"MATCH":"NO_MATCH")||r.used!==length)throw Error("oracle disagreement");
      cases++;
      for(let b=0;b<length;b++){if(execute(p,w,b).kind!=="BUDGET")throw Error("budget escaped");budgets++;}
    }
  }
  const mutations=[
    p=>p.version=2,p=>p.profile="other",p=>p.start=-1,p=>p.start=2,p=>p.classes[0][0]=1,p=>p.classes[1][0]=96,
    p=>p.classes[2][1]=0xd800,p=>p.classes[3][0]=0xe001,p=>p.classes[3][1]=0x10fffe,p=>p.classes.reverse(),
    p=>p.rows[0].pop(),p=>p.rows[0][0]=2,p=>p.rows[0][0]=0.5,p=>delete p.rows[0][0],p=>p.accept[0]=0,p=>p.accept.pop(),
    p=>p.rows=[],p=>p.classes=[],p=>p.classes[1][1]=NaN,p=>p.rows[0][0]=Infinity
  ];
  for(const m of mutations){const p=JSON.parse(JSON.stringify(base));m(p);let rejected=false;try{validate(p)}catch(e){if(!["INVALID_PROGRAM","BUDGET"].includes(e.message))throw e;rejected=true}if(!rejected)throw Error("malformed admitted");}
  const original=JSON.parse(JSON.stringify(base)),p=validate(original);
  original.rows[0][1]=0;original.accept[1]=false;original.classes[1][0]=98;
  if(execute(p,"a",1).kind!=="MATCH"||execute(p,"\ud800",1).kind!=="INVALID_INPUT"||execute(p,1,1).kind!=="DOMAIN"||execute(p,"a",NaN).kind!=="BUDGET")throw Error("boundary failure");
  return {automata:64,words:words.length,cases,budgets,malformedRejected:mutations.length,boundaryChecks:4};
}
console.log(JSON.stringify(portableDfaModel()));
