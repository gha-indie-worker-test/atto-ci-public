#!/usr/bin/env python3
"""Publish actual Spin actor examples and server, then run unchanged socket suites."""

import argparse
import http.client
import importlib.util
import queue
import signal
import threading
import os
from pathlib import Path
import shlex
import subprocess
import sys


def verify_persistent_connection(binary, output):
    import tempfile
    with tempfile.TemporaryFile(mode="w+t") as errors:
        server = subprocess.Popen([str(binary)], stdout=subprocess.PIPE, stderr=errors, text=True)
        lines = queue.Queue()

        def read_stdout():
            for line in server.stdout:
                lines.put(line.strip())

        threading.Thread(target=read_stdout, daemon=True).start()
        connection = None
        checks = []
        try:
            if lines.get(timeout=20) != "true":
                raise AssertionError("Spin builder must reject a second build")
            port = int(lines.get(timeout=10))
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            first = None
            for path, expected in (
                ("/shared", b"shared"),
                ("/private", b"private"),
                ("/users/a?q=b", b"a|b|"),
                ("/shared", b"shared"),
                ("/__stop", b"stopping"),
            ):
                connection.request("GET", path)
                current = connection.sock
                if first is None:
                    first = current
                response = connection.getresponse()
                if response.status != 200 or response.read() != expected or current is not first:
                    raise AssertionError(f"persistent same-socket request failed: {path}")
                checks.append(path)
            if server.wait(timeout=15) != 0:
                raise AssertionError("persistent Spin server shutdown failed")
        finally:
            if connection is not None:
                connection.close()
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=5)
        receipt = f"SPIN_NET_PERSISTENT_SAME_SOCKET_PASS exchanges={len(checks)}\n"
        output.write_text(receipt)
        print(receipt, end="")


def verify_signal_shutdown(binary, path, output, readiness=None):
    import tempfile
    with tempfile.TemporaryFile(mode="w+t") as errors:
        server = subprocess.Popen([str(binary)], stdout=subprocess.PIPE, stderr=errors, text=True)
        lines = queue.Queue()

        def read_stdout():
            for line in server.stdout:
                lines.put(line.strip())

        threading.Thread(target=read_stdout, daemon=True).start()
        try:
            if readiness and lines.get(timeout=20) != readiness:
                raise AssertionError("Spin readiness marker missing")
            port = int(lines.get(timeout=10))
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request("GET", path)
                response = connection.getresponse()
                response.read()
                if response.status != 200:
                    raise AssertionError("Spin signal probe request failed")
            finally:
                connection.close()
            server.send_signal(signal.SIGTERM)
            if server.wait(timeout=10) != 0:
                errors.seek(0)
                raise AssertionError("source SIGTERM retirement failed: " + errors.read())
        finally:
            if server.poll() is None:
                server.kill()
                server.wait(timeout=5)
        receipt = "SPIN_NET_ROOT_SIGTERM_RETIREMENT_PASS\n"
        output.write_text(receipt)
        print(receipt, end="")


def verify_carrier_configuration(spin, env, binary, out):
    # Invalid configuration must fail before the source publishes its listener.
    for value in ("0", "257", "-1", "1.5", "not-a-number"):
        result = subprocess.run([str(binary)], capture_output=True, text=True, timeout=10,
                                env=dict(env, ATTO_ROOT_CARRIERS=value))
        if result.returncode == 0 or result.stdout or "ATTO_ROOT_CARRIERS must be an integer" not in result.stderr:
            raise AssertionError(f"invalid root carrier configuration admitted: {value}")
    for count in (1, 4):
        configured = dict(env, ATTO_ROOT_CARRIERS=str(count))
        for script in ("mixed-http.sh", "actor-profiles-http.sh"):
            result = subprocess.run(["bash", str(spin / "tests" / script)], cwd=spin,
                                    env=configured, capture_output=True, text=True)
            (out / f"carriers-{count}-{script}.log").write_text(result.stdout + result.stderr)
            if result.returncode:
                raise AssertionError(result.stdout + result.stderr)
        print(f"SPIN_NET_EXPLICIT_DOMAIN_CARRIERS_PASS shared={count} private={count}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rid")
    parser.add_argument("--spin-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    args = parser.parse_args()
    spin = args.spin_root.resolve()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    builder = Path(__file__).resolve().parent / "build-native-source.py"
    binaries = {}
    sources = [f"examples/{name}.atto" for name in ("mixed", "unary_http", "serial_concurrent", "pooled_http", "render")]
    sources.extend(("tests/server.atto", "tests/profiled-concurrent-server.atto"))
    for name in sources:
        source = spin / name
        target = out / source.stem
        subprocess.run([
            sys.executable, str(builder), args.rid, str(source),
            "--root", str(spin), "--out", str(target), "--dotnet", args.dotnet
        ], check=True)
        binaries[name] = target / (
            "AttoGuest.exe" if args.rid.startswith("win-") else "AttoGuest")
    # The published executable comes from the actual requested source graph.
    # Existing Spin tests select it through their server-adapter interface.
    adapter = out / "run-native-example.sh"
    cases = "\n".join(
        f"  {shlex.quote(source)}|{shlex.quote(str(spin / source))}) exec {shlex.quote(str(binary))} ;;"
        for source, binary in binaries.items()
    )
    compiler = Path(__file__).resolve().parents[1] / "compiler/Ores.Net.Compiler"
    check_output = out / "check.g.cs"
    check = " ".join(shlex.quote(str(arg)) for arg in (
        args.dotnet, "run", "--project", compiler, "-c", "Release", "--no-build", "--",
        "emit-owned-nominal-modules-csharp"
    ))
    adapter.write_text(
        '#!/usr/bin/env bash\nset -euo pipefail\n'
        + 'if [[ "$1" == "--check" ]]; then exec ' + check
        + ' "${@: -1}" --root ' + shlex.quote(str(spin))
        + ' --out ' + shlex.quote(str(check_output)) + '; fi\n'
        + 'case "${@: -1}" in\n' + cases +
        '\n  *) echo "Unpublished Spin source request" >&2; exit 2 ;;\nesac\n')
    adapter.chmod(0o755)
    env = dict(os.environ, ORESLANG_COMPILER=str(adapter))
    for script, options in (("mixed-http.sh", []), ("actor-profiles-http.sh", []),
                            ("integration.py", []), ("integration.py", ["--concurrent-profile"]),
                            ("render_dual_mode.py", [])):
        runner = sys.executable if script.endswith(".py") else "bash"
        result = subprocess.run([runner, str(spin / "tests" / script), *options], cwd=spin,
                                env=env, capture_output=True, text=True)
        log_name = script + ("-" + options[0].lstrip("-") if options else "") + ".log"
        (out / log_name).write_text(result.stdout + result.stderr)
        print(result.stdout, end="")
        if result.returncode:
            print(result.stderr, file=sys.stderr)
            raise SystemExit(result.returncode)
    verify_persistent_connection(binaries["tests/server.atto"], out / "persistent-connection.log")
    verify_signal_shutdown(binaries["examples/mixed.atto"], "/hello", out / "mixed-sigterm.log")
    verify_signal_shutdown(binaries["examples/render.atto"], "/page?name=signal",
                           out / "render-sigterm.log", "SPIN_RENDER_READY")
    verify_carrier_configuration(spin, env, binaries["examples/mixed.atto"], out)
    if os.name == "posix":
        receipt_script = Path(__file__).resolve().parent / "verify-scheduler-receipt-native-aot.py"
        spec = importlib.util.spec_from_file_location("scheduler_receipt", receipt_script)
        receipt = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(receipt)
        receipt.execute(binaries["examples/mixed.atto"], out, spin=True)


if __name__ == "__main__":
    main()
