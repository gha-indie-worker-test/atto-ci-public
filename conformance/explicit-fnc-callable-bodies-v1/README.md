# Complete source target fixtures

Five positive programs (return 42) and five negative programs. Compile and execute each independently; no combined duplicate members. Negative diagnostic must distinguish unmarked head, duplicate parameter, missing result annotation, result mismatch, and missing terminator respectively. For duplicate parameter, use the diagnostic at declaration, not downstream arity. These files have not been run by a production Atto compiler. The abstract model is a separate check. No backend PASS claims.
