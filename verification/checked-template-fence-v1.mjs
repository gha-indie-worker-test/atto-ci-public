// Bounded MODEL_ONLY check, not a production lexer or compiler.
// Run: node verification/checked-template-fence-v1.mjs
function scan(s,q,n,mutant=false) {
  for(let i=0;i<s.length;i++) {
    if(s[i]!==q)continue;
    let j=i+1;
    while(s[j]==="|")j++;
    if(mutant?j-i-1>=n:j-i-1===n)return i;
    i=j-1;
  }
  return -1;
}
function verify(){
 const alphabet=["'","\"","`","|","\\","a","\n"];
 let cases=0,accepted=0,rejected=0,mutations=0;
 const checks=(s)=>{
   for(const q of ["'","\"","`"])for(let n=1;n<=3;n++){
     const expected=s.search(new RegExp(q+"\\|{"+n+"}(?!\\|)"));
     const actual=scan(s,q,n);
     if(actual!==expected)throw Error(JSON.stringify({s,q,n,expected,actual}));
     if(scan(s,q,n,true)!==expected)mutations++;
     cases++; if(actual<0)rejected++;else accepted++;
   }
 };
 function visit(s,remaining){checks(s);if(remaining)for(const c of alphabet)visit(s+c,remaining-1);}
 visit("",6);
 if(!mutations||!accepted||!rejected)throw Error("vacuous check");
 for(const q of ["'","\"","`"])for(const n of [1,2,31,32]){
   const fence="|".repeat(n);
   const s=q+fence+"|"+q+fence;
   if(scan(s,q,n)!==n+2)throw Error("exact-count boundary");
 }
 return {cases,accepted,rejected,mutations,boundaryChecks:12};
}
console.log(JSON.stringify(verify()));
