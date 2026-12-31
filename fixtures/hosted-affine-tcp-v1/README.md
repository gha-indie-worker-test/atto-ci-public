# Hosted affine TCP and immutable Bytes

Compile the actual source guest (chapter 26), then run

    python3 -B replay.py --backend llvm|cranelift|net --carriers 1|4 GUEST

with the compiled executable itself. The script passes the carrier count the
way that backend reads it and first checks that the guest rejects an invalid
count. The peer receives a
binary greeting before it sends anything, fragments seven bytes containing
NUL, CRLF, 0x80 and 0xff, half-closes its input and verifies an exact echo
followed by EOF. The listener is independently closed after accept. The
separate invocation without the grant must be refused: .NET names the missing
permission, while the native CLI root prints only `source root failed`, so
there the script requires exactly that message and exit 1 and says in its PASS
line that the runtime gave no reason. A crash or any other error fails.

The four negative sources each require a compile-time ownership denial
and no published artifact. `negatives.py --backend B COMPILER...` checks the
exact diagnostic in expected-diagnostics.json, which was recorded from the
compiler commits named there, and compiles a control for each source that
differs only in the ownership error. LLVM and Cranelift report the duplicate
capture as an unbound name because the first task took the binding. The
negatives are: moved Bytes reuse, closed Bytes reuse, reuse
of a consumed split connection, and duplicate affine task capture.
Runtime provider tests must independently verify physical socket and
channel retirement, error/cancellation races and bounded scheduling.
