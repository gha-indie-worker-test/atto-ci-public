"""Independent mutable local fact projection, not full index admission."""
import hashlib
import json
import sys
from index_declaration_projection_v1 import canonical, verify, bounded, require, strict_pairs, reject_constant

CASE = 'mutable_local_lineage'
SOURCE = 'fnc main(): int { let int x = 10; set x = x + x; return x; }\n'
DECLARATIONS = [['function','main/0','main',0,'top','int',False]]
CASES = {CASE: (SOURCE, DECLARATIONS)}
# Independently authored exact multiset. Local names, roles, access,
# mutability and repeated reads are not inferred from producer output.
EXPECTED = [
    ['local','main/0#x@0','main/0','x','int',None,True],
    ['ref','main/0','main/0#x@0','write'],
    ['ref','main/0','main/0#x@0','read'],
    ['ref','main/0','main/0#x@0','read'],
    ['ref','main/0','main/0#x@0','write'],
    ['ref','main/0','main/0#x@0','read'],
    ['flow','main/0','main/0#x@0','main/0#x@0','DERIVED_FROM'],
    ['flow','main/0','main/0#return','main/0#x@0','COPIED_FROM'],
]

def verify_local(producer, unit, source, facts):
    receipt = verify(producer, CASE, unit, source, facts, cases=CASES)
    records = [json.loads(line, object_pairs_hook=strict_pairs, parse_constant=reject_constant)
               for line in facts.decode('utf-8','strict').split('\n') if line.strip()]
    rich = producer in ('rs', 'java')
    sites = []
    projected = []
    for r in records[1:]:
        kind = r['kind']
        if kind == 'function':
            require(r.get('coverage') == ('full' if rich else 'partial'), 'unsupported completeness claim')
            if rich:
                require(r.get('gaps') == [] and r.get('rejected') is None, 'invalid full coverage metadata')
            continue
        if kind == 'site' and rich:
            require(set(r) == {'kind','id','fn','line','col','guard'}, 'unexpected site fields')
            require(r['fn'] == 'main/0' and r['guard'] is None, 'invalid site owner or guard')
            require(type(r['line']) is int and type(r['col']) is int, 'invalid site position types')
            sites.append(canonical([r['id'],r['line'],r['col']]))
            continue
        if kind == 'binding':
            require(r.get('role') == 'local', 'unexpected binding role')
            row = ['local'] + [r[k] for k in ('id','fn','name','type','param_index','mutable')]
        elif kind in ('ref','flow'):
            require('guard' in r and r['guard'] is None, 'unexpected guarded lineage')
            fields = ('fn','binding','access') if kind == 'ref' else ('fn','dst','src','rel')
            row = [kind] + [r[k] for k in fields]
        else:
            raise ValueError('unexpected fact kind in closed local fixture')
        projected.append(canonical(row))
    # Rust contextual set delegates to parse_simple_assign after consuming set;
    # its checked statement position is the target identifier, not the keyword.
    positions = [(1,19),(1,39),(1,50)] if producer == 'rs' else [(0,0)]*3
    expected_sites = [canonical([f'main/0/site/{i}',line,col]) for i,(line,col) in enumerate(positions)] if rich else []
    require(sorted(sites) == sorted(expected_sites), 'statement site inventory differs')
    actual = sorted(projected)
    require(actual == sorted(map(canonical, EXPECTED)), 'local lineage multiset differs')
    receipt.update(schema='atto-independent-mutable-local-receipt-v1',
                   local_rows=len(actual), site_rows=len(sites),
                   coverage_profile='full-with-sites' if rich else 'partial-no-sites',
                   local_projection_sha256=hashlib.sha256(canonical(actual).encode('ascii')).hexdigest(),
                   scope='closed mutable local binding/ref/flow projection; not ownership, guest or full index admission')
    return receipt

if __name__ == '__main__':
    if sys.argv[1:] == ['source']:
        sys.stdout.buffer.write(SOURCE.encode('utf-8'))
    elif len(sys.argv) == 6 and sys.argv[1] == 'verify':
        _,_,producer,unit,source,facts = sys.argv
        print(canonical(verify_local(producer,unit,bounded(source),bounded(facts))))
    else:
        raise ValueError('usage: source | verify PRODUCER UNIT SOURCE FACTS')
