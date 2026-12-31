import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const [modulePath, receiptPath] = process.argv.slice(2);
const identity = {backend:"net",head:process.env.ATTO_HISTORY_HEAD,tree:process.env.ATTO_HISTORY_TREE,adapterSha256:process.env.ATTO_HISTORY_ADAPTER};
if (!modulePath || !receiptPath) throw Error("missing paths");
const {checkReceipt}=await import(pathToFileURL(modulePath).href);
const bytes=readFileSync(receiptPath,"utf8");
if(bytes.length>524288||!bytes.endsWith("\n"))throw Error("invalid history transport");
const lines=bytes.slice(0,-1).split("\n");
if(lines.length!==64)throw Error("missing history rounds");
for(const line of lines){
 const result=checkReceipt(line,identity,"duplicate-peer");
 if(result.scope!=="ABSTRACT_HISTORY_MATCH_ONLY"||result.runtime_execution_authenticated!==false||result.compiler_parity_certified!==false)throw Error("scope mismatch");
}
console.log("NET_HISTORY_REFERENCE_MATCH rounds=64 scope=HOST_ACCOUNTING_ONLY");
