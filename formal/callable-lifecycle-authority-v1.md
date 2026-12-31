# Callable lifecycle authority refinement v1

Status: abstract policy model. Not an implementation or runtime proof.

Normalize all six header families before authorization. The trusted dispatcher distinguishes ordinary callables, private external zero-arity void spawn-only init, and private external one-argument void mailbox-only receive with authenticated mail type. Ordinary direct/self/super calls and method references cannot invoke lifecycle hooks. Trusted dispatch binds owner identity, current generation, liveness, phase and a one-use receipt; a source spelling conveys no authority.

The SMT model proves absence of forbidden states relative to these explicit predicates. It includes three positive witness queries and three deliberately weakened policies that admit counterexamples. It does not prove compiler metadata authenticity, scheduler atomicity, actual receipt consumption, durable replay prevention, or implementation refinement. Those require production transition-system proofs and negative guest tests. Do not promote backend parity based on this model.

Run `python3 formal/check-callable-lifecycle-authority-v1.py`.
