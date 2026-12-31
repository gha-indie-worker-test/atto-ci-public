"""Independent straight-line body projection, not a whole-program verifier."""
import hashlib
import json
import sys
from index_declaration_projection_v1 import canonical, verify, bounded, require, strict_pairs, reject_constant

CASE = 'scalar_body_order'
SOURCE = "fnc subtract(int a, int b): int { return a - b; }\nfnc relay(int x, int y): int { return subtract(y, x + y + x); }\nfnc main(): int { return relay(3, 8); }\n"
DECLARATIONS = json.loads("[[\"function\",\"subtract/2\",\"subtract\",2,\"top\",\"int\",false],[\"function\",\"relay/2\",\"relay\",2,\"top\",\"int\",false],[\"function\",\"main/0\",\"main\",0,\"top\",\"int\",false],[\"param\",\"subtract/2#a@0\",\"subtract/2\",\"a\",\"int\",0,false],[\"param\",\"subtract/2#b@0\",\"subtract/2\",\"b\",\"int\",1,false],[\"param\",\"relay/2#x@0\",\"relay/2\",\"x\",\"int\",0,false],[\"param\",\"relay/2#y@0\",\"relay/2\",\"y\",\"int\",1,false]]")
BODY = json.loads("[[\"ref\",\"subtract/2\",\"subtract/2#a@0\",\"read\"],[\"ref\",\"subtract/2\",\"subtract/2#b@0\",\"read\"],[\"ref\",\"relay/2\",\"relay/2#y@0\",\"read\"],[\"ref\",\"relay/2\",\"relay/2#x@0\",\"read\"],[\"ref\",\"relay/2\",\"relay/2#y@0\",\"read\"],[\"ref\",\"relay/2\",\"relay/2#x@0\",\"read\"],[\"call\",\"relay/2\",\"subtract/2\",\"call\",\"EXACT\",[[[\"relay/2#y@0\"],true],[[\"relay/2#x@0\",\"relay/2#y@0\"],false]]],[\"call\",\"main/0\",\"relay/2\",\"call\",\"EXACT\",[[[],false],[[],false]]],[\"flow\",\"subtract/2\",\"subtract/2#return\",\"subtract/2#a@0\",\"DERIVED_FROM\"],[\"flow\",\"subtract/2\",\"subtract/2#return\",\"subtract/2#b@0\",\"DERIVED_FROM\"],[\"flow\",\"relay/2\",\"subtract/2#param0\",\"relay/2#y@0\",\"PASSED_AS\"],[\"flow\",\"relay/2\",\"subtract/2#param1\",\"relay/2#x@0\",\"PASSED_DERIVED\"],[\"flow\",\"relay/2\",\"subtract/2#param1\",\"relay/2#y@0\",\"PASSED_DERIVED\"],[\"flow\",\"relay/2\",\"relay/2#return\",\"subtract/2#return\",\"RETURNED_FROM\"],[\"flow\",\"main/0\",\"main/0#return\",\"relay/2#return\",\"RETURNED_FROM\"]]")
BODY_CASES = {CASE: (SOURCE, DECLARATIONS)}

def verify_body(producer, unit, source, facts):
    receipt = verify(producer, CASE, unit, source, facts, cases=BODY_CASES)
    records = [json.loads(line, object_pairs_hook=strict_pairs, parse_constant=reject_constant)
               for line in facts.decode('utf-8','strict').split('\n') if line.strip()]
    projected=[]
    for r in records[1:]:
        k=r['kind']
        if k not in ('ref','call','flow'):
            continue
        require('guard' in r and r['guard'] is None, 'unexpected guarded body evidence')
        if k=='ref':
            row=[k,r['fn'],r['binding'],r['access']]
        elif k=='flow':
            row=[k,r['fn'],r['dst'],r['src'],r['rel']]
        else:
            args=r['args']
            require(type(args) is list and all(type(a) is dict and set(a)=={'reads','direct'} for a in args),'invalid call arguments')
            row=[k,r['fn'],r['callee'],r['call_kind'],r['certainty'],[[a['reads'],a['direct']] for a in args]]
        projected.append(canonical(row))
    require(sorted(projected)==sorted(map(canonical,BODY)), 'body reference/call/flow multiset differs')
    receipt['schema']='atto-independent-scalar-body-receipt-v1'
    receipt['body_rows']=len(projected)
    receipt['body_projection_sha256']=hashlib.sha256(canonical(sorted(projected)).encode('ascii')).hexdigest()
    receipt['scope']='one closed straight-line scalar ref/call/flow projection; not complete semantic facts, effects or guest behavior'
    return receipt

if __name__=='__main__':
    if sys.argv[1:]==['source']:
        sys.stdout.buffer.write(SOURCE.encode('utf-8'))
    elif len(sys.argv)==6 and sys.argv[1]=='verify':
        _,_,producer,unit,source,facts=sys.argv
        print(canonical(verify_body(producer,unit,bounded(source),bounded(facts))))
    else:
        raise ValueError('usage: source | verify PRODUCER UNIT SOURCE FACTS')
