"""Replay the bounded-integer region proof and require actual mutation failures."""
import hashlib
import pathlib
import subprocess
import sys


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def main():
    source = pathlib.Path(sys.argv[1]).read_bytes()
    blob = hashlib.sha1(b'blob ' + str(len(source)).encode() + b'\0' + source).hexdigest()
    require(blob == 'ce016efe1d3588b167590bd9a9b965d4c59a9851', 'wrong proof blob')
    model = source.decode('utf-8')
    expected = ['unsat'] * 3 + ['sat'] * 5

    def run(text):
        result = subprocess.run(['z3', '-in', '-smt2'], input=text, text=True,
                                capture_output=True, timeout=30)
        require(result.returncode == 0 and not result.stderr.strip(), 'solver error')
        verdicts = result.stdout.splitlines()
        require(len(verdicts) == 8 and all(v in ('sat', 'unsat') for v in verdicts),
                'unexpected solver transcript')
        return verdicts

    require(run(model) == expected, 'baseline proof mismatch')
    mutants = [
        ('root-alias', '(ite same (and (= a b) (= na nb)) (disjoint a na b nb))',
         '(ite same (and (= a b) (= na nb)) true)', 1),
        ('missing-bounds', '(and (contained na oa la) (contained nb ob lb))',
         '(contained nb ob lb)', 0),
        ('write-alias', '(or (and (not wa) (not wb)) (not same) (disjoint oa la ob lb))',
         'true', 1),
    ]
    for name, old, new, index in mutants:
        require(model.count(old) == 1, 'mutation anchor mismatch: ' + name)
        require(run(model.replace(old, new))[index] == 'sat', 'surviving mutant: ' + name)
    print('REGION_IDENTITY_PASS unsat=3 sat=5 mutants=3')


if __name__ == '__main__':
    main()
