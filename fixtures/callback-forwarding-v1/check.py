"""Expand independent positive/negative Atto inputs for backend runners."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXPECTED = {
    'minimum': (42, 'ANNOTATION'), 'maximum': (42, 'ANNOTATION'),
    'weaker-outer': (42, 'ANNOTATION'), 'alias': (42, 'MAX'),
    'missing': (42, 'MIN'), 'cycle': (42, 'PROFILE'),
    'middle': (42, 'ANNOTATION'), 'back-edge': (2, 'MAX'),
    'skipped': (7, 'MIN'), 'order-edge': (42, 'ORDER'),
    'order-body': (42, 'ORDER'), 'same-target': (42, 'PROFILE'),
    'outcome-contract': (38, 'PROFILE'), 'outcome-double': (38, 'GROUP'),
    'outcome-none': (10, 'GROUP'),
    'outer-init': (42, 'ANNOTATION'),
    'inner-init': (42, 'ORDER'),
    'early-return': (42, 'ORDER'),
    'mutable-init': (42, 'ANNOTATION'),
    'inner-repeat': (42, 'MAX'),
}


def unique(fields):
    result = dict(fields)
    if len(result) != len(fields):
        raise ValueError('duplicate JSON property')
    return result


def cases(raw):
    data = json.loads(raw, object_pairs_hook=unique)
    if (set(data) != {'pairs', 'schema', 'status'}
            or data['schema'] != 'atto.callback-forwarding.v1'
            or data['status'] != 'UNQUALIFIED'):
        raise ValueError('invalid metadata or qualification claim')
    seen = set()
    rows = []
    for p in data['pairs']:
        key = p['id']
        if key not in EXPECTED or key in seen:
            raise ValueError('unknown or repeated pair')
        seen.add(key)
        value, suffix = EXPECTED[key]
        code = 'E_CALLBACK_' + suffix
        if (set(p) != {'id', 'source', 'replace', 'withText', 'expected', 'diagnostic'}
                or type(p['expected']) is not int or p['expected'] != value
                or p['diagnostic'] != code):
            raise ValueError(f'{key}: unexpected oracle')
        src, old, new = p['source'], p['replace'], p['withText']
        if not old or src.count(old) != 1 or old == new or 'pub fnc main()' not in src:
            raise ValueError(f'{key}: ambiguous or ineffective control')
        for kind, text, oracle in [('accept', src, value),
                                   ('reject', src.replace(old, new), code)]:
            name = f'{key}-{kind}.atto'
            digest = hashlib.sha256(text.encode()).hexdigest()
            rows.append((dict(file=name, kind=kind, expected=oracle, sha256=digest), text))
    if seen != set(EXPECTED):
        raise ValueError('missing required pair')
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--emit', type=Path, help='create a new case directory')
    args = parser.parse_args()
    rows = cases((ROOT / 'pairs.json').read_bytes())
    if args.emit:
        args.emit.mkdir()
        for info, text in rows:
            (args.emit / info['file']).write_bytes(text.encode())
        (args.emit / 'manifest.json').write_text(
            json.dumps([i for i, _ in rows], indent=2) + '\n', encoding='utf-8')
    print(f'{len(rows)} case definitions validated. Guest execution UNQUALIFIED.')


if __name__ == '__main__':
    main()
