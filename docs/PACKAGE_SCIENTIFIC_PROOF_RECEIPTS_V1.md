# Package and scientific receipt conformance
DRAFT / NOT_EXECUTED. AI-assisted OpenAI ChatGPT. PRC01–17 companion; paired designs only, not executable evidence.

| ID | Positive control | Negative mutation |
|---|---|---|
| PSC01 | exact package/version/tree identity | same version substituted bytes |
| PSC02 | pinned feature/target/ABI | different feature or target |
| PSC03 | complete transitive dependency graph | missing nested receipt |
| PSC04 | compatible exported contract | caller violates precondition |
| PSC05 | valid generic specialization | reuse proof for incompatible type |
| PSC06 | checked native/FFI assumptions | hidden native dependency |
| PSC07 | verified build-script outputs | generated code substituted |
| PSC08 | sound proof dependency DAG | circular self-justification |
| PSC09 | offline bundle replay | verifier needs network/solver |
| PSC10 | publisher signature plus checked proof | signature alone accepted as theorem |
| PSC11 | valid policy snapshot | revoked kernel or stale policy mislabeled fresh |
| PSC12 | verified linked artifact | post-check substitution |
| PSC13 | explicit property/exclusions | bounded test labeled universal theorem |
| PSC14 | forward/inverse identity all finite inputs | destructive overwrite |
| PSC15 | ancilla restored | hidden garbage bit |
| PSC16 | explicit irreversible boundary | hidden I/O or randomness |
| PSC17 | reversible gate width valid | intermediate overflow |
| PSC18 | exact netlist mapping | gate polarity mutation |
| PSC19 | logical resource accounting | infer zero physical energy |
| PSC20 | exact dyadic interval enclosure | inward rounding |
| PSC21 | checked fixed-point arithmetic | wraparound treated exact |
| PSC22 | dimensional consistency | incompatible units |
| PSC23 | rigorous Krawczyk hypotheses | unbounded floating Jacobian error |
| PSC24 | validated integration error | omit truncation/model uncertainty |
| PSC25 | pinned dataset epoch/frame | stale or mismatched coordinates |
| PSC26 | certified top-k separated bounds | overlapping bounds falsely ranked |
| PSC27 | explicit outlier/exclusion | silently drop failing sample |
| PSC28 | abstract circuit proof | claim silicon execution verified |
| PSC29 | device/firmware identity | replay against different hardware |
| PSC30 | quantum channel model | classical tests claimed no-cloning theorem |
| PSC31 | explicit CKKS approximation/security assumptions | infer confidentiality from arithmetic correctness |
| PSC32 | threshold adversary model | unsupported corruption count |
| PSC33 | portable scientific audit bundle | missing input/model/certificate |
| PSC34 | explicit package license provenance | restricted dependency silently redistributed |
| PSC35 | cross-package move and effect contracts | hidden suspension or allocator mismatch |
| PSC36 | policy rejects missing mandatory evidence | unknown promoted to verified |

Evidence: exact source, package lock graph, artifact, data, model, units, proof and checker digests; property scope and assumptions; actual replay command/exit and authenticated CI steps. Distinguish proof-only, package, host, guest AOT, device and empirical evidence. Test independently on supported backend profiles; all NOT_EXECUTED. No external project claims imported as evidence. Zero-step CI is NOT_EXECUTED. 
