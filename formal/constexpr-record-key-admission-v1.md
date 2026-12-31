# Computed closed Record key admission: abstract proof obligations

This model accompanies the owner-directed computed key target in #329 and the
shared guest corpus in atto-platform-conformance #748. It is not a second
syntax revision and does not change historical (:v), Pair, Map or DynRecord
semantics.

The model takes a resolved string, proof of constexpr availability, purity,
string typing and identifier-domain membership as premises. It uses exact
string equality for field identity. An invalid or duplicate insertion leaves
the existing abstract map unchanged, an admitted insertion preserves the
payload and every other field. The preflight count model requires the shape
to be admitted before scheduling initializers. The count property is only
an abstract scheduling obligation, not a proof of source-order evaluation.

Z3 checks 11 counterexample queries and three satisfiable control witnesses,
including one intentionally omitted duplicate guard. The model does not
establish production lexer correctness, Unicode identifier membership,
expression purity, constexpr lowering, ownership, runtime failure atomicity,
or backend parity. Compiler and guest execution are separately required.
