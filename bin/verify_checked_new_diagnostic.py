"""Independent checker for the Rust checked-new DIAGNOSTIC envelope.

This is not canonical escape-facts admission, authentication, completeness,
ownership proof or placement permission. The caller supplies exact bytes.
"""
import argparse
from collections import deque
import hashlib
import json
import re
import sys

MAX_RECEIPT = 1024 * 1024
MAX_SOURCE = 65536
MAX_GUEST = 64 * 1024 * 1024  # conformance harness resource profile
MAX_SITES = 4096
MAX_EDGES = 4096
UNKNOWN = 32
RETURN = 1
HEX = re.compile(r"[0-9a-f]{64}", re.ASCII)


def require(ok, why):
    if not ok:
        raise ValueError(why)


def object_pairs(pairs):
    out = {}
    for k, v in pairs:
        require(k not in out, "duplicate JSON key")
        out[k] = v
    return out


def keys(obj, expected):
    require(type(obj) is dict and set(obj) == set(expected.split()), "unexpected object shape")


def string(s, limit, nonempty=True):
    require(type(s) is str, "expected string")
    try:
        n = len(s.encode("utf-8", "strict"))
    except UnicodeError as e:
        raise ValueError("invalid Unicode scalar string") from e
    require(n <= limit and (n != 0 or not nonempty), "string budget")


def digest(s):
    require(type(s) is str and HEX.fullmatch(s) is not None, "invalid digest")


def u32(x):
    require(type(x) is int and 0 <= x <= 0xffffffff, "invalid u32")


def verify(raw, source, guest, expected_unit):
    require(len(raw) <= MAX_RECEIPT and len(source) <= MAX_SOURCE and len(guest) <= MAX_GUEST,
            "input budget")
    try:
        obj = json.loads(raw.decode("utf-8", "strict"), object_pairs_hook=object_pairs,
                         parse_constant=lambda _: (_ for _ in ()).throw(ValueError("nonfinite JSON")))
    except (RecursionError, UnicodeError, json.JSONDecodeError) as e:
        raise ValueError("invalid JSON") from e
    keys(obj, "schema producer unit source_sha256 guest_sha256 coverage placement_authorized gap sites retains")
    require(obj["schema"] == "atto-checked-new-seed-v1" and obj["producer"] == "atto-source.rs",
            "unsupported diagnostic producer")
    require(obj["coverage"] == "partial" and obj["placement_authorized"] is False,
            "diagnostic is never placement authority")
    string(obj["unit"], 1024)
    string(expected_unit, 1024)
    require(obj["unit"] == expected_unit, "unit mismatch")
    string(obj["gap"], 4096)
    for key, data in (("source_sha256", source), ("guest_sha256", guest)):
        digest(obj[key])
        require(obj[key] == hashlib.sha256(data).hexdigest(), "input identity mismatch")
    sites, retains = obj["sites"], obj["retains"]
    require(type(sites) is list and len(sites) <= MAX_SITES, "site inventory budget")
    require(type(retains) is list and len(retains) <= MAX_EDGES, "retention inventory budget")
    masks = {}
    outgoing = {}
    for s in sites:
        keys(s, "id function arity ordinal class line col boundary_mask")
        digest(s["id"])
        require(s["id"] not in masks, "duplicate site id")
        string(s["function"], 1024)
        string(s["class"], 1024)
        for k in ("arity", "ordinal", "line", "col"):
            u32(s[k])
        mask = s["boundary_mask"]
        require(type(mask) is int and mask in (UNKNOWN, UNKNOWN | RETURN), "unsupported partial mask")
        masks[s["id"]] = mask
        outgoing[s["id"]] = []
    seen = set()
    for edge in retains:
        keys(edge, "from to relation certainty field_offset")
        a, b = edge["from"], edge["to"]
        digest(a)
        digest(b)
        require(a in masks and b in masks and a != b, "invalid retention endpoint")
        require(edge["relation"] == "FIELD_REFERENCE" and edge["certainty"] == "MAY",
                "unsupported observed edge")
        u32(edge["field_offset"])
        key = (a, b, edge["field_offset"])
        require(key not in seen, "duplicate retention witness")
        seen.add(key)
        outgoing[a].append(b)
    # Independently compute positive closure over the observed graph.
    # All nodes are UNKNOWN; this cannot recover missing coverage.
    queue = deque(masks)
    while queue:
        a = queue.popleft()
        for b in outgoing[a]:
            union = masks[b] | masks[a]
            if union != masks[b]:
                masks[b] = union
                queue.append(b)
    return {"schema": "atto-checked-new-diagnostic-check-v1", "coverage": "partial",
            "placement_authorized": False, "sites": len(sites), "retains": len(retains),
            "observed_return_reachable": sum(bool(x & RETURN) for x in masks.values()),
            "unknown": sum(bool(x & UNKNOWN) for x in masks.values())}


def read_bounded(path, limit):
    with open(path, "rb") as f:
        result = f.read(limit + 1)
    require(len(result) <= limit, "file budget")
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("receipt", "source", "guest", "unit"):
        p.add_argument("--" + arg, required=True)
    args = p.parse_args()
    try:
        result = verify(read_bounded(args.receipt, MAX_RECEIPT),
                        read_bounded(args.source, MAX_SOURCE),
                        read_bounded(args.guest, MAX_GUEST), args.unit)
    except (ValueError, OSError, RecursionError) as e:
        print("E_PARTIAL_ESCAPE_DIAGNOSTIC:", e, file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
