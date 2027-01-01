# Shared declaration identity census

Run `dotnet run --project verification/IdentityCensus/IdentityCensus.csproj -c Release` with .NET 10. The harness compiles the actual production encoder source directly, no copied implementation, and checks the shared 6,720-vector framed digest, 198 control-character cases, 16 boundary/Unicode cases. It is metadata conformance only; it does not qualify the compiler or NativeAOT. Pending executed evidence.
