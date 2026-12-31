"""Validate the complete native host-reference transcript, not guest parity."""
import pathlib
import sys

EXPECTED = [
    "DOTNET_SNAPSHOT_PASS samples=98304 rounds=32",
    "DOTNET_ACTIVE_SNAPSHOT_OVERLAP_PASS cases=1536",
    "DOTNET_COMPOSED_DRAIN_PASS histories=2240 steps=17920 claims=4480 guest=no",
    "DOTNET_OWNER_DIFFERENTIAL_PASS decisions=65536 scenarios=128",
    "ATTO_OWNER_TRACE_V1_PASS decisions=65536 digest=58e4eb32c7fc0937",
    "DOTNET_OWNER_VALUE_TICKET_PASS reservations=131072 completions=65536 cancellations=65536 thread_allocated_bytes=0",
    "DOTNET_OWNER_SEAL_PASS rounds=128 attempts=2048",
    "DOTNET_OWNER_PUMP_PASS completions=20000 races=256 reservations=65536 boundary_cases=3"
]
def verify(text):
    rows = text.splitlines()
    for expected in EXPECTED:
        marker = expected.split(" ", 1)[0]
        observed = [row for row in rows if row.split(" ", 1)[0] == marker]
        if observed != [expected]:
            raise ValueError(f"missing, malformed or duplicated {marker}: {observed!r}")
    return len(EXPECTED)

def self_test():
    def denied(rows):
        try:
            verify("\n".join(rows))
        except ValueError:
            return
        raise AssertionError("defective transcript admitted")
    if verify("\n".join(EXPECTED)) != len(EXPECTED):
        raise AssertionError("invalid baseline")
    controls = 0
    for i, line in enumerate(EXPECTED):
        for bad in (EXPECTED[:i]+EXPECTED[i+1:],
                    EXPECTED+[line],
                    EXPECTED[:i]+[line+" extra"]+EXPECTED[i+1:],
                    EXPECTED[:i]+[line.split(" ",1)[0]+" wrong"]+EXPECTED[i+1:]):
            denied(bad)
            controls += 1
    print(f"NATIVE_RECEIPT_NEGATIVE_CONTROLS_PASS controls={controls}")

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("expected --self-test or transcript path")
    if sys.argv[1] == "--self-test":
        self_test()
    else:
        count = verify(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
        print(f"NATIVE_RECEIPTS_PASS receipts={count} guest=NOT_EXECUTED")
