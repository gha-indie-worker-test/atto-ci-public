using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Atto.Generated;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Live = ActorGenerationUpgradeChecks.Live;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

// Upgrades live actors with images built by scripts/build-actor-image.sh. Run by
// ci/test-actor-image.sh, once on the CLR and once as a NativeAOT program.
var folder = args[0];
var native = args[1] == "native";

static void Require(bool condition, string label)
{
    if (!condition) throw new Exception("actor image: " + label);
}

string Sha(string name) => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(folder, name))));
ActorCodeGenerationV1 Load(string name) => ActorImageV1.LoadAsync(Path.Combine(folder, name), Sha(name)).GetAwaiter().GetResult();

// What the image says about itself is what the linked-in build of the same source says.
static IEnumerable<string> Blocks(IReadOnlyList<ActorStateBlockV1>? blocks) =>
    (blocks ?? []).Select(block => string.Join(',', block.From) + ">" + string.Join(',', block.To));
void SameVersion(ActorCodeGenerationV1 loaded, ActorCodeGenerationV1 linked) => Require(
    (loaded.StateDescriptor, loaded.LayoutIdentity, loaded.ProtocolCanonical, loaded.ControlCanonical) ==
    (linked.StateDescriptor, linked.LayoutIdentity, linked.ProtocolCanonical, linked.ControlCanonical) &&
    loaded.Fields.SequenceEqual(linked.Fields) && loaded.ConstantInitialized.SetEquals(linked.ConstantInitialized) &&
    Blocks(loaded.UpgradesFrom).SequenceEqual(Blocks(linked.UpgradesFrom)) &&
    Blocks(loaded.DowngradesTo).SequenceEqual(Blocks(linked.DowngradesTo)),
    "description differs from the linked version");

void Refused(string name, string? sha, string reason)
{
    try { ActorImageV1.LoadAsync(Path.Combine(folder, name), sha ?? Sha(name)).GetAwaiter().GetResult(); }
    catch (InvalidDataException refusal) when (refusal.Message.Contains(reason, StringComparison.Ordinal)) { return; }
    throw new Exception($"actor image: {name} was not refused with '{reason}'");
}

// Separate methods, so that no hidden local keeps an image alive.
[MethodImpl(MethodImplOptions.NoInlining)]
Live UpgradedToV2()
{
    var live = new Live(Load("v1"));
    Require(live.Send() == 6, "v1 runs");
    Require(live.Route.Upgrade(Load("v2")).Status == Status.Ok, "v2 installs");
    return live;
}

[MethodImpl(MethodImplOptions.NoInlining)]
void UnloadsWhenUnreachable()
{
    var live = UpgradedToV2();
    Require(Images.Mapped() is 1 or 2, "v2 is loaded");
    Images.Collect();
    Require(Images.Mapped() == 1, "the retired v1 is unloaded and the installed v2 is not");
    Require(live.Send() == 1001, "v2 still runs after v1 was unloaded");
}

// The program's own thread pool may grow, but an image with a runtime inside would add a thread each time.
[MethodImpl(MethodImplOptions.NoInlining)]
void ImagesHaveNoThreads()
{
    const int count = 12;
    int Threads() { using var self = Process.GetCurrentProcess(); return self.Threads.Count; }
    var before = Threads();
    var loaded = Enumerable.Range(0, count).Select(_ => Load("v1")).ToArray();
    Require(Images.Mapped() >= count, "every load has its own copy");
    var added = Threads() - before;
    Require(added < count, $"{count} images added {added} threads");
    GC.KeepAlive(loaded);
}

// Another thread collects while the actor runs.
void RunsDuringCollections()
{
    var live = new Live(Load("v1"));
    using var stop = new CancellationTokenSource();
    var collector = new Thread(() => { while (!stop.IsCancellationRequested) { _ = new byte[1000]; GC.Collect(); } });
    collector.Start();
    var clock = Stopwatch.StartNew();
    try
    {
        for (var i = 1; clock.ElapsedMilliseconds < 2000; i++)
            if (live.Send() != 5 + i) throw new Exception($"actor image: wrong reply in turn {i}");
    }
    finally { stop.Cancel(); collector.Join(); }
}

// The image has its own checked arithmetic; it must agree with the runtime's, failures included.
void SameArithmetic()
{
    Func<long, long, long>[] expected = [StrictSigned64Arithmetic.Add, StrictSigned64Arithmetic.Sub, StrictSigned64Arithmetic.Mul,
        StrictSigned64Arithmetic.DivTrunc, StrictSigned64Arithmetic.Rem, StrictSigned64Arithmetic.Mod, (a, _) => StrictSigned64Arithmetic.Neg(a)];
    var block = Load("arithmetic").UpgradesFrom![0].Compute;
    static string Outcome(Func<long> compute)
    {
        try { return compute().ToString(); }
        catch (ArithmeticException failure) { return failure.GetType().Name; }
    }
    void Compare(int op, long a, long b)
    {
        var wanted = Outcome(() => expected[op](a, b));
        var got = Outcome(() => { var result = new long[1]; block([op, a, b], result); return result[0]; });
        if (wanted != got) throw new Exception($"actor image: operation {op} on {a}, {b}: expected {wanted}, got {got}");
    }
    long[] edges = [0, 1, 2, 3, 7, 10, int.MaxValue, 1L << 31, uint.MaxValue, 1L << 32, (1L << 32) + 1,
        3037000499, 3037000500, 1L << 62, long.MaxValue - 1, long.MaxValue];
    edges = [.. edges, .. edges.Select(value => -value), long.MinValue];
    var random = new Random(20261231);
    for (var op = 0; op < expected.Length; op++)
    {
        foreach (var a in edges) foreach (var b in edges) Compare(op, a, b);
        // Shifts spread the sizes, so that products land on both sides of the limit.
        for (var i = 0; i < 5000; i++) Compare(op, random.NextInt64() >> random.Next(64), -random.NextInt64() >> random.Next(64));
    }
}

// An overflow in the image is the same exception as in linked-in code.
void OverflowIsAnException()
{
    var live = new Live(Load("max"));
    try { live.Send(); }
    catch (OverflowException) { return; }
    throw new Exception("actor image: overflow was not reported");
}

Require(RuntimeFeature.IsDynamicCodeSupported != native, "the program is not the kind of host this run is for");
Require(Images.Mapped() == 0, "nothing is loaded at the start");
UnloadsWhenUnreachable();
ImagesHaveNoThreads();
Images.Collect();
Require(Images.Mapped() == 0, "every image is unloaded once nothing uses it");

Refused("v1", new string('0', 64), "SHA-256 is");
Refused("v1", Sha("v1").ToUpperInvariant(), "SHA-256 is");
Refused("text", null, "not a native library");
Refused("cut", null, "not a native library");
Refused("empty-library", null, "not a v1 actor image");
Refused("newer", null, "unknown description");
Refused("bad-default", null, "unreadable default");
Refused("bad-block", null, "migration block does not fit");
Refused("large", null, "larger than");
Images.Collect();
Require(Images.Mapped() == 0, "a refused image stays loaded");

RunsDuringCollections();
OverflowIsAnException();
SameArithmetic();
var (v1, v2, v3) = (Load("v1"), Load("v2"), Load("v3"));
SameVersion(v1, Counter_V1.Generation);
SameVersion(v2, Counter_V2.Generation);
SameVersion(v3, Counter_V3.Generation);
ActorGenerationUpgradeChecks.Run(v1, v2, v3);
ActorGenerationCohortChecks.Run(v1, v2, v3);
// A loaded version also replaces, and is replaced by, one linked into the program.
ActorGenerationUpgradeChecks.Run(Counter_V1.Generation, v2, Counter_V3.Generation);
var (m1, m2, m3, m5) = (Load("m1"), Load("m2"), Load("m3"), Load("m5"));
SameVersion(m1, Counter_M1.Generation);
SameVersion(m2, Counter_M2.Generation);
SameVersion(m3, Counter_M3.Generation);
SameVersion(m5, Counter_M5.Generation);
ActorMigrationBlockChecks.Run(m1, m2, m3, m5);
Console.WriteLine($"PASS actor images on {(native ? "NativeAOT, no JIT" : "the CLR")}");

/// <summary>Asks the operating system, not the loader, which images are in the process.</summary>
internal static partial class Images
{
    [DllImport("libSystem.dylib")] private static extern uint _dyld_image_count();
    [DllImport("libSystem.dylib")] private static extern nint _dyld_get_image_name(uint index);

    public static int Mapped()
    {
        IEnumerable<string?> names = OperatingSystem.IsMacOS()
            ? Enumerable.Range(0, (int)_dyld_image_count()).Select(i => Marshal.PtrToStringUTF8(_dyld_get_image_name((uint)i)))
            : File.ReadLines("/proc/self/maps").Select(line => line.Split(' ', 6, StringSplitOptions.RemoveEmptyEntries).ElementAtOrDefault(5));
        return names.Where(name => name?.Contains("/atto-actor-image-", StringComparison.Ordinal) == true).Distinct().Count();
    }

    public static void Collect()
    {
        for (var i = 0; i < 3; i++) { GC.Collect(); GC.WaitForPendingFinalizers(); }
    }
}
