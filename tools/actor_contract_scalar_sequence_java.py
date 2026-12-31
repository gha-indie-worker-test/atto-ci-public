#!/usr/bin/env python3
"""Generate a JUnit adapter from the exact portable actor signature matrix.

The compiler is not modified. The generated test parses every source unit
before checking the expected witness outcome; parser errors cannot count as
successful negative signature tests.
"""
import json
import pathlib
import re
import sys

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key: " + key)
        result[key] = value
    return result

def literal(value):
    if not isinstance(value, str) or not value.isascii() or any(ord(c) < 32 and c not in "\n\r\t" for c in value):
        raise ValueError("expected ASCII source string")
    return json.dumps(value, ensure_ascii=True)

def generate(doc):
    if doc["schemaVersion"] != 1 or doc["contract"] != "actor-contract-scalar-sequence-v1":
        raise ValueError("unexpected contract")
    cases = doc["cases"]
    if not isinstance(cases, list) or len(cases) != 8:
        raise ValueError("unexpected case inventory")
    diagnostics = {
        "SIGNATURE_MISMATCH": "signature mismatch:",
        "MISSING_ACTOR_CONTRACT_IMPLEMENTATION": "missing actor contract implementation:",
        "UNSUPPORTED_SCALAR_PARAMETER": "unsupported scalar parameter ownership or type",
    }
    lines = [
        "package dev.oreslang;",
        "import dev.oreslang.ast.Ast;",
        "import dev.oreslang.parser.Parser;",
        "import dev.oreslang.types.ActorContractSignatureWitness;",
        "import dev.oreslang.types.ActorReceiverBinder;",
        "import org.junit.jupiter.api.Test;",
        "import java.util.*;",
        "import static org.junit.jupiter.api.Assertions.*;",
        "final class PortableActorContractSequenceTest {",
    ]
    seen = set()
    for case in cases:
        cid = case["id"]
        if not re.fullmatch(r"[a-z][a-z0-9_]*", cid) or cid in seen or case["stage"] != "static_signature_audit":
            raise ValueError("invalid case identity: " + cid)
        seen.add(cid)
        units = case["sourceUnits"]
        if set(units) != {"actor.atto", "contract.atto", "method.atto"}:
            raise ValueError("unexpected source unit inventory")
        lines += [f"  @Test void case_{cid}() {{", "    Map<String, Ast.Program> units = new LinkedHashMap<>();"]
        for name, source in sorted(units.items()):
            lines.append(f"    units.put({literal(name)}, Parser.parse({literal(source)}));")
        call = "ActorContractSignatureWitness.verify(" + literal(doc["packageIdentity"]) + ", units)"
        if case["expect"] == "accept_metadata_only":
            arity = case["expectedArity"]
            if type(arity) is not int or arity < 0 or case["diagnosticClass"] is not None:
                raise ValueError("invalid positive expectation")
            lines += [
                f"    var proof = {call};",
                "    assertEquals(1, proof.actors().size());",
                "    var methods = proof.actors().get(new ActorContractSignatureWitness.ActorKey(" + literal(doc["packageIdentity"]) + ', "billing", "Worker"));',
                "    assertNotNull(methods);",
                '    assertEquals(List.of(new ActorContractSignatureWitness.MethodProof("actor.atto", "contract.atto", "method.atto", "WorkerApi", "ping", ' + str(arity) + ")), methods);",
                "    assertThrows(IllegalArgumentException.class, () -> ActorReceiverBinder.bindSourceSet(" + literal(doc["packageIdentity"]) + ", units));",
            ]
        elif case["expect"] == "reject":
            diagnostic = diagnostics[case["diagnosticClass"]]
            lines += [
                f"    var error = assertThrows(IllegalArgumentException.class, () -> {call});",
                '    assertTrue(error.getMessage().startsWith("ACTOR_CONTRACT_SIGNATURE: "), error.getMessage());',
                f"    assertTrue(error.getMessage().contains({literal(diagnostic)}), error.getMessage());",
            ]
        else:
            raise ValueError("unknown expectation")
        lines += ['    System.out.println("PORTABLE_ACTOR_SIGNATURE_CASE_PASS ' + cid + '");', "  }"]
    if seen != {"zero_arity", "ordered_three", "last_mutability", "middle_type", "reordered", "missing_last", "consuming_scalar", "wrong_body_metadata_only"}:
        raise ValueError("missing or extra case")
    return "\n".join(lines + ["}"]) + "\n"

if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: generator MATRIX.json OUTPUT.java")
    document = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"), object_pairs_hook=unique_object)
    output = pathlib.Path(sys.argv[2])
    with output.open("x", encoding="utf-8") as handle:
        handle.write(generate(document))
