using System.Runtime.CompilerServices;

// Statically linked *generated* guest. Host performs measurement only.
[MethodImpl(MethodImplOptions.NoInlining)]
static long Guest() => Oreslang.Generated.OresProgram.Run();
const int iterations = 10000;
for (int i = 0; i < 128; i++)
    if (Guest() != 238) throw new InvalidOperationException("warmup guest");
_ = GC.GetAllocatedBytesForCurrentThread();
int gc0 = GC.CollectionCount(0), gc1 = GC.CollectionCount(1), gc2 = GC.CollectionCount(2);
long before = GC.GetAllocatedBytesForCurrentThread();
long checksum = 0;
for (int i = 0; i < iterations; i++) checksum += Guest();
long bytes = GC.GetAllocatedBytesForCurrentThread() - before;
int collections = GC.CollectionCount(0) - gc0 + GC.CollectionCount(1) - gc1 + GC.CollectionCount(2) - gc2;
if (checksum != iterations * 238L || bytes != 0 || collections != 0)
    throw new InvalidOperationException($"checksum={checksum} bytes={bytes} collections={collections}");
Console.WriteLine($"SCALAR_SWITCH_ALLOC_PASS calls={iterations} guest_dispatches={iterations * 100} checksum={checksum} managed_bytes={bytes} collections={collections}");
