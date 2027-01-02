"""Pinned shared scalar core; explicit fixture adaptation, real NativeAOT pipeline."""
from pathlib import Path
import hashlib
import subprocess
import tempfile

ROOT = Path("tests/fixtures/shared-relational-v1")
PINS = {
    "stdlib/core/query_bounds.atto": "63d1c659e49967777fc6ff0240699d4c6fabf578",
    "conformance/relational/query_bounds.atto": "2b65b253e6ab249231bde83584d955d17818a961",
    "stdlib/core/query_truth.atto": "f9259c61f9197140144c6b56bd97613ff06ae1af",
    "conformance/relational/query_truth.atto": "5c740cb9201571ee90139c2a7967cb8ff58208f0",
    "stdlib/core/query_range.atto": "fc7ba6d56993570295563d22d3ba428ed8447146",
    "conformance/relational/query_range.atto": "ce2d82cb1bf6a278bcf83b364215f7705983bb43",
    "stdlib/core/query_key.atto": "9598b3416812fba835632dc1bc9f01e4437d48c1",
    "conformance/relational/query_key.atto": "d46d09c9c6a0a74b3e83282f3c385edf9b11973c",
    "stdlib/core/query_index.atto": "b56cb7b9ec0e2119945c73fcecbcff352635cc52",
    "conformance/relational/query_index.atto": "d3afbd24266f7511578893dbc9382b6e7b61b6f7"
}
CASES = [["query_bounds","query"],["query_truth","truth"],["query_range","ranges"],["query_key","keys"],["query_index","index"]]

def load(path):
    data = (ROOT / path).read_bytes()
    actual = hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()
    if actual != PINS[path]:
        raise RuntimeError("fixture drift: " + path)
    return data.decode("utf-8", errors="strict")

def must_run(argv, timeout):
    result = subprocess.run(argv, capture_output=True, timeout=timeout)
    if result.returncode != 0:
        raise RuntimeError(f"{argv[0]} failed: {result.stderr[-3000:]!r}")
    return result

def main():
    with tempfile.TemporaryDirectory(prefix="atto-relational-net-") as temp:
        work = Path(temp)
        for name, alias in CASES:
            core_path = f"stdlib/core/{name}.atto"
            core = load(core_path)
            entry = load(f"conformance/relational/{name}.atto")
            header = f'import module {alias} from "{core_path}";\n'
            if not entry.startswith(header):
                raise RuntimeError("unexpected import header")
            body = entry[len(header):]
            if "import" in body or alias + "." not in body:
                raise RuntimeError("fixture no longer closed")
            source = work / f"{name}.atto"
            source.write_text(core + "\n" + body.replace(alias + ".", ""), encoding="utf-8")
            output = f"artifacts/shared-relational-{name}"
            if Path(output).exists() or Path(output).is_symlink():
                raise RuntimeError("output path must be fresh")
            # Explicit structured route; do not retry through another compiler lane.
            must_run(["bash", "scripts/publish-linux.sh", str(source), output, "--structured"], 600)
            app = Path(output) / "linux-x64/oreslang-app"
            must_run(["bash", "verification/assert-linux-native-release.sh", str(app)], 30)
            observed = must_run([str(app.resolve())], 10)
            if observed.stdout != b"0\n" or observed.stderr:
                raise RuntimeError(f"{name}: unexpected native result {observed.stdout!r} {observed.stderr!r}")
            print(f"RELATIONAL_NET_NATIVE_PASS {name} sha256={hashlib.sha256(app.read_bytes()).hexdigest()}")
        compiler = Path("artifacts/compiler/linux-x64/oresnet").resolve()
        for i, call in enumerate(("query_row_valid(true,0)", "query_row_valid(0)")):
            bad = work / f"bad{i}.atto"
            target = work / f"bad{i}.dll"
            bad.write_text(load("stdlib/core/query_bounds.atto") + "\npub fnc main() -> int { if " + call + " then return 1; fi return 0; }")
            result = subprocess.run([str(compiler), "compile-structured", str(bad), "--out", str(target)], capture_output=True, timeout=60)
            if result.returncode <= 0 or target.exists() or not result.stderr.strip():
                raise RuntimeError("negative source did not reject with diagnostic/no artifact")
        print("RELATIONAL_NET_NATIVE_PASS positive=5 negative=2")

if __name__ == "__main__":
    main()
