// Full Atto only. Two serialized writer transactions and one reader attempt, SC atomic words.
// No implementation, weak-memory, reclamation or liveness proof. Epoch must not wrap.
function snapshotModel(mutant="") {
  const initial={w:0,r:0,epoch:0,x:0,y:0,a:null,b:null,c:null,d:null,start:0,history:[[0,0]],accepted:null};
  const clone=x=>JSON.parse(JSON.stringify(x)), key=JSON.stringify;
  let states=0,transitions=0,accepted=0,rejected=0,overlap=0;
  const queue=[initial],seen=new Set([key(initial)]);
  function fail(m){throw Error(m)}
  function advance(s,which){
    const t=clone(s);
    if(which==="w"){
      const k=Math.floor(s.w/4)+1;
      switch(s.w%4){
        case 0:t.epoch=mutant==="no-odd"?s.epoch:s.epoch+1;break;
        case 1:t.x=k;break;
        case 2:t.y=k*10;break;
        case 3:t.epoch=mutant==="wrap"?0:(mutant==="no-odd"?s.epoch+2:s.epoch+1);t.history.push([t.x,t.y]);break;
      }
      t.w++;
    }else{
      switch(s.r){
        case 0:t.start=s.history.length-1;t.a=s.epoch;break;
        case 1:t.b=s.x;break;
        case 2:t.c=s.y;break;
        case 3:t.d=s.epoch;break;
        case 4:{
          const ok=(mutant==="skip-even"||s.a%2===0)&&(mutant==="skip-compare"||s.a===s.d);
          t.accepted=ok;const observed=[s.b,s.c];
          if(ok){accepted++;if(s.history.length-1>s.start)overlap++;if(!s.history.slice(s.start).some(v=>key(v)===key(observed)))fail("nonlinearizable snapshot");}
          else rejected++;
          break;
        }
      }
      t.r++;
    }
    return t;
  }
  for(let i=0;i<queue.length;i++){const s=queue[i];states++;for(const which of ["w","r"]){if(which==="w"?s.w===8:s.r===5)continue;const t=advance(s,which);transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}}
  if(!accepted||!rejected||!overlap)fail("vacuous coverage");
  return {states,transitions,accepted,rejected,overlap};
}
function main(){const result=snapshotModel();const mutants=["skip-even","skip-compare","wrap","no-odd"];for(const m of mutants){let caught=false;try{snapshotModel(m)}catch(e){if(e.message!=="nonlinearizable snapshot")throw e;caught=true;}if(!caught)throw Error("undetected "+m);}return {...result,mutants:mutants.length,evidence:"BOUNDED_SC_ABSTRACT_ONLY"}}
console.log(JSON.stringify(main()));
