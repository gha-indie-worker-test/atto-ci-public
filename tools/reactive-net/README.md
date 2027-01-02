# Offline static signals on .NET

Use the pinned checkouts in the reactive-net workflow. Build with
`bash tools/reactive-net/build.sh atto-source.llvm ./attoc-net`.
The compiler accepts UTF-8 source on stdin (64 KiB maximum) and emits a
C# class with a static long Run method. Check exit status before use.
No guest compiler is needed at runtime. This is an opt-in offline target
using the shared frontend, separate from the ordinary .NET driver.

The Linux x64 Native AOT test compiles each admitted source into a distinct
class in one executable. It invokes each entry in a fresh process.
Expectations stay outside the executable. The checker exercises checked
overflow and requires diagnostics with empty output for rejections.

The static plan eliminates the graph and uses method locals. The common
library check audits structure only. These tests do not link the new
portable helpers, certify freestanding images, or implement dynamic
allocation, asynchronous waits, actor sharing or transaction rollback.
