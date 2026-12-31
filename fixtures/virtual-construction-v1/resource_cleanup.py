"""Compare independent LLVM frontend and Forge constructor ownership traces.

From the LLVM frontend and Forge checkouts respectively run

    cargo test --offline --test constructor_resources -- --nocapture --test-threads=1 > rust.stdout
    c++ -std=c++20 tests/constructor_resources_test.cpp -o resources && ./resources > forge.stdout

Require successful exit from both before checking the traces. A denotes an
acquisition attempt, C a frame completion attempt, D a release and P a
successful handoff. This checks host ownership, not guest syntax or ABI.
"""
import sys
from pathlib import Path


def expected():
    # 3 delegates via empty frame 1 to terminal 0. Frame 2 is unreachable.
    stages = ("A3.2", "A3.0", "C3", "C1", "A0.3", "A0.1", "C0")
    for stop in range(len(stages) + 1):
        successful = stages[:stop]
        attempts = stages[:stop + 1] if stop < len(stages) else stages + ("P",)
        drops = tuple("D" + step.split(".")[1] for step in reversed(successful)
                      if step.startswith("A"))
        yield f"TRACE {stop} " + ",".join(attempts + drops)


def verify(lines):
    # A single-threaded Rust test harness can prefix its first output line.
    records = [line.removeprefix("test staged_failure_trace ... ")
               for line in lines if "TRACE " in line]
    if records != list(expected()) or any("FAILED" in line for line in lines):
        raise ValueError("missing, reordered, duplicate or invalid constructor trace")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: resource_cleanup.py rust.stdout forge.stdout")
    for name in sys.argv[1:]:
        verify(Path(name).read_text(encoding="utf-8").splitlines())
    print("PASS 7 injected failures and 1 successful handoff per host")
