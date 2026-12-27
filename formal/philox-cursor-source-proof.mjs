// Source-bound proof translation for a deliberately restricted selector grammar.
// This is not a proof of a production compiler or actor runtime.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function translateSelector(source){
 const signature="fnc cursor_next(int field, int lo, int hi, int lane, int flag): int {";
 if(!source.startsWith(signature))throw Error("signature");
 const body=source.slice(signature.length).trim();
 const ts=body.match(/\s+|\d+|[A-Za-z_]\w*|\&\&|\|\||[+();}]/gy);
 if(!ts||ts.join("")!==body)throw Error("unsupported token");
 const toks=ts.filter(t=>! /^\s+$/.test(t));let i=0;
 const vars=new Set(["field","lo","hi","lane","flag"]);
 const take=()=>{if(i>=toks.length)throw Error("EOF");return toks[i++]};
 const expect=t=>{if(take()!==t)throw Error("expected "+t)};
 const atom=()=>{const t=take();if(t==="("){const e=expr();expect(")");return e}if(vars.has(t)||/^(0|[1-9]\d*)$/.test(t))return {type:"Int",s:t};throw Error("atom "+t)};
 function layer(next,ops,type,result){let a=next();while(Object.hasOwn(ops,toks[i])){const op=take(),b=next();if(a.type!==type||b.type!==type)throw Error("type "+op);a={type:result,s:`(${ops[op]} ${a.s} ${b.s})`}}return a}
 const add=()=>layer(atom,{"+":"+"},"Int","Int"),eq=()=>layer(add,{eq:"=",neq:"distinct"},"Int","Bool"),and=()=>layer(eq,{"&&":"and"},"Bool","Bool"),expr=()=>layer(and,{"||":"or"},"Bool","Bool");
 function stmts(end){const a=[];while(toks[i]!==end){const t=take();if(t==="return"){const v=expr();if(v.type!=="Int")throw Error("return");expect(";");a.push({ret:v.s})}else if(t==="if"){const cond=expr();if(cond.type!=="Bool")throw Error("guard");expect("then");const branch=stmts("fi");expect("fi");a.push({cond:cond.s,branch})}else throw Error("stmt "+t)}return a}
 const statements=stmts("}");expect("}");if(i!==toks.length)throw Error("trailing tokens");
 function emit(a,fallback){let r=fallback;for(let j=a.length-1;j>=0;j--){const t=a[j];if(t.ret!==undefined)r=t.ret;else{if(r===null)throw Error("conditional fallthrough");r=`(ite ${t.cond} ${emit(t.branch,r)} ${r})`}}return r}
 const result=emit(statements,null);if(result===null)throw Error("no return");return result
}
const kinds=['literal','budgeted','compact'],scenarios=['normal','carry','terminal'];
const extract=s=>{const a=s.indexOf('fnc cursor_next'),b=s.indexOf('fnc cursor_read');assert.ok(a>=0&&b>a);return s.slice(a,b)};
const source=extract(readFileSync('fixtures/random-philox-guest-v1/cursor-compact-normal.atto','utf8'));
for(const kind of kinds)for(const scenario of scenarios)assert.equal(extract(readFileSync('fixtures/random-philox-guest-v1/cursor-'+kind+'-'+scenario+'.atto','utf8')),source);
const carry=source.replace('then return hi+1; fi','then return hi; fi');
const terminal=source.replace('if flag eq 1 then return lane; fi','if flag eq 1 then return 0; fi');
assert.notEqual(carry,source);assert.notEqual(terminal,source);
assert.throws(()=>translateSelector(source.replace('return lo+1;','return lo*1;')));
assert.throws(()=>translateSelector(source.replace('return lo+1;','return lo eq 1;')));
const args='((field Int) (lo Int) (hi Int) (lane Int) (flag Int))';
console.log('(set-logic QF_LIA)');
for(const v of ['field','lo','hi','lane','flag'])console.log('(declare-const '+v+' Int)');
for(const [name,src] of [['actual',source],['bad_carry',carry],['bad_terminal',terminal]])console.log('(define-fun '+name+' '+args+' Int '+translateSelector(src)+')');
console.log(`(define-fun M () Int 4294967295)
(define-fun valid ((l Int) (h Int) (k Int) (f Int)) Bool
  (and (<= 0 l) (<= l M) (<= 0 h) (<= h M) (<= 0 k) (<= k 3)
       (or (= f 0) (and (= f 1) (= l M) (= h M) (= k 3)))))
(assert (valid lo hi lane flag))
(assert (and (<= 0 field) (<= field 3)))
(define-fun terminal () Bool (and (= lo M) (= hi M) (= lane 3)))
(define-fun new_lo () Int (actual 0 lo hi lane flag))
(define-fun new_hi () Int (actual 1 lo hi lane flag))
(define-fun new_lane () Int (actual 2 lo hi lane flag))
(define-fun new_flag () Int (actual 3 lo hi lane flag))
(define-fun pos ((l Int) (h Int) (k Int) (f Int)) Int
  (ite (= f 1) 73786976294838206464 (+ (* 17179869184 h) (* 4 l) k)))
; Entire state remains valid.
(push)
(assert (not (valid new_lo new_hi new_lane new_flag)))
(check-sat)
(pop)
; Live draws advance the logical coordinate by one.
(push)
(assert (= flag 0))
(assert (distinct (pos new_lo new_hi new_lane new_flag) (+ (pos lo hi lane flag) 1)))
(check-sat)
(pop)
; Exhausted state is stable field by field.
(push)
(assert (= flag 1))
(assert (or (distinct new_lo lo) (distinct new_hi hi) (distinct new_lane lane) (distinct new_flag flag)))
(check-sat)
(pop)
; Exhaustion is exactly terminal or previously exhausted.
(push)
(assert (distinct new_flag (ite (or (= flag 1) terminal) 1 0)))
(check-sat)
(pop)
; Deliberately omitted carry and corrupted exhausted lane are detected.
(push)
(assert (distinct (bad_carry field lo hi lane flag) (actual field lo hi lane flag)))
(check-sat)
(pop)
(push)
(assert (distinct (bad_terminal field lo hi lane flag) (actual field lo hi lane flag)))
(check-sat)
(pop)`);
