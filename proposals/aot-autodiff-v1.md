# AOT differentiation and explicit forward-backward contracts

DESIGN TARGET / NOT_EXECUTED. Keyword spellings are provisional, not adopted grammar. Preserve full AOT, zero guest GC, actor isolation, ownership, stackless continuations and explicit effects.

Contextual candidates: differentiate, forward, backward, wrt, recompute. Define typed primal and cotangent domains, derivative rules, custom VJP/JVP obligations, nondifferentiable operations and higher-order support boundaries. Compile both passes AOT; activation loans cannot escape; checkpoint recomputation must preserve effects and RNG. No runtime tape requiring tracing GC. Numerical gradient tests are not proofs.

## Acceptance obligations
- polynomial analytic gradient
- custom VJP wrong sign: reject qualification
- broadcast gradient reduction
- nondifferentiable operation without policy: reject
- activation lifetime violation: reject
- recompute RNG replay
- higher-order derivative supported profile

Extend #1018/#1019; reconcile existing heterogeneous execution and reclamation work before readiness.
