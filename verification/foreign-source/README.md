# Custom foreign source reference fixture

Host-level fixture, not Atto compiler or runtime qualification. Java and C# implement checked signed-i64 multiply by three followed by checked addition; intermediate overflow fails even when final mathematical sum fits. Expected result combine(11,9) = 42.

Java: compile fixture separately with javac -d "$work" ForeignMath.java, then compile the reference with javac -cp "$work" -d "$work" ForeignMathReference.java and execute java -cp "$work" ForeignMathReference. Use a new temporary directory. Actual local OpenJDK 21 result: 82 valid, 62 overflow, 144 total. The reference allocates BigInteger objects; no allocation-free claim.

.NET: publish dotnet/Reference.csproj using .NET 10 NativeAOT on linux-x64, then run the resulting native application. Expected census 82 valid, 62 overflow. NOT_EXECUTED.

Future compiler acceptance: import the separately built fixture class/assembly by pinned artifact identity, invoke combine(11,9) from actual Atto source with explicit host authorization, verify 42 on standalone native targets. Map foreign exceptions according to the eventual normative contract. No dynamic loading fallback, no implied general foreign object or zero-GC guarantee.
