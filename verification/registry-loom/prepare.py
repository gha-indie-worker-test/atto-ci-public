"""Instrument exact pinned public source; only synchronization primitives substituted."""
import hashlib
import pathlib
import re
import sys

source = pathlib.Path(sys.argv[1])
dest = pathlib.Path(__file__).parent / "src"

def verified(name, expected):
    data = (source / "aot-host/run/src" / name).read_bytes()
    digest = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
    assert digest == expected, (name, digest)
    return data.decode()

q = verified("durable_lock_queues.rs", "55c40203687cbdd75990592d33ee92d64f4632a5")
l = verified("completion_ledger.rs", "a5cbe722fe5938020da3fee1e24f2b079db55746")
allocator = re.search(r"(?ms)^fn allocate_issuer\(.*?^\}", q)
assert allocator is not None
(dest / "issuer.generated.rs").write_text(allocator.group(0) + "\n")
body = l.split("#[cfg(test)]", 1)[0]
assert body.count("use std::{collections::HashMap, sync::Arc};") == 1
body = "\n".join(line for line in body.splitlines() if not line.startswith("//!") and not line.startswith("#!["))
body = body.replace("use std::{collections::HashMap, sync::Arc};",
                    "use std::collections::HashMap;\nuse loom::sync::Arc;")
(dest / "ledger.generated.rs").write_text(body + "\n")
print("LOOM_EXACT_SOURCE_BLOBS_VERIFIED")
