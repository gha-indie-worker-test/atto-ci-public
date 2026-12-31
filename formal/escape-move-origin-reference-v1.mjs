// Checked owned moves preserve allocation identity; invalid operations terminate.
// Abstract tracker remembers at most one allocation, concrete oracle tracks two.
const ops=['new0','new1','move01','move10','literal','barrier0','barrier1','store0','store1'];
let traces=0,steps=0,denied=0,witnesses=0,transfers=0,stale=0;
function check(seq){
  let slots=[null,null], known=null, next=0, mutant=null;
  for(const op of seq){
    steps++;
    if(op.startsWith('new')){const i=+op[3];slots[i]=next++;known=[i,slots[i]];mutant=known;}
    else if(op.startsWith('move')){
      const from=+op[4],to=+op[5];
      if(slots[from]===null){denied++;break;}
      const value=slots[from];slots[from]=null;slots[to]=value;
      known=known&&known[0]===from?[to,known[1]]:null;
      if(known)transfers++;
      // Mutant retains source identity instead of transferring it.
    }else if(op==='literal'){}
    else if(op.startsWith('barrier')){slots[+op[7]]=next++;known=null;mutant=null;}
    else{
      const i=+op[5];if(slots[i]===null){denied++;break;}
      if(known&&known[0]===i){if(known[1]!==slots[i])throw Error('bad witness');witnesses++;}
      known=null;mutant=null;
    }
    if(known&&slots[known[0]]!==known[1])throw Error('origin invariant');
    if(mutant&&slots[mutant[0]]!==mutant[1])stale++;
  }
  traces++;
}
function visit(seq,n){if(!n){check(seq);return;}for(const op of ops)visit([...seq,op],n-1);}
visit([],6);
if(traces!==531441||!denied||!witnesses||!transfers||!stale)throw Error('inventory');
console.log(JSON.stringify({traces,steps,denied,witnesses,transfers,stale,mismatches:0}));
