# Byte witness coherence v1

Proposed application of [receiver conformance](implements-receiver-conformance-v1.md), [contract domains](contract-domain-conformance-v1.md) and [structural witnesses](structural-member-witness-v1.md).

1. Resolve the receiver and substituted contract by canonical package identity. Collect the declared implements edges. A profile supporting out-of-line impl bodies must bind each body to its authorized owner and method. An impl block cannot silently add a second conformance clause.
2. Reject unauthenticated third-party attachments, duplicate bodies and overlapping implementations that could provide two witnesses for the same instantiation. Check before dead-code removal. Report both source spans. Import order cannot decide.
3. Validate visibility, parameter and outcome types, receiver mutability, loan duration, allocation and suspension bounds. Reject a consuming writer for a borrowed source. A concrete compatible override resolves conflicting defaults. Two unresolved defaults are ambiguous.
4. For an explicit ~Reader projection, check the entire visible shape. It grants neither nominal Readable<T> stream dispatch nor file, actor or transfer authority. A nominal parameter still requires its own witness.
5. Static specialization calls the selected implementation. Dynamic AOT dispatch uses an authenticated table for the same substitution and receiver adjustment. Evaluate receiver and arguments once. Preserve effects, cleanup and errors in both paths. An unsupported profile rejects before artifact emission.

Test class and struct receivers, reversed import order, duplicate impl, private or static lookalikes, changed effect, retained borrow, generic overlap and explicit default conflict resolution. Compare output bytes, callback counts and ownership after failure across dispatch modes.
