#!/usr/bin/env python3
"""Compile, check, and execute the requested source using the native .NET backend.

This adapter provides the server-profile command line used by the Spin
candidate replay. Each checked source graph is resolved from its own declared
package root. Executable cache entries are bound to the exact compiler tree,
source graph, target RID, and independently verified binary digest.
"""
import hashlib
import fcntl
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile


def main():
    args = sys.argv[1:]
    checked = "--check" in args
    sources = [arg for arg in args if not arg.startswith("--")]
    allowed = {"--check", "--platform=server", "--allow-net=127.0.0.1:0"}
    if len(sources) != 1 or any(arg.startswith("--") and arg not in allowed for arg in args):
        raise SystemExit("usage: run-native-source.py [--check] --platform=server source.atto")
    entry = Path(sources[0]).resolve()
    root = next((parent for parent in entry.parents
                 if (parent / ".atto.pkg.toml").is_file()), None)
    if root is None:
        raise SystemExit("source must belong to a declared package root")
    repo = Path(__file__).resolve().parents[1]
    dotnet = os.environ.get("DOTNET", "dotnet")
    machine = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x64", "AMD64": "x64"}
    system = {"Darwin": "osx", "Linux": "linux", "Windows": "win"}
    rid = os.environ.get("ATTO_NET_SOURCE_RID")
    if not rid:
        rid = system[platform.system()] + "-" + machine[platform.machine()]
    compiler = repo / "compiler/Ores.Net.Compiler"
    command = [dotnet, "run", "--project", str(compiler), "-c", "Release", "--",
               "check-owned-nominal-modules", str(entry), "--root", str(root)]
    result = subprocess.run(command, text=True, capture_output=True)
    if result.returncode:
        print(result.stderr or result.stdout, file=sys.stderr, end="")
        raise SystemExit(result.returncode)
    # dotnet run can emit build diagnostics before the compiler's JSON
    # receipt; retain only the final authenticated source graph record.
    try:
        receipt = json.loads(result.stdout.strip().splitlines()[-1])
        graph = receipt["graph_sha256"]
    except (IndexError, ValueError, KeyError):
        raise SystemExit("compiler did not report a source graph receipt")
    if checked:
        print(json.dumps(receipt, separators=(",", ":")))
        return

    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip()
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], cwd=repo, text=True).strip()
    clean = not subprocess.check_output(["git", "status", "--porcelain"], cwd=repo, text=True).strip()
    cache = Path(os.environ.get("ATTO_NET_SOURCE_CACHE", tempfile.gettempdir() + "/atto-net-native-cache")).resolve()
    if clean:
        key = f"{tree}-{graph}-{rid}"
    else:
        # Development invocations are built freshly, rather than attributing
        # modified sources to the committed compiler tree.
        key = f"development-{os.getpid()}-{graph}-{rid}"
    target = cache / key
    binary = target / ("AttoGuest.exe" if rid.startswith("win-") else "AttoGuest")
    build_receipt = target / "build-receipt.json"
    # A repeated or concurrent invocation can safely reuse a completed
    # exact-tree binary rather than observing half of an in-progress publish.
    locks = cache / ".locks"
    locks.mkdir(parents=True, exist_ok=True)
    with (locks / (key + ".lock")).open("a+") as lease:
        fcntl.flock(lease, fcntl.LOCK_EX)
        usable = False
        if binary.is_file() and build_receipt.is_file():
            try:
                prior = json.loads(build_receipt.read_text())
            except (OSError, ValueError):
                prior = {}
            usable = (clean and prior.get("compiler_worktree_clean") and
                      prior.get("compiler_commit") == commit and prior.get("compiler_tree") == tree and
                      prior.get("graph_sha256") == graph and prior.get("rid") == rid and
                      prior.get("native_binary_sha256") == hashlib.sha256(binary.read_bytes()).hexdigest())
        if not usable:
            subprocess.run([sys.executable, str(repo / "verification/build-native-source.py"),
                            rid, str(entry), "--root", str(root), "--out", str(target),
                            "--dotnet", dotnet], check=True, stdout=sys.stderr)
            published = json.loads(build_receipt.read_text())
            if published.get("graph_sha256") != graph:
                raise SystemExit("source graph changed during build")
            if clean and (not published.get("compiler_worktree_clean") or
                          published.get("compiler_commit") != commit or published.get("compiler_tree") != tree):
                raise SystemExit("compiler revision changed during native build")
    os.execv(binary, [str(binary)])


if __name__ == "__main__":
    main()
