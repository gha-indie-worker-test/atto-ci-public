"""Execute the actual public compiler against two repairs, not a mocked receipt."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from agent_repair_observer_v1 import observed_recheck, sha, parse, validate_report

def main():
    binary = Path(sys.argv[1]).resolve()
    revision = sys.argv[2]
    binary_sha = sha(binary.read_bytes())
    old = b"pub fnc main(): int { return true; }"
    good = b"pub fnc main(): int { return 42; }"
    bad = b"pub fnc main(): int { return missing; }"
    unit = "src/main.atto"
    expected = {"unit":unit,"source_sha256":sha(old),"compiler":"atto-source.rs",
                "compiler_version":"0.2.0","compiler_git_sha":revision,
                "backend":"wasm","target":"wasm32-browser"}
    with tempfile.TemporaryDirectory() as root:
        path = Path(root) / "original.atto"
        path.write_bytes(old)
        proc = subprocess.run([str(binary),"--diagnostics-v2",str(path),unit,revision],
                              capture_output=True, timeout=30, env={"LC_ALL":"C","TZ":"UTC"})
        assert proc.returncode == 1
        before = parse(proc.stdout)
        assert validate_report(before,expected,old,"rejected") == "rejected"
        assert before["diagnostics"][0]["expected"] == "int"
        for candidate, wanted in [(good,"OBSERVED_ACCEPTED"),(bad,"OBSERVED_REJECTED")]:
            # Domain-separated test fixture identity, not an AttoIndex plan.
            plan = sha(b"public-observer-fixture-v1\0" + old + b"\0" + candidate)
            report = observed_recheck(binary,binary_sha,old,candidate,before,expected,plan)
            assert report["state"] == wanted
            assert report["proposed_sha256"] == sha(candidate)
            assert report["compiler_sha256"] == binary_sha
            assert not report["portable_attestation"] and not report["can_apply_fixes"]
            assert report["compliance"] == "NOT_VERIFIED"
            assert path.read_bytes() == old
        for digest, original, candidate, report, identity in [
            ("1"*64,old,good,before,expected),
            (binary_sha,old,old,before,expected),
            (binary_sha,old,good,dict(before,outcome="accepted"),expected),
            (binary_sha,old,good,before,dict(expected,source_sha256="2"*64)),
        ]:
            try:
                observed_recheck(binary,digest,original,candidate,report,identity,"a"*64)
            except ValueError:
                pass
            else:
                raise AssertionError("invalid input accepted")
    print("actual compiler: accepted repair, rejected repair, 4 negative gates passed")

if __name__ == "__main__":
    main()
