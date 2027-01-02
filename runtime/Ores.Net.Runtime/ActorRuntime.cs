using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.CompilerServices;
using System.Threading;
using Ores.Net.Runtime.Net;

namespace Ores.Net.Runtime;

public delegate void ActorMessageHandler(
    ActorContext context, ReadOnlyMemory<byte> message);

// Synchronous borrowed payload; unlike ReadOnlyMemory this cannot be retained
// in ordinary safe C# heap state or cross a suspension.
public delegate void ActorBorrowedMessageHandler(ActorContext context,
    scoped ReadOnlySpan<byte> message);

/// <summary>
/// Host-substrate I/O continuation: executes on the actor's existing bounded
/// carrier domain, with the same non-reentrant actor turn as mailbox DATA.
/// No new carrier, guest closure, synthetic mailbox message or CONTROL lane.
/// </summary>
public delegate void ActorIoReadyHandler(ActorContext context);

/// <summary>
/// Bounded host-runtime options. This remains a runtime integration substrate,
/// not source-level actor lowering.
/// </summary>
public sealed class ActorRuntimeOptions
{
    // Optional aggregate admission limits. Share one gate across runtimes for a tenant.
    public ActorSpawnQuotaGate? SpawnQuota { get; init; }
    public int MaxActors { get; init; } = 4096;
    public int MessagesPerDispatch { get; init; } = 64;
    public int MailboxMessages { get; init; } = 1024;
    public int MailboxBytes { get; init; } = 4 * ActorMailbox.MaxMessageBytes;
    // Opt-in native queued storage: copy-on-dequeue preserves retainable
    // ReadOnlyMemory callback isolation. This is NOT zero-GC delivery.
    public int NativeMailboxSlotBytes { get; init; } = 0;
    public int ActorPersistentBytes { get; init; } = 1024 * 1024;
    public int ActorScratchBytes { get; init; } = 64 * 1024;
    // Opt-in non-realtime profile. Logical quotas remain fixed while physical
    // native backing is charged and acquired on the first guest allocation.
    // Eager/prefault deployment remains the default until native AOT gates run.
    public bool DemandBackedActorHeaps { get; init; } = false;
    // 0 chooses a bounded default (one quarter of the actor persistent arena,
    // capped at 64 KiB). All frames share that actor's existing native budget.
    public int ActorStackBytes { get; init; } = 0;
    public int ActorMaxStackFrames { get; init; } = 256;
    public int ActorMaxAllocations { get; init; } = 4096;
    public int ActorMaxLifetimePins { get; init; } = 4096;
    public int ActorMaxReadLoans { get; init; } = 4096;
    public long NativeBudgetBytes { get; init; } = 512L * 1024 * 1024;
    public int MaxIoQueuedBytes { get; init; } = 64 * 1024 * 1024;
    public int MaxIoQueuedRecords { get; init; } = 65_536;
    public ActorDispatcherOptions Dispatcher { get; init; } = new();

    internal void Validate()
    {
        if (MaxActors <= 0 || MaxActors > 65_536)
            throw new ArgumentOutOfRangeException(nameof(MaxActors));
        if (MessagesPerDispatch <= 0 || MessagesPerDispatch > 4096)
            throw new ArgumentOutOfRangeException(nameof(MessagesPerDispatch));
        if (MailboxMessages <= 0 ||
            MailboxMessages > ActorMailbox.MaxMailboxMessages)
            throw new ArgumentOutOfRangeException(nameof(MailboxMessages));
        if (MailboxBytes <= 0 || MailboxBytes > ActorMailbox.MaxMailboxBytes)
            throw new ArgumentOutOfRangeException(nameof(MailboxBytes));
        if (NativeMailboxSlotBytes < 0 || NativeMailboxSlotBytes > 4096 ||
            NativeMailboxSlotBytes > MailboxBytes)
            throw new ArgumentOutOfRangeException(nameof(NativeMailboxSlotBytes));
        if (ActorPersistentBytes <= 0 || ActorScratchBytes <= 0 ||
            ActorPersistentBytes > ActorArena.MaxArenaBytes ||
            ActorScratchBytes > ActorArena.MaxArenaBytes ||
            ActorPersistentBytes > ActorArena.MaxArenaBytes - ActorScratchBytes)
            throw new ArgumentOutOfRangeException(nameof(ActorPersistentBytes));
        if (ActorStackBytes < 0 || ActorStackBytes > ActorPersistentBytes)
            throw new ArgumentOutOfRangeException(nameof(ActorStackBytes));
        if (ActorMaxStackFrames <= 0 || ActorMaxStackFrames > 1024)
            throw new ArgumentOutOfRangeException(nameof(ActorMaxStackFrames));
        if (ActorMaxAllocations <= 0 ||
            ActorMaxAllocations > ActorArena.MaxAllocationSlots)
            throw new ArgumentOutOfRangeException(nameof(ActorMaxAllocations));
        if (ActorMaxLifetimePins <= 0 ||
            ActorMaxLifetimePins > ActorArena.MaxOutstandingLifetimePins)
            throw new ArgumentOutOfRangeException(nameof(ActorMaxLifetimePins));
        if (ActorMaxReadLoans <= 0 ||
            ActorMaxReadLoans > ActorArena.MaxOutstandingReadLoans)
            throw new ArgumentOutOfRangeException(nameof(ActorMaxReadLoans));
        if (NativeBudgetBytes <= 0)
            throw new ArgumentOutOfRangeException(nameof(NativeBudgetBytes));
        if (MaxIoQueuedBytes <= 0 || MaxIoQueuedBytes > 64 * 1024 * 1024)
            throw new ArgumentOutOfRangeException(nameof(MaxIoQueuedBytes));
        if (MaxIoQueuedRecords <= 0 || MaxIoQueuedRecords > 65_536)
            throw new ArgumentOutOfRangeException(nameof(MaxIoQueuedRecords));

        ArgumentNullException.ThrowIfNull(Dispatcher);
        Dispatcher.Validate();
        if (Dispatcher.QueueCapacityPerDomain < MaxActors)
            throw new ArgumentOutOfRangeException(nameof(Dispatcher),
                "Each dispatch queue must hold at least one token per live actor");
    }
}

/// <summary>
/// Turn-scoped actor memory facade. It never exposes the native arena or raw
/// pointer. Retaining this context after the handler returns fails closed
/// because its underlying ActorArenaTurn has been disposed.
/// </summary>
public sealed class ActorContext
{
    private readonly ActorArena _arena;
    private readonly ActorArenaTurn _turn;
    private readonly ActorRuntime _issuer;
    private readonly ActorExecutionStack _stack;
    private readonly object _guestFrameGate = new();
    private readonly List<ActorStackFrameHandle> _guestFrames = new();
    private bool _guestFrameFaulted;
    private Action? _commitHostReply;
    private Action? _discardHostReply;
    private List<(Action Commit, Action Discard)>? _hostSends;
    private readonly ActorIoEnvelope _io;
    private int _ioInputRecordsRead;
    private readonly ActorNativeQuicResources _nativeQuic;

    internal int IoInputRecordsRead => _ioInputRecordsRead;

    internal ActorContext(ActorRuntime issuer, ActorRef self, ActorKind kind,
        ActorArena arena, ActorArenaTurn turn,
        ActorExecutionContext execution, ActorIoEnvelope io,
        ActorNativeQuicResources nativeQuic)
    {
        _issuer = issuer;
        Self = self;
        Kind = kind;
        _arena = arena;
        _turn = turn;
        _stack = execution.Stack;
        Execution = execution;
        _io = io;
        _nativeQuic = nativeQuic;
    }

    public ActorRef Self { get; }
    public ActorKind Kind { get; }
    public ActorExecutionContext Execution { get; }

    // Actor-side directional I/O. Both operations require a currently
    // executing physical actor turn, never just a retained ActorRef.
    // This is host runtime integration, not guest io.* compiler lowering.
    public bool TryReadInput(out byte[]? data)
    {
        ValidateActiveTurn();
        bool received = _io.TryReadInput(Self, out data);
        if (received) ++_ioInputRecordsRead;
        return received;
    }

    public bool TryWriteOutput(ReadOnlySpan<byte> data)
    {
        ValidateActiveTurn();
        return _io.TryWriteOutput(Self, data);
    }

    public bool InputAtEof
    {
        get
        {
            ValidateActiveTurn();
            return _io.InputAtEof(Self);
        }
    }

    // Actor-owned half-close of io.out; false when already closed.
    public bool CloseOutput()
    {
        ValidateActiveTurn();
        return _io.CloseOutput(Self);
    }

    // Host capability providers must enforce the same physical-turn authority
    // as actor memory access. A retained context is not a reusable credential.
    internal void ValidateActiveTurn() => _arena.ValidateActiveTurn(_turn);

    internal ActorArena OwnerArena => _arena;
    internal ActorQuicOperation RegisterQuicOperation() => _nativeQuic.Register(this);

    // A trusted typed unary transport stages a private reply during the
    // current receive. Validation and physical turn exit happen before the
    // runtime chooses the commit or discard callback.
    internal void StageHostReply(Action commit, Action discard)
    {
        ArgumentNullException.ThrowIfNull(commit);
        ArgumentNullException.ThrowIfNull(discard);
        ValidateActiveTurn();
        if (_commitHostReply is not null)
            throw new InvalidOperationException("Unary reply already staged");
        _commitHostReply = commit;
        _discardHostReply = discard;
    }

    // Outbound mail of this turn. The target has already reserved room; the
    // message is published, in send order, only when the turn succeeds.
    internal void StageHostSend(Action commit, Action discard)
    {
        ValidateActiveTurn();
        (_hostSends ??= []).Add((commit, discard));
    }

    internal void CommitHostSends()
    {
        if (_hostSends is not { } sends) return;
        _hostSends = null;
        foreach (var (commit, _) in sends) commit();
    }

    internal void DiscardHostSends()
    {
        if (_hostSends is not { } sends) return;
        _hostSends = null;
        foreach (var (_, discard) in sends) discard();
    }

    // A cooperative continuation is committed by the same physical-turn
    // fence as a reply, but it must return the dispatch lease before resuming.
    internal void StageHostCooperativeHandoff(Action commit, Action discard)
    {
        StageHostReply(commit, discard);
        RequiresDispatchYield = true;
    }

    internal bool RequiresDispatchYield { get; private set; }

    internal bool HasStagedHostReply => _commitHostReply is not null;

    internal void CommitHostReply()
    {
        _commitHostReply?.Invoke();
        _commitHostReply = null;
        _discardHostReply = null;
    }

    internal void DiscardHostReply()
    {
        Action? discard = _discardHostReply;
        _commitHostReply = null;
        _discardHostReply = null;
        discard?.Invoke();
    }

    // The issuer is runtime-minted, never recovered from numeric ActorRef IDs.
    // A retained context or context from another runtime cannot authenticate
    // an application-domain singleton lookup outside its physical actor turn.
    internal void ValidateIssuedBy(ActorRuntime expected)
    {
        if (!ReferenceEquals(_issuer, expected))
            throw new InvalidOperationException(
                "ORES-SINGLETON-FOREIGN-RUNTIME: actor context belongs to another runtime");
        ValidateActiveTurn();
    }

    public ActorArenaHandle AllocatePersistent(int bytes, int alignment = 8) =>
        _arena.AllocatePersistent(_turn, bytes, alignment);

    public void ReleasePersistent(ActorArenaHandle handle) =>
        _arena.ReleasePersistent(_turn, handle);

    public void Write(ActorArenaHandle handle, int offset,
        ReadOnlySpan<byte> source) =>
        _arena.Write(_turn, handle, offset, source);

    public void Read(ActorArenaHandle handle, int offset,
        Span<byte> destination) =>
        _arena.Read(_turn, handle, offset, destination);

    public ActorArenaReadLoan BorrowRead(ActorArenaHandle handle) =>
        _arena.BorrowRead(_turn, handle);

    public ActorArenaLifetimePin PinLifetime() =>
        _arena.AcquireLifetimePin(_turn);

    // Trusted host transport adapter; the callback receives no new turn authority.
    internal Task TrackExternalCompletion(Func<Task> start) =>
        _arena.TrackExternalCompletion(_turn, start);

    public ActorScratchHandle AllocateScratch(int bytes, int alignment = 8) =>
        _arena.AllocateScratch(_turn, bytes, alignment);

    public void WriteScratch(ActorScratchHandle handle, int offset,
        ReadOnlySpan<byte> source) =>
        _arena.WriteScratch(_turn, handle, offset, source);

    public void ReadScratch(ActorScratchHandle handle, int offset,
        Span<byte> destination) =>
        _arena.ReadScratch(_turn, handle, offset, destination);

    // Compiler-host logical activation frames: actor-owned native bytes, not
    // CLR machine stacks. Frame capabilities are never serialized or exported.
    public ActorStackFrameHandle PushStackFrame(int bytes, int alignment = 8) =>
        _stack.Push(_turn, bytes, alignment);

    public void ReadStackFrame(ActorStackFrameHandle frame, int offset,
        Span<byte> destination) => _stack.Read(_turn, frame, offset, destination);

    public void WriteStackFrame(ActorStackFrameHandle frame, int offset,
        ReadOnlySpan<byte> source) => _stack.Write(_turn, frame, offset, source);

    public void PopStackFrame(ActorStackFrameHandle frame) =>
        _stack.Pop(_turn, frame);

    // Compiler-owned guest frame calls are intentionally separate from the
    // failure-neutral host stack API above. The shipping synchronous actor
    // runtime has no ownership protocol for parking compiled guest frames.
    // Once a guest frame operation fails, the whole handler fails at exit
    // even when a host callback catches the original exception.
    public ActorStackFrameHandle GuestPushStackFrame(int bytes, int alignment = 8)
    {
        lock (_guestFrameGate)
        {
            RequireGuestFrameTurn();
            try
            {
                ActorStackFrameHandle frame = _stack.Push(_turn, bytes, alignment);
                _guestFrames.Add(frame);
                return frame;
            }
            catch (Exception)
            {
                _guestFrameFaulted = true;
                throw;
            }
        }
    }

    public void GuestReadStackFrame(ActorStackFrameHandle frame, int offset,
        Span<byte> destination)
    {
        lock (_guestFrameGate)
        {
            RequireGuestFrameTurn();
            RequireGuestFrameHandle(frame);
            try { _stack.Read(_turn, frame, offset, destination); }
            catch (Exception)
            {
                _guestFrameFaulted = true;
                throw;
            }
        }
    }

    public void GuestWriteStackFrame(ActorStackFrameHandle frame, int offset,
        ReadOnlySpan<byte> source)
    {
        lock (_guestFrameGate)
        {
            RequireGuestFrameTurn();
            RequireGuestFrameHandle(frame);
            try { _stack.Write(_turn, frame, offset, source); }
            catch (Exception)
            {
                _guestFrameFaulted = true;
                throw;
            }
        }
    }

    public void GuestPopStackFrame(ActorStackFrameHandle frame)
    {
        lock (_guestFrameGate)
        {
            RequireGuestFrameTurn();
            if (_guestFrames.Count == 0 ||
                !ReferenceEquals(_guestFrames[^1], frame))
            {
                _guestFrameFaulted = true;
                throw new InvalidOperationException(
                    "Compiled guest stack pop violates strict LIFO");
            }

            try
            {
                _stack.Pop(_turn, frame);
                _guestFrames.RemoveAt(_guestFrames.Count - 1);
            }
            catch (Exception)
            {
                _guestFrameFaulted = true;
                throw;
            }
        }
    }

    internal void ValidateGuestFrameExit()
    {
        // Never try to admit a new physical turn here. Concurrent STOP may
        // have retired the arena while the handler was unwinding.
        lock (_guestFrameGate)
        {
            if (_guestFrameFaulted || _guestFrames.Count != 0)
                throw new InvalidOperationException(
                    "Compiled guest actor frame fault or unbalanced synchronous handler");
        }
    }

    private void RequireGuestFrameTurn()
    {
        // Authenticate the exact carrier and turn before any state mutation.
        // A stolen or expired context must not poison a healthy actor.
        _arena.ValidateActiveTurn(_turn);
        if (_guestFrameFaulted)
            throw new InvalidOperationException(
                "Compiled guest frame execution already faulted");
    }

    private void RequireGuestFrameHandle(ActorStackFrameHandle frame)
    {
        if (!_guestFrames.Contains(frame))
        {
            _guestFrameFaulted = true;
            throw new InvalidOperationException(
                "Compiled guest frame handle is foreign, stale, or host-owned");
        }
    }
    // Internal compiler/runtime ABI authority: never expose sealed type
    // descriptors as guest values or permit caller-provided raw tags to mint
    // type authority on an already-issued activation.
    internal void SealScalarFrame(ActorStackFrameHandle frame,
        ReadOnlySpan<byte> declaredTypes, int blockCount) =>
        _stack.SealScalarFrame(_turn, frame, declaredTypes, blockCount);

    internal void ValidateScalarFrameHeader(
        ActorStackFrameHandle frame, int slots, int blocks) =>
        _stack.ValidateScalarHeader(_turn, frame, slots, blocks);

    internal void ValidateScalarFrameSlot(
        ActorStackFrameHandle frame, int slot, byte kind) =>
        _stack.ValidateScalarSlot(_turn, frame, slot, kind);

    public ActorShardColumns CreateShard(int rows, int fields,
        ActorDataLayout layout, int lanes = 1) =>
        new(_arena, _turn, rows, fields, layout, lanes);

    public double ReadShard(ActorShardColumns shard, int row, int field)
    {
        ArgumentNullException.ThrowIfNull(shard);
        return shard.Read(_turn, row, field);
    }

    public void WriteShard(ActorShardColumns shard, int row, int field, double value)
    {
        ArgumentNullException.ThrowIfNull(shard);
        shard.Write(_turn, row, field, value);
    }

    public void IntegrateShard(ActorShardColumns shard,
        int positionField, int velocityField, double dt)
    {
        ArgumentNullException.ThrowIfNull(shard);
        shard.Integrate(_turn, positionField, velocityField, dt);
    }

    public void CopyShardColumnInto(ActorShardColumns shard, int field,
        Span<double> destination)
    {
        ArgumentNullException.ThrowIfNull(shard);
        shard.CopyColumnInto(_turn, field, destination);
    }

    public void ReleaseShard(ActorShardColumns shard)
    {
        ArgumentNullException.ThrowIfNull(shard);
        shard.Release(_turn);
    }
}

/// <summary>
/// Serial actor runtime integrating bounded mailbox transport, one actor-owned
/// unmanaged arena per actor, and the three runtime-wide execution domains.
///
/// Trusted stop/fault publication changes the actor cell's control state;
/// its actor-domain token performs finalization after the current physical
/// turn. Root/provider continuations may use a distinct control pool.
/// </summary>
public sealed class ActorRuntime : IDisposable, IAsyncDisposable
{
    [ThreadStatic]
    private static ActorRuntime? s_currentRuntime;

    // The physical turn running on this carrier. Work offloaded from a turn
    // has another carrier and sees none.
    [ThreadStatic]
    private static ActorContext? s_currentTurn;
    internal static ActorContext? CurrentTurn => s_currentTurn;

    // ExecutionContext flows into Task.Run and other managed offloads,
    // unlike ThreadStatic. Keep the actor-origin marker in captured tasks
    // even after the physical turn returns. Such tasks must never acquire
    // host/supervisor ActorRef pubsub authority by changing carrier threads.
    // This is defense in depth, NOT an unforgeable guest capability: a trusted
    // raw C# host handler can suppress ExecutionContext flow. Compiler guest
    // lowering must use context-bound intrinsics, never these host overloads.
    // A boolean sentinel cannot keep a retired ActorRuntime alive in a
    // captured asynchronous ExecutionContext.
    private static readonly AsyncLocal<bool> s_actorOrigin = new();

    // The actor dispatcher is the physical guest authority boundary.
    // A carrier must never call manager/host ActorRef pubsub APIs on behalf
    // of an arbitrary actor; source lowering uses ActorContext-checked
    // intrinsics that expire when the physical turn ends.
    internal static void RequireHostPubSubAuthority(string operation)
    {
        if (s_currentRuntime is not null || s_actorOrigin.Value)
            throw new System.Security.SecurityException(
                "actor code cannot " + operation +
                "; use a turn-scoped actor capability instead");
    }

    // Host-bootstrap identity is minted once by each originating runtime,
    // and flows only through the host's ExecutionContext. A captured runtime
    // reference is insufficient to mint a singleton host controller.
    // Weak locator: ambient host contexts must not root retired runtimes.
    private sealed record SingletonHostBootstrap(
        WeakReference<ActorRuntime> Runtime, object Issuer,
        SingletonHostBootstrap? Previous);
    private static readonly AsyncLocal<SingletonHostBootstrap?> s_hostBootstraps = new();
    private readonly object _singletonBootstrapIssuer = new();

    private readonly object _gate = new();
    // A second Dispose caller must wait for worker joining and reclamation,
    // not merely observe the _closed admission flag and return prematurely.
    private readonly object _disposeGate = new();
    private readonly Dictionary<ulong, ActorCell> _actors = new();
    private readonly HashSet<Task> _retiringQuic = new();
    private Exception? _quicRetirementFailure;
    private readonly ActorRuntimeOptions _options;
    private ActorWorkersSupervisor? _workersSupervisor;
    private readonly ActorArenaBudget _nativeBudget;
    private readonly ActorIoBudget _ioBudget;
    private readonly ActorDispatchDomains _domains;
    private readonly ActorPubSub _pubSub;

    private ulong _nextActorId;
    private bool _closed;
    private long _completedMessages;
    private long _completedIoTurns;
    private long _faultedTurns;

    private sealed class ActorCell
    {
        private readonly ActorRuntime _owner;

        internal ActorSpawnQuotaGate.Permit SpawnPermit;
        internal ActorSpawnQuotaGate? SpawnQuota;
        internal ActorWorkersSupervisor? Workers;
        // Set if this actor does not run in the pool of its kind.
        internal ActorDispatchDomains.OwnPool? OwnPool;

        internal ActorCell(ActorRuntime owner, ActorKind kind,
            ActorMailbox mailbox, ActorArena arena, ActorMessageHandler? handler,
            int stackBytes, int maxStackFrames, ActorIoBudget ioBudget,
            ActorIoReadyHandler? ioReadyHandler, ActorBorrowedMessageHandler? borrowedHandler)
        {
            _owner = owner;
            Kind = kind;
            Mailbox = mailbox;
            Arena = arena;
            FrameStorage = new ActorFrameStorage(arena, stackBytes, maxStackFrames);
            Handler = handler;
            BorrowedHandler = borrowedHandler;
            IoReadyHandler = ioReadyHandler;
            Reference = mailbox.CurrentRef;
            Io = new ActorIoEnvelope(mailbox, ioBudget);
            HostIo = new ActorIoHostPort(Io, Reference,
                ioReadyHandler is null ? null : owner);
            DispatchAction = Dispatch;
        }

        internal object Gate { get; } = new();
        internal ActorKind Kind { get; }
        internal ActorMailbox Mailbox { get; }
        internal ActorArena Arena { get; }
        internal ActorFrameStorage FrameStorage { get; }
        internal ulong NextExecutionSequence;
        internal ActorIoEnvelope Io { get; }
        internal ActorIoHostPort HostIo { get; }
        internal ActorMessageHandler? Handler { get; }
        internal ActorBorrowedMessageHandler? BorrowedHandler { get; }
        internal ActorIoReadyHandler? IoReadyHandler { get; }
        internal ActorRef Reference { get; }
        internal Action DispatchAction { get; }
        internal int Scheduled;
        // Lane that ran this actor's last turn (-1 none): a soft placement
        // hint for the next dispatch, never an ownership claim.
        internal int HomeLane = -1;
        // Readiness is a coalesced edge, never one callback per DATA record.
        // Buffered data stays in the separately bounded ActorIoEnvelope.
        // If a callback makes input progress, the dispatcher rearms one edge
        // while buffered input remains; no worker may spin without progress.
        internal int PendingIoSignals;
        internal bool PreferIo;
        internal bool Stopping;
        // A faulted turn must never be reported as a clean actor STOP.
        // Set under Gate before finalization; no guest exception is retained.
        internal bool Faulted;
        // Graceful close rejects new DATA while accepted queued turns drain.
        // Stop() remains a distinct immediate abort that scrubs pending data.
        internal bool Draining;
        internal int Finalized;
        internal ActorNativeQuicResources NativeQuic { get; } = new();
        internal TaskCompletionSource Terminated { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        private void Dispatch()
        {
            HomeLane = ActorDispatchDomains.CurrentLane;
            _owner.RunCell(this);
        }
    }

    // Rebuild immutable ambient nodes instead of editing nodes that may have
    // been copied to other host ExecutionContexts. Discard stale identities.
    private static SingletonHostBootstrap? PruneSingletonHostBootstraps(
        SingletonHostBootstrap? head)
    {
        var live = new List<SingletonHostBootstrap>();
        for (var scope = head; scope is not null; scope = scope.Previous)
            if (scope.Runtime.TryGetTarget(out ActorRuntime? runtime) &&
                !Volatile.Read(ref runtime._closed))
                live.Add(scope);

        SingletonHostBootstrap? result = null;
        for (int i = live.Count - 1; i >= 0; i--)
            result = new SingletonHostBootstrap(live[i].Runtime, live[i].Issuer, result);
        return result;
    }

    public ActorRuntime(ActorRuntimeOptions? options = null)
    {
        ValidateSingletonHostControl();
        options ??= new ActorRuntimeOptions();
        options.Validate();
        _options = options;
        _nativeBudget = new ActorArenaBudget(options.NativeBudgetBytes);
        _ioBudget = new ActorIoBudget(options.MaxIoQueuedBytes, options.MaxIoQueuedRecords);
        _domains = new ActorDispatchDomains(options.Dispatcher);
        _pubSub = new ActorPubSub(
            maxGroups: Math.Min(options.MaxActors, 4096),
            maxGroupsPerActor: 64,
            maxTopics: 4096,
            // Shared ActorGroup admission quota is 64 per actor, matching
            // the Java/Graal bounded cooperation contract.
            maxSubscriptionsPerActor: 64);
        // Publish only after successful runtime admission. A child task
        // started with SuppressFlow cannot borrow the issuer for THIS runtime.
        s_hostBootstraps.Value = new SingletonHostBootstrap(
            new WeakReference<ActorRuntime>(this), _singletonBootstrapIssuer,
            PruneSingletonHostBootstraps(s_hostBootstraps.Value));
    }

    /// <summary>
    /// Host bootstrap issuance for an explicitly scoped stage-0 singleton
    /// registry. This does not expose the issuer secret or permit any actor
    /// to create a controller for an already-existing ActorRuntime.
    /// </summary>
    public SingletonDomainHostControlStage0<T> CreateSingletonDomainHostControlStage0<T>(
        int maxDeclarations = 64, int maxGrantsPerDeclaration = 256,
        int maxPendingWaiters = 128, int maxActiveInitializers = 1024,
        int maxDependencies = 4096)
    {
        ValidateSingletonHostControl();
        bool issued = false;
        for (var scope = s_hostBootstraps.Value; scope is not null;
            scope = scope.Previous)
        {
            if (scope.Runtime.TryGetTarget(out ActorRuntime? boundRuntime) &&
                ReferenceEquals(boundRuntime, this) &&
                ReferenceEquals(scope.Issuer, _singletonBootstrapIssuer))
            {
                issued = true;
                break;
            }
        }
        if (!issued)
            throw new InvalidOperationException(
                "ORES-SINGLETON-HOST-ISSUANCE-DENIED: no issuer for owning runtime");
        lock (_gate)
        {
            EnsureOpenLocked();
            return new SingletonDomainHostControlStage0<T>(this,
                maxDeclarations, maxGrantsPerDeclaration, maxPendingWaiters,
                maxActiveInitializers, maxDependencies);
        }
    }

    public ActorPubSub PubSub => _pubSub;

    public int LiveActors
    {
        get { lock (_gate) return _actors.Count; }
    }

    public long NativeReservedBytes => _nativeBudget.ReservedBytes;
    internal ActorArenaBudget.Reservation ReserveNative(int bytes) => _nativeBudget.ReservePair(bytes);
    public int IoQueuedBytes => _ioBudget.QueuedBytes;
    public int IoQueuedRecords => _ioBudget.QueuedRecords;
    public long CompletedMessages => Interlocked.Read(ref _completedMessages);
    public long CompletedIoTurns => Interlocked.Read(ref _completedIoTurns);
    public long FaultedTurns => Interlocked.Read(ref _faultedTurns);
    public int StartedCarrierThreads => _domains.TotalStartedWorkers;
    public ActorDispatchTopology CaptureDispatchTopology() => _domains.CaptureTopology();
    public Exception? SharedReactorFailure => _domains.SharedReactorFailure;
    /// <summary>Host-only socket readiness capability already bound to this
    /// runtime's carrier pool. Consumers must retire their registrations before
    /// disposing either the runtime or its externally owned reactor.</summary>
    /// <summary>The reactor for a new connection, which stays on that carrier.</summary>
    internal SocketReadinessReactor NextSocketReactor() => _domains.NextReactor();

    public SocketReadinessReactor? SharedSocketReactor => _options.Dispatcher.SharedReactor as SocketReadinessReactor;

    /// <summary>Reserved host async continuations run on existing shared
    /// carriers, including when ordinary actor-turn admission is saturated.
    /// A provider must reserve for its maximum admitted operations and drain
    /// the scheduler before disposal; guest code cannot acquire this capability.</summary>
    public HostContinuationScheduler CreateHostContinuationScheduler(int reservation) =>
        _domains.CreateHostScheduler(reservation);


    /// <summary>Root-minted, generation-fenced worker membership and resource authority.
    /// This is an internal CONTROL capability, never a guest value or messaging address.</summary>
    internal readonly record struct WorkerTerminalReceipt(Guid Supervisor, ActorRef Child,
        OresVmHost.SupervisorTerminalKind Outcome);

    internal readonly record struct PendingWorkerTerminal(WorkerTerminalReceipt Receipt,
        TaskCompletionSource Terminated, ActorSpawnQuotaGate.Permit Permit);

    internal sealed class ActorWorkersSupervisor
    {
        internal Guid Id { get; } = Guid.NewGuid();
        internal ActorRuntime Owner { get; }
        internal ActorSpawnQuotaGate Quota { get; }
        internal HostContinuationScheduler Control { get; }
        internal bool Fenced;
        internal bool ControlScheduled;
        internal Dictionary<ActorRef, Task> Children { get; }
        internal Queue<PendingWorkerTerminal> Terminals { get; }
        internal TaskCompletionSource Drained { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal ulong Delivered;
        internal ulong Faulted;
        internal WorkerTerminalReceipt? LastFailure;

        internal ActorWorkersSupervisor(ActorRuntime owner, ActorSpawnQuotaGate quota,
            HostContinuationScheduler control, int maximumChildren)
        {
            Owner = owner; Quota = quota; Control = control;
            // Reserve a terminal slot per possible child before publication.
            Children = new(maximumChildren);
            Terminals = new(maximumChildren);
        }
    }

    internal sealed class WorkerTerminalFaultException : InvalidOperationException
    {
        internal WorkerTerminalFaultException() :
            base("E_ACTOR_WORKER_FAULT: supervised actor terminated after an unhandled fault") { }
    }

    private int SpawnStackBytes => _options.ActorStackBytes == 0
        ? Math.Min(64 * 1024, Math.Max(1, _options.ActorPersistentBytes / 4)) : _options.ActorStackBytes;

    private ActorSpawnQuotaGate.Charge SpawnCharge(int messages) => new(
        (ulong)_options.ActorPersistentBytes + (ulong)_options.ActorScratchBytes,
        (ulong)SpawnStackBytes,
        Math.Max((ulong)_options.MailboxBytes, (ulong)_options.NativeMailboxSlotBytes * (ulong)messages),
        (ulong)messages);

    internal ActorWorkersSupervisor CreateWorkersSupervisor(int maximumChildren)
    {
        RequireHostPubSubAuthority("create source workers supervision authority");
        if (maximumChildren is < 1 or > SourceWorkersPolicy.MaximumChildren || maximumChildren > _options.MaxActors)
            throw new InvalidOperationException("E_SPAWN_POLICY: invalid workers supervisor child bound");
        lock (_gate)
        {
            EnsureOpenLocked();
            if (_workersSupervisor is not null || _options.SpawnQuota is not null)
                throw new InvalidOperationException("E_SPAWN_POLICY: conflicting workers supervisor quota authority");
            var unit = SpawnCharge(_options.MailboxMessages);
            ulong count = (ulong)maximumChildren;
            var gate = new ActorSpawnQuotaGate(new(checked(unit.Heap * count), checked(unit.Stacks * count),
                checked(unit.MailboxBytes * count), checked(unit.Messages * count)), maximumChildren, 1);
            // The workers CONTROL executor has its own reserved admission on
            // existing host carriers. At most one pump is submitted at a time.
            HostContinuationScheduler control = CreateHostContinuationScheduler(1);
            try { return _workersSupervisor = new ActorWorkersSupervisor(this, gate, control, maximumChildren); }
            catch { control.Dispose(); throw; }
        }
    }

    internal void FenceWorkersSupervisor(ActorWorkersSupervisor supervisor)
    {
        RequireHostPubSubAuthority("fence source workers supervision authority");
        lock (_gate)
        {
            if (!ReferenceEquals(_workersSupervisor, supervisor) || !ReferenceEquals(supervisor.Owner, this))
                throw new InvalidOperationException("E_SUPERVISOR_SELECTION: foreign workers authority");
            supervisor.Fenced = true;
            SetWorkersDrainedLocked(supervisor);
        }
    }

    internal Task JoinWorkersSupervisorAsync(ActorWorkersSupervisor supervisor)
    {
        RequireHostPubSubAuthority("join source workers supervision authority");
        lock (_gate)
        {
            if (!ReferenceEquals(_workersSupervisor, supervisor) || !ReferenceEquals(supervisor.Owner, this) ||
                !supervisor.Fenced)
                throw new InvalidOperationException("E_SUPERVISOR_SELECTION: worker membership must be fenced before joining");
            return supervisor.Drained.Task;
        }
    }

    internal ActorRef SpawnUnderWorkers(ActorWorkersSupervisor supervisor, ActorKind kind,
        ActorMessageHandler handler, int mailboxMessages = 0, string? ownPool = null)
    {
        RequireHostPubSubAuthority("select source workers supervisor");
        ArgumentNullException.ThrowIfNull(supervisor);
        return SpawnCore(kind, handler, null, workers: supervisor, mailboxMessages: mailboxMessages, ownPool: ownPool);
    }

    /// <summary>Spawns for source code running on one of this runtime's own
    /// physical turns. The caller supplies the parent's supervisor.</summary>
    internal ActorRef SpawnFromTurn(ActorWorkersSupervisor? supervisor, ActorKind kind, ActorMessageHandler handler,
        string? ownPool = null)
    {
        if (!ReferenceEquals(s_currentRuntime, this))
            throw new System.Security.SecurityException("nested spawn requires a running actor turn");
        return SpawnCore(kind, handler, null, workers: supervisor, ownPool: ownPool);
    }

    internal ActorRef SpawnWithMailboxLimit(ActorKind kind, ActorMessageHandler handler, int mailboxMessages)
    {
        RequireHostPubSubAuthority("spawn source actor with mailbox resources");
        return SpawnCore(kind, handler, null, mailboxMessages: mailboxMessages);
    }

    public ActorRef Spawn(ActorKind kind, ActorMessageHandler handler) =>
        SpawnCore(kind, handler, null);

    /// <summary>Spawns an actor whose turns run on a carrier of its own, which
    /// runs nothing else. <paramref name="name"/> names the thread.</summary>
    internal ActorRef SpawnInOwnPool(ActorKind kind, string name, ActorMessageHandler handler) =>
        SpawnCore(kind, handler, null, ownPool: name);

    // Explicit restricted native profile; the existing retainable API is unchanged.
    public ActorRef SpawnBorrowed(ActorKind kind, ActorBorrowedMessageHandler handler)
    {
        ArgumentNullException.ThrowIfNull(handler);
        if (_options.NativeMailboxSlotBytes == 0)
            throw new InvalidOperationException("Borrowed dispatch requires bounded native mailbox storage");
        return SpawnCore(kind, null, null, handler);
    }

    private ActorRef SpawnCore(ActorKind kind, ActorMessageHandler? handler,
        ActorIoReadyHandler? ioReadyHandler, ActorBorrowedMessageHandler? borrowedHandler = null,
        ActorWorkersSupervisor? workers = null, int mailboxMessages = 0, string? ownPool = null)
    {
        if (borrowedHandler is null) ArgumentNullException.ThrowIfNull(handler);
        Delegate selected = (Delegate?)borrowedHandler ?? handler!;

        // A C# async lambda can otherwise bind to this void-returning delegate
        // as async-void. It returns to RunCell at the first suspension, which
        // would end the physical actor turn and allow the next message to run
        // while the continuation later resumes outside actor admission.
        // Oreslang suspension requires a compiler/runtime-owned logical turn
        // ledger; until that exists on this host surface, fail closed.
        if (selected.GetInvocationList().Any(d => d.Method.IsDefined(typeof(AsyncStateMachineAttribute), inherit: false)))
            throw new ArgumentException(
                "async/async-void host actor handlers are forbidden; suspension requires scheduler-owned logical actor continuation lowering",
                nameof(handler));
        if (kind is not (ActorKind.Private or ActorKind.Shared or ActorKind.Untrusted))
            throw new ArgumentOutOfRangeException(nameof(kind));

        if (mailboxMessages == 0) mailboxMessages = _options.MailboxMessages;
        if (mailboxMessages < 1 || mailboxMessages > _options.MailboxMessages)
            throw new InvalidOperationException("E_SPAWN_POLICY: mailbox capacity is not a narrowing");
        lock (_gate)
        {
            EnsureOpenLocked();
            if (workers is not null && (!ReferenceEquals(_workersSupervisor, workers) ||
                    !ReferenceEquals(workers.Owner, this) || workers.Fenced))
                throw new InvalidOperationException("E_SUPERVISOR_SELECTION: stale or foreign workers authority");
            if (_actors.Count >= _options.MaxActors)
                throw new InvalidOperationException(workers is null ? "Actor runtime capacity exhausted" : "E_SPAWN_QUOTA");
            if (_nextActorId == ulong.MaxValue)
                throw new OverflowException("Actor runtime ID space exhausted");

            ulong candidateId = _nextActorId + 1;
            int stackBytes = SpawnStackBytes;
            var quota = workers?.Quota ?? _options.SpawnQuota;
            var permit = quota?.Reserve(SpawnCharge(mailboxMessages)) ?? default;
            ActorSpawnQuotaGate.InitLease? init = null;
            ActorArena? arena = null;
            ActorMailbox? mailbox = null;
            ActorDispatchDomains.OwnPool? own = null;
            try
            {
                init = quota?.BeginInit(permit);
                mailbox = _options.NativeMailboxSlotBytes == 0
                    ? new ActorMailbox(candidateId,
                        mailboxMessages, _options.MailboxBytes)
                    : new ActorMailbox(candidateId,
                        mailboxMessages, _options.MailboxBytes,
                        _options.NativeMailboxSlotBytes, _nativeBudget);
                ActorRef actorRef = mailbox.CurrentRef;
                arena = new ActorArena(
                    candidateId,
                    actorRef.Generation,
                    _options.ActorPersistentBytes,
                    _options.ActorScratchBytes,
                    _options.ActorMaxAllocations,
                    _options.ActorMaxLifetimePins,
                    _options.ActorMaxReadLoans,
                    _nativeBudget,
                    _options.DemandBackedActorHeaps);

                var cell = new ActorCell(this, kind, mailbox, arena, handler,
                    stackBytes, _options.ActorMaxStackFrames, _ioBudget, ioReadyHandler, borrowedHandler);
                if (init is { } lease)
                {
                    bool ready = quota!.CompleteInit(lease, true);
                    init = null;
                    if (!ready) throw new InvalidOperationException("Actor spawn retired during initialization");
                    cell.SpawnPermit = permit;
                    cell.SpawnQuota = quota;
                    cell.Workers = workers;
                }
                if (ownPool is not null) own = cell.OwnPool = new(_domains, ownPool);
                _actors.Add(candidateId, cell);
                try
                {
                    workers?.Children.Add(cell.Reference, cell.Terminated.Task);
                    _pubSub.RegisterActor(cell.Reference, kind);
                }
                catch
                {
                    workers?.Children.Remove(cell.Reference);
                    _actors.Remove(candidateId);
                    throw;
                }
                _nextActorId = candidateId;
                return cell.Reference;
            }
            catch
            {
                // Rollback must refund the native queued slab AND actor arena.
                own?.Retire();
                arena?.Dispose();
                mailbox?.Dispose();
                if (quota != null)
                {
                    if (init is { } failed) quota.CompleteInit(failed, false);
                    quota.Retire(permit);
                    quota.ReleaseAfterQuiescence(permit);
                }
                throw;
            }
        }
    }

    /// <summary>
    /// Mint a separate directional host I/O capability at actor creation.
    /// Merely knowing the ActorRef does not grant either host-side channel.
    /// Without an I/O-ready callback, the legacy host must explicitly
    /// send a mailbox wakeup; the new overload supports direct I/O signaling.
    /// </summary>
    public (ActorRef Actor, ActorIoHostPort HostIo) SpawnWithIo(
        ActorKind kind, ActorMessageHandler handler) =>
        SpawnWithIoCore(kind, handler, null);

    /// <summary>
    /// Bind a separate I/O readiness continuation. Host input and initial EOF
    /// automatically schedule the owning actor without consuming DATA mailbox
    /// credits. I/O is never an extra reentrant turn or a CONTROL action.
    /// </summary>
    public (ActorRef Actor, ActorIoHostPort HostIo) SpawnWithIo(
        ActorKind kind, ActorMessageHandler handler,
        ActorIoReadyHandler onInputReady)
    {
        ArgumentNullException.ThrowIfNull(onInputReady);
        return SpawnWithIoCore(kind, handler, onInputReady);
    }

    private (ActorRef Actor, ActorIoHostPort HostIo) SpawnWithIoCore(
        ActorKind kind, ActorMessageHandler handler,
        ActorIoReadyHandler? onInputReady)
    {
        var actor = SpawnCore(kind, handler, onInputReady);
        var cell = Lookup(actor);
        return (actor, cell.HostIo);
    }

    /// <summary>
    /// Publish an already-admitted, bounded input-record/EOF readiness event.
    /// This is separate from the user mailbox and the trusted STOP control.
    /// A stale, stopped or already-finalized destination is ignored. Never
    /// retain a carrier waiting for input; a scheduled token owns the wakeup.
    /// </summary>
    internal void NotifyInputReady(ActorRef actor)
    {
        ActorCell cell;
        lock (_gate)
        {
            if (_closed || !_actors.TryGetValue(actor.Id, out var found) ||
                found.Reference != actor || found.IoReadyHandler is null)
                return;
            cell = found;
        }

        bool finalize = false;
        lock (cell.Gate)
        {
            if (cell.Stopping) return;
            // Collapse a burst of accepted input records into one wakeup.
            // A callback which consumes at least one frame rearms itself
            // while input remains, so coalescing cannot strand a progressing
            // consumer. Repeated EOF is rejected before it reaches here.
            cell.PendingIoSignals = 1;
            if (cell.Scheduled != 0) return;
            try
            {
                if (!TryScheduleLocked(cell))
                {
                    MarkStoppingLocked(cell);
                    finalize = true;
                }
            }
            catch
            {
                MarkStoppingLocked(cell);
                finalize = true;
            }
        }

        if (finalize)
        {
            FinalizeCell(cell);
            throw new InvalidOperationException(
                "I/O readiness dispatch failed; actor was safely retired");
        }
    }

    public void Send(ActorRef destination, ReadOnlySpan<byte> payload)
        => SendMailboxMessage(destination, payload);

    // Bounded in-process mailbox admission, not transport I/O.
    internal void SendMailboxMessage(ActorRef destination, ReadOnlySpan<byte> payload) =>
        SendMailboxMessage(Lookup(destination), destination, payload);

    private void SendMailboxMessage(ActorCell cell, ActorRef destination, ReadOnlySpan<byte> payload)
    {
        lock (cell.Gate)
        {
            if (cell.Stopping || cell.Draining || !cell.Mailbox.Authorizes(destination))
                throw new InvalidOperationException(
                    "Actor reference is stale or actor is stopping or draining");
            // Do not start a carrier for a message that cannot enter the
            // mailbox. Send revalidates after scheduling before publication.
            cell.Mailbox.ValidateAdmission(destination, payload.Length);

            // Publish the dispatch token before the message while holding the
            // cell gate. A newly-started carrier blocks on this same gate, so
            // it cannot observe an empty mailbox and lose the wakeup.
            if (cell.Scheduled == 0 && !TryScheduleLocked(cell))
                throw new InvalidOperationException(
                    "Actor dispatch queue cannot admit work");

            cell.Mailbox.Send(destination, payload);
        }
    }

    /// <summary>
    /// Gracefully seal admission for this exact ActorRef incarnation, then
    /// drain all already accepted DATA turns before retiring its arena. This
    /// host primitive is NOT a source-level pipe or a supervisor-controlled
    /// graph-completion guarantee. Pipeline callers must wait for upstream
    /// retirement BEFORE sealing downstream admission. Stop() remains abortive.
    /// </summary>
    public Task DrainAndStop(ActorRef actor)
    {
        ActorCell cell = Lookup(actor);
        Task completion = cell.Terminated.Task; // generation-bound terminal receipt
        bool finalizeNow = false;
        lock (cell.Gate)
        {
            if (cell.Stopping || !cell.Mailbox.Authorizes(actor))
                throw new InvalidOperationException("Actor reference is stale or stopping");
            if (cell.Draining)
                return completion;
            cell.Draining = true;
            if (cell.Scheduled == 0)
            {
                if (cell.Mailbox.QueuedMessages == 0)
                {
                    MarkStoppingLocked(cell); // no pending DATA to discard
                    finalizeNow = true;
                }
                else
                {
                    // Scheduling failure must NOT strand previously admitted
                    // DATA behind a half-published terminal transition.
                    try
                    {
                        if (!TryScheduleLocked(cell))
                            throw new InvalidOperationException(
                                "Actor dispatch queue cannot admit graceful drain");
                    }
                    catch
                    {
                        cell.Draining = false;
                        throw;
                    }
                }
            }
        }
        if (finalizeNow)
            FinalizeCell(cell);
        return completion;
    }

    /// <summary>
    /// Proof that one stopped actor is physically gone, usable after the
    /// actor has left the registry. Each open native QUIC connection pins the
    /// actor's arena, so termination already waits for its disposal.
    /// </summary>
    public sealed class ActorRetirementReceipt
    {
        private readonly ActorCell _cell;

        internal ActorRetirementReceipt(ActorRuntime owner, object cell)
        {
            Owner = owner;
            _cell = (ActorCell)cell;
        }

        internal ActorRuntime Owner { get; }

        public async Task<bool> WaitAsync(CancellationToken cancellationToken = default)
        {
            Owner.RejectRetirementWaitFromActor();
            // A disposal failure is reported here, never as a clean stop.
            await _cell.NativeQuic.Retired.WaitAsync(cancellationToken).ConfigureAwait(false);
            // A faulted actor is still physically retired.
            await ((Task)_cell.Terminated.Task).WaitAsync(cancellationToken)
                .ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            cancellationToken.ThrowIfCancellationRequested();
            return _cell.Arena.IsReclaimed;
        }
    }

    private void RejectRetirementWaitFromActor()
    {
        if (ReferenceEquals(s_currentRuntime, this) || s_actorOrigin.Value)
            throw new InvalidOperationException(
                "An actor carrier cannot wait for its own physical retirement");
    }

    public Task<bool> StopAndDrainQuicAsync(ActorRef actor,
        CancellationToken cancellationToken = default)
    {
        RejectRetirementWaitFromActor();
        return StopWithReceipt(actor).WaitAsync(cancellationToken);
    }

    /// <summary>Await a receipt captured when the actor was stopped.</summary>
    public Task<bool> StopAndDrainQuicAsync(ActorRetirementReceipt receipt,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(receipt);
        if (!ReferenceEquals(receipt.Owner, this))
            throw new InvalidOperationException("Foreign actor retirement receipt");
        return receipt.WaitAsync(cancellationToken);
    }

    public void Stop(ActorRef actor) => _ = StopWithReceipt(actor);

    public ActorRetirementReceipt StopWithReceipt(ActorRef actor)
    {
        ActorCell cell = Lookup(actor);
        bool finalizeNow;

        lock (cell.Gate)
        {
            if (!cell.Mailbox.Authorizes(actor))
                throw new InvalidOperationException("Actor reference is stale");

            MarkStoppingLocked(cell);
            finalizeNow = cell.Scheduled == 0;
        }

        if (finalizeNow)
            FinalizeCell(cell);
        return new ActorRetirementReceipt(this, cell);
    }

    /// <summary>
    /// Read-only completion capability: the caller must hold the exact
    /// runtime-minted actor reference, including its unforgeable nonce.
    /// The task is acquired before STOP, then remains valid through physical
    /// actor retirement. It neither reopens the mailbox nor grants dispatch.
    /// </summary>
    public Task ObserveTermination(ActorRef actor)
    {
        ActorCell cell = Lookup(actor);
        // Numeric IDs are lookup keys, not observation authority. The immutable
        // generation + mailbox nonce must match the actual runtime-minted ref.
        // Do not use Mailbox.Authorizes here: legitimate observers may wait
        // after Stop has closed admission but before physical finalization.
        if (actor != cell.Reference)
            throw new InvalidOperationException("Actor reference is stale");
        return cell.Terminated.Task;
    }

    // The state write and Stop use the same cell gate. Only a physical turn
    // carrying this cell's exact context may publish a protocol transition.
    internal bool TryPublishProtocolState(ActorContext context,
        ref ProtocolPublishedState state, ProtocolPublishedState staged)
    {
        ActorCell? cell;
        lock (_gate)
        {
            if (_closed || !_actors.TryGetValue(context.Self.Id, out cell) ||
                cell.Reference != context.Self)
                return false;
        }
        lock (cell.Gate)
        {
            if (cell.Stopping || !cell.Mailbox.Authorizes(context.Self))
                return false;
            context.ValidateActiveTurn();
            state = staged;
            return true;
        }
    }

    // Neither a physical actor carrier nor an actor-spawned async task may
    // administer a singleton domain. This is a *negative* check, not the
    // authority to administer: the host control plane additionally requires
    // a private issuer credential in the current ExecutionContext.
    internal static void ValidateSingletonHostControl()
    {
        if (s_currentRuntime is not null || s_actorOrigin.Value)
            throw new InvalidOperationException(
                "ORES-SINGLETON-HOST-ONLY: registry administration denied from actor execution");
    }

    internal void ValidateSingletonGrantActor(ActorRef actor)
    {
        ActorCell cell = Lookup(actor);
        lock (cell.Gate)
        {
            if (cell.Stopping || !cell.Mailbox.Authorizes(actor))
                throw new InvalidOperationException(
                    "ORES-SINGLETON-STALE-ACTOR: grant recipient is stopped or stale");
        }
    }

    // Statically bound capability-provider dispatch. This is the existing
    // bounded mailbox admission, not a socket send or asynchronous offload.
    internal void PostHostMessage(ActorRef actor, ReadOnlySpan<byte> payload = default)
    {
        // The host continuation that posts this has the data of the next turn in
        // its caches, so the turn stays on this carrier.
        ActorCell cell = Lookup(actor);
        if (_domains.CurrentLaneOf(cell.Kind) is >= 0 and var lane) Volatile.Write(ref cell.HomeLane, lane);
        SendMailboxMessage(cell, actor, payload);
    }

    internal SocketReadinessReactor TimerReactor(ActorKind kind) => _domains.TimerReactor(kind);

    /// <summary>Null for an actor that shares its carriers.</summary>
    internal SocketReadinessReactor? OwnTimerReactor(ActorRef actor) => Lookup(actor).OwnPool?.TimerReactor;

    internal void RecordHttpActorWake(ActorContext context)
    {
        context.ValidateActiveTurn();
        _domains.RecordHttpActorWake(context.Kind);
    }

    /// <summary>
    /// Cannot wait for native QUIC connections to close, because that would
    /// block on asynchronous work. It reports them instead of hiding them;
    /// await <see cref="DisposeAsync"/> when actors use QUIC.
    /// </summary>
    public void Dispose()
    {
        CloseAndJoin();
        lock (_gate)
        {
            if (_retiringQuic.Count != 0)
                throw new InvalidOperationException(
                    "Native QUIC connections are still closing; await DisposeAsync");
            ThrowIfQuicRetirementFailedLocked();
        }
    }

    /// <summary>
    /// Completes only when every actor has stopped and every native QUIC
    /// connection is disposed; a failed disposal is thrown, not hidden.
    /// </summary>
    public ValueTask DisposeAsync()
    {
        // Joins the carriers on the calling thread, exactly as Dispose does.
        CloseAndJoin();
        return new ValueTask(NativeQuicRetirement());
    }

    private async Task NativeQuicRetirement()
    {
        Task[] pending;
        lock (_gate) pending = _retiringQuic.ToArray();
        await Task.WhenAll(pending).ConfigureAwait(false);
        lock (_gate) ThrowIfQuicRetirementFailedLocked();
    }

    private void ThrowIfQuicRetirementFailedLocked()
    {
        if (_quicRetirementFailure is { } failure)
            throw new InvalidOperationException("Prior native QUIC actor retirement failed", failure);
    }

    private void CloseAndJoin()
    {
        if (ReferenceEquals(s_currentRuntime, this) || s_actorOrigin.Value)
            throw new InvalidOperationException(
                "ActorRuntime.Dispose cannot run from an actor carrier or actor-origin offload");

        // Hold across joins and final reclamation, not just the _closed check.
        lock (_disposeGate)
        {
            ActorCell[] cells;
            lock (_gate)
            {
                if (_closed)
                    return;
                if (_workersSupervisor is { } workers)
                {
                    if (workers.Children.Count != 0 || workers.ControlScheduled)
                        throw new InvalidOperationException("Fence and join the workers CONTROL executor before runtime disposal");
                    workers.Fenced = true;
                    SetWorkersDrainedLocked(workers);
                    workers.Control.Dispose();
                }
                _closed = true;
                cells = _actors.Values.ToArray();
            }

            foreach (ActorCell cell in cells)
            {
                bool finalizeNow;
                lock (cell.Gate)
                {
                    MarkStoppingLocked(cell);
                    finalizeNow = cell.Scheduled == 0;
                }
                if (finalizeNow)
                    FinalizeCell(cell);
            }

            _domains.Dispose();

            // All queued/running dispatch tokens have returned at this point.
            foreach (ActorCell cell in cells)
                FinalizeCell(cell);

            _pubSub.Close();
        }
    }

    private ActorCell Lookup(ActorRef actor)
    {
        lock (_gate)
        {
            EnsureOpenLocked();
            if (!_actors.TryGetValue(actor.Id, out ActorCell? cell))
                throw new InvalidOperationException("Actor reference is stale");
            return cell;
        }
    }

    private bool TryScheduleLocked(ActorCell cell)
    {
        if (cell.Scheduled != 0)
            return true;

        cell.Scheduled = 1;
        try
        {
            if (cell.OwnPool is { } own ? own.TryDispatch(cell.DispatchAction)
                    : _domains.TryDispatch(cell.Kind, cell.DispatchAction, cell.HomeLane, out _))
                return true;
        }
        catch
        {
            cell.Scheduled = 0;
            throw;
        }

        cell.Scheduled = 0;
        return false;
    }

    // Call only while cell.Gate is held. Native queue delivery may allocate a
    // managed owned copy; a faulted dequeue stops the actor instead of leaking
    // native leases or rescheduling forever.
    private bool TryReceiveMailbox(ActorCell cell, scoped Span<byte> borrowed,
        out byte[]? payload, out int length, out bool faulted)
    {
        faulted = false;
        length = 0;
        try
        {
            if (cell.BorrowedHandler is not null)
            {
                payload = null;
                return cell.Mailbox.TryReceiveInto(borrowed, out length);
            }
            return cell.Mailbox.TryReceive(out payload);
        }
        catch (Exception)
        {
            payload = null;
            faulted = true;
            Interlocked.Increment(ref _faultedTurns);
            MarkStoppingLocked(cell);
            return false;
        }
    }

    private void RunCell(ActorCell cell)
    {
        ActorRuntime? previous = s_currentRuntime;
        bool previousOrigin = s_actorOrigin.Value;
        s_currentRuntime = this;
        s_actorOrigin.Value = true;
        bool finalize = false;

        try
        {
            // One bounded stack buffer per carrier dispatch, never per message.
            Span<byte> borrowed = stackalloc byte[cell.BorrowedHandler is null ? 0 : _options.NativeMailboxSlotBytes];
            int processed = 0;
            while (processed < _options.MessagesPerDispatch)
            {
                byte[] payload = Array.Empty<byte>();
                bool ioReadyTurn;
                int borrowedLength = 0;
                ActorArenaTurn turn;

                lock (cell.Gate)
                {
                    if (cell.Stopping)
                        break;

                    // A single scheduled token serializes both inputs. Alternate
                    // if both queues are ready; NEVER consume user mailbox bytes
                    // to manufacture an I/O wakeup, or treat I/O as CONTROL.
                    bool mailReady = cell.Mailbox.QueuedMessages != 0;
                    if (cell.IoReadyHandler is not null &&
                        cell.PendingIoSignals != 0 &&
                        (cell.PreferIo || !mailReady))
                    {
                        --cell.PendingIoSignals;
                        ioReadyTurn = true;
                        cell.PreferIo = false;
                    }
                    else if (TryReceiveMailbox(cell, borrowed, out byte[]? dequeued, out borrowedLength, out bool dequeueFaulted))
                    {
                        payload = dequeued ?? Array.Empty<byte>();
                        ioReadyTurn = false;
                        cell.PreferIo = true;
                    }
                    else if (dequeueFaulted)
                    {
                        break;
                    }
                    else if (cell.IoReadyHandler is not null &&
                        cell.PendingIoSignals != 0)
                    {
                        --cell.PendingIoSignals;
                        ioReadyTurn = true;
                        cell.PreferIo = false;
                    }
                    else
                    {
                        break;
                    }

                    try
                    {
                        turn = cell.Arena.EnterTurn(
                            cell.Reference.Id, cell.Reference.Generation);
                    }
                    catch (Exception)
                    {
                        // Mailbox ownership was transferred at dequeue; the I/O
                        // signal owns no buffer. Failed admission retires the
                        // actor and scrubs any pending I/O at finalization.
                        if (!ioReadyTurn)
                        {
                            CryptographicOperations.ZeroMemory(payload);
                            CryptographicOperations.ZeroMemory(borrowed);
                        }
                        Interlocked.Increment(ref _faultedTurns);
                        cell.Faulted = true;
                        MarkStoppingLocked(cell);
                        break;
                    }
                }

                bool succeeded = false;
                int inputRecordsRead = 0;
                ActorContext? context = null;
                try
                {
                    using (turn)
                    {
                        if (cell.NextExecutionSequence == ulong.MaxValue)
                            throw new InvalidOperationException("Actor invocation identity exhausted");
                        var execution = new ActorExecutionContext(
                            cell.Reference, ++cell.NextExecutionSequence, cell.FrameStorage);
                        execution.Stack.Begin(turn);
                        context = new ActorContext(
                            this, cell.Reference, cell.Kind, cell.Arena, turn, execution,
                            cell.Io, cell.NativeQuic);
                        s_currentTurn = context;
                        try
                        {
                            if (ioReadyTurn)
                            {
                                cell.IoReadyHandler!(context);
                                inputRecordsRead = context.IoInputRecordsRead;
                            }
                            else if (cell.BorrowedHandler is not null)
                                cell.BorrowedHandler(context, borrowed[..borrowedLength]);
                            else
                                cell.Handler!(context, payload);
                            // Swallowing a quota fault cannot turn this receive
                            // into successful completion of its actor generation.
                            execution.Stack.ValidateSynchronousTurnExit(turn);
                            // Any failed compiled-guest frame operation is terminal for this turn,
                            // even if the handler caught it (#409 guest frame gate).
                            context.ValidateGuestFrameExit();
                        }
                        finally
                        {
                            s_currentTurn = null;
                            execution.Stack.Complete(turn);
                        }
                    }
                    // A successful turn publishes its sends even when a stop
                    // is pending, and before a reply can wake its requester.
                    context.CommitHostSends();
                    if (context.HasStagedHostReply)
                    {
                        // The cell gate arbitrates STOP versus logical commit,
                        // then the transport action runs outside the cell lock.
                        // The action may not access the now-disposed actor turn.
                        bool commit;
                        lock (cell.Gate) commit = !cell.Stopping;
                        if (commit) context.CommitHostReply();
                        else context.DiscardHostReply();
                    }
                    succeeded = true;
                }
                catch (Exception)
                {
                    context?.DiscardHostSends();
                    context?.DiscardHostReply();
                    Interlocked.Increment(ref _faultedTurns);
                    lock (cell.Gate)
                    {
                        cell.Faulted = true;
                        MarkStoppingLocked(cell);
                    }
                }
                finally
                {
                    if (!ioReadyTurn)
                    {
                        CryptographicOperations.ZeroMemory(payload);
                        CryptographicOperations.ZeroMemory(borrowed);
                    }
                    if (succeeded)
                    {
                        if (ioReadyTurn)
                            Interlocked.Increment(ref _completedIoTurns);
                        else
                            Interlocked.Increment(ref _completedMessages);
                    }
                }

                if (ioReadyTurn && succeeded && inputRecordsRead > 0)
                {
                    lock (cell.Gate)
                    {
                        // A coalesced queue can still hold input after all
                        // recorded readiness edges were consumed. If the
                        // callback demonstrably made forward progress, rearm
                        // exactly one turn. Never spin a handler that refuses
                        // to consume input, and never rearm after STOP.
                        if (!cell.Stopping && cell.PendingIoSignals == 0 &&
                            cell.Io.HasBufferedInput(cell.Reference))
                            cell.PendingIoSignals = 1;
                    }
                }

                processed++;
                if (cell.Stopping || context?.RequiresDispatchYield == true)
                    break;
            }
        }
        finally
        {
            try
            {
                lock (cell.Gate)
                {
                    cell.Scheduled = 0;
                    if (cell.Stopping)
                    {
                        finalize = true;
                    }
                    else if (cell.Mailbox.QueuedMessages != 0 ||
                        cell.PendingIoSignals != 0)
                    {
                        try
                        {
                            if (!TryScheduleLocked(cell))
                            {
                                cell.Faulted = true;
                                MarkStoppingLocked(cell);
                                finalize = true;
                            }
                        }
                        catch
                        {
                            cell.Faulted = true;
                            MarkStoppingLocked(cell);
                            finalize = true;
                        }
                    }
                    else if (cell.Draining)
                    {
                        // The final turn has returned and no accepted DATA
                        // remain. Only now may Stop scrub/retire the arena.
                        MarkStoppingLocked(cell);
                        finalize = true;
                    }
                }

                if (finalize)
                    FinalizeCell(cell);
            }
            finally
            {
                // Unwind both the physical carrier and flowed child-task
                // provenance, even when dispatch or finalization faults.
                s_currentRuntime = previous;
                s_actorOrigin.Value = previousOrigin;
            }
        }
    }

    private void MarkStoppingLocked(ActorCell cell)
    {
        if (cell.Stopping)
            return;

        cell.Stopping = true;
        // Trusted CONTROL always wins: pending readiness is discarded without
        // waiting for mailbox slots, and physical I/O scrub remains deferred
        // until all in-flight actor turns have quiesced.
        cell.PendingIoSignals = 0;
        cell.NativeQuic.Stop(); // deny and cancel; never waits on a carrier
        cell.Mailbox.Stop();
        cell.Arena.Retire();
    }

    private void FinalizeCell(ActorCell cell)
    {
        if (Interlocked.Exchange(ref cell.Finalized, 1) != 0)
            return;

        cell.Mailbox.Stop();
        // Only the physical finalizer disposes I/O: in-flight actor turns
        // must finish before their private DATA buffers can be scrubbed.
        cell.Io.Dispose();
        bool reclaimed = cell.Arena.Retire();
        _pubSub.RetireActor(cell.Reference);

        lock (_gate)
        {
            if (_actors.TryGetValue(cell.Reference.Id, out ActorCell? current) &&
                ReferenceEquals(current, cell))
                _actors.Remove(cell.Reference.Id);
            TrackQuicRetirementLocked(cell.NativeQuic.Retired);
        }
        cell.OwnPool?.Retire();
        // Logical retirement frees the registry slot. External owners may
        // still hold the native arena, so gate the terminal outcome on its
        // exact reclamation without blocking a carrier.
        cell.SpawnQuota?.Retire(cell.SpawnPermit);
        if (reclaimed)
            CompleteRetirement(cell);
        else
            _ = PublishAfterReclamationAsync(cell);
    }

    // Disposal must still wait for a connection whose actor already left the
    // registry. Entries are dropped as soon as they finish.
    private void TrackQuicRetirementLocked(Task retired)
    {
        if (retired.IsCompletedSuccessfully) return;
        Task observed = null!;
        observed = retired.ContinueWith(done =>
        {
            lock (_gate)
            {
                _quicRetirementFailure ??= done.Exception?.GetBaseException();
                _retiringQuic.Remove(observed);
            }
        }, CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
        _retiringQuic.Add(observed);
    }

    private async Task PublishAfterReclamationAsync(ActorCell cell)
    {
        await cell.Arena.WaitForReclamationAsync().ConfigureAwait(false);
        CompleteRetirement(cell);
    }

    private void CompleteRetirement(ActorCell cell)
    {
        if (cell.Workers is { } workers)
        {
            bool schedule = false;
            var receipt = new WorkerTerminalReceipt(workers.Id, cell.Reference,
                cell.Faulted ? OresVmHost.SupervisorTerminalKind.Faulted : OresVmHost.SupervisorTerminalKind.Stopped);
            lock (_gate)
            {
                if (!ReferenceEquals(_workersSupervisor, workers) ||
                    !workers.Children.TryGetValue(cell.Reference, out Task? expected) ||
                    !ReferenceEquals(expected, cell.Terminated.Task))
                    throw new InvalidOperationException("E_SUPERVISOR_SELECTION: missing worker terminal reservation");
                workers.Terminals.Enqueue(new(receipt, cell.Terminated, cell.SpawnPermit));
                if (!workers.ControlScheduled)
                {
                    workers.ControlScheduled = true;
                    schedule = true;
                }
            }
            if (schedule) ScheduleWorkersControl(workers);
        }
        else
        {
            cell.SpawnQuota?.ReleaseAfterQuiescence(cell.SpawnPermit);
            PublishTermination(cell.Terminated, cell.Faulted);
        }
    }

    private void ScheduleWorkersControl(ActorWorkersSupervisor workers)
    {
        // A physical actor finalizer may publish the receipt, but the owner
        // executes its CONTROL turn without capturing the actor's authority.
        if (ExecutionContext.IsFlowSuppressed())
            _ = workers.Control.Run(() => DrainWorkersControl(workers));
        else
        {
            using (ExecutionContext.SuppressFlow())
                _ = workers.Control.Run(() => DrainWorkersControl(workers));
        }
    }

    private Task DrainWorkersControl(ActorWorkersSupervisor workers)
    {
        RequireHostPubSubAuthority("deliver workers terminal CONTROL");
        if (!ReferenceEquals(TaskScheduler.Current, workers.Control) || !_domains.IsCurrentHostCarrier)
            throw new InvalidOperationException("Worker terminal delivery requires its CONTROL executor");
        lock (_gate)
        {
            // Respect the bounded CONTROL preference used by the existing
            // supervisor runtime rather than monopolizing a shared carrier.
            for (int at = 0; at < OresVmHost.SupervisorControlBurstLimit &&
                workers.Terminals.TryDequeue(out PendingWorkerTerminal terminal); ++at)
            {
                var receipt = terminal.Receipt;
                if (!ReferenceEquals(_workersSupervisor, workers) || receipt.Supervisor != workers.Id ||
                    !workers.Children.TryGetValue(receipt.Child, out Task? expected) ||
                    !ReferenceEquals(expected, terminal.Terminated.Task))
                    throw new InvalidOperationException("E_SUPERVISOR_SELECTION: invalid worker terminal receipt");

                ++workers.Delivered;
                bool faulted = receipt.Outcome == OresVmHost.SupervisorTerminalKind.Faulted;
                if (faulted)
                {
                    ++workers.Faulted;
                    workers.LastFailure = receipt;
                }

                // Only the direct owner consumes the reserved terminal slot.
                // Physical reclamation preceded publication; publish DONE to
                // the child observer only after the owning CONTROL receipt.
                workers.Quota.ReleaseAfterQuiescence(terminal.Permit);
                workers.Children.Remove(receipt.Child);
                if (faulted) terminal.Terminated.SetException(new WorkerTerminalFaultException());
                else terminal.Terminated.SetResult();
            }
            if (workers.Terminals.Count == 0)
            {
                workers.ControlScheduled = false;
                SetWorkersDrainedLocked(workers);
                return Task.CompletedTask;
            }
        }
        ScheduleWorkersControl(workers);
        return Task.CompletedTask;
    }

    private static void SetWorkersDrainedLocked(ActorWorkersSupervisor workers)
    {
        if (workers.Fenced && workers.Children.Count == 0 && !workers.ControlScheduled)
            workers.Drained.TrySetResult();
    }

    private static void PublishTermination(TaskCompletionSource terminated, bool faulted)
    {
        // Keep actor-private data in the actor. Only publish the outcome.
        if (faulted)
            terminated.SetException(new InvalidOperationException(
                "Actor terminated after an unhandled fault"));
        else
            terminated.SetResult();
    }

    private void EnsureOpenLocked()
    {
        if (_closed)
            throw new ObjectDisposedException(nameof(ActorRuntime));
    }
}

