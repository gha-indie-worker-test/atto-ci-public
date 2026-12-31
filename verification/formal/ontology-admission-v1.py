#!/usr/bin/env python3
"""Exhaustive finite Boolean admission model, NOT implementation proof."""
from itertools import product
import unittest

FIELDS = ("capability", "deny", "verified", "complete", "scope",
          "generation", "fresh", "unused", "protocol", "budget", "not_cancelled")

def admit(s):
    return (s["capability"] and not s["deny"] and s["verified"]
            and s["complete"] and s["scope"] and s["generation"]
            and s["fresh"] and s["unused"] and s["protocol"]
            and s["budget"] and s["not_cancelled"])

def initial():
    return {f: f != "deny" for f in FIELDS}

class AdmissionModel(unittest.TestCase):
    def test_all_boolean_states(self):
        admitted = 0
        for values in product((False, True), repeat=len(FIELDS)):
            state = dict(zip(FIELDS, values))
            if admit(state):
                self.assertEqual(state, initial())
                admitted += 1
        self.assertEqual(admitted, 1)

    def test_nonvacuous_single_guard_removal(self):
        for field in FIELDS:
            with self.subTest(field=field):
                state = initial()
                state[field] = not state[field]
                self.assertFalse(admit(state))
                # Mutant with this guard omitted would admit the unsafe state.
                mutant = dict(state)
                mutant[field] = initial()[field]
                self.assertTrue(admit(mutant))

    def test_abstract_atomic_receipt_and_revocation(self):
        # Atomic transitions by assumption; not proof of concurrent code.
        for order in (("commit", "commit", "revoke"),
                      ("commit", "revoke", "commit"),
                      ("revoke", "commit", "commit")):
            s = initial()
            effects = 0
            for event in order:
                if event == "revoke":
                    s["generation"] = False
                elif admit(s):
                    effects += 1
                    s["unused"] = False
            self.assertEqual(effects, int(order[0] == "commit"))

if __name__ == "__main__":
    unittest.main()
