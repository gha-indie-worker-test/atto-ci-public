# Synthetic escape-graph parity fixtures (proposed)

Companion to the merged escape analysis contract. The JSON fixture file defines
an explicitly synthetic graph: node ordinals, allocation kinds, directed
holder-to-referent retention edges, roots tagged by one boundary bit, scope
partial flag and expected may-mask. UNKNOWN is independent of other bits;
partial scope adds UNKNOWN everywhere. Zero means absent in the supplied
complete graph, not permission to allocate on the stack.

All eight atto-source.* implementations should replay these cases in their
independent graph solver tests before connecting their own checked typed
producers. For actual producer parity use real source fixtures, stable semantic
identities and complete provenance, compare normalized output, and separately
verify legality, allocation counts, effects, destruction and emitted guests.
No arbitrary cross-actor closure transport is permitted by the exposure bit.
This fixture file is not a wire format ratification, compiler extraction proof,
or approval to transfer private source.

The eight expected masks were checked by an independent bounded edge-relaxation
model in V8. This is a small public source-free reference test only.
