// Bounded abstract physical retirement and reclaim protocol, not allocator proof.
function model(){
 const cap=7,initial={slots:[0,0],phase:[0,0],used:0}; // phase: 0 free, 1 live, 2 retired, 3 physically reclaimed awaiting ack
 const key=s=>JSON.stringify(s);
 const work=[initial],seen=new Set([key(initial)]);
 const counts={states:0,transitions:0,denied:0,mutants:{refundOnRetire:0,refundBeforeReclaim:0,duplicateRefund:0,omitPeakCharge:0}};
 function require(b){if(!b)throw Error("ledger invariant")}
 for(let k=0;k<work.length;k++){
  const s=work[k];counts.states++;
  require(s.used===s.slots[0]+s.slots[1]&&s.used<=cap);
  for(let i=0;i<2;i++){
   require((s.phase[i]===0)===(s.slots[i]===0));
   for(let op=0;op<6;op++){
    const n={slots:s.slots.slice(),phase:s.phase.slice(),used:s.used};let ok=false;
    if(op<2){let charge=op===0?3:5;if(s.phase[i]===0&&charge<=cap-s.used){n.slots[i]=charge;n.phase[i]=1;n.used+=charge;ok=true;}
     if(s.phase[i]===0&&s.used+charge>cap&&charge<=cap)counts.mutants.omitPeakCharge++;
    }else if(op===2&&s.phase[i]===1){n.phase[i]=2;ok=true;counts.mutants.refundOnRetire++;}
    else if(op===3&&s.phase[i]===2){n.phase[i]=3;ok=true;}
    else if(op===4&&s.phase[i]===3){n.used-=n.slots[i];n.slots[i]=0;n.phase[i]=0;ok=true;}
    else if(op===4&&(s.phase[i]===1||s.phase[i]===2))counts.mutants.refundBeforeReclaim++;
    else if(op===5&&s.phase[i]!==0)counts.mutants.duplicateRefund++; // stale/foreign ack must leave current owner untouched
    if(!ok){counts.denied++;require(key(n)===key(s));}
    counts.transitions++;
    require(n.used===n.slots[0]+n.slots[1]&&n.used<=cap&&n.used>=0);
    if(!seen.has(key(n))){seen.add(key(n));work.push(n)}
   }
  }
 }
 require(Object.values(counts.mutants).every(x=>x>0));
 return counts;
}
console.log(JSON.stringify(model()));
