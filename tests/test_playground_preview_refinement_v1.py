"""Finite, backend-neutral reference checks; not compiler implementation evidence.

Guarded selection: every list of 0..4 arms, two tags, wildcard, three guard states.
Single-loan liveness: every topologically ordered five-node DAG, every use mask.
No loops, redefinitions, aliasing, cancellation, or general borrow-checker claim.
For arbitrary finite acyclic graphs the recurrence follows by reverse-topological
induction: a sink has no future use; a predecessor's live-out is the disjunction
of each successor's local use or future use. The finite replay below checks it
against independent reachability and checks that wrong transfer functions fail.
"""
import hashlib
import itertools
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1] / "fixtures" / "playground-preview-refinement-v1"


class PreviewRefinement(unittest.TestCase):
    def test_exact_shared_corpus(self):
        m = json.loads((ROOT / "manifest.json").read_text())
        self.assertEqual(m["schema"], "atto.playground.preview.refinement.v1")
        self.assertEqual(m["source_site_head"], "dde9495463024772f959696f3733542cdd255049")
        self.assertEqual(m["source_compiler_head"], "0070575f3f48997988a02c230eb3a21114fb187a")
        self.assertEqual([c["id"] for c in m["cases"]], ["caret-return-guest","result-guard-guest","nested-option-result-guest","borrow-nll-copy-guest"])
        expected_files = {"manifest.json"}
        for i, c in enumerate(m["cases"]):
            self.assertEqual(c["expected"], {"return": "42", "stdout": "bad\n" if i == 1 else ""})
            self.assertEqual(c["negative"]["diagnostic"], ["E_SYNTAX","E_TYPE","E_TYPE","E_BORROW"][i])
            self.assertIs(c["negative"]["artifact"], False)
            for row in (c, c["negative"]):
                name = row["source"]
                self.assertEqual(Path(name).name, name)
                self.assertNotIn(name, expected_files)
                expected_files.add(name)
                data = (ROOT / name).read_bytes()
                digest = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
                self.assertEqual(digest, row["source_blob"], name)
        self.assertEqual({p.name for p in ROOT.iterdir()}, expected_files)

    def test_guarded_match(self):
        arms = tuple(itertools.product(("Ok", "Err", "_"), ("always", "true", "false")))
        cases = wrong_tag = last_match = 0
        for n in range(5):
            for seq in itertools.product(arms, repeat=n):
                for tag in ("Ok", "Err"):
                    def eligible(arm):
                        return arm[0] in (tag, "_")
                    expected = next((i for i, a in enumerate(seq) if eligible(a) and a[1] != "false"), None)
                    selected, trace = None, []
                    for i, (pattern, guard) in enumerate(seq):
                        if pattern not in (tag, "_"):
                            continue
                        if guard != "always":
                            trace.append(i)
                        if guard != "false":
                            selected = i
                            break
                    self.assertEqual(selected, expected)
                    limit = len(seq) if expected is None else expected + 1
                    self.assertEqual(trace, [i for i in range(limit) if eligible(seq[i]) and seq[i][1] != "always"])
                    wrong_tag += trace != [i for i in range(limit) if seq[i][1] != "always"]
                    wrong = next((i for i in reversed(range(len(seq))) if eligible(seq[i]) and seq[i][1] != "false"), None)
                    last_match += wrong != expected
                    cases += 1
        self.assertEqual((cases, wrong_tag, last_match), (14762, 4840, 8512))

    def test_nonlexical_loan(self):
        edges = tuple(itertools.combinations(range(5), 2))
        cases = intersection = immediate = 0
        for edge_mask in range(1 << len(edges)):
            successors = [[] for _ in range(5)]
            for i, (a, b) in enumerate(edges):
                if edge_mask & (1 << i):
                    successors[a].append(b)
            for use_mask in range(32):
                use = [bool(use_mask & (1 << n)) for n in range(5)]
                live_in, live_out = [False] * 5, [False] * 5
                wrong_in, wrong_out = [False] * 5, [False] * 5
                for n in reversed(range(5)):
                    live_out[n] = any(live_in[s] for s in successors[n])
                    live_in[n] = use[n] or live_out[n]
                    wrong_out[n] = bool(successors[n]) and all(wrong_in[s] for s in successors[n])
                    wrong_in[n] = use[n] or wrong_out[n]
                for n in range(5):
                    seen, stack = set(), list(successors[n])
                    while stack:
                        v = stack.pop()
                        if v not in seen:
                            seen.add(v)
                            stack.extend(successors[v])
                    expected = any(use[v] for v in seen)
                    self.assertEqual(live_out[n], expected)
                    intersection += wrong_out[n] != expected
                    immediate += any(use[v] for v in successors[n]) != expected
                    cases += 1
        self.assertEqual((cases, intersection, immediate), (163840, 21066, 5966))


if __name__ == "__main__":
    unittest.main()
