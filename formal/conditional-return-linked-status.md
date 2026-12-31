# Checked scalar helper and conditional-return status model

Abstract model of the linked scalar native ABI: status 0 succeeds, 1 denotes overflow, 2 denotes division fault. The operand result is conceptually saved once; membership is an abstract Boolean. If evaluation failed, preserve its status without executing the continuation. If evaluation succeeds and the selector approves, publish the original saved i64. Otherwise execute the continuation; on any failure leave the caller's output slot untouched.

The model universally checks the 64-bit values, sentinel, both bounded statuses and selector Boolean. Six invariant negations are UNSAT; dropping operand status, eagerly propagating suffix fault and unconditional output stores each have SAT witnesses. Local libz3.so.4 result: 9/9. Exact blob 7aebee905d9093ec3ff5b4dcd730f4a8861d55fd, SHA256 3e86bd8180eabe03681e994bbcd22ab34bbb662d9b333909f1ced70ff9434087.

This is a protocol model, not a proof of actual native CFG construction, call multiplicity, status codes beyond the modeled domain, memory validity, or tagged ownership. Production tests must inspect emitted IR and execute linked guests, including sentinel preservation on failure.
