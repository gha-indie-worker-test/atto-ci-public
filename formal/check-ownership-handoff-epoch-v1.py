"""Check exact verdicts and mutation sensitivity of the abstract epoch model."""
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
    require(blob == '81391669389a63cf9f802df0b2669c7db774e380', 'unexpected model blob')
    text = source.decode('utf-8')
    expected = ['unsat'] * 6 + ['sat'] * 4

    def run(model):
        p = subprocess.run(['z3', '-in', '-smt2'], input=model, text=True, capture_output=True, timeout=60)
        require(p.returncode == 0 and not p.stderr.strip(), 'solver error: ' + p.stderr)
        verdicts = p.stdout.splitlines()
        require(len(verdicts) == len(expected) and all(v in ('sat', 'unsat') for v in verdicts), 'invalid solver transcript')
        return verdicts

    require(run(text) == expected, 'baseline mismatch')
    mutants = [
        ('live-loan', '(not pending) (not live) (bvult epoch max)))', '(not pending) (bvult epoch max)))', 0),
        ('stale-ticket', '(bvult epoch max) (= ticket (bvadd epoch one))))', '(bvult epoch max)))', 3),
        ('saturation', '(not pending) (not live) (bvult epoch max)))', '(not pending) (not live)))', 5),
    ]
    for name, old, new, index in mutants:
        require(text.count(old) == 1, 'mutation anchor changed: ' + name)
        require(run(text.replace(old, new))[index] == 'sat', 'surviving mutant: ' + name)
    print('HANDOFF_EPOCH_PASS unsat=6 sat=4 mutants=3')


if __name__ == '__main__':
    main()
