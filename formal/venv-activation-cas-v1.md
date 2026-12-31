# Abstract generation-bound atomic activation

Local Z3 4.13.3.0 C API executed this exact model: 9 UNSAT safety obligations, 3 SAT reachability/weakened-guard controls. SHA-256 b50b5e60564270ca3e880aab6c260eca155de31c9160c4dcab6a3200abac9807.

Activation must publish the identity and strictly increasing generation as one atomic transition; a contender must present its observed generation and a qualified receipt bound to that generation and requested identity. Exhaustion denies activation rather than wrapping. A denied transition leaves both fields unchanged. Two contenders prepared against the same generation cannot both commit in the abstract serialized model. The atomic transition is assumed; this is not proof of an actual CAS implementation, persistence, thread scheduling, authentication, or compiler guest behavior. No production qualification cells changed.
