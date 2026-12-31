// Research draft: Explore multiparty protocol projection and branch knowledge
// Maty / multiparty session types; extends verified-core-protocol-mailbox-v1.md, not a replacement.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node scripts/research-multiparty-projection-v1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const project=(trace,role)=>trace.filter(e=>e.from===role||e.to===role).map(e=>[e.from===role?"send":"recv",e.from===role?e.to:e.from,e.tag]);
 function branchKnown(left,right,decider,roles){
 const known=new Set(roles);if(known.size!==roles.length||!known.has(decider))return false;
 for(const e of [...left,...right])if(!known.has(e.from)||!known.has(e.to)||e.from===e.to||typeof e.tag!=="string"||!e.tag)return false;
 // Conservative synchronous finite-trace slice: a diverging sender must already know the branch.
 let prefix=0;while(prefix<left.length&&prefix<right.length&&eq(left[prefix],right[prefix]))prefix++;
 if(prefix<left.length&&prefix<right.length&&(left[prefix].from!==decider||right[prefix].from!==decider))return false;
 if(prefix===left.length||prefix===right.length)return prefix===left.length&&prefix===right.length;
 for(const r of roles){const a=project(left,r),b=project(right,r);if(r===decider||eq(a,b))continue;let i=0;while(i<a.length&&i<b.length&&eq(a[i],b[i]))i++;
 if(!a[i]||!b[i]||a[i][0]!=="recv"||b[i][0]!=="recv"||a[i][1]!==b[i][1]||a[i][2]===b[i][2])return false;}
 return true;}
 const e=(from,to,tag)=>({from,to,tag}),roles=["client","coordinator","worker"];
 const yes=[e("coordinator","worker","prepare"),e("worker","client","ok")],no=[e("coordinator","worker","abort"),e("worker","client","failed")];
 check(branchKnown(yes,no,"coordinator",roles),"informed worker");check(!branchKnown(yes,no,"client",roles),"wrong decider");
 check(!branchKnown(yes,[],"coordinator",roles),"silent branch");check(branchKnown(yes,yes,"coordinator",roles),"identical");
 check(!branchKnown(yes,no,"coordinator",["coordinator","worker"]),"unknown role");
 check(!branchKnown([e("worker","client","ok")],[e("worker","client","failed")],"coordinator",roles),"uninformed sender");
})();
console.log("host model assertions passed");
