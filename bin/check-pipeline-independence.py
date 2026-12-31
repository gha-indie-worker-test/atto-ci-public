"""Run unshare -Urn python3 bin/check-pipeline-independence.py ../atto-spec ../atto-source.js

Use trusted clones at SPEC and JS below. The caller supplies isolation. This probe
compares fresh roots and stripped environments, not access traces or warm caches.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

SPEC = 'c1fca7bdcb23fff761af2597699c11b756dfa809'
JS = '92686db88d45619940068456142fb9277c4851c2'
LEDGER = Path(__file__).resolve().parents[1] / 'contracts/functional-pipelines-v1/ledger.json'
REJECT = {
    'reject-return-type.atto': 'E_TYPE',
    'reject-unterminated-body.atto': 'E_PARSE',
    'reject-ambiguous-mixed-direction.atto': 'E_MIXED_PIPE',
    'reject-reverse-mixed-unparenthesized.atto': 'E_MIXED_PIPE',
}


def git(repo, *args):
    return subprocess.check_output(['git', '--no-replace-objects', '-C', repo, *args], timeout=10)


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def observe(node, compiler, source, case, advisory):
    with tempfile.TemporaryDirectory() as root:
        env = {'HOME': root, 'PATH': os.defpath}
        if advisory:
            env.update(OPENAI_BASE_URL='http://127.0.0.1:1', ATTO_MCP_SERVER='missing')
        Path(root, 'input.atto').write_bytes(source)
        out = Path(root, 'out.mjs')

        def run(*args):
            return subprocess.run([node, *args], cwd=root, env=env, capture_output=True,
                                  stdin=subprocess.DEVNULL, timeout=5)

        result = run(str(compiler), '--functional-source', 'input.atto', '--out=' + str(out))
        name = Path(case['file']).name
        row = dict(status=result.returncode, stderr=result.stderr.decode(), guest_executed=False)
        require(not result.stdout, name)
        if case['kind'] == 'negative':
            require(result.returncode == 1 and result.stderr == (REJECT[name] + '\n').encode()
                    and set(os.listdir(root)) == {'input.atto'}, (name, row))
        else:
            require(result.returncode == 0 and not result.stderr and out.is_file(), (name, row))
            row['artifact_sha256'] = hashlib.sha256(out.read_bytes()).hexdigest()
            guest = run('--input-type=module', '-e',
                        'import {main} from "./out.mjs"; process.stdout.write(String(main()))')
            require(guest.returncode == 0 and not guest.stderr and
                    guest.stdout == str(case['expected_main_value']).encode(), (name, guest))
            row.update(guest_executed=True, main=int(guest.stdout))
        return row


def main(spec, js):
    ledger = json.loads(LEDGER.read_text())
    cases = ledger['cases']
    require(len(cases) == len({c['file'] for c in cases}) == 8, 'incomplete ledger')
    require(sum(c['kind'] == 'positive' for c in cases) == 4, 'positive count')
    require({Path(c['file']).name for c in cases if c['kind'] == 'negative'} == REJECT.keys(),
            'negative inventory')
    require(git(js, 'rev-parse', 'HEAD').decode().strip() == JS and
            not git(js, 'status', '--porcelain'), 'need clean pinned JS checkout')
    compiler = Path(js).resolve() / 'bin/atto-jsc.mjs'
    rows = []
    for case in cases:
        ref = SPEC + ':' + case['file']
        require(git(spec, 'rev-parse', ref).decode().strip() == case['blob_sha'], ref)
        source = git(spec, 'show', ref)
        a, b = [observe(shutil.which('node'), compiler, source, case, flag) for flag in (False, True)]
        require(a == b, (ref, a, b))
        rows.append(dict(file=case['file'], blob=case['blob_sha'], **a))
    print(json.dumps(dict(spec=SPEC, js=JS, node=subprocess.check_output(['node', '-v']).decode().strip(),
                          profile='functional-source', runs_per_case=2, cases=rows,
                          network_isolation='not_verified', cache_variation='not_executed'), indent=2))


if __name__ == '__main__':
    main(*sys.argv[1:])
