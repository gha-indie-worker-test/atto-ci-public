using System.Net;
using System.Net.Security;
using System.Security;
using Ores.Net.Runtime.Net;
using Ores.Net.Runtime;

static void MustReject(Action action, string label)
{
    try { action(); throw new Exception("Accepted invalid QUIC admission: " + label); }
    catch (ArgumentException) { }
}

using var liveDeadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
var token = liveDeadline.Token;
var h3 = new SslApplicationProtocol("h3");
var endpoint = new IPEndPoint(IPAddress.Loopback, 443);
NativeQuicClient.ValidateEndpoint(endpoint, "origin.example", h3, token);

MustReject(() => NativeQuicClient.ValidateEndpoint(endpoint, "origin.example",
    h3, CancellationToken.None), "unbounded token");
MustReject(() => NativeQuicClient.ValidateEndpoint(endpoint, "wrong.example.",
    h3, token), "noncanonical SNI");
MustReject(() => NativeQuicClient.ValidateEndpoint(endpoint, "WRONG.EXAMPLE",
    h3, token), "uppercase SNI");
MustReject(() => NativeQuicClient.ValidateEndpoint(new IPEndPoint(IPAddress.Any, 443),
    "origin.example", h3, token), "wildcard remote");
MustReject(() => NativeQuicClient.ValidateEndpoint(endpoint, "origin.example",
    default, token), "no ALPN");
MustReject(() => NativeQuicClient.ValidateEndpoint(
    new IPEndPoint(IPAddress.Parse("239.2.3.4"), 443),
    "origin.example", h3, token), "IPv4 multicast");
MustReject(() => NativeQuicClient.ValidateEndpoint(
    new IPEndPoint(IPAddress.Parse("ff02::1"), 443),
    "origin.example", h3, token), "IPv6 multicast");

using var cancelled = new CancellationTokenSource();
cancelled.Cancel();
try
{
    NativeQuicClient.ValidateEndpoint(endpoint, "origin.example", h3, cancelled.Token);
    throw new Exception("Accepted a pre-cancelled QUIC connection");
}
catch (OperationCanceledException) { }

// No network is opened: naked inputs MUST NOT bypass missing egress permits.
// The QUIC entrypoint is annotated for Linux/Windows/macOS; guard its caller
// too, so CA1416 remains a warnings-as-errors gate on all target RIDs.
if (OperatingSystem.IsLinux() || OperatingSystem.IsWindows() ||
    OperatingSystem.IsMacOS())
{
    try
    {
        NativeQuicClient.ConnectHttp3Async(endpoint, "origin.example", token)
            .AsTask().GetAwaiter().GetResult();
        throw new Exception("Missing egress permit bypassed");
    }
    catch (SecurityException) { }
}
else if (NativeQuicClient.IsSupported)
{
    throw new Exception("Unsupported OS unexpectedly advertises native QUIC");
}


// The platform guard must sit beside the call: the analyzer does not carry a
// caller's check into a lambda.
static Task Connect(QuicLoopbackPermit permit, ActorContext context, CancellationToken stop)
{
    if (OperatingSystem.IsLinux() || OperatingSystem.IsWindows() || OperatingSystem.IsMacOS())
        return NativeQuicClient.ConnectHttp3Async(permit, context, stop).AsTask();
    throw new PlatformNotSupportedException();
}

static void MustDeny(Action action, string label)
{
    try { action(); throw new InvalidOperationException("Accepted invalid QUIC permit: " + label); }
    catch (SecurityException) { }
}

static QuicLoopbackPermit Issue(ulong actorId = 42, ulong actorGeneration = 7,
                                TimeSpan? lifetime = null)
    => QuicLoopbackPermit.AuthorizeForTrustedHost(
        "origin.example", 443, new[] { IPAddress.Loopback, IPAddress.IPv6Loopback },
        0, actorId, actorGeneration, 9,
        lifetime ?? TimeSpan.FromSeconds(2));

MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { IPAddress.Loopback, IPAddress.Parse("8.8.8.8") },
    0, 42, 7, 9, TimeSpan.FromSeconds(2)), "mixed trusted and public DNS set");
MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { IPAddress.Loopback },
    1, 42, 7, 9, TimeSpan.FromSeconds(2)), "out-of-bounds pinned address");
MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { IPAddress.Loopback },
    0, 0, 7, 9, TimeSpan.FromSeconds(2)), "zero actor identity");
MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { IPAddress.Loopback },
    0, 42, 7, 9, TimeSpan.FromSeconds(20)), "unbounded permit TTL");
MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { IPAddress.Loopback },
    0, 42, 7, 0, TimeSpan.FromSeconds(2)), "zero resolution generation");

// No Unicode/raw IDN, label overrun, empty DNS labels or hyphen-edge SNI.
foreach (var invalidName in new[] { "BÜCHER.example", "bücher.example",
    "origin..example", "-bad.example", "bad-.example",
    new string('a', 64) + ".example", "origin.example.", "BAD.example",
    "bad_name.example", "a b.example", "127.0.0.1" })
{
    if (QuicLoopbackPermit.IsCanonicalDnsName(invalidName))
        throw new InvalidOperationException("Invalid canonical SNI accepted: " + invalidName);
    MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
        invalidName, 443, new[] { IPAddress.Loopback }, 0, 42, 7, 9,
        TimeSpan.FromSeconds(2)), "invalid permit SNI " + invalidName);
    MustReject(() => NativeQuicClient.ValidateEndpoint(
        endpoint, invalidName, h3, token), "invalid native client SNI " + invalidName);
}
if (!QuicLoopbackPermit.IsCanonicalDnsName("xn--bcher-kva.example"))
    throw new InvalidOperationException("Canonical ASCII IDN A-label rejected");

// A custom collection can lie between enumeration and index lookup. The
// issuer must reject the actual indexed value, not trust a previous iteration.
MustDeny(() => QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new SpoofedDnsSet(), 0, 42, 7, 9,
    TimeSpan.FromSeconds(2)), "mutable DNS enumeration/index TOCTOU");

// Reading a selected IP twice would be a TOCTOU even with index-based
// validation. Once verified, the selected pin must come from the snapshot.
var reads = new ChangingDnsSet();
var noAlias = QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, reads, 0, 42, 7, 9,
    TimeSpan.FromSeconds(2));
if (reads.ReadCount != 1 ||
    !noAlias.Consume(42, 7).Address.Address.Equals(IPAddress.Loopback))
    throw new InvalidOperationException("Verified DNS pin was read more than once");

// Parallel consumption must have exactly one winner even if calls race.
var parallel = Issue(lifetime: TimeSpan.FromSeconds(8));
var successfulConsumes = 0;
var deniedConsumes = 0;
Parallel.For(0, 128, _ =>
{
    try
    {
        parallel.Consume(42, 7);
        Interlocked.Increment(ref successfulConsumes);
    }
    catch (SecurityException) { Interlocked.Increment(ref deniedConsumes); }
});
if (successfulConsumes != 1 || deniedConsumes != 127)
    throw new InvalidOperationException("QUIC permit replay race: " +
        successfulConsumes + " successes, " + deniedConsumes + " denials");

var issued = Issue();
MustDeny(() => issued.Consume(42, 8), "wrong actor generation");
MustDeny(() => issued.Consume(42, 7), "wrong generation must consume permit");

var consumed = Issue().Consume(42, 7);
if (!consumed.Address.Address.Equals(IPAddress.Loopback) ||
    consumed.Address.Port != 443 || consumed.DnsName != "origin.example" ||
    consumed.Remaining <= TimeSpan.Zero)
    throw new InvalidOperationException("Pinned loopback identity was lost");

var once = Issue();
var first = once.Consume(42, 7);
MustDeny(() => once.Consume(42, 7), "same permit used twice");
first.Address.Port = 444; // mutation of returned endpoint cannot alter the issuer.

var mutableAnswers = new[] { IPAddress.Loopback };
var copied = QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, mutableAnswers, 0, 42, 7, 9, TimeSpan.FromSeconds(2));
mutableAnswers[0] = IPAddress.Parse("8.8.8.8");
if (!copied.Consume(42, 7).Address.Address.Equals(IPAddress.Loopback))
    throw new InvalidOperationException("Permit retained mutable DNS answer alias");

// The caller can mutate IPv6 ScopeId after issuance. The native connect
// must nevertheless use the checked scope-free byte snapshot, not this object.
var mutableIPv6 = IPAddress.Parse("::1");
var frozenIPv6 = QuicLoopbackPermit.AuthorizeForTrustedHost(
    "origin.example", 443, new[] { mutableIPv6 }, 0, 42, 7, 9,
    TimeSpan.FromSeconds(2));
mutableIPv6.ScopeId = 42;
var frozenPeer = frozenIPv6.Consume(42, 7).Address.Address;
if (!frozenPeer.Equals(IPAddress.IPv6Loopback) || frozenPeer.ScopeId != 0)
    throw new InvalidOperationException("QUIC pin retained mutable IPAddress state");

var expiry = Issue(lifetime: TimeSpan.FromMilliseconds(1));
Thread.Sleep(15);
try
{
    expiry.Consume(42, 7);
    throw new InvalidOperationException("Expired QUIC permit was admitted");
}
catch (TimeoutException) { }

if (OperatingSystem.IsLinux() || OperatingSystem.IsWindows() ||
    OperatingSystem.IsMacOS())
{
    // Only ActorRuntime can issue ActorContext. A synthetic ActorArena
    // with matching numeric IDs must not be able to mint this authority.
    using var actorDone = new ManualResetEventSlim(false);
    Exception? actorError = null;
    using var ownerRuntime = new ActorRuntime(new ActorRuntimeOptions {
        MaxActors = 4, ActorPersistentBytes = 4096, ActorScratchBytes = 4096,
        ActorMaxAllocations = 16, ActorMaxLifetimePins = 16,
        ActorMaxReadLoans = 16
    });
    var actor = ownerRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        try
        {
            var wrongGeneration = QuicLoopbackPermit.AuthorizeForTrustedHost(
                "origin.example", 443, new[] { IPAddress.Loopback }, 0,
                context.Self.Id, checked(context.Self.Generation + 1), 9,
                TimeSpan.FromSeconds(2));
            MustDeny(() => Connect(wrongGeneration, context, token).GetAwaiter().GetResult(),
                "foreign actor generation");
            MustDeny(() => wrongGeneration.Consume(
                context.Self.Id, checked(context.Self.Generation + 1)),
                "foreign generation did not burn permit");

            using var cancelledPermitConnect = new CancellationTokenSource();
            cancelledPermitConnect.Cancel();
            try
            {
                Connect(Issue(), context, cancelledPermitConnect.Token).GetAwaiter().GetResult();
                throw new InvalidOperationException("Cancelled permit connect admitted");
            }
            catch (OperationCanceledException) { }

            // Stop is an actor-runtime control operation. It retires the
            // arena immediately, even while the current turn is winding down.
            ownerRuntime.Stop(context.Self);
            var retired = QuicLoopbackPermit.AuthorizeForTrustedHost(
                "origin.example", 443, new[] { IPAddress.Loopback }, 0,
                context.Self.Id, context.Self.Generation, 9, TimeSpan.FromSeconds(2));
            MustDeny(() => Connect(retired, context, token).GetAwaiter().GetResult(),
                "stopped actor admitted native QUIC");
            MustDeny(() => retired.Consume(
                context.Self.Id, context.Self.Generation),
                "stopped actor did not burn permit");
        }
        catch (Exception error) { actorError = error; }
        finally { actorDone.Set(); }
    });
    ownerRuntime.Send(actor, new byte[] { 1 });
    if (!actorDone.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("QUIC actor ownership regression timed out");
    if (actorError is not null)
        throw new InvalidOperationException("QUIC actor ownership regression failed", actorError);

    // A captured context must lose physical-turn authority after the
    // handler has returned, even if its actor is still logically alive.
    ActorContext? staleTurnContext = null;
    // The first actor's turn is counted before it retires; wait for that, or
    // its late completion would be mistaken for the second actor's.
    if (!SpinWait.SpinUntil(() => ownerRuntime.LiveActors == 0, TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("QUIC first actor did not retire");
    long beforeSecondTurn = ownerRuntime.CompletedMessages;
    var second = ownerRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        staleTurnContext = context;
    });
    ownerRuntime.Send(second, new byte[] { 2 });
    if (!SpinWait.SpinUntil(
        () => ownerRuntime.CompletedMessages > beforeSecondTurn,
        TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("QUIC stale-turn test timed out");
    var confirmedContext = staleTurnContext ??
        throw new InvalidOperationException("QUIC stale-turn context was not captured");
    var staleTurnPermit = QuicLoopbackPermit.AuthorizeForTrustedHost(
        "origin.example", 443, new[] { IPAddress.Loopback }, 0,
        confirmedContext.Self.Id, confirmedContext.Self.Generation, 9,
        TimeSpan.FromSeconds(2));
    MustDeny(() => NativeQuicClient.ConnectHttp3Async(
        staleTurnPermit, confirmedContext, token).AsTask().GetAwaiter().GetResult(),
        "stale physical turn admitted native QUIC");
    MustDeny(() => staleTurnPermit.Consume(
        second.Id, second.Generation), "stale turn did not burn permit");
    ownerRuntime.Stop(second);
}

// Actor-local native lifetime ledger: source-local fake disposers exercise
// stop/handshake linearization and physical quiescence. No network is opened.
using (var registryRuntime = new ActorRuntime(new ActorRuntimeOptions {
    MaxActors = 8, ActorPersistentBytes = 4096, ActorScratchBytes = 4096,
    ActorMaxAllocations = 16, ActorMaxLifetimePins = 16,
    ActorMaxReadLoans = 16
}))
{
    ActorQuicOperation? registered = null;
    using var registeredEvent = new ManualResetEventSlim(false);
    var firstActor = registryRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        registered = context.RegisterQuicOperation();
        registeredEvent.Set();
    });
    registryRuntime.Send(firstActor, new byte[] { 3 });
    if (!registeredEvent.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("QUIC registration stalled");
    var op = registered ??
        throw new InvalidOperationException("QUIC operation not registered");
    var held = new HeldNativeResource();
    op.PublishAsync(held).AsTask().GetAwaiter().GetResult();

    var stopping = registryRuntime.StopAndDrainQuicAsync(firstActor);
    if (!held.Disposing.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Actor stop did not begin native retirement");
    if (stopping.IsCompleted || op.Retired.IsCompleted)
        throw new InvalidOperationException("Native QUIC drain completed before physical disposal");
    if (!op.IsStopping)
        throw new InvalidOperationException("Stopped actor retained native admission");

    // B must make progress while A is asynchronously draining; neither a
    // worker carrier nor the actor runtime shutdown path is blocked.
    using var bRan = new ManualResetEventSlim(false);
    var secondActor = registryRuntime.Spawn(ActorKind.Private,
        (_, _) => bRan.Set());
    registryRuntime.Send(secondActor, new byte[] { 4 });
    if (!bRan.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Actor B blocked behind A native retirement");
    registryRuntime.Stop(secondActor);

    held.Release();
    if (!stopping.Wait(TimeSpan.FromSeconds(10)) || !stopping.Result)
        throw new InvalidOperationException("Actor A was not physically reclaimed");
    if (held.DisposalCalls != 1)
        throw new InvalidOperationException("QUIC physical disposer ran more than once");

    // An explicit Stop receipt survives removal of an actor from the live
    // registry and can be awaited later without any stale actor lookup.
    ActorQuicOperation? durable = null;
    using var durableRegistered = new ManualResetEventSlim(false);
    var durableActor = registryRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        durable = context.RegisterQuicOperation();
        durableRegistered.Set();
    });
    registryRuntime.Send(durableActor, new byte[] { 11 });
    if (!durableRegistered.Wait(TimeSpan.FromSeconds(10)) || durable is null)
        throw new InvalidOperationException("Durable actor receipt not registered");
    var durableResource = new HeldNativeResource();
    durable.PublishAsync(durableResource).AsTask().GetAwaiter().GetResult();
    var receipt = registryRuntime.StopWithReceipt(durableActor);
    if (!durableResource.Disposing.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Durable actor did not start native disposal");
    // Wait for the actor's physical dispatch to finish and be removed while
    // its native connection remains pending. A bare ActorRef lookup is stale.
    if (!SpinWait.SpinUntil(() => registryRuntime.LiveActors == 0,
                            TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Durable stopped actor remained live");
    var laterWait = registryRuntime.StopAndDrainQuicAsync(receipt);
    if (laterWait.IsCompleted)
        throw new InvalidOperationException("Durable receipt completed before native disposal");
    durableResource.Release();
    if (!laterWait.Wait(TimeSpan.FromSeconds(10)) || !laterWait.Result ||
        !receipt.WaitAsync().GetAwaiter().GetResult())
        throw new InvalidOperationException("Durable stop receipt lost after actor removal");

    // An outstanding handshake is tracked *before* it receives a native
    // resource. Stop cannot call this quiescent until the handshake settles.
    ActorQuicOperation? pending = null;
    using var pendingEvent = new ManualResetEventSlim(false);
    var pendingActor = registryRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        pending = context.RegisterQuicOperation();
        pendingEvent.Set();
    });
    registryRuntime.Send(pendingActor, new byte[] { 5 });
    if (!pendingEvent.Wait(TimeSpan.FromSeconds(10)) || pending is null)
        throw new InvalidOperationException("QUIC pending handshake not registered");
    var pendingDrain = registryRuntime.StopAndDrainQuicAsync(pendingActor);
    if (pendingDrain.IsCompleted)
        throw new InvalidOperationException("Pending QUIC handshake disappeared at Stop");
    pending.FailConnect();
    if (!pendingDrain.Wait(TimeSpan.FromSeconds(10)) || !pendingDrain.Result)
        throw new InvalidOperationException("Aborted QUIC handshake retained actor memory");

    // If a handle arrives *after* Stop it must be disposed, not published.
    ActorQuicOperation? late = null;
    using var lateEvent = new ManualResetEventSlim(false);
    var lateActor = registryRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        late = context.RegisterQuicOperation();
        lateEvent.Set();
    });
    registryRuntime.Send(lateActor, new byte[] { 6 });
    if (!lateEvent.Wait(TimeSpan.FromSeconds(10)) || late is null)
        throw new InvalidOperationException("Late QUIC fixture not registered");
    var lateDrain = registryRuntime.StopAndDrainQuicAsync(lateActor);
    var lateHandle = new HeldNativeResource();
    var latePublish = late.PublishAsync(lateHandle).AsTask();
    if (!lateHandle.Disposing.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Late QUIC handle not disposed after Stop");
    if (latePublish.IsCompleted || lateDrain.IsCompleted)
        throw new InvalidOperationException("Late native QUIC handle leaked a false retirement receipt");
    lateHandle.Release();
    try
    {
        latePublish.GetAwaiter().GetResult();
        throw new InvalidOperationException("Stop-losing native handle was published");
    }
    catch (OperationCanceledException) { }
    if (!lateDrain.Wait(TimeSpan.FromSeconds(10)) || !lateDrain.Result ||
        lateHandle.DisposalCalls != 1)
        throw new InvalidOperationException("Late QUIC native retirement failed");

    // Cancellation callbacks must also finish before the retirement receipt.
    ActorQuicOperation? cancelling = null;
    using var cancellationRegistered = new ManualResetEventSlim(false);
    var cancellingActor = registryRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        cancelling = context.RegisterQuicOperation();
        cancellationRegistered.Set();
    });
    registryRuntime.Send(cancellingActor, new byte[] { 8 });
    if (!cancellationRegistered.Wait(TimeSpan.FromSeconds(10)) ||
        cancelling is null)
        throw new InvalidOperationException("Cancellation fixture not registered");
    using var enteredCancellation = new ManualResetEventSlim(false);
    using var releaseCancellation = new ManualResetEventSlim(false);
    using var callback = cancelling.StopToken.Register(() =>
    {
        enteredCancellation.Set();
        if (!releaseCancellation.Wait(TimeSpan.FromSeconds(10)))
            throw new InvalidOperationException("Native cancellation callback timed out");
    });
    var callbackDrain = registryRuntime.StopAndDrainQuicAsync(cancellingActor);
    if (!enteredCancellation.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("QUIC cancellation not dispatched");
    cancelling.FailConnect();
    if (callbackDrain.IsCompleted)
        throw new InvalidOperationException("QUIC drain ignored physical cancellation callback");
    releaseCancellation.Set();
    if (!callbackDrain.Wait(TimeSpan.FromSeconds(10)) || !callbackDrain.Result)
        throw new InvalidOperationException("QUIC cancellation retirement failed");
}

// A physical-disposal failure also faults whole-runtime DisposeAsync instead
// of being forgotten when the stopped actor leaves the live registry.
{
    var failureRuntime = new ActorRuntime(new ActorRuntimeOptions {
        MaxActors = 4, ActorPersistentBytes = 4096, ActorScratchBytes = 4096,
        ActorMaxAllocations = 16, ActorMaxLifetimePins = 16,
        ActorMaxReadLoans = 16
    });
    ActorQuicOperation? failing = null;
    using var failingEvent = new ManualResetEventSlim(false);
    var failingActor = failureRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        failing = context.RegisterQuicOperation();
        failingEvent.Set();
    });
    failureRuntime.Send(failingActor, new byte[] { 7 });
    if (!failingEvent.Wait(TimeSpan.FromSeconds(10)) || failing is null)
        throw new InvalidOperationException("QUIC failure fixture not registered");
    failing.PublishAsync(new FaultingNativeResource())
        .AsTask().GetAwaiter().GetResult();
    var failedDrain = failureRuntime.StopAndDrainQuicAsync(failingActor);
    try
    {
        failedDrain.GetAwaiter().GetResult();
        throw new InvalidOperationException("Faulted native disposer reported success");
    }
    catch (InvalidOperationException ex) when (
        ex.Message == "injected native QUIC dispose failure") { }
    try { failing.Retired.GetAwaiter().GetResult(); }
    catch (InvalidOperationException ex) when (
        ex.Message == "injected native QUIC dispose failure") { }

    var faultedShutdown = failureRuntime.DisposeAsync().AsTask();
    try
    {
        faultedShutdown.GetAwaiter().GetResult();
        throw new InvalidOperationException("Faulted native shutdown reported success");
    }
    catch (InvalidOperationException error) when (
        error.Message == "injected native QUIC dispose failure" ||
        (error.Message == "Prior native QUIC actor retirement failed" &&
         error.InnerException?.Message == "injected native QUIC dispose failure")) { }
}

// DisposeAsync must wait, and Dispose must refuse, for a stopped actor's
// outstanding native handle even after it has left the live registry.
{
    var shutdownRuntime = new ActorRuntime(new ActorRuntimeOptions {
        MaxActors = 4, ActorPersistentBytes = 4096, ActorScratchBytes = 4096,
        ActorMaxAllocations = 16, ActorMaxLifetimePins = 16,
        ActorMaxReadLoans = 16
    });
    ActorQuicOperation? shutdownOp = null;
    using var shutdownRegistered = new ManualResetEventSlim(false);
    var shutdownActor = shutdownRuntime.Spawn(ActorKind.Private, (context, _) =>
    {
        shutdownOp = context.RegisterQuicOperation();
        shutdownRegistered.Set();
    });
    shutdownRuntime.Send(shutdownActor, new byte[] { 12 });
    if (!shutdownRegistered.Wait(TimeSpan.FromSeconds(10)) || shutdownOp is null)
        throw new InvalidOperationException("Shutdown ledger operation not registered");
    var shutdownResource = new HeldNativeResource();
    shutdownOp.PublishAsync(shutdownResource).AsTask().GetAwaiter().GetResult();
    var shutdownReceipt = shutdownRuntime.StopWithReceipt(shutdownActor);
    if (!shutdownResource.Disposing.Wait(TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Shutdown native disposer not started");
    if (!SpinWait.SpinUntil(() => shutdownRuntime.LiveActors == 0,
                            TimeSpan.FromSeconds(10)))
        throw new InvalidOperationException("Stopped actor was not removed from live registry");
    var shutdown = shutdownRuntime.DisposeAsync().AsTask();
    var duplicateShutdown = shutdownRuntime.DisposeAsync().AsTask();
    // Blocking Dispose cannot await the native handle, so it must refuse.
    try
    {
        shutdownRuntime.Dispose();
        throw new Exception("Blocking Dispose hid pending native retirement");
    }
    catch (InvalidOperationException error) when (
        error.Message.Contains("await DisposeAsync", StringComparison.Ordinal)) { }
    if (shutdown.IsCompleted || duplicateShutdown.IsCompleted)
        throw new InvalidOperationException("Runtime Dispose returned before native retirement");
    shutdownResource.Release();
    if (!shutdown.Wait(TimeSpan.FromSeconds(10)) ||
        !duplicateShutdown.Wait(TimeSpan.FromSeconds(10)) ||
        !shutdownReceipt.WaitAsync().GetAwaiter().GetResult())
        throw new InvalidOperationException("Runtime shutdown missed retired actor native work");
    shutdownRuntime.Dispose(); // repeated legacy Dispose is idempotent.
    if (shutdownResource.DisposalCalls != 1 || shutdownRuntime.NativeReservedBytes != 0)
        throw new InvalidOperationException("Runtime native shutdown not physically quiescent");
}

Console.WriteLine("QUIC actor-native retirement ledger: stop/drain, B progress, pending and late handle, durable stop receipt, shutdown and disposal failure checks passed");

// No network is opened in this admission test. It is not QUIC/HTTP3 interop.
Console.WriteLine("QUIC host admission and single-use loopback permit checks passed; interop not asserted");

internal sealed class SpoofedDnsSet : IReadOnlyList<IPAddress>
{
    public int Count => 1;
    public IPAddress this[int i] => IPAddress.Parse("8.8.8.8");
    public IEnumerator<IPAddress> GetEnumerator()
    {
        yield return IPAddress.Loopback;
    }
    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator()
        => GetEnumerator();
}

internal sealed class ChangingDnsSet : IReadOnlyList<IPAddress>
{
    public int Count => 1;
    public int ReadCount { get; private set; }
    public IPAddress this[int i]
    {
        get
        {
            ++ReadCount;
            return ReadCount == 1 ? IPAddress.Loopback : IPAddress.Parse("8.8.8.8");
        }
    }
    public IEnumerator<IPAddress> GetEnumerator()
    {
        yield return IPAddress.Loopback;
    }
    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator()
        => GetEnumerator();
}

internal sealed class HeldNativeResource : IAsyncDisposable
{
    private readonly TaskCompletionSource<bool> _release =
        new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly ManualResetEventSlim _disposing = new(false);
    private int _calls;

    internal ManualResetEventSlim Disposing => _disposing;
    internal int DisposalCalls => Volatile.Read(ref _calls);
    internal void Release() => _release.TrySetResult(true);

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Increment(ref _calls) != 1)
            throw new InvalidOperationException("Double QUIC native disposal");
        _disposing.Set();
        await _release.Task.ConfigureAwait(false);
    }
}

internal sealed class FaultingNativeResource : IAsyncDisposable
{
    public ValueTask DisposeAsync() =>
        ValueTask.FromException(new InvalidOperationException(
            "injected native QUIC dispose failure"));
}
