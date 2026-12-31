// Abstract optimization admission model. Not compiler/disassembly evidence.
function suite(report){
 const must=(x,m)=>{if(!x)throw Error(m)};
 const eligible=p=>p.resolved&&p.monomorphic&&p.topLevel&&p.synchronous&&p.formalCount===1&&p.mode==="BorrowRead"&&p.body==="direct_return_field"&&p.fieldOwnerSlot===0&&p.fieldPublic&&p.fieldOrdinary&&["int","bool","float"].includes(p.fieldType)&&p.loanProven&&p.evalOnceProven&&p.orderProven&&p.cleanupProven&&p.observabilityProven&&p.authorityProven;
 const good={resolved:true,monomorphic:true,topLevel:true,synchronous:true,formalCount:1,mode:"BorrowRead",body:"direct_return_field",fieldOwnerSlot:0,fieldPublic:true,fieldOrdinary:true,fieldType:"int",loanProven:true,evalOnceProven:true,orderProven:true,cleanupProven:true,observabilityProven:true,authorityProven:true};let n=0;
 for(const type of ["int","bool","float"]){must(eligible({...good,fieldType:type}),"pure scalar getter "+type);n++}
 for(const [key,value] of Object.entries(good)){const replacement=typeof value==="boolean"?false:typeof value==="number"?value+1:"unknown";must(!eligible({...good,[key]:replacement}),"unsafe elision admitted: "+key);n++}
 for(const mode of ["BorrowWrite","Take","Share","LegacyOwned"]){must(!eligible({...good,mode}),"incorrect ownership mode "+mode);n++}
 const loanMetadata=(mode,exclusive)=>({noalias:mode==="BorrowWrite"&&exclusive===true});must(!loanMetadata("BorrowRead",true).noalias,"read alias falsely excluded");must(!loanMetadata("BorrowWrite",false).noalias,"unproven exclusive loan");must(loanMetadata("BorrowWrite",true).noalias,"proven write loan");n+=3;
 for(const spell of ["implicit","explicit"]){let calls=0;const get=()=>{calls++;return {value:42}};const direct=(p)=>p.value;const result=eligible(good)?get().value:direct(get());must(result===42&&calls===1,"once-only "+spell);n++}
 report(`${n} abstract borrow-elision proof-gate scenarios passed`);
}
suite(console.log);

// Separate tail-forwarding admission: not a register allocator or machine proof.
function forwardingSuite(report){
  const must=(ok,m)=>{if(!ok)throw Error(m)};
  const keys=["resolved","synchronous","live","sameOrigin","sameDomain","sameAbi","sameHandle","frameSafe","cleanupFree","observableBoundaryFree","sameRegister","noClobber"];
  const all=Object.fromEntries(keys.map(k=>[k,true]));
  const semantic=p=>p.resolved&&p.synchronous&&p.live&&p.sameOrigin&&p.sameDomain&&(p.source==="BorrowRead"||p.source==="BorrowWrite")&&(p.destination==="BorrowRead"||(p.destination==="BorrowWrite"&&p.source==="BorrowWrite"&&p.exclusive));
  const frame=p=>semantic(p)&&p.sameAbi&&p.sameHandle&&p.frameSafe&&p.cleanupFree&&p.observableBoundaryFree;
  const zero=p=>frame(p)&&p.sameRegister&&p.noClobber;
  let checks=0,admitted=0;
  for(let mask=0;mask<1<<keys.length;mask++){
    const bits=Object.fromEntries(keys.map((k,i)=>[k,Boolean(mask&(1<<i))]));
    for(const source of ["BorrowRead","BorrowWrite","Take","Share"])for(const destination of ["BorrowRead","BorrowWrite","Take","Share"])for(const exclusive of [false,true]){
      const p={...bits,source,destination,exclusive};
      const authority=["BorrowRead","BorrowWrite"].includes(source)&&(destination==="BorrowRead"||destination==="BorrowWrite"&&source==="BorrowWrite"&&exclusive);
      const expected=mask===(1<<keys.length)-1&&authority;
      must(zero(p)===expected,"invalid zero-move eligibility");checks++;
      if(zero(p))admitted++;
      must(!zero(p)||frame(p),"zero without frame proof");checks++;
    }
  }
  const read={...all,source:"BorrowRead",destination:"BorrowRead",exclusive:false};
  must(zero(read),"shared alias rejected");checks++;
  must(semantic({...read,sameRegister:false})&&!zero({...read,sameRegister:false}),"ABI fallback must remain legal");checks++;
  must(semantic({...read,cleanupFree:false})&&!frame({...read,cleanupFree:false}),"cleanup must keep caller");checks++;
  must(!semantic({...read,destination:"BorrowWrite"}),"read loan escalated");checks++;
  must(admitted===5,"wrong admitted count");
  report(`${checks} abstract forwarding guard checks; ${admitted} eligible mode combinations`);
}
forwardingSuite(console.log);
