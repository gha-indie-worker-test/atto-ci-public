# Local nominal dispatch lifecycle

Two independent abstract instances with a one-time initialization transition. Accepted route requires readiness, descriptor, actor and shape agreement. Base and inductive invariant cover arbitrary finite serialized histories of these two instances. Eight UNSAT obligations, four SAT weakened-guard witnesses and three SAT positive controls, exact model blob 441dcc86bb49497bebea8c31cf154b792f48d250 executed locally. The delivery counter is abstract: no production scheduler, actual message identities, authentication, liveness or implementation refinement. 

Run `z3 formal/nominal-local-lifecycle-v1.smt2`.
