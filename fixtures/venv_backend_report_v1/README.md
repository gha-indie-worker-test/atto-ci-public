# Native backend-report wire reference (v1)
Each of eight TSV files contains 34 rows: case ID, expected classification, hex of exact report bytes. First row is strict AOT/zero-GC expected report. Subsequent rows contain 14 single-field drift cases and 19 malformed cases. Total 272 cases: 8 metadata matches, 112 mismatches, 152 invalid. Hex preserves CRLF, NUL, and trailing-newline tests. Fixed order, canonical ASCII tokens, unsigned 64-bit arithmetic, logical heap32 cap, no unknown fields. Java uses widened BigInteger arithmetic; C++ uses checked u64. Neither is wired to a compiler or grants authority. Tests do not establish actual ABI compatibility or guest enforcement. No Python.
Commands from repo root:
```sh
g++ -std=c++17 -O2 -Wall -Wextra -Werror verification/venv_backend_report_v1.cpp -o /tmp/venv-probe
/tmp/venv-probe fixtures/venv_backend_report_v1
javac -d /tmp/venv-java verification/VenvBackendReportV1Probe.java
java -cp /tmp/venv-java VenvBackendReportV1Probe fixtures/venv_backend_report_v1
```
