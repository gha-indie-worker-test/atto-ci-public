#!/usr/bin/env python3
"""Independent closed-expression fixture oracle; not compiler qualification."""
import ast
import json
import operator
import pathlib
import sys

LO, HI = -(1 << 63), (1 << 63) - 1
OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul}

class Outcome(Exception):
    def __init__(self, status):
        self.status = status

def checked(value):
    if not LO <= value <= HI:
        raise Outcome(1)
    return value

def evaluate(node):
    if isinstance(node, ast.Constant) and type(node.value) is int:
        return checked(node.value)
    if isinstance(node, ast.BinOp):
        left = evaluate(node.left)
        right = evaluate(node.right)
        op = type(node.op)
        if op in OPS:
            return checked(OPS[op](left, right))
        if op is ast.Div:
            if right == 0:
                raise Outcome(2)
            magnitude = abs(left) // abs(right)
            return checked(-magnitude if (left < 0) != (right < 0) else magnitude)
    raise ValueError(f"unsupported syntax: {ast.dump(node)}")

def oracle(source):
    tree = ast.parse(source, mode="eval")
    try:
        return 0, str(evaluate(tree.body))
    except Outcome as exc:
        return exc.status, None

def require(condition, message):
    if not condition:
        raise ValueError(message)

def main():
    default = pathlib.Path(__file__).with_name("portable-checked-scalar-v1.json")
    path = pathlib.Path(sys.argv[1]) if len(sys.argv) == 2 else default
    data = json.loads(path.read_text(encoding="utf-8"))
    require(data["schema"] == "atto.portable-checked-scalar.v1", "schema")
    require(data["status"] == {"success": 0, "overflow": 1, "division_by_zero": 2}, "status")
    require(data["initial_output"] == ["0", str(LO), str(HI)], "initial output")
    counts = [0, 0, 0]
    ids, expressions = set(), set()
    for case in data["cases"]:
        ident, expression = case["id"], case["expression"]
        require(ident not in ids and expression not in expressions, "duplicate case")
        ids.add(ident)
        expressions.add(expression)
        expected = (case["status"], case["value"])
        require(oracle(expression) == expected, f"{ident}: expected {expected}")
        counts[expected[0]] += 1
    require(counts == [6, 7, 3], f"unexpected coverage {counts}")
    # Require the exact projection when validating the checked-in fixture.
    # Custom JSON input still supports isolated oracle mutation tests.
    if len(sys.argv) == 1:
        import hashlib
        raw = path.read_bytes()
        blob = hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()
        rows = ["# atto.portable-checked-scalar.v1",
                "# source JSON git blob: " + blob,
                "id\texpression\tstatus\tvalue"]
        for case in data["cases"]:
            rows.append("\t".join([case["id"], case["expression"], str(case["status"]),
                                   case["value"] if case["status"] == 0 else "-"]))
        projection = ("\n".join(rows) + "\n").encode("utf-8")
        require(path.with_suffix(".tsv").read_bytes() == projection, "TSV projection drift")
    print("PORTABLE_CHECKED_SCALAR_ORACLE_PASS cases=16 success=6 overflow=7 division_by_zero=3")

if __name__ == "__main__":
    main()
