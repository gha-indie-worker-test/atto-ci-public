// Abstract model, not SQLite implementation refinement.
function verifyMigration(){
 const base={version:2,column:false,rows:[{seq:1,raw:7,digest:"h1"},{seq:2,raw:-2,digest:"h2"}],receipts:[{first:1,last:2,request:"r"}]};
 const clone=x=>JSON.parse(JSON.stringify(x)),key=JSON.stringify;
 const actions=["begin","ddl","validate","publish","commit","crash","restart"];
 function step(s,a,m){
   const t=clone(s);
   if(a==="begin"&&!t.tx&&t.disk.version===2){t.tx=clone(t.disk);t.phase=1;}
   if(a==="ddl"&&t.phase===1){t.tx.column=true;t.phase=2;if(m==="ddlOutsideTransaction")t.disk.column=true;}
   if(a==="validate"&&t.phase===2){if(t.corrupt&&m!=="skipValidation"){t.tx=null;t.phase=0;}else{t.phase=3;if(m==="rewriteHistory")t.tx.rows[0].raw=7000;}}
   if(a==="publish"&&t.phase===3){t.tx.version=3;t.phase=4;if(m==="earlyVersion")t.disk.version=3;}
   if(a==="commit"&&t.phase===4){t.disk=t.tx;t.tx=null;t.phase=0;}
   if(a==="crash"||a==="restart"){t.tx=null;t.phase=0;}
   return t;
 }
 function inv(s){
   if(s.disk.column!==(s.disk.version===3))return "schema/version atomicity";
   if(key(s.disk.rows)!==key(base.rows)||key(s.disk.receipts)!==key(base.receipts))return "immutable history";
   if(s.corrupt&&s.disk.version===3)return "unverified migration";
   return null;
 }
 function explore(m){let q=[false,true].map(corrupt=>({s:{disk:clone(base),tx:null,phase:0,corrupt},trace:[]})),seen=new Set(q.map(x=>key(x.s))),transitions=0;for(let i=0;i<q.length;i++){const {s,trace}=q[i];for(const a of actions){const t=step(s,a,m);transitions++;const bad=inv(t);if(bad)return {bad,trace:[...trace,a],states:seen.size,transitions};if(!seen.has(key(t))){seen.add(key(t));q.push({s:t,trace:[...trace,a]});}}}return {states:seen.size,transitions,bad:null};}
 const correct=explore(null);if(correct.bad)throw Error(key(correct));const controls={};for(const m of ["ddlOutsideTransaction","skipValidation","rewriteHistory","earlyVersion"]){const r=explore(m);if(!r.bad)throw Error(m);controls[m]=r;}
 return {correct,controls,bounds:"two original rows; one receipt; valid/corrupt abstraction; single migrator; arbitrary crash/restart; no SQLite refinement"};
}
console.log(JSON.stringify(verifyMigration(),null,2));
