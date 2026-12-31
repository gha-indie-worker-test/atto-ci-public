"""Advisory MCP client. See pipeline-coach.md for the JSON-lines protocol."""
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
RULE = 'language/callable-body-styles-v1.md'
KEY = 'functional-pipelines.v1.grouping'
PROFILE = 'atto-source.js/functional-source'
DIAGNOSTICS = set("""E_ARITY E_AST E_CALLEE E_CYCLE E_DEPTH E_DUP_FUNCTION E_DUP_LOCAL
E_DUP_PARAM E_EFFECT_CALL E_ENTRY E_LEX E_LIMIT E_LITERAL E_MIXED_PIPE E_NAME E_NODE_LIMIT
E_OUTPUT_LIMIT E_OVERFLOW E_PARSE E_PATTERN E_PATTERN_SHAPE E_PERMISSION E_SOURCE E_STDIO
E_SYMBOL E_TOKEN_LIMIT E_TYPE E_UNSUPPORTED E_UNSUPPORTED_TUPLE_VALUE""".split())


def git(repo, *args):
    return subprocess.check_output(['git', '--no-replace-objects', '-C', repo, *args], timeout=10)


def retrieve(server, spec):
    ref = SPEC + ':' + RULE
    lines = git(spec, 'show', ref).decode().splitlines()
    evidence = dict(repository='atto-lang/atto-spec', revision=SPEC, path=RULE,
                    blob=git(spec, 'rev-parse', ref).decode().strip(),
                    lines=[150, 172], text='\n'.join(lines[149:172]))
    if evidence["blob"] != "7090ea3fdd80fc9592f48a3b300624af31280eb2" or len(lines) < 172:
        raise ValueError("unexpected specification source")
    data = json.dumps(evidence)
    requests = [
        dict(id=1, method='initialize', params=dict(protocolVersion='2025-11-25',
             capabilities={}, clientInfo=dict(name='pipeline-coach', version='1'))),
        dict(method='notifications/initialized'),
        dict(id=2, method='tools/call', params=dict(name='lookup_fact', arguments=dict(id=KEY)))
    ]
    wire = ''.join(json.dumps(dict(jsonrpc='2.0', **r)) + '\n' for r in requests)
    with tempfile.TemporaryDirectory() as root:
        index = Path(root, 'facts.json')
        index.write_text(json.dumps({KEY: data}))
        response = subprocess.run([server, index], input=wire, text=True, capture_output=True,
                                  check=True, timeout=5, env={'HOME': root})
    init, reply = map(json.loads, response.stdout.splitlines())
    if (init.get('id') != 1 or init['result']['protocolVersion'] != '2025-11-25'
            or reply != dict(jsonrpc='2.0', id=2, result=dict(isError=False,
                             content=[dict(type='text', text=data)]))):
        raise ValueError('invalid MCP evidence')
    return json.loads(reply['result']['content'][0]['text'])


def check(js, source):
    if not isinstance(source, str) or not 0 < len(source.encode()) <= 16384:
        raise ValueError('expected 1..16384 UTF-8 bytes')
    if git(js, 'rev-parse', 'HEAD').decode().strip() != JS or git(js, 'status', '--porcelain'):
        raise ValueError('expected clean pinned JS checkout')
    with tempfile.TemporaryDirectory() as root:
        Path(root, 'candidate.atto').write_bytes(source.encode())
        proc = subprocess.run([shutil.which('node'), Path(js).resolve() / 'bin/atto-jsc.mjs',
                               '--functional-source', '--check', 'candidate.atto'],
                              cwd=root, stdin=subprocess.DEVNULL, capture_output=True,
                              env={'HOME': root, 'PATH': os.defpath}, timeout=5)
    code = proc.stderr.decode().removesuffix('\n')
    if (proc.returncode, proc.stdout, proc.stderr) == (0, b'OK\n', b''):
        status = 'check_passed'
    elif (proc.returncode == 1 and not proc.stdout and code in DIAGNOSTICS
          and proc.stderr == (code + '\n').encode()):
        status = 'rejected'
    else:
        raise RuntimeError('unexpected compiler result')
    return dict(status=status, profile=PROFILE, revision=JS, guest_executed=False,
                source_sha256=hashlib.sha256(source.encode()).hexdigest(),
                exit_status=proc.returncode, stdout=proc.stdout.decode(), stderr=proc.stderr.decode())


def main(server, spec, js):
    print(json.dumps(dict(rule=retrieve(server, spec), profile=PROFILE, attempts=3)), flush=True)
    seen = set()
    for attempt in range(1, 4):
        line = sys.stdin.buffer.readline(65537)
        if not line or len(line) > 65536:
            raise ValueError('missing or oversized candidate')
        source = json.loads(line.decode())
        if not isinstance(source, str) or source in seen:
            raise ValueError('expected a new source string')
        seen.add(source)
        report = check(js, source)
        print(json.dumps(dict(report, attempt=attempt)), flush=True)
        if report['status'] == 'check_passed':
            return 0
    return 1


if __name__ == '__main__':
    try:
        sys.exit(main(*sys.argv[1:]))
    except Exception as error:
        print(json.dumps(dict(status='inconclusive', reason=str(error))), file=sys.stderr)
        sys.exit(2)
