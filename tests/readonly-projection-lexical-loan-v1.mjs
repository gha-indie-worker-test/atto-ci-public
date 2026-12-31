import {readFileSync} from "node:fs";
function verify(cases){let n=0;for(const [id,ops,want] of cases){const owners=new Map();let ok=true;for(const [owner,op] of ops){const s=owners.get(owner)||{shared:0,moved:false,exclusive:false};if(s.moved||s.exclusive||((op==="move"||op==="exclusive")&&s.shared)){ok=false;break;}if(op==="project")s.shared++;else if(op==="move")s.moved=true;else if(op==="exclusive")s.exclusive=true;else if(op!=="read")throw Error("unknown op");owners.set(owner,s)}if(ok!==want)throw Error(id);n++}return n}
const f=JSON.parse(readFileSync(new URL("../contracts/structural/readonly-projection-lexical-loan-v1.json",import.meta.url),"utf8"));
console.log(verify(f.cases)+" host-reference lexical loan cases passed; NOT compiler execution");
