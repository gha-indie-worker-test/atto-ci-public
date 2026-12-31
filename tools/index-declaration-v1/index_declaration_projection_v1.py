"""Independent, scoped declaration oracle for public compiler conformance."""
import hashlib
import json
import sys
from pathlib import Path

MAX_BYTES = 16 * 1024 * 1024
PRODUCERS = ('rs', 'java', 'llvm', 'js', 'net', 'cranelift', 'forge')
CASES = {
    'main_literal': ('fnc main(): int { return 42; }\n', [['function','main/0','main',0,'top','int',False]]),
    'main_arithmetic': ('fnc main(): int { return (2 + 3) * 4; }\n', [['function','main/0','main',0,'top','int',False]]),
    'int_order': ('fnc choose(int first, int second): int { return first - second; }\nfnc main(): int { return choose(42, 21); }\n', [['function','choose/2','choose',2,'top','int',False],['function','main/0','main',0,'top','int',False],['param','choose/2#first@0','choose/2','first','int',0,False],['param','choose/2#second@0','choose/2','second','int',1,False]]),
    'scalar_chain': ('fnc increment(int input): int { return input + 1; }\nfnc twice(int input): int { return input + input; }\nfnc main(): int { return twice(increment(10)); }\n', [['function','increment/1','increment',1,'top','int',False],['function','twice/1','twice',1,'top','int',False],['function','main/0','main',0,'top','int',False],['param','increment/1#input@0','increment/1','input','int',0,False],['param','twice/1#input@0','twice/1','input','int',0,False]]),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def strict_pairs(pairs):
    obj = {}
    for k, v in pairs:
        require(k not in obj, 'duplicate JSON key')
        obj[k] = v
    return obj


def reject_constant(value):
    raise ValueError('non-JSON numeric constant: ' + value)


def canonical(value):
    return json.dumps(value, ensure_ascii=True, separators=(',', ':'), allow_nan=False)


def bounded(path):
    with Path(path).open('rb') as f:
        value = f.read(MAX_BYTES + 1)
    require(len(value) <= MAX_BYTES, 'input exceeds byte budget')
    return value


def valid_unit(unit):
    if type(unit) is not str or not unit:
        return False
    try:
        unit.encode('utf-8', 'strict')
    except UnicodeError:
        return False
    return (all(p not in ('', '.', '..') for p in unit.split('/')) and
            all(not (ord(c) <= 31 or 127 <= ord(c) <= 159 or c in ':\\') for c in unit))


def verify(producer, case, unit, source, facts, *, cases=CASES):
    require(valid_unit(unit), 'invalid logical unit identity')
    require(producer in PRODUCERS and case in cases, 'unknown producer or fixture')
    expected_source, expected_rows = cases[case]
    require(source == expected_source.encode('utf-8'), 'fixture bytes differ')
    require(0 < len(facts) <= MAX_BYTES, 'empty or oversized facts')
    require(facts.endswith(b'\n'), 'missing JSONL terminator')
    lines = facts.decode('utf-8', 'strict')[:-1].split('\n')
    require(all(line.strip() for line in lines), 'blank JSONL record')
    records = [json.loads(line, object_pairs_hook=strict_pairs, parse_constant=reject_constant) for line in lines]
    require(records and all(type(r) is dict for r in records), 'invalid fact records')
    header = records[0]
    source_hash = hashlib.sha256(source).hexdigest()
    for key, value in {'kind':'unit','schema':'atto-index-facts-v1','unit':unit,'compiler':'atto-source.'+producer,'source_sha256':source_hash,'outcome':'accepted','diagnostic':None}.items():
        require(key in header and type(header[key]) is type(value) and header[key] == value, 'header mismatch: '+key)
    require(type(header.get('compiler_version')) is str and bool(header['compiler_version'].strip()), 'missing compiler version')
    rows = []
    for r in records[1:]:
        kind = r.get('kind')
        require(type(kind) is str and kind != 'unit', 'invalid or duplicate unit record')
        if kind == 'function':
            require(r.get('rejected') is None, 'rejected function in accepted declaration inventory')
            rows.append(['function'] + [r[k] for k in ('id','qname','arity','owner','ret','suspends')])
        elif kind == 'binding' and r.get('role') == 'param':
            rows.append(['param'] + [r[k] for k in ('id','fn','name','type','param_index','mutable')])
    actual = sorted(map(canonical, rows))
    expected = sorted(map(canonical, expected_rows))
    require(actual == expected, 'declaration inventory differs from independent oracle')
    return {'schema':'atto-independent-declaration-receipt-v1','producer':producer,'case':case,'unit':unit,'source_sha256':source_hash,'facts_sha256':hashlib.sha256(facts).hexdigest(),'projection_sha256':hashlib.sha256(canonical(actual).encode('ascii')).hexdigest(),'declaration_rows':len(rows),'scope':'declaration projection only; no body, guest, provenance or full index admission claim'}


def main():
    if len(sys.argv) == 3 and sys.argv[1] == 'source':
        sys.stdout.buffer.write(CASES[sys.argv[2]][0].encode('utf-8'))
    elif len(sys.argv) == 7 and sys.argv[1] == 'verify':
        _, _, producer, case, unit, source, facts = sys.argv
        print(canonical(verify(producer, case, unit, bounded(source), bounded(facts))))
    else:
        raise ValueError('usage: source CASE | verify PRODUCER CASE UNIT SOURCE FACTS')


if __name__ == '__main__':
    main()
