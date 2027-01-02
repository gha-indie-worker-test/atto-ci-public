namespace Atto.Net.Tenancy;

/// <summary>Who vouches for a guest. The default value is the one that is refused.</summary>
public enum GuestTrust
{
    /// <summary>
    /// Code from a tenant that nobody here reviewed. Refused until the Spectre tests and an outside security review
    /// have passed.
    /// </summary>
    Untrusted = 0,
    /// <summary>The operator reviewed this exact library. The core still confines it.</summary>
    Reviewed = 1
}

/// <summary>
/// Whether the other hardware thread of a core stays idle while a guest runs. Linux 5.14 and later can do it, at the price of
/// throughput.
/// </summary>
public enum CoreScheduling
{
    /// <summary>It runs whatever the system likes.</summary>
    Off = 0,
    /// <summary><see cref="TenantVMHost.BesideGuests"/> says whether it worked.</summary>
    IfPossible = 1,
    /// <summary>The host does not start if it would be <see cref="BesideGuests.Unavailable"/>.</summary>
    Required = 2
}

/// <summary>
/// What can run on the other hardware thread of a core while a guest runs on it. Two such threads share caches, so one can
/// measure what the other does.
/// </summary>
public enum BesideGuests
{
    /// <summary>The host was not asked to prevent it.</summary>
    NotAsked = 0,
    /// <summary>Nothing.</summary>
    Nothing = 1,
    /// <summary>This machine shows no core with two hardware threads. A virtual machine may hide that it has them.</summary>
    NotNeeded = 2,
    /// <summary>Anything, and the system cannot prevent it.</summary>
    Unavailable = 3
}

/// <summary>
/// Whether a processor forgets what it learned about branches between two tenants. This needs Linux with the kernel module in
/// tools/tenant-vm/kernel of atto-source.llvm, and a free core for each carrier.
/// </summary>
public enum PredictorFlush
{
    /// <summary>It remembers.</summary>
    Off = 0,
    /// <summary><see cref="TenantVMHost.Predictors"/> says whether it worked.</summary>
    IfPossible = 1,
    /// <summary>The host does not start if it would be <see cref="Predictors.Unavailable"/>.</summary>
    Required = 2
}

/// <summary>
/// What a processor learned about branches from one tenant can steer what it runs ahead of time for the next one.
/// </summary>
public enum Predictors
{
    /// <summary>The host was not asked to prevent it.</summary>
    NotAsked = 0,
    /// <summary>The processor forgets it before another tenant runs there.</summary>
    Flushed = 1,
    /// <summary>There is no kernel module, no permission to use it, or fewer free cores than carriers.</summary>
    Unavailable = 3
}

/// <summary>
/// Runs tenant VMs inside this process, on the core that every Atto backend shares (libtenantvm, from
/// atto-source.llvm). Guests run on the core's own threads, never on a thread of the CLR, and only see their own memory.
/// Every member may be used from any thread.
/// </summary>
public sealed class TenantVMHost : IDisposable
{
    private readonly HostHandle _handle;
    private volatile bool _disposed; // the handle itself stays open for as long as a tenant uses it
    internal HostHandle Handle
    {
        get
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            return _handle;
        }
    }

    /// <summary>As it was when the host started.</summary>
    public BesideGuests BesideGuests { get; }

    /// <summary>As it was when the host started. If a flush fails later, the process ends.</summary>
    public Predictors Predictors { get; }

    /// <param name="corePath">Absolute path of libtenantvm. A process can use only one.</param>
    /// <param name="carriers">Threads that run guests.</param>
    /// <param name="maxTenants">Tenants that can be open at once.</param>
    /// <param name="coreScheduling">What may run beside a guest.</param>
    /// <param name="predictorFlush">What a processor remembers from one tenant to the next.</param>
    public TenantVMHost(string corePath, int carriers, int maxTenants, CoreScheduling coreScheduling = CoreScheduling.Off,
        PredictorFlush predictorFlush = PredictorFlush.Off)
    {
        if (!Enum.IsDefined(coreScheduling)) throw new ArgumentOutOfRangeException(nameof(coreScheduling));
        if (!Enum.IsDefined(predictorFlush)) throw new ArgumentOutOfRangeException(nameof(predictorFlush));
        ArgumentNullException.ThrowIfNull(corePath);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(carriers);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maxTenants);
        TenantVMCore.Use(corePath);
        _handle = new HostHandle();
        var options = new TenantVMCore.HostOptions
        {
            Carriers = (uint)carriers, MaxVms = (uint)maxTenants, CoreScheduling = coreScheduling, PredictorFlush = predictorFlush
        };
        if (_handle.Own(TenantVMCore.HostNew(in options)))
        {
            BesideGuests = TenantVMCore.BesideGuests(_handle);
            Predictors = TenantVMCore.Predictors(_handle);
            return;
        }
        _handle.Dispose();
        throw new InvalidOperationException("the tenant-VM core could not start"
            + (coreScheduling == CoreScheduling.Required ? ", or this system cannot schedule cores" : "")
            + (predictorFlush == PredictorFlush.Required ? ", or this system cannot flush branch predictors" : ""));
    }

    /// <summary>
    /// Admits a lowered guest library by its SHA-256. Loading a library already runs its code, so an untrusted one is
    /// refused before the file is opened.
    /// </summary>
    public TenantGuest LoadGuest(string path, string sha256, GuestTrust trust)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        if (trust != GuestTrust.Reviewed)
            throw new NotSupportedException("untrusted guests are refused until the tenant-VM core has passed its security review");
        CheckText(path, nameof(path));
        CheckText(sha256, nameof(sha256));
        if (sha256.Length != 64 || !sha256.All(char.IsAsciiHexDigit)) throw new ArgumentException("not a SHA-256", nameof(sha256));
        var guest = new GuestHandle();
        if (guest.Own(TenantVMCore.GuestLoad(path, sha256))) return new TenantGuest(guest);
        guest.Dispose();
        throw new InvalidDataException($"{path} is not a guest library with that SHA-256");
    }

    /// <summary>Reads the types of a guest whose actors take typed messages. They stay valid without the host and the guest.</summary>
    /// <param name="actorsJson">The text of actors.json, which is next to the guest's library.</param>
    /// <param name="sha256">The digest that the library was loaded with. The file of another build is refused.</param>
    /// <exception cref="ValueRefusedException">The message says what does not fit.</exception>
    public ActorTypes ReadActorTypes(string actorsJson, string sha256)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        CheckText(sha256, nameof(sha256));
        return new ActorTypes(actorsJson, sha256);
    }

    /// <summary>The core's own defaults. Change them with <c>with</c>.</summary>
    public TenantLimits DefaultLimits
    {
        get
        {
            TenantVMCore.DefaultLimits(out TenantLimits limits);
            return limits;
        }
    }

    /// <summary>Opens a tenant with the default limits and this deadline for one turn.</summary>
    /// <param name="turnDeadline">CPU time that one turn may use.</param>
    /// <inheritdoc cref="Open(string, TenantGuest, TenantLimits)"/>
    public TenantVM Open(string tenantId, TenantGuest guest, TimeSpan turnDeadline)
    {
        double milliseconds = turnDeadline.TotalMilliseconds;
        if (milliseconds is < 1 or > uint.MaxValue) throw new ArgumentOutOfRangeException(nameof(turnDeadline));
        return Open(tenantId, guest, DefaultLimits with { TurnDeadlineMs = (uint)milliseconds });
    }

    /// <param name="tenantId">Up to 128 ASCII letters, digits, and the characters . _ -</param>
    /// <exception cref="TenantVMException">The core refused, for example because the tenant is already open.</exception>
    public TenantVM Open(string tenantId, TenantGuest guest, TenantLimits limits)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        CheckText(tenantId, nameof(tenantId));
        ArgumentNullException.ThrowIfNull(guest);
        var vm = new VmHandle(_handle);
        if (vm.Own(TenantVMCore.OpenGuest(_handle, tenantId, guest.Handle, limits, out TenantVMStatus status)))
            return new TenantVM(vm);
        vm.Dispose();
        throw new TenantVMException($"cannot open tenant {tenantId}", status);
    }

    /// <summary>Accepts no more tenants. Open ones go on, and the core stops once they and their actors are disposed.</summary>
    public void Dispose()
    {
        _disposed = true;
        _handle.Dispose();
    }

    // C would cut the text at a NUL, and then two different tenants could end up with one name.
    private static void CheckText(string text, string name)
    {
        ArgumentException.ThrowIfNullOrEmpty(text, name);
        if (text.Contains('\0')) throw new ArgumentException("must not contain NUL", name);
    }
}

/// <summary>A guest library that was admitted. Tenants opened from it keep it loaded.</summary>
public sealed class TenantGuest : IDisposable
{
    internal TenantGuest(GuestHandle handle) => Handle = handle;
    internal GuestHandle Handle { get; }
    public void Dispose() => Handle.Dispose();
}

/// <summary>One tenant: its own memory, actors and limits.</summary>
public sealed class TenantVM : IDisposable
{
    private readonly VmHandle _handle;
    private int _disposed; // the handle itself stays open for as long as an actor uses it
    internal TenantVM(VmHandle handle) => _handle = handle;
    internal VmHandle Handle
    {
        get
        {
            ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
            return _handle;
        }
    }

    /// <param name="kind">Index of the actor kind in the guest library.</param>
    /// <exception cref="TenantVMException">The core refused, for example because the tenant is over its quota.</exception>
    public TenantActor Spawn(int kind)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(kind);
        var actor = new ActorHandle(Handle);
        if (actor.Own(TenantVMCore.Spawn(_handle.Host, _handle, (uint)kind, out TenantVMStatus status)))
            return new TenantActor(actor);
        actor.Dispose();
        throw new TenantVMException($"cannot start an actor of kind {kind}", status);
    }

    /// <summary>
    /// Gives its actors the code of another guest. They keep their references, their waiting messages and the state of their
    /// last turn. Going back to the earlier guest is another upgrade. <paramref name="next"/> may be disposed afterwards.
    /// </summary>
    /// <remarks>
    /// If an actor's messages changed, its old code first handles what waits for it, up to the last message that
    /// <paramref name="next"/> does not take. Meanwhile a call gets <see cref="TenantVMStatus.InterfaceChanged"/> for a message
    /// that the new guest does not take, and <see cref="TenantVMStatus.MailboxFull"/> for one that only the new guest takes.
    /// Afterwards those actors need the <see cref="ActorTypes"/> of <paramref name="next"/>.
    /// </remarks>
    /// <param name="patience">
    /// No turn of this tenant starts from now on, and this blocks up to so long for those that run and for old
    /// messages. Other tenants do not wait.
    /// </param>
    /// <exception cref="TenantVMException">
    /// The core refused, and the tenant goes on with the code it had. <see cref="TenantVMStatus.Busy"/> if a turn did not end
    /// in time.
    /// </exception>
    public TenantUpgrade Upgrade(TenantGuest next, TimeSpan patience)
    {
        ArgumentNullException.ThrowIfNull(next);
        double milliseconds = patience.TotalMilliseconds;
        if (milliseconds is < 0 or > uint.MaxValue) throw new ArgumentOutOfRangeException(nameof(patience));
        TenantVMStatus status = TenantVMCore.Upgrade(Handle.Host, _handle, next.Handle, (uint)milliseconds, out var result);
        return status switch
        {
            TenantVMStatus.Ok => new((long)result.CodeGeneration, (long)result.Switched, (long)result.Left),
            TenantVMStatus.InterfaceChanged or TenantVMStatus.StateChanged =>
                throw new TenantVMException($"cannot upgrade the tenant, because of actor kind {result.Kind}", status, (int)result.Kind),
            _ => throw new TenantVMException("cannot upgrade the tenant", status)
        };
    }

    /// <summary>What it has used so far. Still answers after the tenant has ended, and can wait for a moment while it ends.</summary>
    public TenantUsage Usage
    {
        get
        {
            TenantVMStatus status = TenantVMCore.Usage(Handle.Host, _handle, out TenantUsage usage);
            return status == TenantVMStatus.Ok ? usage : throw new TenantVMException("cannot read the usage", status);
        }
    }

    /// <summary>
    /// Blocks until the tenant has nothing to do, or has ended: no turn runs, no message waits, and no request is open at a
    /// service. False if that takes longer than the timeout.
    /// </summary>
    public bool WaitIdle(TimeSpan timeout)
    {
        double milliseconds = timeout.TotalMilliseconds;
        if (milliseconds is < 0 or > uint.MaxValue) throw new ArgumentOutOfRangeException(nameof(timeout));
        return TenantVMCore.WaitIdle(Handle.Host, _handle, (uint)milliseconds) == TenantVMStatus.Ok;
    }

    /// <summary>Ends the tenant now, also in the middle of a turn. Does not wait.</summary>
    public TenantVMStatus Kill() => TenantVMCore.Kill(Handle.Host, _handle);

    /// <summary>Lets the mail that is already queued run, then ends the tenant. Does not wait.</summary>
    public TenantVMStatus BeginShutdown() => TenantVMCore.BeginShutdown(Handle.Host, _handle);

    /// <summary>Blocks until the tenant has ended, its memory is gone, and no thread can be inside it.</summary>
    public TenantVMEnd WaitClosed()
    {
        int reason = TenantVMCore.WaitClosed(Handle.Host, _handle);
        return reason >= 0 ? (TenantVMEnd)reason : throw new InvalidOperationException("the core could not wait for the tenant");
    }

    /// <summary>Kills the tenant if it still runs. Does not wait. Calls to its actors then report that it ended.</summary>
    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _ = TenantVMCore.Kill(_handle.Host, _handle); // now, even if an actor keeps the handle open
        _handle.Dispose();
    }
}

/// <summary>What an upgrade did.</summary>
/// <param name="CodeGeneration">1 for the guest that the tenant was opened with, and one more with each upgrade.</param>
/// <param name="Switched">Actors that now run the new code.</param>
/// <param name="Left">Actors without state to take over, as main. They run the old code until they end.</param>
public readonly record struct TenantUpgrade(long CodeGeneration, long Switched, long Left);

/// <summary>How an asynchronous turn ended.</summary>
/// <param name="Reply">Empty unless the status is <see cref="TenantVMStatus.Ok"/>.</param>
public readonly record struct TenantTurn(TenantVMStatus Status, byte[] Reply);

/// <summary>An actor of one tenant.</summary>
public sealed class TenantActor : IDisposable
{
    private readonly ActorHandle _handle;
    internal TenantActor(ActorHandle handle) => _handle = handle;
    internal ActorHandle Handle => _handle;

    /// <summary>Runs one turn and blocks until it ends. Both buffers are copied, so the guest never sees CLR memory.</summary>
    /// <param name="replyLength">
    /// The length of the reply. For <see cref="TenantVMStatus.ReplyTooLarge"/> it is the length that would have been
    /// needed, and the turn has already run.
    /// </param>
    public unsafe TenantVMStatus Call(ReadOnlySpan<byte> input, Span<byte> reply, out int replyLength)
    {
        fixed (byte* from = input)
        fixed (byte* to = reply)
        {
            TenantVMStatus status = TenantVMCore.Call(_handle.Host, _handle, from, (uint)input.Length, to, (uint)reply.Length, out uint length);
            replyLength = checked((int)length);
            return status;
        }
    }

    /// <summary>
    /// Runs one turn without holding a thread. The input is copied before this returns. The task always completes, also if
    /// the tenant ends, and a refused turn completes at once with its status. The turn keeps its tenant from being
    /// collected, but disposing the tenant still ends it.
    /// </summary>
    public Task<TenantTurn> CallAsync(ReadOnlySpan<byte> input) => new PendingTurn(_handle).Start(input);

    /// <summary>Lets the mail that is already queued run, then ends the actor. Does not wait.</summary>
    public TenantVMStatus Stop() => TenantVMCore.StopActor(_handle.Host, _handle);

    /// <summary>Gives up this reference. The actor itself goes on until it stops or its tenant ends.</summary>
    public void Dispose() => _handle.Dispose();
}
