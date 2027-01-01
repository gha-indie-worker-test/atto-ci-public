namespace Ores.Net.Runtime;

/// <summary>
/// Native AOT-compatible, host-owned tenant admission and lifecycle authority.
/// Logical tenant separation only. This is NOT a CLR AppDomain, collectible
/// AssemblyLoadContext, heap security sandbox, or process isolation.
/// </summary>
public sealed partial class OresVmHost
{
    public enum Phase { Created, Running, Quiescing, Stopped }

    // A NativeAOT host-owned dictionary is NOT a separate tenant CLR heap.
    // Untrusted guests belong on the shared native tenant-VM core, whose host
    // library is runtime/Atto.Net.Tenancy. This host refuses NativeVmIsolate
    // and WasmtimeSandbox (an earlier plan); neither ever falls back to
    // TrustedInProcess.
    public enum IsolationMode { TrustedInProcess, NativeVmIsolate, WasmtimeSandbox }

    public sealed class IsolateHandle
    {
        internal IsolateHandle(string tenantId, ulong generation) {
            TenantId = tenantId; Generation = generation;
        }
        public string TenantId { get; }
        public ulong Generation { get; }
    }

    public sealed class ActorTicket
    {
        internal ActorTicket(IsolateHandle isolate, ulong id, ulong epoch,
            ActorMailbox mailbox, AttoActorStateHeap heap, int maxLiveReceives, ActorKind kind) {
            Isolate = isolate; Id = id; Epoch = epoch; Mailbox = mailbox; Heap = heap;
            MaxLiveReceives = maxLiveReceives;
            Kind = kind;
        }
        /// <summary>
        /// The one actor heap of this incarnation (atto-spec ch. 27 section 1):
        /// unmanaged slab bytes, 32-bit offsets, access under the host gate only,
        /// charged to the host's actor-heap budget, scrubbed at retirement.
        /// </summary>
        internal AttoActorStateHeap Heap { get; }
        internal ScalarContinuationStack? ScalarFrames { get; set; }
        internal IsolateHandle Isolate { get; }
        public ulong Id { get; }
        internal ulong Epoch { get; }
        internal ActorMailbox Mailbox { get; }
        internal ActorSpawnQuotaGate.Permit SpawnPermit { get; init; }
        // Bytes queued in this mailbox, charged to the tenant and host quotas.
        internal long QueuedBytes;
        internal int QueuedRecords;
        // Read-only actor-local observations; never expose the mutable mailbox.
        // The caller must still hold the host-issued ActorTicket/IsolateHandle
        // for SendActor admission; retirement closes this capability.
        public ActorRef CurrentRef => Mailbox.CurrentRef;
        public int QueuedMessages => Mailbox.QueuedMessages;
        internal ulong NextTurnGeneration { get; set; } = 1;
        // One running physical/state owner; suspended logical turns stay in LiveTurns.
        internal ActorTurnTicket? ActiveTurn { get; set; }
        internal readonly HashSet<ActorTurnTicket> LiveTurns = new();
        public int MaxLiveReceives { get; }
        public ActorKind Kind { get; }
        internal TaskCompletionSource? TerminalReady { get; set; }
        internal ActorScheduler? PumpOwner { get; set; }
        internal int PumpCarrierThread { get; set; }
        internal TaskCompletionSource? PumpReady { get; set; }
        internal int SupervisorControlBurst { get; set; }
        // Compiler-owned typed state layout, installed once before any turn.
        // The values live in Heap (StateBlock); only the kinds are managed.
        internal ActorStateScalarKind[]? StateKinds { get; set; }
        internal AttoActorStateHeap.Block? StateBlock { get; set; }
        internal string? StateLayoutIdentity { get; set; }
    }

    public sealed class ActorTurnTicket
    {
        internal ActorTurnTicket(ActorTicket actor, ulong generation) {
            Actor = actor; Generation = generation;
        }
        internal ActorTicket Actor { get; }
        public ulong Generation { get; }
        internal bool Suspended { get; set; }
        internal bool Completed { get; set; }
        internal bool CancellationRequested { get; private set; }
        // Only the owning host gate may mint/close this per-logical-turn fence.
        // No actor pointer or physical carrier is held by the fence itself.
        internal SelectContinuationFence? SelectionFence { get; set; }
        internal ActorCombinationOperation? SelectionOperation { get; set; }
        internal void RequestCancellation()
        {
            // The fence's lock linearizes cancellation against channel commit.
            // Never acquire channel locks or execute callbacks from this path.
            SelectionFence?.Close();
            CancellationRequested = true;
        }
        // Non-null only while a scheduler-owned physical dispatch segment is live.
        internal object? ScheduledCarrierLease { get; set; }
        internal int ScheduledCarrierThread { get; set; }
        // Set for the whole lifetime of a scheduler-managed suspendable turn.
        internal bool ManagedContinuation { get; set; }
        internal ActorContinuation? PendingContinuation { get; set; }
        internal int ScalarFrameSlot { get; set; } = -1;
        internal ulong NextStateLoanGeneration { get; set; } = 1;
        internal int StateLoanDepth { get; set; }
        internal ActorStateLoan? ActiveStateLoan { get; set; }
    }

    /// <summary>Ephemeral host-owned actor state access, not a reference to state storage.</summary>
    public sealed class ActorStateLoan
    {
        internal ActorStateLoan(ActorTurnTicket turn, ulong generation,
            ActorStateLoan? parent, bool writable) {
            Turn = turn; Generation = generation; Parent = parent; Writable = writable;
        }
        internal ActorTurnTicket Turn { get; }
        public ulong Generation { get; }
        internal ActorStateLoan? Parent { get; }
        public bool Writable { get; }
        internal bool Released { get; set; }
    }

    public sealed class ResourcePin
    {
        internal ResourcePin(IsolateHandle isolate, ActorTicket actor) {
            Isolate = isolate; Actor = actor;
        }
        internal IsolateHandle Isolate { get; }
        internal ActorTicket Actor { get; }
        internal bool Released { get; set; }
    }

    private sealed class TenantState
    {
        internal required IsolateHandle Handle { get; init; }
        internal required int ActorLimit { get; init; }
        internal required int PinLimit { get; init; }
        internal required ActorDispatcherOptions DispatcherOptions { get; init; }
        internal ActorDispatchDomains? PumpDomains;
        internal required DurableLockQueues Durable { get; init; }
        internal Phase Phase;
        internal ulong NextActorEpoch = 1;
        internal readonly Dictionary<ulong, ActorTicket> Actors = new();
        internal readonly Dictionary<ActorTicket, int> PinsByActor = new();
        // One bounded terminal reservation per admitted supervised child incarnation.
        internal readonly Dictionary<(ulong Id, ulong Epoch), SupervisorTerminalReservation> SupervisorTerminals = new();
        internal int ActivePins;
        internal long ScalarState;
        internal int ActiveGuestCalls;
        internal readonly object GuestTurn = new();
        internal required long MailLimit { get; init; }
        internal long QueuedMailBytes;
        internal required int MailRecordLimit { get; init; }
        internal int QueuedMailRecords;
        internal string? EndReason;
    }

    private readonly object _gate = new();
    private readonly Dictionary<string, TenantState> _tenants = new(StringComparer.Ordinal);
    private readonly int _maxTenants;
    private ulong _nextGeneration = 1;
    private readonly long _maxQueuedMailBytes;
    private long _queuedMailBytes;
    private readonly int _maxQueuedMailRecords;
    private int _queuedMailRecords;
    private const int DefaultHostMailRecords = 1_048_576;
    private const int DefaultTenantMailRecords = 65_536;
    // How often a caller queued behind a running turn rechecks admission.
    private static readonly TimeSpan QueuedTurnRecheck = TimeSpan.FromMilliseconds(5);
    [ThreadStatic] private static bool _inGuestTurn;

    // Aggregate native actor memory budget. Each state heap charges its slab
    // page and each scalar continuation stack charges its bounded backing on first use.
    private readonly ActorArenaBudget _actorHeapBudget;

    private readonly ActorSpawnQuotaGate? _spawnQuota;
    private readonly int _stackBytesPerReceive;

    // Optional shared admission policy. Stack bytes are a logical allowance per
    // live receive. The native heap and queued mail retain their physical limits.
    public OresVmHost(ActorSpawnQuotaGate spawnQuota, int stackBytesPerReceive,
        int maxTenants = 32, long maxQueuedMailBytes = 256L * 1024 * 1024,
        long maxActorHeapBytes = 256L * 1024 * 1024, int maxQueuedMailRecords = DefaultHostMailRecords)
        : this(maxTenants, maxQueuedMailBytes, maxActorHeapBytes, maxQueuedMailRecords)
    {
        ArgumentNullException.ThrowIfNull(spawnQuota);
        if (stackBytesPerReceive <= 0) throw new ArgumentOutOfRangeException(nameof(stackBytesPerReceive));
        _spawnQuota = spawnQuota;
        _stackBytesPerReceive = stackBytesPerReceive;
    }

    public OresVmHost(int maxTenants = 32, long maxQueuedMailBytes = 256L * 1024 * 1024,
        long maxActorHeapBytes = 256L * 1024 * 1024)
        : this(maxTenants, maxQueuedMailBytes, maxActorHeapBytes, DefaultHostMailRecords) { }

    public OresVmHost(int maxTenants, long maxQueuedMailBytes, long maxActorHeapBytes,
        int maxQueuedMailRecords)
    {
        if (maxQueuedMailRecords is < 1 or > DefaultHostMailRecords)
            throw new ArgumentOutOfRangeException(nameof(maxQueuedMailRecords));
        _maxQueuedMailRecords = maxQueuedMailRecords;
        if (maxTenants is < 1 or > 1024) throw new ArgumentOutOfRangeException(nameof(maxTenants));
        if (maxQueuedMailBytes is < 1 or > 64L * 1024 * 1024 * 1024)
            throw new ArgumentOutOfRangeException(nameof(maxQueuedMailBytes));
        if (maxActorHeapBytes < 1)
            throw new ArgumentOutOfRangeException(nameof(maxActorHeapBytes));
        _maxTenants = maxTenants;
        _maxQueuedMailBytes = maxQueuedMailBytes;
        _actorHeapBudget = new ActorArenaBudget(maxActorHeapBytes);
    }

    /// <summary>Native actor heap and continuation stack bytes charged to this host.</summary>
    public long ActorHeapReservedBytes => _actorHeapBudget.ReservedBytes;

    private TenantState Check(IsolateHandle handle)
    {
        if (handle is null || !_tenants.TryGetValue(handle.TenantId, out var state) ||
            !ReferenceEquals(state.Handle, handle) ||
            state.Handle.Generation != handle.Generation)
            throw new InvalidOperationException("stale or foreign tenant isolate");
        return state;
    }

    private static void CheckActor(TenantState state, ActorTicket actor)
    {
        if (actor is null || !ReferenceEquals(actor.Isolate, state.Handle) ||
            !state.Actors.TryGetValue(actor.Id, out var current) ||
            !ReferenceEquals(current, actor))
            throw new InvalidOperationException("stale or foreign actor ticket");
    }

    /// <summary>
    /// Canonical TenantVM name for TRUSTED host-only admission. The returned
    /// legacy IsolateHandle does not represent an enforced hostile-tenant
    /// VM boundary. NativeVmIsolate continues to fail closed in CreateIsolate.
    /// </summary>
    public IsolateHandle CreateTrustedTenantVm(string tenantId, int maxActors = 64,
        int maxResourcePins = 1024, long maxQueuedMailBytes = 16L * 1024 * 1024)
        => CreateIsolate(tenantId, maxActors, maxResourcePins,
            IsolationMode.TrustedInProcess, maxQueuedMailBytes);

    public IsolateHandle CreateIsolate(string tenantId, int maxActors = 64, int maxResourcePins = 1024,
        IsolationMode isolation = IsolationMode.TrustedInProcess, long maxQueuedMailBytes = 16L * 1024 * 1024,
        int maxActorWorkers = 4)
        => CreateIsolate(tenantId, maxActors, maxResourcePins, isolation, maxQueuedMailBytes,
            maxActorWorkers, DefaultTenantMailRecords);

    public IsolateHandle CreateIsolate(string tenantId, int maxActors, int maxResourcePins,
        IsolationMode isolation, long maxQueuedMailBytes, int maxActorWorkers, int maxQueuedMailRecords)
    {
        if (maxActorWorkers is < 1 or > ActorDispatcherOptions.MaxWorkersPerDomain)
            throw new ArgumentOutOfRangeException(nameof(maxActorWorkers));
        return CreateIsolate(tenantId, new ActorDispatcherOptions {
            PrivateWorkers = maxActorWorkers, SharedWorkers = maxActorWorkers,
            UntrustedWorkers = maxActorWorkers,
            QueueCapacityPerDomain = Math.Clamp(maxActors, 1, ActorDispatcherOptions.MaxQueueCapacityPerDomain)
        }, maxActors, maxResourcePins, isolation, maxQueuedMailBytes, maxQueuedMailRecords);
    }

    /// <summary>Configure independent worker domains of the trusted VM host.</summary>
    public IsolateHandle CreateIsolate(string tenantId, ActorDispatcherOptions dispatcherOptions,
        int maxActors = 64, int maxResourcePins = 1024,
        IsolationMode isolation = IsolationMode.TrustedInProcess,
        long maxQueuedMailBytes = 16L * 1024 * 1024, int maxQueuedMailRecords = DefaultTenantMailRecords)
    {
        ArgumentNullException.ThrowIfNull(dispatcherOptions);
        dispatcherOptions.Validate();
        if (maxQueuedMailRecords is < 1 or > DefaultHostMailRecords)
            throw new ArgumentOutOfRangeException(nameof(maxQueuedMailRecords));
        // The host MUST never silently downgrade untrusted Wasm to an ordinary
        // CLR object graph or to the old native TenantVM spike. Native AOT of
        // this host does not by itself sandbox guest code.
        if (isolation == IsolationMode.WasmtimeSandbox)
            throw new InvalidOperationException(
                "Wasmtime tenant sandbox not wired into this Native AOT host; untrusted guest admission denied");
        if (isolation != IsolationMode.TrustedInProcess)
            throw new InvalidOperationException("native TenantVm isolate not wired into this host yet");
        // Dot-only IDs are future path/namespace control components, not
        // tenant identities. Match the Wasmtime registry's fail-closed rule.
        if (string.IsNullOrWhiteSpace(tenantId) || tenantId is "." or ".." ||
            tenantId.Length > 128 ||
            !tenantId.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.'))
            throw new ArgumentException("invalid tenant ID", nameof(tenantId));
        if (maxActors is < 1 or > 65536 || maxResourcePins is < 1 or > 65536)
            throw new ArgumentOutOfRangeException(nameof(maxActors), "invalid tenant quotas");
        if (maxQueuedMailBytes is < 1 or > 64L * 1024 * 1024 * 1024)
            throw new ArgumentOutOfRangeException(nameof(maxQueuedMailBytes), "invalid tenant mail quota");
        lock (_gate) {
            if (_tenants.ContainsKey(tenantId)) throw new InvalidOperationException("duplicate tenant");
            if (_tenants.Count >= _maxTenants) throw new InvalidOperationException("host tenant quota");
            if (_nextGeneration == ulong.MaxValue) throw new InvalidOperationException("generation exhausted");
            var handle = new IsolateHandle(tenantId, _nextGeneration++);
            _tenants.Add(tenantId, new TenantState {
                Handle = handle, ActorLimit = maxActors, PinLimit = maxResourcePins,
                DispatcherOptions = dispatcherOptions,
                MailLimit = maxQueuedMailBytes, MailRecordLimit = maxQueuedMailRecords,
                Durable = new DurableLockQueues(handle.Generation)
            });
            return handle;
        }
    }

    public void Start(IsolateHandle handle)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase != Phase.Created) throw new InvalidOperationException("start phase");
            s.Phase = Phase.Running;
        }
    }

    public ActorTicket RegisterActor(IsolateHandle handle, ulong id) =>
        RegisterActor(handle, id, serial: false);

    public ActorTicket RegisterActor(IsolateHandle handle, ulong id, bool serial,
        int maxLiveReceives = 32) => RegisterActor(handle, id, ActorKind.Private, serial, maxLiveReceives);

    /// <summary>Bind a trusted actor incarnation to its immutable carrier domain.</summary>
    public ActorTicket RegisterActor(IsolateHandle handle, ulong id, ActorKind kind,
        bool serial = false, int maxLiveReceives = 32)
    {
        if (kind is not ActorKind.Private and not ActorKind.Shared)
            throw new InvalidOperationException("trusted VM admits only shared and private actors");
        if (maxLiveReceives is < 1 or > 1024)
            throw new ArgumentOutOfRangeException(nameof(maxLiveReceives));
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase != Phase.Running || id == 0 || s.Actors.ContainsKey(id) ||
                s.Actors.Count >= s.ActorLimit)
                throw new InvalidOperationException("actor admission denied");
            if (s.NextActorEpoch == ulong.MaxValue)
                throw new InvalidOperationException("actor epoch exhausted");
            // Every actor incarnation owns exactly one heap, opened here, bound
            // to (id, epoch) and retired with the actor (atto-spec ch. 27 s. 1).
            ulong epoch = s.NextActorEpoch;
            const int messages = 1024, bytes = 4 * ActorMailbox.MaxMessageBytes;
            int receives = serial ? 1 : maxLiveReceives;
            var permit = _spawnQuota?.Reserve(new ActorSpawnQuotaGate.Charge(
                AttoActorStateHeap.HeapBytes, (ulong)_stackBytesPerReceive * (ulong)receives,
                bytes, messages)) ?? default;
            AttoActorStateHeap? heap = null;
            ActorMailbox? mailbox = null;
            ActorSpawnQuotaGate.InitLease? init = null;
            try {
                init = _spawnQuota?.BeginInit(permit);
                heap = new AttoActorStateHeap(_actorHeapBudget);
                mailbox = new ActorMailbox(id, messages, bytes);
                var actor = new ActorTicket(handle, id, epoch, mailbox, heap, receives, kind)
                    { SpawnPermit = permit };
                if (init is { } lease) {
                    bool ready = _spawnQuota!.CompleteInit(lease, true);
                    init = null;
                    if (!ready) throw new InvalidOperationException("spawn retired during registration");
                }
                s.Actors.Add(id, actor);
                try { s.PinsByActor.Add(actor, 0); }
                catch { s.Actors.Remove(id); throw; }
                s.NextActorEpoch++;
                return actor;
            } catch {
                mailbox?.Dispose();
                heap?.Retire();
                if (_spawnQuota != null) {
                    if (init is { } failed) _spawnQuota.CompleteInit(failed, false);
                    _spawnQuota.Retire(permit);
                    _spawnQuota.ReleaseAfterQuiescence(permit);
                }
                throw;
            }
        }
    }

    // Host-owned admission: caller cannot bypass the tenant phase gate or
    // resurrect a retired mailbox through ActorTicket.
    public void SendActor(IsolateHandle handle, ActorTicket actor, ActorRef destination,
        ReadOnlySpan<byte> payload)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (s.Phase != Phase.Running)
                throw new InvalidOperationException("tenant actor admission closed");
            // Each mailbox bounds itself, but a tenant may own many actors.
            // Bound queued mail per tenant and per host as well.
            if (payload.Length > s.MailLimit - s.QueuedMailBytes)
                throw new InvalidOperationException("tenant mail quota exceeded");
            if (payload.Length > _maxQueuedMailBytes - _queuedMailBytes)
                throw new InvalidOperationException("host mail quota exceeded");
            CheckMailRecordAdmission(s);
            actor.Mailbox.Send(destination, payload);
            ChargeMailRecord(s, actor);
            actor.QueuedBytes += payload.Length;
            s.QueuedMailBytes += payload.Length;
            _queuedMailBytes += payload.Length;
            SignalActorPump(actor);
        }
    }

    // Host-mediated receive, so every delivered message returns its quota.
    public bool TryReceiveActor(IsolateHandle handle, ActorTicket actor, out byte[]? payload)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            CheckPumpDispatchAuthority(actor);
            if (!actor.Mailbox.TryReceive(out payload) || payload is null) { payload = null; return false; }
            ReleaseMailRecord(s, actor);
            actor.QueuedBytes -= payload.Length;
            s.QueuedMailBytes -= payload.Length;
            _queuedMailBytes -= payload.Length;
            return true;
        }
    }

    // All helpers run under the host gate. Ordinary FIFO records only;
    // supervisor terminal notices use their existing separate bounded lane.
    private void CheckMailRecordAdmission(TenantState s)
    {
        if (s.QueuedMailRecords >= s.MailRecordLimit || _queuedMailRecords >= _maxQueuedMailRecords)
            throw new InvalidOperationException("mail record quota exceeded");
    }

    private void ChargeMailRecord(TenantState s, ActorTicket actor)
    {
        ++actor.QueuedRecords; ++s.QueuedMailRecords; ++_queuedMailRecords;
    }

    private void ReleaseMailRecord(TenantState s, ActorTicket actor)
    {
        --actor.QueuedRecords; --s.QueuedMailRecords; --_queuedMailRecords;
    }

    // Centralize all ordinary dispatch dequeue paths so no consumer forgets the refund.
    private bool TryTakeOrdinaryDispatch(TenantState s, ActorTicket actor, out long mail)
    {
        if (!actor.Mailbox.TryReceiveEmptyDispatch(out mail)) return false;
        ReleaseMailRecord(s, actor);
        return true;
    }

    public (int Tenant, int Host) QueuedMailRecords(IsolateHandle handle)
    {
        lock (_gate) { var s = Check(handle); return (s.QueuedMailRecords, _queuedMailRecords); }
    }

    public (long Tenant, long Host) QueuedMail(IsolateHandle handle)
    {
        lock (_gate) {
            var s = Check(handle);
            return (s.QueuedMailBytes, _queuedMailBytes);
        }
    }

    // Why a tenant stopped admitting guest work on its own: null while it is
    // healthy, "guest-fault" after a trapped guest call.
    public string? EndReason(IsolateHandle handle)
    {
        lock (_gate) return Check(handle).EndReason;
    }

    private static void CheckTurn(
        TenantState state, ActorTicket actor, ActorTurnTicket turn)
    {
        CheckActor(state, actor);
        if (turn is null || turn.Completed || !ReferenceEquals(turn.Actor, actor) ||
            !actor.LiveTurns.Contains(turn))
            throw new InvalidOperationException("stale or foreign actor logical turn");
    }

    /// <summary>
    /// Admit one running actor-local turn, bounded independently from
    /// suspended logical receives. Explicit serial actors have a limit of one.
    /// </summary>
    public ActorTurnTicket BeginActorTurn(IsolateHandle handle, ActorTicket actor)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (s.Phase != Phase.Running)
                throw new InvalidOperationException("tenant actor admission closed");
            CheckNewReceiveAdmission(actor);
            if (actor.NextTurnGeneration == ulong.MaxValue)
                throw new InvalidOperationException("actor logical turn generation exhausted");
            var turn = new ActorTurnTicket(actor, actor.NextTurnGeneration);
            actor.LiveTurns.Add(turn);
            actor.NextTurnGeneration++;
            actor.ActiveTurn = turn;
            return turn;
        }
    }

    private static void CheckNewReceiveAdmission(ActorTicket actor)
    {
        CheckPumpDispatchAuthority(actor);
        if (actor.ActiveTurn is not null || actor.LiveTurns.Count >= actor.MaxLiveReceives)
            throw new InvalidOperationException("actor running or logical receive capacity exhausted");
    }

    private static void CheckRunningTurn(ActorTicket actor, ActorTurnTicket turn)
    {
        if (!ReferenceEquals(actor.ActiveTurn, turn) || turn.Suspended)
            throw new InvalidOperationException("actor turn does not own running state gate");
    }

    /// <summary>
    /// A state loan can only be minted for an active unsuspended actor turn.
    /// Nested host scopes fence the parent loan until the child is returned.
    /// Read-only authority cannot be escalated by nesting. This host API
    /// does not grant source-level permission to nest state intrinsics.
    /// </summary>
    public ActorStateLoan BeginActorStateLoan(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn,
        bool writable = false)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            CheckRunningTurn(actor, turn);
            CheckScheduledCarrierThread(turn);
            if (turn.Suspended || turn.CancellationRequested)
                throw new InvalidOperationException("actor state access while suspended or cancelling");
            if (writable && turn.ActiveStateLoan is { Writable: false })
                throw new InvalidOperationException("nested state loan cannot escalate read-only authority");
            if (turn.StateLoanDepth >= 32)
                throw new InvalidOperationException("bounded actor state loan nesting exceeded");
            if (turn.NextStateLoanGeneration == ulong.MaxValue)
                throw new InvalidOperationException("actor state loan generation exhausted");
            var loan = new ActorStateLoan(turn, turn.NextStateLoanGeneration++,
                turn.ActiveStateLoan, writable);
            turn.ActiveStateLoan = loan;
            ++turn.StateLoanDepth;
            return loan;
        }
    }

    private static void CheckStateLoan(
        TenantState state, ActorTicket actor, ActorTurnTicket turn,
        ActorStateLoan loan, bool requireWrite, bool releasing = false)
    {
        CheckTurn(state, actor, turn);
        CheckRunningTurn(actor, turn);
        CheckScheduledCarrierThread(turn);
        if (turn.CancellationRequested && !releasing)
            throw new InvalidOperationException("actor turn cancellation requested");
        if (turn.Suspended || loan is null || loan.Released ||
            !ReferenceEquals(loan.Turn, turn) ||
            !ReferenceEquals(turn.ActiveStateLoan, loan))
            throw new InvalidOperationException("stale, nested-fenced or foreign actor state loan");
        if (requireWrite && !loan.Writable)
            throw new InvalidOperationException("read-only actor state loan cannot write");
    }

    /// <summary>Generated state operations must enforce this validation.</summary>
    public void ValidateActorStateLoan(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn,
        ActorStateLoan loan, bool requireWrite = false)
    {
        lock (_gate) {
            var s = Check(handle);
            CheckStateLoan(s, actor, turn, loan, requireWrite);
        }
    }

    public void EndActorStateLoan(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn,
        ActorStateLoan loan)
    {
        lock (_gate) {
            var s = Check(handle);
            CheckStateLoan(s, actor, turn, loan, false, releasing: true);
            loan.Released = true;
            turn.ActiveStateLoan = loan.Parent;
            --turn.StateLoanDepth;
        }
    }

    private static void CheckScheduledCarrierThread(ActorTurnTicket turn)
    {
        if (turn.ScheduledCarrierLease is not null &&
            turn.ScheduledCarrierThread != Environment.CurrentManagedThreadId)
            throw new InvalidOperationException("foreign scheduled carrier");
    }

    public void SuspendActorTurn(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            if (turn.CancellationRequested)
                throw new InvalidOperationException("actor turn cancellation requested");
            if (turn.ScheduledCarrierLease is not null || turn.ManagedContinuation)
                throw new InvalidOperationException("scheduled dispatch suspension requires owner segment retirement");
            if (turn.Suspended)
                throw new InvalidOperationException("actor logical turn already suspended");
            if (turn.ActiveStateLoan is not null)
                throw new InvalidOperationException("state loan must retire before suspension");
            CheckRunningTurn(actor, turn);
            turn.Suspended = true;
            actor.ActiveTurn = null;
            SignalActorPump(actor);
        }
    }

    public void ResumeActorTurn(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            if (turn.CancellationRequested)
                throw new InvalidOperationException("actor turn cancellation requested");
            CheckPumpDispatchAuthority(actor);
            if (turn.ManagedContinuation)
                throw new InvalidOperationException("scheduler-managed turn requires exact continuation ticket");
            if (!turn.Suspended)
                throw new InvalidOperationException("actor logical turn is not suspended");
            if (actor.ActiveTurn is not null)
                throw new InvalidOperationException("actor running state gate occupied");
            turn.Suspended = false;
            actor.ActiveTurn = turn;
        }
    }

    public void CompleteActorTurn(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            if (turn.ScheduledCarrierLease is not null || turn.ManagedContinuation)
                throw new InvalidOperationException("scheduled carrier or continuation has not retired");
            if (turn.CancellationRequested)
                throw new InvalidOperationException("cancelled turn requires retirement acknowledgment");
            if (turn.ActiveStateLoan is not null)
                throw new InvalidOperationException("state loan must retire before completion");
            RetireLogicalTurn(actor, turn);
        }
    }

    /// <summary>
    /// Request cancellation without releasing logical admission or state
    /// storage. Repeated requests on the same live ticket are idempotent.
    /// The trusted execution owner must acknowledge after physical unwind.
    /// </summary>
    public void CancelActorTurn(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            turn.RequestCancellation();
            SignalActorPump(actor);
        }
    }

    // Trusted host execution-owner boundary, NOT a proof of carrier identity.
    // Call only after guest execution and cleanup have physically returned.
    internal void AcknowledgeActorTurnCancellation(
        IsolateHandle handle, ActorTicket actor, ActorTurnTicket turn)
    {
        lock (_gate) {
            var s = Check(handle); CheckTurn(s, actor, turn);
            if (!turn.CancellationRequested)
                throw new InvalidOperationException("actor turn cancellation was not requested");
            if (turn.ScheduledCarrierLease is not null || turn.ManagedContinuation)
                throw new InvalidOperationException("scheduled carrier or continuation has not retired");
            // Zero state loans are necessary, but not sufficient to prove
            // physical retirement: the caller is the trusted execution owner.
            if (turn.ActiveStateLoan is not null || turn.StateLoanDepth != 0)
                throw new InvalidOperationException("state loans must unwind before cancellation acknowledgment");
            RetireLogicalTurn(actor, turn);
        }
    }

    private static void RetireLogicalTurn(ActorTicket actor, ActorTurnTicket turn)
    {
        // A normal return also invalidates pending receipts; a physical
        // claim must retire before the logical turn can release its admission.
        if (turn.SelectionFence is { } fence)
        {
            fence.Close();
            // The scheduled segment has returned. Dispose subscriptions and
            // advisory timer registration before dropping logical admission.
            // A claimed timer callback retains only its old wait/fence, never
            // actor state or a dispatch scope; the timer service drains it.
            turn.SelectionOperation?.Retire();
            turn.SelectionOperation = null;
            if (!fence.RetirementReady)
                throw new InvalidOperationException("selection execution has not physically retired");
        }
        if (turn.ScalarFrameSlot >= 0)
        {
            actor.ScalarFrames!.Release(turn.ScalarFrameSlot);
            turn.ScalarFrameSlot = -1;
        }
        if (!actor.LiveTurns.Remove(turn))
            throw new InvalidOperationException("stale logical retirement");
        if (ReferenceEquals(actor.ActiveTurn, turn)) actor.ActiveTurn = null;
        turn.Completed = true;
        turn.Suspended = false;
        SignalActorPump(actor);
    }

    public (int Live, int Suspended, ulong RunningGeneration) ActorReceiveSnapshot(
        IsolateHandle handle, ActorTicket actor)
    {
        lock (_gate) {
            var state = Check(handle); CheckActor(state, actor);
            return (actor.LiveTurns.Count, actor.LiveTurns.Count - (actor.ActiveTurn is null ? 0 : 1),
                actor.ActiveTurn?.Generation ?? 0UL);
        }
    }

    // Compatibility snapshot: running turn, otherwise oldest suspended turn.
    public (bool Active, bool Suspended, ulong Generation) ActorTurnSnapshot(
        IsolateHandle handle, ActorTicket actor)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            var turn = actor.ActiveTurn ?? actor.LiveTurns.OrderBy(t => t.Generation).FirstOrDefault();
            return turn is null
                ? (false, false, 0UL)
                : (true, turn.Suspended, turn.Generation);
        }
    }

    public ResourcePin PinResource(IsolateHandle handle, ActorTicket actor)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (s.Phase != Phase.Running || s.ActivePins >= s.PinLimit)
                throw new InvalidOperationException("resource admission denied");
            var pin = new ResourcePin(handle, actor);
            s.PinsByActor[actor]++;
            s.ActivePins++;
            return pin;
        }
    }

    // Trusted transport bridge. The factory's task must settle only when the
    // external owner has stopped using the resource. Guest cancellation may
    // discard the receive, but cannot settle this physical operation for it.
    internal Task<T> TrackActorExternalCompletion<T>(
        IsolateHandle handle, ActorTicket actor, Func<Task<T>> start)
    {
        ArgumentNullException.ThrowIfNull(start);
        var pin = PinResource(handle, actor);
        try {
            var operation = start() ?? throw new InvalidOperationException("external completion task required");
            return ReleaseAfterCompletionAsync(operation);
        }
        catch {
            RetireResource(handle, actor, pin);
            throw;
        }

        async Task<T> ReleaseAfterCompletionAsync(Task<T> operation)
        {
            try { return await operation.ConfigureAwait(false); }
            finally { RetireResource(handle, actor, pin); }
        }
    }

    // Only the trusted native owner calls this after physical retirement.
    public void RetireResource(IsolateHandle handle, ActorTicket actor, ResourcePin pin)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (pin is null || pin.Released || !ReferenceEquals(pin.Isolate, handle) ||
                !ReferenceEquals(pin.Actor, actor))
                throw new InvalidOperationException("stale or foreign resource ticket");
            pin.Released = true;
            --s.ActivePins; --s.PinsByActor[actor];
        }
    }

    public void RetireActor(IsolateHandle handle, ActorTicket actor) =>
        RetireActorCore(handle, actor, SupervisorTerminalKind.Stopped);

    // Trusted host fault retirement; no guest exception or payload is retained.
    internal void RetireFaultedActor(IsolateHandle handle, ActorTicket actor) =>
        RetireActorCore(handle, actor, SupervisorTerminalKind.Faulted);

    private void RetireActorCore(IsolateHandle handle, ActorTicket actor, SupervisorTerminalKind outcome)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (s.PinsByActor[actor] != 0 ||
                s.Durable.HasActor(new DurableLockQueues.ActorKey(actor.Id, actor.Epoch)))
                throw new InvalidOperationException("actor has outstanding resources");
            if (actor.LiveTurns.Count != 0 || actor.PumpOwner is not null)
                throw new InvalidOperationException("actor has active logical turn or scheduler pump");
            // Do not abandon a live child or an unconsumed terminal reservation.
            foreach (var reservation in s.SupervisorTerminals.Values)
                if (ReferenceEquals(reservation.Parent, actor))
                    throw new InvalidOperationException("supervisor has outstanding child terminal reservations");
            actor.Mailbox.Stop(); // Erase pending private queued copies.
            s.QueuedMailRecords -= actor.QueuedRecords;
            _queuedMailRecords -= actor.QueuedRecords;
            actor.QueuedRecords = 0;
            s.QueuedMailBytes -= actor.QueuedBytes;
            _queuedMailBytes -= actor.QueuedBytes;
            actor.QueuedBytes = 0;
            // Physical retirement of the actor heap: scrub and free its bytes,
            // then refund the budget. No loan or span into it outlives the
            // host gate, so nothing can still be reading it.
            actor.StateKinds = null;
            actor.StateBlock = null;
            actor.StateLayoutIdentity = null;
            actor.ScalarFrames?.Dispose();
            actor.ScalarFrames = null;
            actor.Heap.Retire();
            s.PinsByActor.Remove(actor);
            s.Actors.Remove(actor.Id);
            _spawnQuota?.Retire(actor.SpawnPermit);
            _spawnQuota?.ReleaseAfterQuiescence(actor.SpawnPermit);
            // Publish only after host retirement, into the pre-reserved record.
            // No DATA capacity, mailbox send, or guest callback is involved.
            CloseSupervisorTerminalWait(actor);
            if (s.SupervisorTerminals.TryGetValue((actor.Id, actor.Epoch), out var terminal)) {
                terminal.Outcome = outcome;
                SignalSupervisorTerminal(terminal.Parent);
            }
        }
    }

    /// <summary>
    /// Trusted Native AOT scalar bridge. Execute the statically linked
    /// generated CIL entry once, and add its checked result to tenant state.
    /// This does not lower .ores actor/global state into CIL or sandbox CLR
    /// code. Source must compile to a statically linked Func<long> entry.
    /// </summary>
    public long InvokeGeneratedScalar(IsolateHandle handle, Func<long> generatedEntry)
    {
        ArgumentNullException.ThrowIfNull(generatedEntry);
        if (_inGuestTurn) throw new InvalidOperationException("nested guest entry forbidden");
        _inGuestTurn = true;
        try
        {
            TenantState tenant;
            lock (_gate) {
                tenant = Check(handle);
                if (tenant.Phase != Phase.Running)
                    throw new InvalidOperationException("native guest admission closed");
                if (tenant.ActiveGuestCalls >= 64)
                    throw new InvalidOperationException("tenant guest-call limit");
                ++tenant.ActiveGuestCalls;
            }
            try
            {
                // A plain lock would keep a queued caller waiting until the
                // running turn returns, possibly never. Retry briefly and
                // recheck admission each time instead.
                while (!Monitor.TryEnter(tenant.GuestTurn, QueuedTurnRecheck))
                {
                    lock (_gate) {
                        if (tenant.Phase != Phase.Running)
                            throw new InvalidOperationException("queued guest cancelled on shutdown");
                    }
                }
                try
                {
                    lock (_gate) {
                        if (tenant.Phase != Phase.Running)
                            throw new InvalidOperationException("queued guest cancelled on shutdown");
                    }
                    // Native AOT knows the target statically; no Reflection.Emit,
                    // dynamic assemblies, or runtime compilation. Do not hold
                    // root host lock while executing generated code.
                    long result;
                    try {
                        result = generatedEntry();
                    } catch {
                        // An arbitrary trusted-native guest callback can
                        // mutate tenant state before throwing. Quarantine
                        // this incarnation and refuse subsequent guest calls.
                        // This does NOT isolate CLR heaps or contain native
                        // memory corruption; OS process mode remains denied.
                        lock (_gate) {
                            if (tenant.Phase == Phase.Running)
                            {
                                // Every entry into Quiescing stops durable-queue
                                // admission, so CompleteShutdown can observe Drained.
                                tenant.Durable.Quiesce();
                                tenant.Phase = Phase.Quiescing;
                foreach (var actor in tenant.Actors.Values) SignalActorPump(actor);
                            }
                            // The faulted incarnation's state is not trusted
                            // and is never read back.
                            tenant.EndReason ??= "guest-fault";
                            tenant.ScalarState = 0;
                        }
                        throw;
                    }
                    lock (_gate) {
                        if (tenant.Phase is not (Phase.Running or Phase.Quiescing) || tenant.EndReason is not null)
                            throw new InvalidOperationException("stopped tenant cannot commit");
                        tenant.ScalarState = checked(tenant.ScalarState + result);
                        return tenant.ScalarState;
                    }
                }
                finally { Monitor.Exit(tenant.GuestTurn); }
            }
            finally {
                lock (_gate) { --tenant.ActiveGuestCalls; }
            }
        }
        finally { _inGuestTurn = false; }
    }

    public (long Scalar, int GuestCalls) GuestSnapshot(IsolateHandle handle)
    {
        lock (_gate) {
            var tenant = Check(handle);
            return (tenant.ScalarState, tenant.ActiveGuestCalls);
        }
    }

    // Host-only API; trusted caller must pass a live actor-issued capability.
    public DurableLockQueues.Admission EnqueueDurable(IsolateHandle handle, ActorTicket actor,
        ulong lockId, ulong operationId, long payloadBytes)
    {
        lock (_gate) {
            var s = Check(handle); CheckActor(s, actor);
            if (s.Phase != Phase.Running) throw new InvalidOperationException("durable admission closed");
            return s.Durable.Enqueue(new DurableLockQueues.ActorKey(actor.Id, actor.Epoch),
                lockId, operationId, payloadBytes);
        }
    }

    public bool ClaimDurable(IsolateHandle handle, DurableLockQueues.Ticket ticket)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase != Phase.Running) throw new InvalidOperationException("durable claims closed");
            return s.Durable.Claim(ticket);
        }
    }
    public DurableLockQueues.Ticket? FinishDurable(IsolateHandle handle, DurableLockQueues.Ticket ticket)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase is not (Phase.Running or Phase.Quiescing))
                throw new InvalidOperationException("durable finish phase");
            return s.Durable.Finish(ticket);
        }
    }
    public DurableLockQueues.Ticket? CancelDurableHead(IsolateHandle handle,
        DurableLockQueues.Ticket ticket)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase is not (Phase.Running or Phase.Quiescing))
                throw new InvalidOperationException("durable cancel phase");
            return s.Durable.CancelHead(ticket);
        }
    }
    public void CancelDurableWaiter(IsolateHandle handle, DurableLockQueues.Ticket ticket)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase is not (Phase.Running or Phase.Quiescing))
                throw new InvalidOperationException("durable cancel phase");
            s.Durable.CancelWaiter(ticket);
        }
    }
    public DurableLockQueues.Snapshot DurableSnapshot(IsolateHandle handle)
    {
        lock (_gate) return Check(handle).Durable.GetSnapshot();
    }

    public void BeginShutdown(IsolateHandle handle)
    {
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase is not (Phase.Running or Phase.Created))
                throw new InvalidOperationException("shutdown phase");
            s.Durable.Quiesce();
            s.Phase = Phase.Quiescing;
            foreach (var actor in s.Actors.Values) SignalActorPump(actor);
        }
    }

    // Coherent observation of the existing shutdown gate, not a retirement
    // capability. A caller must still invoke CompleteShutdown, which checks
    // the same predicate under the host gate. Does not count quarantined heap
    // bytes or prove external-owner settlement beyond the tracked pins.
    public readonly record struct ShutdownDebt(Phase Phase, ulong Generation,
        int Actors, int Pins, int GuestCalls, int MailRecords, long MailBytes, bool DurableDrained)
    {
        public bool CanComplete => Phase == OresVmHost.Phase.Quiescing &&
            Actors == 0 && Pins == 0 && GuestCalls == 0 && MailRecords == 0 &&
            MailBytes == 0 && DurableDrained;
    }

    // Both views are captured under the same host gate and use one durable
    // ledger observation. This is a diagnostic, not permission to retire.
    public readonly record struct ShutdownAccounting(ShutdownDebt Gate, DurableLockQueues.Snapshot Durable);

    private static ShutdownAccounting ObserveShutdownAccounting(TenantState s)
    {
        var durable = s.Durable.GetSnapshot();
        var gate = new ShutdownDebt(s.Phase, s.Handle.Generation, s.Actors.Count, s.ActivePins,
            s.ActiveGuestCalls, s.QueuedMailRecords, s.QueuedMailBytes, durable.Drained);
        return new ShutdownAccounting(gate, durable);
    }

    private static ShutdownDebt ObserveShutdownDebt(TenantState s) => ObserveShutdownAccounting(s).Gate;

    public ShutdownAccounting SnapshotShutdownAccounting(IsolateHandle handle)
    {
        lock (_gate) return ObserveShutdownAccounting(Check(handle));
    }

    public ShutdownDebt SnapshotShutdownDebt(IsolateHandle handle)
    {
        lock (_gate) return ObserveShutdownDebt(Check(handle));
    }

    public void CompleteShutdown(IsolateHandle handle)
    {
        lock (_gate) {
            var s = Check(handle);
            if (!ObserveShutdownDebt(s).CanComplete)
                throw new InvalidOperationException("actor or resource still active");
            s.Phase = Phase.Stopped;
        }
    }

    public void Destroy(IsolateHandle handle)
    {
        ActorDispatchDomains? domains;
        lock (_gate) {
            var s = Check(handle);
            if (s.Phase != Phase.Stopped) throw new InvalidOperationException("isolate not stopped");
            // Stopped implies all actors (and therefore all pump owners)
            // retired. Detach before joining; never join under the host gate.
            domains = s.PumpDomains;
            s.PumpDomains = null;
            _tenants.Remove(handle.TenantId);
        }
        domains?.Dispose();
    }

    public (Phase Phase, ulong Generation, int Actors, int Pins) Snapshot(IsolateHandle handle)
    {
        lock (_gate) {
            var s = Check(handle);
            return (s.Phase, handle.Generation, s.Actors.Count, s.ActivePins);
        }
    }
}
