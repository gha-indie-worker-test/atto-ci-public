# Foreign scalar Math conformance candidate

Sibling tests: atto-source.java#3394 and atto-source.net#926.
Current quoted import syntax and explicit host capability only; lexical unsafe and general package imports are separate gates.

| abs operand | max operand | expected |
| ---: | ---: | ---: |
| -42 | 10 | 42 |
| -7 | 19 | 19 |
| 0 | -1 | 0 |

Run `java verification/foreign-math/MathParity.java` on JDK 21+. The source was executed locally on OpenJDK 21, producing `JAVA_HOST_REFERENCE_PASS pairs=144 fixtures=3 min_value_overflow=wrap`. This checks the Java host function against a mathematical reference over a finite domain; it does not execute Atto or .NET.

The shared signed-i64 domain excludes the minimum signed i64 operand for absolute value. Java Math.abs(long) returns Long.MIN_VALUE for that input; System.Math.Abs(long) is documented to throw OverflowException. Do not silently treat these raw calls as semantically identical. The .NET boundary result must still be executed and checked.

Proposed decision (not normative): retain documented foreign method behavior at the raw import boundary; provide separately named checked Atto adapters with consistent overflow errors and explicit effect declarations. Require native runtime tests for both behaviors before promoting. No claim of zero allocation, general foreign ownership, AOT qualification or full backend parity.
