#!/usr/bin/env python3
"""Run the demo runners against fake guests and compilers.

Each rejected fake here was accepted by an earlier version of the runner.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest

HERE = Path(__file__).resolve().parent
FIXTURES = HERE.parents[1] / "fixtures"
TCP = FIXTURES / "hosted-affine-tcp-v1"
sys.path.insert(0, str(HERE))
import harness

SHA = "a" * 40

TCP_GUEST = """
import os, signal, socket, sys
mode = os.environ.get('FAKE', '')
args = sys.argv[1:]
if mode != 'ignores-carriers' and '--carriers' in args and args[args.index('--carriers') + 1] == '0':
    sys.exit('Atto native source launcher: invalid carrier count')
if not any(a.startswith('--allow-net-listen') for a in args):
    if mode == 'crashes': os.kill(os.getpid(), signal.SIGSEGV)
    if mode == 'other-error': sys.exit('out of memory')
    sys.exit('source root failed')
server = socket.create_server(('127.0.0.1', 0))
print(server.getsockname()[1], flush=True)
peer, _ = server.accept()
peer.sendall(bytes([0, 255, 13, 10]))
data = b''
while True:
    chunk = peer.recv(64)
    if not chunk: break
    data += chunk
peer.sendall(bytes(len(data)) if mode == 'wrong-echo' else data)
peer.close()
"""

HTTP_GUEST = """
import http.server, os, signal, sys
mode = os.environ.get('FAKE', '')
if sys.argv[3] == '0': sys.exit('actors/carriers must be positive')
class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def reply(self, actor, body):
        self.send_response(200)
        self.send_header('X-Actor-Mode', actor)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self): self.reply('shared', b'hello from shared actor')
    def do_POST(self): self.reply('isolated', self.rfile.read(int(self.headers['Content-Length'])))
    def log_message(self, *_): pass
if mode != 'no-handler': signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
print(server.server_port, flush=True)
server.serve_forever()
"""

PROXY_GUEST = """
import http.client, http.server, os, signal, sys
if sys.argv[3] == '0': sys.exit('actors/carriers must be positive')
class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        origin = http.client.HTTPConnection('127.0.0.1', 18081)
        origin.request('GET', self.path)
        body = origin.getresponse().read()
        origin.close()
        self.send_response(200)
        for name, value in (('Content-Type', 'application/octet-stream'), ('Cache-Control', 'no-store'),
                            ('X-Content-Type-Options', 'nosniff'), ('Content-Length', str(len(body)))):
            self.send_header(name, value)
        if os.environ.get('FAKE') == 'closes': self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *_): pass
signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
http.server.ThreadingHTTPServer(('127.0.0.1', 18080), Handler).serve_forever()
"""

WIRE = """
import http.server, socket, threading, time
PAYLOAD, hits, lock = b'payload', [], threading.Lock()
class Origin(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        with lock: hits.append((self.path, None, self.client_address))
        self.send_response(200)
        self.send_header('Content-Length', str(len(PAYLOAD)))
        self.end_headers()
        self.wfile.write(PAYLOAD)
    def log_message(self, *_): pass
def readiness(guest):
    for _ in range(200):
        try: return socket.create_connection(('127.0.0.1', 18080), 1).close()
        except OSError: time.sleep(.05)
    raise RuntimeError('proxy did not start')
def stop_guest(guest):
    guest.terminate()
    guest.wait(5)
def wait_origin_retired(): return True
"""

# Imitates the Cranelift command: diagnostic on stderr, object on stdout.
COMPILER = """
import json, os, pathlib, sys
mode, source = os.environ.get('FAKE', ''), pathlib.Path(sys.argv[-1])
expected = json.loads((source.parents[1] / 'expected-diagnostics.json').read_text())['negative']
negative = source.parent.name == 'negative'
if mode == 'rejects-all': sys.exit('unsupported')
if negative and mode != 'accepts-all':
    if mode == 'publishes': print('object', flush=True)
    sys.exit('E_SYNTAX: unsupported' if mode == 'wrong-reason' else expected[source.name]['cranelift'])
print('object')
"""


class Fakes(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()

    def executable(self, name, source):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"#!{sys.executable}\n{textwrap.dedent(source)}")
        path.chmod(0o755)
        return path

    def repository(self, name, files):
        root = self.root / name
        for path, text in files.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text(text)
        git = ["git", "-C", str(root), "-c", "user.name=test", "-c", "user.email=test@invalid",
               "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"]
        subprocess.run(["git", "init", "-q", str(root)], check=True)
        subprocess.run([*git, "add", "-A"], check=True)
        subprocess.run([*git, "commit", "-q", "-m", "fixture"], check=True)
        head = subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True)
        return root, head.stdout.strip()

    def script(self, path, *args, mode="", **env):
        return subprocess.run([sys.executable, "-B", str(path), *map(str, args)], capture_output=True, text=True,
                              env=dict(os.environ, FAKE=mode, **env), timeout=120)

    def passes(self, result):
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def fails(self, result, text):
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(text, result.stderr)
        self.assertNotIn("PASS", result.stdout)

    # Carrier counts

    def test_launch_passes_the_count_the_way_each_backend_reads_it(self):
        os.environ[harness.CARRIER_VARIABLE] = "9"
        self.addCleanup(os.environ.pop, harness.CARRIER_VARIABLE, None)
        for backend in ("llvm", "cranelift"):
            command, env, record = harness.launch(backend, "cli", "g", 1)
            self.assertEqual(command, ["g", "--carriers", "1"])
            self.assertNotIn(harness.CARRIER_VARIABLE, env)
            self.assertEqual(record, {"requested": 1, "passed_as": "--carriers 1"})
            self.assertEqual(harness.launch(backend, "http", "g", 4, ["--allow-net=x"], 8)[0],
                             ["g", "0", "8", "4", "--allow-net=x"])
        command, env, _ = harness.launch("net", "http", "g", 4)
        self.assertEqual((command, env[harness.CARRIER_VARIABLE]), (["g"], "4"))
        with self.assertRaises(harness.CheckFailed):
            harness.launch("llvm", "cli", "g", 1, ["--carriers", "4"])

    def test_graph_benchmark_passes_carriers_and_measures_only_the_guest(self):
        demo, head = self.repository("graph", {
            "tests/guest_probe.py": "def verify(out): return {'guest_arguments': out.split()}\n"})
        guest = self.executable("guest", """
            import sys
            if sys.argv[1:] == ['--carriers', '0']: sys.exit('invalid carrier count')
            print(*sys.argv[1:])
            """)
        options = ["--backend", "llvm", "--compiler-commit", SHA, "--demo-root", demo, "--demo-commit", head]
        for count in (1, 4):
            report = json.loads(self.passes(self.script(HERE / "benchmark-graph.py", *options, "--carriers", count, guest)))
            self.assertEqual(report["guest_arguments"], ["--carriers", str(count)])
            self.assertEqual(report["carriers"]["requested"], count)
            self.assertIn("guest_peak_rss_kib", report)
        ignores = self.executable("ignores", "print('ok')")
        self.fails(self.script(HERE / "benchmark-graph.py", *options, "--carriers", 1, ignores),
                   "does not read the llvm carrier setting")
        self.fails(self.script(HERE / "benchmark-graph.py", *options[:2], "--compiler-commit", "main", *options[4:],
                               "--carriers", 1, guest), "invalid commit_id value")

    def test_peak_rss_excludes_earlier_children(self):
        harness.run([sys.executable, "-c", "x = bytearray(200 * 1024 * 1024)"], 30)
        small = harness.run(["/bin/sh", "-c", ":"], 30).peak_rss_kib
        self.assertTrue(small is None or small < 100 * 1024, small)
        large = harness.run([sys.executable, "-c", "x = bytearray(b'x') * (200 * 1024 * 1024)"], 30).peak_rss_kib
        self.assertGreater(large, 190 * 1024)

    # TCP replay

    def replay(self, mode, **env):
        guest = self.executable("tcp", TCP_GUEST)
        return self.script(TCP / "replay.py", "--backend", "llvm", "--carriers", 4, guest, mode=mode, **env)

    def test_tcp_replay(self):
        self.assertIn("carriers=4 passed as --carriers 4", self.passes(self.replay("")))
        self.fails(self.replay("ignores-carriers"), "does not read the llvm carrier setting")
        self.fails(self.replay("crashes"), "not a permission denial: exit -11")
        self.fails(self.replay("other-error"), "not a permission denial")
        self.fails(self.replay("wrong-echo"), "echo differs")
        self.fails(self.replay("wrong-echo", PYTHONOPTIMIZE="1"), "echo differs")

    def test_denial_uses_each_runtime_message(self):
        def result(code, stderr, stdout=b""):
            return harness.Result(code, stdout, stderr, 0, False, None)
        self.assertTrue(harness.require_denied_listener("net", result(2, b"Source listener was not granted\n")))
        self.assertFalse(harness.require_denied_listener("llvm", result(1, b"source root failed\n")))
        for backend, bad in (("net", result(2, b"other")), ("net", result(134, b"Source listener was not granted")),
                             ("llvm", result(1, b"source root failed: out of memory")),
                             ("llvm", result(1, b"source root failed", b"8080\n"))):
            with self.assertRaises(harness.CheckFailed):
                harness.require_denied_listener(backend, bad)

    def test_runners_do_not_use_assert(self):
        for path in (*HERE.glob("*.py"), *FIXTURES.glob("hosted-*/*.py")):
            if path.name != Path(__file__).name:
                self.assertNotRegex(path.read_text(), r"(?m)^\s*assert\b", path.name)

    # Ownership negatives

    def test_negatives(self):
        compiler = self.executable("compiler", COMPILER)
        def negatives(mode):
            return self.script(TCP / "negatives.py", "--backend", "cranelift", compiler, mode=mode)
        self.assertIn("PASS backend=cranelift negatives=4 controls=4", self.passes(negatives("")))
        self.fails(negatives("rejects-all"), "control closed-bytes.atto did not compile")
        self.fails(negatives("accepts-all"), "negative closed-bytes.atto: exit 0")
        self.fails(negatives("wrong-reason"), "unexpected diagnostic")
        self.fails(negatives("publishes"), "published an artifact")

    # Shutdown

    def test_one_sigterm_rule(self):
        harness.require_orderly_stop("llvm", 0)
        harness.require_orderly_stop("net", 0)
        harness.require_orderly_stop("net", 143)
        for backend, code in (("llvm", -15), ("net", -15), ("cranelift", 143), ("net", 1)):
            with self.assertRaises(harness.CheckFailed):
                harness.require_orderly_stop(backend, code)

    def test_spin_benchmark_rejects_a_guest_killed_by_sigterm(self):
        guest = self.executable("http", HTTP_GUEST)
        def spin(mode):
            return self.script(HERE / "benchmark-spin-mixed.py", "--backend", "llvm", "--compiler-commit", SHA,
                               "--demo-commit", SHA, "--carriers", 1, "--requests", 8, "--warmup", 1, guest,
                               "--allow-net-listen=127.0.0.1:0", mode=mode)
        report = json.loads(self.passes(spin("")))
        self.assertEqual(report["command"][1:4], ["0", "256", "1"])
        self.assertEqual((report["guest_exit"], report["carriers"]["requested"]), (0, 1))
        self.fails(spin("no-handler"), "did not stop in an orderly way: exit -15")

    def test_pingora_persistent_mode_rejects_reconnects(self):
        demo, head = self.repository("pingora", {"tests/wire.py": WIRE, "guest/v0/main.atto": "\n"})
        guest = self.executable("proxy", PROXY_GUEST)
        def pingora(mode):
            return self.script(HERE / "benchmark-pingora.py", "--backend", "llvm", "--compiler-commit", SHA,
                               "--demo-root", demo, "--demo-commit", head, "--carriers", 1, "--clients", 2,
                               "--requests-per-client", 4, guest, mode=mode)
        self.assertEqual(json.loads(self.passes(pingora("")))["requests"], 8)
        self.fails(pingora("closes"), "proxy closed or replaced the persistent connection")

    # Timeouts

    def test_timeout_kills_a_grandchild_in_its_own_process_group(self):
        pid_file = self.root / "pid"
        child = ("import os,subprocess,sys,time\n"
                 "p = subprocess.Popen(['sleep', '60'], preexec_fn=os.setpgrp)\n"
                 "open(sys.argv[1], 'w').write(str(p.pid)); print('partial', flush=True); p.wait()\n")
        result = harness.run([sys.executable, "-c", child, pid_file], 3)
        self.assertTrue(result.timed_out)
        self.assertEqual(result.stdout, b"partial\n")
        self.assertGone(int(pid_file.read_text()))

    def assertGone(self, pid):
        for _ in range(100):
            state = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
            if not state or state.startswith("Z"):
                return
            time.sleep(.05)
        self.fail(f"process {pid} is still running")

    # Compiler identity

    def test_stdio_matrix_passes_only_a_compiler_it_built(self):
        guest = f"#!{sys.executable}\nimport sys\nif '0' in sys.argv: sys.exit('invalid carrier count')\n"
        compiler = f"#!{sys.executable}\nprint('object')\n"
        link = textwrap.dedent(f"""
            import hashlib, json, os, pathlib, subprocess, sys
            here, obj, out = map(pathlib.Path, sys.argv[1:])
            out.mkdir()
            sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
            git = lambda *a: subprocess.check_output(['git', '-C', str(here), *a], text=True).strip()
            (out / 'native-cli').write_text({guest!r})
            (out / 'native-cli').chmod(0o755)
            if os.environ.get('FAKE') == 'other-object': obj = here / 'other.o'
            (out / 'build-receipt.json').write_text(json.dumps(dict(
                runtime_commit=git('rev-parse', 'HEAD'), runtime_tree=git('rev-parse', 'HEAD^{{tree}}'),
                runtime_dirty=False, compiled_source_object=str(obj), compiled_source_object_sha256=sha(obj),
                binary_sha256=sha(out / 'native-cli'))))
            """)
        runtime, _ = self.repository("runtime", {
            "scripts/build-native-source-cli.sh":
                f'exec "{sys.executable}" "$(dirname "$0")/link.py" "$(dirname "$0")/.." "$@"\n',
            "scripts/link.py": link, "other.o": "other"})
        probes = {f"tests/{name}.py": "" for name in ("guest_probe", "guest_hosted_probe", "guest_quota_probe")}
        demo, _ = self.repository("demo", {"src/select.atto": "\n", **probes})
        source, _ = self.repository("source", {"Cargo.toml": "\n"})
        self.executable("bin/cargo", f"""
            import pathlib, sys
            target = pathlib.Path(sys.argv[sys.argv.index('--target-dir') + 1]) / 'debug/orescranelift'
            target.parent.mkdir(parents=True)
            target.write_text({compiler!r})
            target.chmod(0o755)
            """)
        stale = self.executable("stale", "print('object')")
        def matrix(out, *extra, mode=""):
            result = self.script(HERE / "stdio-matrix.py", "--backend", "cranelift", "--compiler-root", source,
                                 "--runtime-root", runtime, "--demo", demo, "--spec", demo, "--common-source", demo,
                                 "--variant", "select", "--out", self.root / out, *extra, mode=mode,
                                 PATH=f"{self.root / 'bin'}{os.pathsep}{os.environ['PATH']}")
            return result, json.loads((self.root / out / "matrix.json").read_text())
        result, report = matrix("built")
        self.passes(result)
        self.assertTrue(report["compiler_binary"]["verified"])
        self.assertEqual({step["carriers"]["requested"] for step in report["results"][0]["executions"]}, {1, 4})
        result, report = matrix("supplied", "--compiler", stale)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(report["results"][0]["status"], "PASSED_COMPILER_UNVERIFIED")
        result, report = matrix("object", mode="other-object")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("not the one the compiler emitted", report["results"][0]["error"])


if __name__ == "__main__":
    unittest.main()
