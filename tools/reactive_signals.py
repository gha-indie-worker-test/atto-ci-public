"""Load independent guest cases from an exact atto-spec checkout."""
from pathlib import Path
import json
import subprocess
import sys

SPEC = 'a37ca67490aa21c9ea5ccad0811dcfed49fb30c8'
FAMILIES = ('main', 'switch', 'multi', 'diamond', 'branch', 'text', 'scope', 'loan', 'projection')


def read(root, name):
    path = 'conformance/' + name
    # Read the pinned blob, ignoring local edits and untracked files.
    return subprocess.check_output(
        ['git', '-C', str(root), 'show', SPEC + ':' + path], timeout=15
    ).decode('utf-8')


def cases(root):
    seen = set()
    for family in FAMILIES:
        prefix = '' if family == 'main' else family + '-'
        matrix = json.loads(read(root, 'reactive-' + prefix + 'variants-v1.json'))
        fixture = 'reactive-' + family + '.atto'
        if matrix['fixture'] != fixture:
            raise ValueError(fixture)
        base = read(root, fixture)
        for case in [{'id': 'base', 'result': 42}] + matrix['cases']:
            name = family + '/' + case['id']
            source = base
            for old, new in case.get('replace', []):
                if not old or source.count(old) != 1:
                    raise ValueError('ambiguous replacement in ' + name)
                source = source.replace(old, new, 1)
            reject = case.get('reject', False)
            if name in seen or type(reject) is not bool or reject == ('result' in case):
                raise ValueError(name)
            if not reject and type(case['result']) is not int:
                raise ValueError(name)
            seen.add(name)
            yield name, source, 'reject' if reject else case['result']
    if len(seen) != 150:
        raise ValueError('incomplete signal corpus')
    for op, label in [('+', 'addition'), ('*', 'multiplication')]:
        if base.count('n + 21') != 1:
            raise ValueError('projection fixture changed')
        yield 'overflow/' + label, base.replace('n + 21', 'n ' + op + ' 9223372036854775807'), 'overflow'


if __name__ == '__main__':
    inventory = list(cases(Path(sys.argv[1])))
    print(json.dumps([{'id': name, 'source': source, 'expected': expected}
                      for name, source, expected in inventory], ensure_ascii=False))
