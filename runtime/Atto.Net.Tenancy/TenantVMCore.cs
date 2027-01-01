using System.Runtime.InteropServices;

namespace Atto.Net.Tenancy;

/// <summary>How a request to the core ended. The numbers are frozen in TenantVmCApi.h, version 1.</summary>
public enum TenantVMStatus
{
    Ok = 0, InvalidArgument = 1, DuplicateTenant = 2, TenantQuota = 3, HeapQuota = 4, OutOfAddressSpace = 5,
    StaleHandle = 6, ForeignHandle = 7, NotRunning = 8, Busy = 9, PayloadTooLarge = 10, ActorQuota = 11,
    UnknownActor = 12, ActorStopping = 13, MailboxFull = 14, HeapBudget = 15, BadKind = 16, GuestError = 17,
    ReplyTooLarge = 18, TenantFailed = 19, HostClosed = 20, SignalHandlerLost = 21, ActorRestarted = 22,
    ActorTerminated = 23, ConfidentialComputeUnavailable = 24,
    /// <summary>Only for an upgrade: one of the two guests does not say what its actors take and keep.</summary>
    NoContract = 25,
    /// <summary>Only for an upgrade: a kind of actor takes or answers something else, is gone, or has another number.</summary>
    InterfaceChanged = 26,
    /// <summary>Only for an upgrade: a live actor keeps its state in another form than the new code reads.</summary>
    StateChanged = 27
}

/// <summary>Why a tenant VM ended. Frozen like <see cref="TenantVMStatus"/>.</summary>
public enum TenantVMEnd
{
    None = 0, MemoryFault = 1, WildAccess = 2, StackOverflow = 3, Trap = 4, TurnDeadline = 5, CpuBudget = 6,
    HostKill = 7, HostClosed = 8
}

/// <summary>The core refused to open a tenant, to start an actor, or to upgrade a tenant.</summary>
public sealed class TenantVMException(string action, TenantVMStatus status, int? kind = null)
    : InvalidOperationException($"{action}: {status}")
{
    public TenantVMStatus Status { get; } = status;
    /// <summary>
    /// The first actor kind in the way of an upgrade, for <see cref="TenantVMStatus.InterfaceChanged"/> and
    /// <see cref="TenantVMStatus.StateChanged"/>.
    /// </summary>
    public int? Kind { get; } = kind;
}

/// <summary>The C API of libtenantvm, version 12. None of the calls suppress the GC transition, because most can block.</summary>
internal static partial class TenantVMCore
{
    private const uint RequiredApiVersion = 12;
    private const string Library = "tenantvm";
    private static readonly Lock Gate = new();
    private static string? _path;
    private static nint _library;

    /// <summary>
    /// Has to come before every other call. One process has one core, because the core owns the process's fault handlers.
    /// </summary>
    internal static void Use(string path)
    {
        if (OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("the tenant-VM core needs Linux or macOS");
        if (!Path.IsPathFullyQualified(path)) throw new ArgumentException("the core's path must be absolute", nameof(path));
        path = Path.GetFullPath(path);
        lock (Gate)
        {
            if (_path is null)
            {
                _library = NativeLibrary.Load(path);
                _path = path;
                NativeLibrary.SetDllImportResolver(typeof(TenantVMCore).Assembly, static (name, _, _) => name == Library ? _library : 0);
            }
            else if (_path != path) throw new InvalidOperationException($"this process already uses the core at {_path}");
            uint version = ApiVersion();
            if (version < RequiredApiVersion)
                throw new NotSupportedException($"libtenantvm has API version {version}; this host needs {RequiredApiVersion}");
        }
    }

    [LibraryImport(Library, EntryPoint = "ores_vm_c_api_version")]
    private static partial uint ApiVersion();
    [StructLayout(LayoutKind.Sequential)]
    internal unsafe struct HostOptions
    {
        internal uint Carriers, MaxVms;
        internal CoreScheduling CoreScheduling;
        internal PredictorFlush PredictorFlush;
        private fixed uint _reserved[4];
    }
    [LibraryImport(Library, EntryPoint = "atto_vm_c_host_new")]
    internal static partial nint HostNew(in HostOptions options);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_core_scheduling")]
    internal static partial BesideGuests BesideGuests(HostHandle host);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_predictor_flush")]
    internal static partial Predictors Predictors(HostHandle host);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_host_free")]
    internal static partial void HostFree(nint host);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_guest_load", StringMarshalling = StringMarshalling.Utf8)]
    internal static partial nint GuestLoad(string path, string sha256);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_guest_free")]
    internal static partial void GuestFree(nint guest);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_default_open_options")]
    internal static partial void DefaultLimits(out TenantLimits limits);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_open_guest_with", StringMarshalling = StringMarshalling.Utf8)]
    internal static partial nint OpenGuest(HostHandle host, string tenant, GuestHandle guest, in TenantLimits limits, out TenantVMStatus status);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_upgrade")]
    internal static partial TenantVMStatus Upgrade(nint host, VmHandle vm, GuestHandle next, uint patienceMs, out UpgradeResult result);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_usage")]
    internal static partial TenantVMStatus Usage(nint host, VmHandle vm, out TenantUsage usage);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_vm_free")]
    internal static partial void VmFree(nint vm);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_spawn")]
    internal static partial nint Spawn(nint host, VmHandle vm, uint kind, out TenantVMStatus status);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_actor_free")]
    internal static partial void ActorFree(nint actor);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_call")]
    internal static unsafe partial TenantVMStatus Call(nint host, ActorHandle actor, byte* input, uint inputLength,
        byte* output, uint outputCapacity, out uint outputLength);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_stop_actor")]
    internal static partial TenantVMStatus StopActor(nint host, ActorHandle actor);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_begin_shutdown")]
    internal static partial TenantVMStatus BeginShutdown(nint host, VmHandle vm);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_kill")]
    internal static partial TenantVMStatus Kill(nint host, VmHandle vm);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_kill")]
    internal static partial TenantVMStatus KillRaw(nint host, nint vm);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_wait_closed")]
    internal static partial int WaitClosed(nint host, VmHandle vm);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_queue_new")]
    internal static partial nint QueueNew();
    [LibraryImport(Library, EntryPoint = "ores_vm_c_queue_free")]
    internal static partial void QueueFree(nint queue);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_queue_close")]
    internal static partial void QueueClose(nint queue);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_start")]
    internal static unsafe partial TenantVMStatus Start(nint host, ActorHandle actor, byte* input, uint inputLength, nint queue, nint token);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_queue_take")]
    internal static unsafe partial uint QueueTake(nint queue, TurnEnd* ends, uint capacity);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_turn_end_free")]
    internal static unsafe partial void TurnEndFree(TurnEnd* end);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_types_read", StringMarshalling = StringMarshalling.Utf8)]
    internal static unsafe partial int TypesRead(byte* actorsJson, ulong actorsJsonLength, string sha256, out nint types,
        byte* output, ulong outputCapacity, out ulong outputLength);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_types_free")]
    internal static partial void TypesFree(nint types);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_to_frame", StringMarshalling = StringMarshalling.Utf8)]
    internal static unsafe partial int ToFrame(ActorTypes.TypesHandle types, uint kind, string? type, byte* json, ulong jsonLength,
        byte* output, ulong outputCapacity, out ulong outputLength);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_to_frame_with", StringMarshalling = StringMarshalling.Utf8)]
    internal static unsafe partial int ToFrameWith(ActorTypes.TypesHandle types, uint kind, string? type, byte* json, ulong jsonLength,
        nint* actors, uint actorCount, byte* output, ulong outputCapacity, out ulong outputLength);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_wait_idle")]
    internal static partial TenantVMStatus WaitIdle(nint host, VmHandle vm, uint timeoutMs);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_files_new")]
    internal static partial nint FilesNew(HostHandle host, uint threads);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_files_free")]
    internal static partial void FilesFree(nint files);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_files_open")]
    internal static unsafe partial nint FilesOpen(FilesHandle files, VmHandle vm, uint kind, ActorTypes.TypesHandle types, nint* grant,
        out TenantVMStatus status, byte* why, uint whyCapacity);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_http_has_tls")]
    internal static partial int HttpHasTls();
    [LibraryImport(Library, EntryPoint = "ores_vm_c_http_new", StringMarshalling = StringMarshalling.Utf8)]
    internal static unsafe partial nint HttpNew(HostHandle host, uint lookups, string? caFile, byte* why, uint whyCapacity);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_http_free")]
    internal static partial void HttpFree(nint http);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_http_open")]
    internal static unsafe partial nint HttpOpen(HttpHandle http, VmHandle vm, uint kind, ActorTypes.TypesHandle types, nint* grant,
        out TenantVMStatus status, byte* why, uint whyCapacity);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_new")]
    internal static unsafe partial nint DeployNew(HostHandle host, nint* options, out TenantVMStatus status, byte* why, uint whyCapacity);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_free")]
    internal static partial void DeployFree(nint deploy);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_offer", StringMarshalling = StringMarshalling.Utf8)]
    internal static unsafe partial TenantVMStatus DeployOffer(DeployHandle deploy, string name, GuestHandle builtIn, byte* why, uint whyCapacity);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_open_with", StringMarshalling = StringMarshalling.Utf8)]
    internal static partial nint DeployOpen(DeployHandle deploy, string name, string tenant, in TenantLimits limits, out TenantVMStatus status);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_poll")]
    internal static partial int DeployPoll(DeployHandle deploy, uint timeoutMs);
    [LibraryImport(Library, EntryPoint = "atto_vm_c_deploy_started")]
    internal static partial TenantVMStatus DeployStarted(DeployHandle deploy);
    [LibraryImport(Library, EntryPoint = "ores_vm_c_from_frame")]
    internal static unsafe partial int FromFrame(ActorTypes.TypesHandle types, uint kind, byte* frame, ulong frameLength,
        byte* output, ulong outputCapacity, out ulong outputLength);

    /// <summary>AttoVmCUpgrade</summary>
    [StructLayout(LayoutKind.Sequential)]
    internal struct UpgradeResult
    {
        internal ulong CodeGeneration, Switched, Left;
        internal uint Kind, Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal unsafe struct TurnEnd
    {
        internal long Token; // a nint, see PendingTurn
        internal byte* Reply;
        internal uint ReplyLength;
        internal TenantVMStatus Status;
        internal void* Owner;
    }
}

// The C API forbids freeing a handle while a call uses it, and wants VMs and actors freed before their host. A
// SafeHandle gives the first. For the second, each child holds a reference on its parent until it is gone.
internal abstract class CoreHandle : SafeHandle
{
    private readonly CoreHandle? _parent;
    protected CoreHandle(CoreHandle? parent) : base(0, ownsHandle: true)
    {
        bool added = false;
        parent?.DangerousAddRef(ref added);
        _parent = parent;
    }
    /// <summary>Takes over a native object. Make the handle first, so that the object always has an owner.</summary>
    internal bool Own(nint value)
    {
        SetHandle(value);
        return value != 0;
    }
    // Never "invalid", because an empty handle also has to let go of its parent.
    public override bool IsInvalid => false;
    /// <summary>The native host. It stays valid for as long as this handle does.</summary>
    internal nint Host => Root.handle;
    internal HostHandle Root => _parent is null ? (HostHandle)this : _parent.Root;
    protected abstract void Free();
    protected sealed override bool ReleaseHandle()
    {
        if (handle != 0) Free();
        _parent?.DangerousRelease();
        return true;
    }
}

internal sealed class HostHandle() : CoreHandle(null)
{
    private readonly Lock _gate = new();
    private nint _queue;

    /// <summary>Gets the ends of asynchronous turns. Made, with the thread that reads it, when the first one starts.</summary>
    internal nint Queue
    {
        get
        {
            lock (_gate)
            {
                if (_queue != 0) return _queue;
                nint queue = TenantVMCore.QueueNew();
                if (queue == 0) throw new OutOfMemoryException();
                // The thread must not reference this handle, or an abandoned host would never be collected.
                new Thread(() => PendingTurn.Drain(queue)) { IsBackground = true, Name = "tenant VM turns" }.Start();
                return _queue = queue;
            }
        }
    }
    protected override void Free()
    {
        TenantVMCore.HostFree(handle); // ends every turn that still runs
        if (_queue != 0) TenantVMCore.QueueClose(_queue);
    }
}

internal sealed class GuestHandle() : CoreHandle(null)
{
    protected override void Free() => TenantVMCore.GuestFree(handle);
}

// The C API lets a VM outlive its handle. Here a tenant that nobody can reach any more is ended.
internal sealed class VmHandle(HostHandle host) : CoreHandle(host)
{
    protected override void Free()
    {
        _ = TenantVMCore.KillRaw(Host, handle);
        TenantVMCore.VmFree(handle);
    }
}

internal sealed class ActorHandle(VmHandle vm) : CoreHandle(vm)
{
    protected override void Free() => TenantVMCore.ActorFree(handle);
}

/// <summary>An asynchronous turn. Its GCHandle is the token of the turn, and keeps the actor from being collected.</summary>
internal sealed class PendingTurn(ActorHandle actor)
{
    // Continuations run on the thread pool, and never on the thread that reads the queue.
    private readonly TaskCompletionSource<TenantTurn> _source = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly ActorHandle _actor = actor;

    internal unsafe Task<TenantTurn> Start(ReadOnlySpan<byte> input)
    {
        nint queue = _actor.Root.Queue;
        var token = GCHandle.Alloc(this);
        bool started = false;
        try
        {
            fixed (byte* from = input)
            {
                TenantVMStatus status = TenantVMCore.Start(_actor.Host, _actor, from, (uint)input.Length, queue, GCHandle.ToIntPtr(token));
                started = status == TenantVMStatus.Ok;
                return started ? _source.Task : Task.FromResult(new TenantTurn(status, []));
            }
        }
        finally
        {
            if (!started) token.Free();
        }
    }

    internal static unsafe void Drain(nint queue)
    {
        const int Batch = 64;
        TenantVMCore.TurnEnd* ends = stackalloc TenantVMCore.TurnEnd[Batch];
        for (uint count; (count = TenantVMCore.QueueTake(queue, ends, Batch)) != 0;)
        {
            for (uint i = 0; i < count; ++i)
            {
                var token = GCHandle.FromIntPtr((nint)ends[i].Token);
                var turn = (PendingTurn)token.Target!;
                token.Free();
                try { turn._source.SetResult(new(ends[i].Status, new ReadOnlySpan<byte>(ends[i].Reply, (int)ends[i].ReplyLength).ToArray())); }
                catch (OutOfMemoryException exception) { turn._source.SetException(exception); }
                TenantVMCore.TurnEndFree(&ends[i]);
            }
        }
        TenantVMCore.QueueFree(queue); // closed, and nobody starts turns on it any more
    }
}
