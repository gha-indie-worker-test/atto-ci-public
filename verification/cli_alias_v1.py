#!/usr/bin/env python3
"""Compare a freshly published native compiler and its opt-in alias."""
import hashlib
import pathlib
import subprocess
import sys
import tempfile

def run(exe, argv):
    p = subprocess.run([str(exe), *argv], capture_output=True, timeout=30, check=False)
    if p.returncode < 0:
        raise RuntimeError("compiler terminated by signal")
    return p.returncode, p.stdout, p.stderr

def main():
    root = pathlib.Path(sys.argv[1]).resolve(strict=True)
    old, new = root / "oresnet", root / "attoc-net"
    for exe in (old, new):
        if not exe.is_file() or exe.is_symlink():
            raise RuntimeError("expected regular compiler output")
    if hashlib.sha256(old.read_bytes()).digest() != hashlib.sha256(new.read_bytes()).digest():
        raise RuntimeError("alias bytes differ")
    with tempfile.TemporaryDirectory(prefix="atto-net-alias-") as scratch:
        source = pathlib.Path(scratch) / "source é.atto"
        bad = pathlib.Path(scratch) / "bad.atto"
        source.write_text("pub fnc main(): int { return 42; }\n", encoding="utf-8")
        bad.write_text("pub fnc main(): int { return ; }\n", encoding="utf-8")
        cases = [
            ([], False), (["--help"], False), (["--version"], False),
            (["check", str(source)], True), (["check", str(bad)], False),
            (["check", str(pathlib.Path(scratch) / "missing.atto")], False),
        ]
        for argv, success in cases:
            a, b = run(old, argv), run(new, argv)
            if a != b or (a[0] == 0) != success:
                raise RuntimeError(f"unexpected alias observation: {argv!r}: {a!r} {b!r}")
    print("6/6 .NET native compiler alias observations match; exact executable bytes match")

if __name__ == "__main__":
    main()
