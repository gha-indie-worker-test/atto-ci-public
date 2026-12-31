"""Validate the corpus, optionally compile and execute via a backend adapter."""
from slot_matrix import programs
from callback_matrix import programs as callbacks
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique_keys(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate JSON key")
    return obj


def validate(root):
    data = json.loads((root / "manifest.json").read_bytes(), object_pairs_hook=unique_keys)
    require(set(data) == {"schema", "status", "cases"}, "unexpected fields")
    require(data["schema"] == "callable-virtual-v1" and
            data["status"] == "NOT_EXECUTED", "invalid contract")
    cases = data["cases"]
    positives = set()
    seen = set()
    for case in cases:
        name = case["id"]
        require(re.fullmatch("[a-z-]+", name) and name not in seen, name)
        seen.add(name)
        path = root / (name + ".atto")
        require(path.is_file() and not path.is_symlink(), name)
        source = path.read_bytes()
        require(hashlib.sha256(source).hexdigest() == case["sha256"], name)
        if "exit" in case:
            require(set(case) == {"id", "sha256", "exit"} and
                    type(case["exit"]) is int and 0 <= case["exit"] <= 125, name)
            positives.add(name)
        else:
            require(set(case) == {"id", "sha256", "control", "reject"} and
                    case["control"] in positives and case["reject"].strip(), name)
    require(len(seen) == 80 and len(positives) == 40, "case inventory")
    require(seen == {p.stem for p in root.glob("*.atto")}, "unlisted source")
    generated = list(programs())
    require(len(generated) == len({c["id"] for c, _ in generated}) == 228, "slot inventory")
    repeated = list(callbacks())
    require(len(repeated) == 48, "unary callback inventory")
    generated.extend(repeated)
    for case, source in generated:
        require(case["id"] not in seen and 0 <= case["exit"] <= 125 and
                hashlib.sha256(source).hexdigest() == case["sha256"], case["id"])
        seen.add(case["id"])
    return cases + [c for c, _ in generated]


def run(adapter, cases):
    matrix = {c["id"]: b for c, b in programs()}
    matrix.update({c["id"]: b for c, b in callbacks()})
    for case in cases:
        name = case["id"]
        with TemporaryDirectory() as work:
            output = Path(work) / "guest"
            source = Path(work) / "input.atto"
            source.write_bytes(matrix[name] if name in matrix else (ROOT / (name + ".atto")).read_bytes())
            require(hashlib.sha256(source.read_bytes()).hexdigest() == case["sha256"], name)
            result = subprocess.run(
                [adapter, source, output],
                cwd=work, capture_output=True, timeout=60)
            require(not source.is_symlink() and
                    hashlib.sha256(source.read_bytes()).hexdigest() == case["sha256"], name)
            if "exit" in case:
                require(result.returncode == 0 and output.is_file() and not output.is_symlink(), name + " compile")
                guest = subprocess.run([output], cwd=work, timeout=10)
                require(guest.returncode == case["exit"], name + " result")
            else:
                require(result.returncode == 1 and not output.exists() and
                        not output.is_symlink() and
                        result.stderr.decode().strip() == case["reject"],
                        name + " unexpected diagnostic or artifact")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--adapter", type=Path)
    options = parser.parse_args()
    checked = validate(ROOT)
    if options.adapter:
        run(options.adapter.resolve(strict=True), checked)
        print("356 adapter cases completed")
    else:
        print("356 fixtures validated. Guest execution NOT_EXECUTED")
