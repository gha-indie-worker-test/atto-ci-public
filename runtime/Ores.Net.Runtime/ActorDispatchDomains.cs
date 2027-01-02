using System.Collections.Concurrent;
using System.Runtime.ExceptionServices;
using System.Threading;

namespace Ores.Net.Runtime;

/// <summary>
/// Runtime-wide actor execution class. The optional control dispatch pool
/// admits trusted root/provider continuations, never actor DATA.
/// </summary>
public enum ActorKind
{
    Private,
    Shared,
    Untrusted
}

/// <summary>
/// Parallelism and queue bounds for the three actor dispatch domains.
/// Structures are created eagerly, while carrier threads are created lazily.
/// </summary>
public sealed class ActorDispatcherOptions
{
    public const int MaxWorkersPerDomain = 256;
    public const int MaxQueueCapacityPerDomain = 65_536;

    /// <summary>Opt-in physical control domain. Null retains the existing
    /// combined root/shared carrier pool for embedders and legacy launchers.</summary>
    public int? ControlWorkers { get; init; }
    /// <summary>Collect per-carrier and categorized work counters. The public
    /// snapshot always reports configuration, started carriers and basic
    /// live counts; unavailable detailed metrics are null.</summary>
    public bool CaptureTopology { get; init; }
    public int PrivateWorkers { get; init; } = DefaultPrivateWorkers();
    public int SharedWorkers { get; init; } = DefaultSharedWorkers();
    public int UntrustedWorkers { get; init; } = DefaultUntrustedWorkers();
    /// <summary>How many actors may have a pool of their own at once.</summary>
    public int OwnPools { get; init; } = 64;
    public const int MaxOwnPools = 1024;
    public int QueueCapacityPerDomain { get; init; } = 16_384;

    /// <summary>Optional trusted host readiness source polled by existing
    /// control carriers (shared carriers in the legacy profile). Poll may
    /// queue completions only; guest code
    /// enters through the usual dispatch admission. The host owns disposal
    /// of the reactor after these domains have retired.</summary>
    public SharedReactorPool.IReactor? SharedReactor { get; init; }

    /// <summary>
    /// How long a turn queued behind a busy lane waits for its home carrier
    /// before an idle lane may take it. Negative disables idle stealing.
    /// </summary>
    public int StealGraceMicroseconds { get; init; } = 50;

    internal void Validate()
    {
        if (ControlWorkers is < 1 or > MaxWorkersPerDomain)
            throw new ArgumentOutOfRangeException(nameof(ControlWorkers));
        if (PrivateWorkers <= 0 || PrivateWorkers > MaxWorkersPerDomain)
            throw new ArgumentOutOfRangeException(nameof(PrivateWorkers));
        if (SharedWorkers <= 0 || SharedWorkers > MaxWorkersPerDomain)
            throw new ArgumentOutOfRangeException(nameof(SharedWorkers));
        if (UntrustedWorkers <= 0 || UntrustedWorkers > MaxWorkersPerDomain)
            throw new ArgumentOutOfRangeException(nameof(UntrustedWorkers));
        if (OwnPools is < 0 or > MaxOwnPools)
            throw new ArgumentOutOfRangeException(nameof(OwnPools));
        if (QueueCapacityPerDomain <= 0 ||
            QueueCapacityPerDomain > MaxQueueCapacityPerDomain)
            throw new ArgumentOutOfRangeException(nameof(QueueCapacityPerDomain));
        if (StealGraceMicroseconds > 10_000)
            throw new ArgumentOutOfRangeException(nameof(StealGraceMicroseconds));
    }

    private static int DefaultPrivateWorkers()
    {
        int cores = Math.Max(1, Environment.ProcessorCount);
        return Math.Min(MaxWorkersPerDomain,
            cores == 1 ? 1 : Math.Max(1, cores / 2));
    }

    private static int DefaultSharedWorkers()
    {
        int cores = Math.Max(1, Environment.ProcessorCount);
        return Math.Min(MaxWorkersPerDomain,
            cores <= 2 ? 1 : Math.Max(1, (cores - DefaultPrivateWorkers()) / 2));
    }

    private static int DefaultUntrustedWorkers()
    {
        int cores = Math.Max(1, Environment.ProcessorCount);
        int used = DefaultPrivateWorkers() + DefaultSharedWorkers();
        return Math.Min(MaxWorkersPerDomain, Math.Max(1, cores - used));
    }
}

/// <summary>Trusted host diagnostics only; never an actor capability.</summary>
public sealed record ActorCarrierSnapshot(int Id, long? WorkItems, long? IoPolls);
/// <summary>Physical status of a pool-owned actor timer reactor, if activated.</summary>
public sealed record ActorTimerReactorSnapshot(int Pending, bool Disposed, string? Failure);
public sealed record ActorPoolSnapshot(int Configured, int Started, ActorCarrierSnapshot[] Carriers,
    long WorkItems, long Faulted, long Steals, int Running, int? PeakRunning, int Queued,
    long? IoPolls, long? Rejected, long? HostWorkItems, long? ActorWorkItems, long? HttpActorWakeSegments,
    bool DetailedMetricsCaptured, ActorTimerReactorSnapshot? OwnedTimerReactor);
public sealed record ActorDispatchTopology(ActorPoolSnapshot? Control, ActorPoolSnapshot Shared,
    ActorPoolSnapshot Isolated, ActorPoolSnapshot Untrusted)
{
    public bool DetailedMetricsCaptured => Shared.DetailedMetricsCaptured;
    /// <summary>The pools that belong to one isolated actor each.</summary>
    public int OwnPools { get; init; }
}

/// <summary>
/// Bounded execution pools. The opt-in control domain is separate from actor
/// DATA; private and untrusted domains retain the coarse runtime-wide profile.
/// Pools grow lazily and never steal across domains.
/// </summary>
public sealed class ActorDispatchDomains : IDisposable
{
    private readonly ActorDispatchPool? _control;
    private readonly ActorDispatchPool _private;
    private readonly ActorDispatchPool _shared;
    private readonly ActorDispatchPool _untrusted;
    // Pools of one isolated actor each. A pool leaves _own when its carrier
    // ends, and stops counting as live when its actor ends.
    private readonly HashSet<ActorDispatchPool> _own = [];
    private readonly int _ownLimit, _ownQueueCapacity;
    private int _ownLive;
    private long _ownCompleted, _ownFaulted;
    // A second Dispose must not return while another caller still joins live
    // carrier threads. Disposers serialize on this plain join gate rather
    // than blocking on an event, which the async-only runtime audit forbids.
    private readonly object _disposeGate = new();
    private ExceptionDispatchInfo? _disposeFailure;
    private int _closed;

    public ActorDispatchDomains(ActorDispatcherOptions? options = null)
    {
        options ??= new ActorDispatcherOptions();
        options.Validate();
        _ownLimit = options.OwnPools;
        _ownQueueCapacity = options.QueueCapacityPerDomain;

        if (options.ControlWorkers is { } controlWorkers)
            _control = new ActorDispatchPool("ores-net-control-", controlWorkers,
                options.QueueCapacityPerDomain, options.StealGraceMicroseconds,
                options.SharedReactor, options.CaptureTopology);
        _private = new ActorDispatchPool(
            "ores-net-private-", options.PrivateWorkers,
            options.QueueCapacityPerDomain, options.StealGraceMicroseconds, captureTopology: options.CaptureTopology);
        _shared = new ActorDispatchPool(
            "ores-net-shared-", options.SharedWorkers,
            options.QueueCapacityPerDomain, options.StealGraceMicroseconds,
            _control is null ? options.SharedReactor : null, options.CaptureTopology);
        _untrusted = new ActorDispatchPool(
            "ores-net-untrusted-", options.UntrustedWorkers,
            options.QueueCapacityPerDomain, options.StealGraceMicroseconds, captureTopology: options.CaptureTopology);
        // The authorized host domain progresses before the first actor
        // message. Its first carrier owns the poll lease; no service thread.
        try { HostPool.StartReactor(); }
        catch { Dispose(); throw; }
    }

    private ActorDispatchPool HostPool => _control ?? _shared;
    public int ControlStartedWorkers => _control?.StartedWorkers ?? 0;
    public int PrivateStartedWorkers => _private.StartedWorkers;
    public int SharedStartedWorkers => _shared.StartedWorkers;
    public int UntrustedStartedWorkers => _untrusted.StartedWorkers;
    public int TotalStartedWorkers =>
        ControlStartedWorkers + PrivateStartedWorkers + SharedStartedWorkers + UntrustedStartedWorkers +
        OwnPools().Sum(pool => pool.StartedWorkers);

    /// <summary>A pool with one carrier that runs the turns of one isolated
    /// actor and nothing else. Its carrier starts with the first turn and ends
    /// after <see cref="OwnPool.Retire"/>.</summary>
    internal sealed class OwnPool
    {
        private readonly ActorDispatchDomains _domains;
        private readonly ActorDispatchPool _pool;
        private int _retired;
        internal OwnPool(ActorDispatchDomains domains, string name)
        {
            _domains = domains;
            _pool = new ActorDispatchPool("own:" + name, 1, domains._ownQueueCapacity, -1, ended: domains.OwnEnded);
            lock (domains._own)
            {
                if (Volatile.Read(ref domains._closed) != 0) throw new ObjectDisposedException(nameof(ActorDispatchDomains));
                if (domains._ownLive >= domains._ownLimit)
                    throw new InvalidOperationException("E_SPAWN_QUOTA: isolated actor limit, see ATTO_ISOLATED_ACTORS");
                ++domains._ownLive;
                domains._own.Add(_pool);
            }
        }

        internal bool TryDispatch(Action work) => _pool.TryEnqueue(work, -1, out _);
        /// <summary>Timers of the actor, which its own carrier serves. Without
        /// them a busy shared carrier would delay an isolated actor.</summary>
        internal SocketReadinessReactor TimerReactor => _pool.IsCurrentWorker ? _pool.EnsureTimerReactor()
            : throw new InvalidOperationException("Actor timer requires the carrier of its actor");

        /// <summary>Takes no more work. It may be called on the pool's own
        /// carrier, which ends once what is queued has run.</summary>
        internal void Retire()
        {
            if (Interlocked.Exchange(ref _retired, 1) != 0) return;
            lock (_domains._own) --_domains._ownLive;
            _pool.Close();
        }
    }

    private ActorDispatchPool[] OwnPools() { lock (_own) return [.. _own]; }

    private void OwnEnded(ActorDispatchPool pool)
    {
        lock (_own)
        {
            if (!_own.Remove(pool)) return;
            _ownCompleted += pool.CompletedWorkItems;
            _ownFaulted += pool.FaultedWorkItems;
        }
    }

    public long CompletedWorkItems =>
        (_control?.CompletedWorkItems ?? 0) + _private.CompletedWorkItems +
        _shared.CompletedWorkItems +
        _untrusted.CompletedWorkItems + OwnTotal(static pool => pool.CompletedWorkItems, in _ownCompleted);

    public long FaultedWorkItems =>
        (_control?.FaultedWorkItems ?? 0) + _private.FaultedWorkItems +
        _shared.FaultedWorkItems +
        _untrusted.FaultedWorkItems + OwnTotal(static pool => pool.FaultedWorkItems, in _ownFaulted);

    private long OwnTotal(Func<ActorDispatchPool, long> count, in long ended)
    {
        lock (_own) return ended + _own.Sum(count);
    }

    /// <summary>Fatal host reactor failure, if readiness polling was disabled.
    /// Already admitted actor turns remain drainable. The host provider must
    /// settle its own outstanding readiness registrations before disposal.</summary>
    public Exception? SharedReactorFailure => HostPool.ReactorFailure;

    public ActorDispatchTopology CaptureTopology() => new(
        _control?.Snapshot(), _shared.Snapshot(), _private.Snapshot(), _untrusted.Snapshot())
    { OwnPools = OwnPools().Length };

    internal SocketReadinessReactor TimerReactor(ActorKind kind)
    {
        if (kind == ActorKind.Untrusted)
            throw new InvalidOperationException("Untrusted timers require tenant authority");
        ActorDispatchPool owner = Pool(kind);
        if (!owner.IsCurrentWorker)
            throw new InvalidOperationException("Actor timer requires a carrier in the owning domain");
        if (_control is null)
            return _shared.Reactor as SocketReadinessReactor ??
                throw new InvalidOperationException("Legacy actor timer requires a host reactor");
        return owner.EnsureTimerReactor();
    }

    internal void RecordHttpActorWake(ActorKind kind) => Pool(kind).RecordHttpActorWake();

    public bool TryDispatch(ActorKind kind, Action work) =>
        TryDispatch(kind, work, -1, out _);

    /// <summary>
    /// Dispatch with a preferred lane (the lane that last ran this actor;
    /// -1 for none). <paramref name="placedLane"/> is where the turn was
    /// queued; an idle lane may still take it after the steal grace.
    /// </summary>
    public bool TryDispatch(ActorKind kind, Action work, int preferredLane, out int placedLane)
    {
        ArgumentNullException.ThrowIfNull(work);
        placedLane = -1;
        if (Volatile.Read(ref _closed) != 0)
            return false;

        return Pool(kind).TryEnqueue(work, preferredLane, out placedLane);
    }

    internal HostContinuationScheduler CreateHostScheduler(int reservation)
    {
        if (Volatile.Read(ref _closed) != 0)
            throw new ObjectDisposedException(nameof(ActorDispatchDomains));
        ActorDispatchPool host = HostPool;
        host.ReserveHostContinuations(reservation);
        return new HostContinuationScheduler(reservation,
            work => host.TryEnqueue(work, -1, out _, hostContinuation: true),
            () => host.ReleaseHostContinuations(reservation), host.Reactor);
    }

    /// <summary>The reactor for a new connection. In turn, so that each carrier
    /// of the host domain gets its share of them.</summary>
    internal SocketReadinessReactor NextReactor() => HostPool.NextReactor();

    /// <summary>What the calling carrier polls for itself, if anything.</summary>
    internal static SocketReadinessReactor? CurrentReactor => ActorDispatchPool.CurrentReactor;

    /// <summary>The calling carrier's lane in its domain, or -1 off-carrier.</summary>
    public static int CurrentLane => ActorDispatchPool.CurrentLaneIndex;

    /// <summary>The calling carrier's lane if it runs actors of this kind, or -1.</summary>
    internal int CurrentLaneOf(ActorKind kind) => Pool(kind).IsCurrentWorker ? CurrentLane : -1;

    internal bool IsCurrentHostCarrier => HostPool.IsCurrentWorker;

    public long Steals => (_control?.Steals ?? 0) + _private.Steals + _shared.Steals + _untrusted.Steals;

    /// <summary>Accepted turns not yet claimed, across all domains.</summary>
    public int QueuedTurns => (_control?.QueuedTurns ?? 0) + _private.QueuedTurns + _shared.QueuedTurns + _untrusted.QueuedTurns +
        OwnPools().Sum(pool => pool.QueuedTurns);

    public void Dispose()
    {
        // Even if another thread is already disposing, an active worker must
        // never wait on its own termination: that would deadlock shutdown.
        if (_control?.IsCurrentWorker == true || _private.IsCurrentWorker ||
            _shared.IsCurrentWorker ||
            _untrusted.IsCurrentWorker || OwnPools().Any(pool => pool.IsCurrentWorker))
            throw new InvalidOperationException(
                "ActorDispatchDomains.Dispose cannot join its current carrier");

        // The first disposer holds the gate until every carrier join has
        // finished; later callers enter only afterwards and then replay the
        // original shutdown failure, if any, instead of reporting success.
        lock (_disposeGate)
        {
            if (Interlocked.CompareExchange(ref _closed, 1, 0) != 0)
            {
                _disposeFailure?.Throw();
                return;
            }

            try
            {
                // Closed above, so no pool is added to this list any more.
                foreach (ActorDispatchPool own in OwnPools()) own.Dispose();
                _private.Dispose();
                _shared.Dispose();
                _untrusted.Dispose();
                _control?.Dispose();
            }
            catch (Exception error)
            {
                _disposeFailure = ExceptionDispatchInfo.Capture(error);
                throw;
            }
        }
    }

    private ActorDispatchPool Pool(ActorKind kind) => kind switch
    {
        ActorKind.Private => _private,
        ActorKind.Shared => _shared,
        ActorKind.Untrusted => _untrusted,
        _ => throw new ArgumentOutOfRangeException(nameof(kind))
    };

    /// <summary>
    /// Bounded lanes with lazy persistent carriers (one carrier per lane).
    /// Start of the first carrier occurs before the first item is admitted, so
    /// a failed Thread.Start cannot strand accepted work with no carrier.
    ///
    /// <para>Locality (CONTINUATION_LOCALITY_V1 rule 5): an actor turn is placed
    /// on the lane that last ran the actor while that lane's backlog is within
    /// <see cref="LocalSlack"/>. A turn queued behind other work also sends a
    /// steal probe to one idle lane; the probe waits out the steal grace and
    /// then claims the turn if it is still pending, so an idle carrier is never
    /// reserved for a busy one. The turn's claim word makes it run exactly once.
    /// The actor's own Scheduled flag still serializes its turns.</para>
    /// </summary>
    private sealed class ActorDispatchPool : IDisposable
    {
        private const int LocalSlack = 2;
        private const int StickySlack = 64;
        private const int PollWorkBudget = 32;
        private const int IdleParkMilliseconds = 10;

        [ThreadStatic] private static Lane? t_currentLane;

        private readonly object _gate = new();
        private readonly Lane[] _lanes;
        private readonly int _capacity;
        private readonly string _threadPrefix;
        private readonly long _stealGraceTicks; // Stopwatch ticks; negative disables
        private volatile SharedReactorPool.IReactor? _reactor;
        private SocketReadinessReactor? _ownedTimerReactor;
        private bool _ownedTimerReactorDisposed;
        private Exception? _reactorFailure;
        private int _pollOwner; // lane index + 1

        private int _startedLanes;
        private int _queued;
        private int _hostQueued;
        private int _hostCapacity;
        private bool _closed;
        private long _completed;
        private long _faulted;
        private long _steals;
        private int _workerSequence;
        private int _workerStartFailures;
        private readonly bool _captureTopology;
        // Set for the pool of one actor, which nobody joins while the program
        // runs: its carrier cleans up as it ends.
        private readonly Action<ActorDispatchPool>? _ended;
        private int _running, _peakRunning;
        private long _polls, _rejected, _hostCompleted, _actorCompleted, _httpActorWakeSegments;

        internal ActorDispatchPool(string threadPrefix, int maxWorkers,
            int queueCapacity, int stealGraceMicroseconds, SharedReactorPool.IReactor? reactor = null,
            bool captureTopology = false, Action<ActorDispatchPool>? ended = null)
        {
            _ended = ended;
            _reactor = reactor;
            _captureTopology = captureTopology;
            _threadPrefix = threadPrefix;
            _capacity = queueCapacity;
            _stealGraceTicks = stealGraceMicroseconds < 0
                ? -1
                : (long)stealGraceMicroseconds * System.Diagnostics.Stopwatch.Frequency / 1_000_000;
            _lanes = new Lane[maxWorkers];
            _sharded = reactor is SocketReadinessReactor;
            for (int i = 0; i < maxWorkers; ++i)
                _lanes[i] = new Lane(this, i);
        }

        internal static int CurrentLaneIndex => t_currentLane?.Index ?? -1;
        internal static SocketReadinessReactor? CurrentReactor => t_currentLane?.Reactor;

        // Each carrier of a host pool polls a reactor of its own and waits only there.
        private readonly bool _sharded;
        private int _nextReactor;

        internal SocketReadinessReactor NextReactor()
        {
            if (!_sharded) return (SocketReadinessReactor)_reactor!;
            lock (_gate)
            {
                // The first connection stays on the carrier that accepts.
                int next = _nextReactor++ % _lanes.Length;
                _nextReactor %= _lanes.Length;
                try { while (_startedLanes <= next && !_closed) StartLaneLocked(); }
                catch (Exception) { Interlocked.Increment(ref _workerStartFailures); }
                return _lanes[next % Math.Max(1, _startedLanes)].Reactor!;
            }
        }

        internal int StartedWorkers
        {
            get { lock (_gate) return _startedLanes; }
        }

        internal bool IsCurrentWorker => t_currentLane?.Pool == this;

        internal ActorPoolSnapshot Snapshot()
        {
            lock (_gate)
            {
                var carriers = _lanes.Take(_startedLanes).Select(lane => new ActorCarrierSnapshot(
                    lane.Worker!.ManagedThreadId,
                    _captureTopology ? Interlocked.Read(ref lane.Completed) : null,
                    _captureTopology ? Interlocked.Read(ref lane.Polls) : null)).ToArray();
                // Lane.Running and the aggregate completed/queued/fault/steal
                // counters are maintained even without detailed diagnostics.
                int running = _lanes.Take(_startedLanes).Sum(lane => Volatile.Read(ref lane.Running));
                ActorTimerReactorSnapshot? timer = _ownedTimerReactor is { } owned
                    ? new ActorTimerReactorSnapshot(owned.PendingCount, _ownedTimerReactorDisposed,
                        (owned.Failure ?? ReactorFailure)?.GetType().FullName)
                    : null;
                return new ActorPoolSnapshot(_lanes.Length, _startedLanes, carriers,
                    CompletedWorkItems, FaultedWorkItems, Steals, running,
                    _captureTopology ? Volatile.Read(ref _peakRunning) : null, QueuedTurns,
                    _captureTopology ? Interlocked.Read(ref _polls) : null,
                    _captureTopology ? Interlocked.Read(ref _rejected) : null,
                    _captureTopology ? Interlocked.Read(ref _hostCompleted) : null,
                    _captureTopology ? Interlocked.Read(ref _actorCompleted) : null,
                    _captureTopology ? Interlocked.Read(ref _httpActorWakeSegments) : null,
                    _captureTopology, timer);
            }
        }

        internal void RecordHttpActorWake()
        {
            // Domain ownership is an invariant, not a diagnostic option.
            if (!IsCurrentWorker)
                throw new InvalidOperationException("HTTP actor wake resumed outside its owning dispatch domain");
            if (_captureTopology) Interlocked.Increment(ref _httpActorWakeSegments);
        }

        private void RecordTurnStarted()
        {
            int running = Interlocked.Increment(ref _running);
            int peak;
            while (running > (peak = Volatile.Read(ref _peakRunning)) &&
                   Interlocked.CompareExchange(ref _peakRunning, running, peak) != peak) { }
        }

        internal int WorkerStartFailures =>
            Volatile.Read(ref _workerStartFailures);

        internal SharedReactorPool.IReactor? Reactor => _reactor;
        internal Exception? ReactorFailure => Volatile.Read(ref _reactorFailure);

        // The first timer activates the pool's own poll lease. An actor
        // carrier is already executing, so no worker is started here.
        internal SocketReadinessReactor EnsureTimerReactor()
        {
            if (_reactor is SocketReadinessReactor existing) return existing.Local;
            lock (_gate)
            {
                if (_closed) throw new ObjectDisposedException(nameof(ActorDispatchPool));
                if (_reactor is SocketReadinessReactor current) return current;
                if (_reactor is not null) throw new InvalidOperationException("Pool already has a reactor");
                _ownedTimerReactor = new SocketReadinessReactor(4096);
                _reactor = _ownedTimerReactor;
                return _ownedTimerReactor;
            }
        }

        internal void StartReactor()
        {
            if (_reactor is null) return;
            lock (_gate)
            {
                if (_startedLanes == 0) StartLaneLocked();
            }
        }

        internal long CompletedWorkItems => Interlocked.Read(ref _completed);

        internal long FaultedWorkItems => Interlocked.Read(ref _faulted);

        internal long Steals => Interlocked.Read(ref _steals);

        /// <summary>Accepted turns not yet claimed by a carrier.</summary>
        internal int QueuedTurns => Volatile.Read(ref _queued) + Volatile.Read(ref _hostQueued);

        internal void ReserveHostContinuations(int count)
        {
            lock (_gate)
            {
                if (_closed) throw new ObjectDisposedException(nameof(ActorDispatchPool));
                // Bound the aggregate reservations from independent transport
                // providers. Each provider reserves before admitting sockets.
                if (count <= 0 || count > 1_048_576 - _hostCapacity)
                    throw new ArgumentOutOfRangeException(nameof(count));
                _hostCapacity += count;
            }
        }

        internal void ReleaseHostContinuations(int count)
        {
            lock (_gate) _hostCapacity -= count;
        }

        internal bool TryEnqueue(Action work, int preferredLane, out int placedLane,
            bool hostContinuation = false)
        {
            placedLane = -1;
            // Work that a carrier makes for itself stays there, without a lock
            // or a wake. If its own turn then takes long, an idle carrier helps.
            if (_sharded && t_currentLane is { } here && here.Pool == this &&
                (hostContinuation ? preferredLane < 0 : preferredLane == here.Index) && here.Queued < StickySlack)
            {
                if (hostContinuation ? Volatile.Read(ref _hostQueued) >= Volatile.Read(ref _hostCapacity)
                        : Volatile.Read(ref _queued) >= _capacity)
                {
                    if (_captureTopology) Interlocked.Increment(ref _rejected);
                    return false;
                }
                ref int queued = ref hostContinuation ? ref _hostQueued : ref _queued;
                Interlocked.Increment(ref queued);
                Interlocked.Increment(ref here.Queued);
                try { here.Queue.Add(new Turn(this, work, here, hostContinuation)); }
                catch (InvalidOperationException)
                {
                    // The pool closed.
                    Interlocked.Decrement(ref queued);
                    Interlocked.Decrement(ref here.Queued);
                    return false;
                }
                placedLane = here.Index;
                return true;
            }
            Lane? probeLane = null;
            Turn turn;
            lock (_gate)
            {
                if (_closed || (hostContinuation
                        ? Volatile.Read(ref _hostQueued) >= _hostCapacity
                        : Volatile.Read(ref _queued) >= _capacity))
                {
                    if (_captureTopology) Interlocked.Increment(ref _rejected);
                    return false;
                }

                // Failure to create the first carrier must happen before work
                // is published into any lane.
                if (_startedLanes == 0)
                    StartLaneLocked();

                Lane target = SelectLaneLocked(preferredLane);
                bool behindOtherWork = target.Queued > 0 || target.Running > 0;
                turn = new Turn(this, work, target, hostContinuation);
                // Decrements happen outside _gate (on claim), so this must be atomic too.
                if (hostContinuation) Interlocked.Increment(ref _hostQueued);
                else Interlocked.Increment(ref _queued);
                Interlocked.Increment(ref target.Queued);
                target.Queue.Add(turn);
                placedLane = target.Index;
                if (behindOtherWork && _stealGraceTicks >= 0)
                    probeLane = ClaimIdleProbeLaneLocked(target);
                if (probeLane is not null)
                    probeLane.Queue.Add(new StealProbe(turn));
            }
            // The poll lease is acquired before inspecting the ready queue;
            // a racing submission wakes the poller, including before entry.
            // Other carriers wait on their own queue, so a turn for one of
            // them leaves the poller alone.
            if (_sharded)
            {
                // Either the carrier sees the work before it waits, or this sees that it waits.
                Interlocked.MemoryBarrier();
                if (Volatile.Read(ref _lanes[placedLane].Waiting) != 0) _lanes[placedLane].Reactor!.Wake();
                if (probeLane is not null && Volatile.Read(ref probeLane.Waiting) != 0) probeLane.Reactor!.Wake();
                return true;
            }
            int owner = Volatile.Read(ref _pollOwner);
            if (owner != 0 && (owner == placedLane + 1 || owner == probeLane?.Index + 1)) WakeReactor();
            return true;
        }

        private Lane SelectLaneLocked(int preferredLane)
        {
            // Soft affinity: the lane that last ran this actor, while its
            // backlog is small.
            if (preferredLane >= 0 && preferredLane < _startedLanes
                    && _lanes[preferredLane].Queued < LocalSlack)
                return _lanes[preferredLane];
            for (int i = 0; i < _startedLanes; ++i)
            {
                Lane lane = _lanes[i];
                if (lane.Queued == 0 && Volatile.Read(ref lane.Running) == 0)
                    return lane;
            }
            // Every started lane is busy: start one more carrier when allowed.
            // A failure here cannot strand work, since a carrier exists.
            if (_startedLanes < _lanes.Length)
            {
                try
                {
                    return StartLaneLocked();
                }
                catch (Exception)
                {
                    Interlocked.Increment(ref _workerStartFailures);
                }
            }
            Lane best = preferredLane >= 0 && preferredLane < _startedLanes
                ? _lanes[preferredLane] : _lanes[0];
            for (int i = 0; i < _startedLanes; ++i)
                if (_lanes[i].Queued < best.Queued) best = _lanes[i];
            return best;
        }

        private Lane? ClaimIdleProbeLaneLocked(Lane home)
        {
            for (int i = 0; i < _startedLanes; ++i)
            {
                Lane lane = _lanes[i];
                if (lane == home) continue;
                if (lane.Queued == 0 && Volatile.Read(ref lane.Running) == 0
                        && Interlocked.CompareExchange(ref lane.Probe, 1, 0) == 0)
                    return lane;
            }
            return null;
        }

        /// <summary>Refuses further work. Carriers end once their queues are empty.</summary>
        internal Thread?[]? Close()
        {
            Thread?[] workers;
            lock (_gate)
            {
                if (_closed)
                    return null;
                _closed = true;
                workers = new Thread?[_startedLanes];
                for (int i = 0; i < _startedLanes; ++i)
                {
                    _lanes[i].Queue.CompleteAdding();
                    workers[i] = _lanes[i].Worker;
                }
            }
            if (workers.Length == 0) End();
            else if (_ended is not null) WakeReactor();
            return workers;
        }

        private void End()
        {
            if (_ended is null) return;
            if (_ownedTimerReactor is { } timers)
            {
                timers.Close();
                while (timers.PendingCount != 0) timers.Poll(false);
                timers.Dispose();
            }
            foreach (Lane lane in _lanes) lane.Queue.Dispose();
            _ended(this);
        }

        public void Dispose()
        {
            Thread?[]? workers = Close();
            if (_ended is not null)
            {
                // The actor may have closed it already, and its carrier may
                // still be running.
                _lanes[0].Worker?.Join();
                return;
            }
            if (workers is null) return;

            WakeReactor();
            if (_sharded)
                foreach (Lane lane in _lanes) lane.Reactor?.Wake();
            foreach (Thread? worker in workers)
                worker?.Join();

            if (_ownedTimerReactor is { } owned)
            {
                owned.Dispose();
                lock (_gate) _ownedTimerReactorDisposed = true;
            }
            foreach (Lane lane in _lanes)
                lane.Queue.Dispose();
        }

        private Lane StartLaneLocked()
        {
            Lane lane = _lanes[_startedLanes];
            if (_sharded) lane.Reactor = ((SocketReadinessReactor)_reactor!).Member(lane.Index);
            int sequence = checked(++_workerSequence);
            var worker = new Thread(() => WorkerLoop(lane))
            {
                IsBackground = true,
                Name = _ended is null ? _threadPrefix + sequence : _threadPrefix
            };
            lane.Worker = worker;
            // Both throw before the lane counts as started. The carrier of one
            // actor does not keep the context of whoever spawned it.
            if (_ended is null) worker.Start();
            else worker.UnsafeStart();
            ++_startedLanes;
            return lane;
        }

        private void WorkerLoop(Lane lane)
        {
            t_currentLane = lane;
            try
            {
                // Before an actor timer is admitted these lanes park on
                // their queues. The admitting turn switches its own carrier
                // to bounded queue/poll dispatch as soon as it returns.
                while (_reactor is null)
                {
                    if (!lane.Queue.TryTake(out var first, Timeout.Infinite)) return;
                    first.Execute(lane);
                }
                int turns = 0;
                while (!lane.Queue.IsCompleted)
                {
                    if (lane.Queue.TryTake(out var item))
                    {
                        item.Execute(lane);
                        if (++turns == PollWorkBudget)
                        {
                            PollReactor(false);
                            turns = 0;
                        }
                        continue;
                    }
                    turns = 0;
                    if (_sharded)
                    {
                        if (!HelpBusyLane(lane)) PollReactor(true);
                        // Otherwise the queue ends the wait that the reactor no longer can.
                        if (ReactorFailure is not null && lane.Queue.TryTake(out item, IdleParkMilliseconds))
                            item.Execute(lane);
                        continue;
                    }
                    bool polledWithWait = PollReactor(true);
                    // The elected idle carrier already parked inside the
                    // reactor, whose wake descriptor interrupts it for new
                    // work. Return directly to the queue/poll loop so socket
                    // readiness never waits for a second, unrelated lane park.
                    // Other idle carriers may park in their work queue.
                    if (!polledWithWait && lane.Queue.TryTake(out item, IdleParkMilliseconds))
                        item.Execute(lane);
                }
            }
            finally
            {
                t_currentLane = null;
                End();
            }
        }

        // Any time above this in one turn makes a carrier look busy.
        private static readonly long BusyTicks = System.Diagnostics.Stopwatch.Frequency / 1000;

        /// <summary>A guest may compute for long in one turn. Meanwhile an idle
        /// carrier takes the work that waits behind it, sockets included.</summary>
        private bool HelpBusyLane(Lane idle)
        {
            int started = Volatile.Read(ref _startedLanes);
            if (started < 2) return false;
            long now = System.Diagnostics.Stopwatch.GetTimestamp();
            bool helped = false;
            for (int i = 0; i < started; ++i)
            {
                Lane busy = _lanes[i];
                if (busy == idle || Volatile.Read(ref busy.Running) == 0 ||
                    now - Volatile.Read(ref busy.TurnStarted) < BusyTicks) continue;
                if (busy.Queue.TryTake(out WorkItem? item))
                {
                    item.Execute(idle);
                    helped = true;
                }
                // What becomes ready is queued on this carrier.
                helped |= PollLane(busy, false) && idle.Queue.Count != 0;
            }
            return helped;
        }

        private bool PollLane(Lane lane, bool mayWait)
        {
            if (ReactorFailure is not null || Closed || Interlocked.CompareExchange(ref lane.Polling, 1, 0) != 0)
                return false;
            try
            {
                if (_captureTopology)
                {
                    Interlocked.Increment(ref _polls);
                    Interlocked.Increment(ref t_currentLane!.Polls);
                }
                if (mayWait)
                {
                    Interlocked.Exchange(ref lane.Waiting, 1);
                    mayWait = lane.Queue.Count == 0;
                }
                lane.Reactor!.Poll(mayWait);
                return true;
            }
            catch (Exception failure)
            {
                Interlocked.CompareExchange(ref _reactorFailure, failure, null);
                return false;
            }
            finally
            {
                Volatile.Write(ref lane.Waiting, 0);
                Volatile.Write(ref lane.Polling, 0);
            }
        }

        private bool PollReactor(bool mayWait)
        {
            if (_sharded) return PollLane(t_currentLane!, mayWait);
            if (_reactor is null || ReactorFailure is not null || Closed ||
                    Interlocked.CompareExchange(ref _pollOwner, t_currentLane!.Index + 1, 0) != 0)
                return false;
            try
            {
                // The wake above is only for this lane, so its own queue decides.
                bool waiting = mayWait && !Closed && t_currentLane!.Queue.Count == 0;
                if (_captureTopology)
                {
                    Interlocked.Increment(ref _polls);
                    Interlocked.Increment(ref t_currentLane!.Polls);
                }
                _reactor.Poll(waiting);
                return waiting;
            }
            catch (Exception failure)
            {
                Interlocked.CompareExchange(ref _reactorFailure, failure, null);
                return false;
            }
            finally { Volatile.Write(ref _pollOwner, 0); }
        }

        private void WakeReactor()
        {
            if (_reactor is null || ReactorFailure is not null) return;
            try { _reactor.Wake(); }
            catch (Exception failure)
            {
                Interlocked.CompareExchange(ref _reactorFailure, failure, null);
            }
        }

        private bool Closed => Volatile.Read(ref _closed);

        private sealed class Lane
        {
            internal readonly ActorDispatchPool Pool;
            internal readonly int Index;
            internal readonly BlockingCollection<WorkItem> Queue =
                new(new ConcurrentQueue<WorkItem>());
            internal Thread? Worker;
            internal int Queued;  // turns placed here and not yet claimed
            internal int Running; // turns executing on this lane's carrier
            internal int Probe;   // 1 while a steal probe is queued or waiting
            internal long Completed, Polls;
            internal SocketReadinessReactor? Reactor; // its own, in a host pool
            internal int Waiting, Polling;
            internal long TurnStarted;

            internal Lane(ActorDispatchPool pool, int index)
            {
                Pool = pool;
                Index = index;
            }
        }

        private abstract class WorkItem
        {
            internal abstract void Execute(Lane lane);
        }

        private sealed class Turn : WorkItem
        {
            private readonly ActorDispatchPool _pool;
            private readonly Action _work;
            private readonly Lane _assigned;
            private readonly bool _hostContinuation;
            private int _claim; // 0 pending, 1 claimed
            internal readonly long EnqueuedTicks = System.Diagnostics.Stopwatch.GetTimestamp();

            internal Turn(ActorDispatchPool pool, Action work, Lane assigned, bool hostContinuation)
            {
                _pool = pool;
                _work = work;
                _assigned = assigned;
                _hostContinuation = hostContinuation;
            }

            internal bool Pending => Volatile.Read(ref _claim) == 0;

            internal override void Execute(Lane lane) => TryRunOn(lane);

            internal bool TryRunOn(Lane lane)
            {
                if (Interlocked.CompareExchange(ref _claim, 1, 0) != 0)
                    return false;
                if (_pool._sharded) Volatile.Write(ref lane.TurnStarted, System.Diagnostics.Stopwatch.GetTimestamp());
                Interlocked.Increment(ref lane.Running);
                if (_pool._captureTopology) _pool.RecordTurnStarted();
                // A steal is a successful non-home claim, not a completed callback.
                // Publish it before guest work can signal observers or block.
                if (!ReferenceEquals(lane, _assigned))
                    Interlocked.Increment(ref _pool._steals);
                Interlocked.Decrement(ref _assigned.Queued);
                if (_hostContinuation) Interlocked.Decrement(ref _pool._hostQueued);
                else Interlocked.Decrement(ref _pool._queued);
                try
                {
                    _work();
                }
                catch
                {
                    Interlocked.Increment(ref _pool._faulted);
                }
                finally
                {
                    Interlocked.Increment(ref _pool._completed);
                    if (_pool._captureTopology)
                    {
                        Interlocked.Increment(ref lane.Completed);
                        if (_hostContinuation) Interlocked.Increment(ref _pool._hostCompleted);
                        else Interlocked.Increment(ref _pool._actorCompleted);
                        Interlocked.Decrement(ref _pool._running);
                    }
                    Interlocked.Decrement(ref lane.Running);
                }
                return true;
            }
        }

        private sealed class StealProbe : WorkItem
        {
            private readonly Turn _target;

            internal StealProbe(Turn target) => _target = target;

            internal override void Execute(Lane lane)
            {
                ActorDispatchPool pool = lane.Pool;
                bool stillIdle;
                try
                {
                    // Short bounded spin (default 50 us): only an idle lane
                    // steals, and it stops waiting once it has work of its own.
                    var spin = new SpinWait();
                    while (_target.Pending
                            && Volatile.Read(ref lane.Queued) == 0
                            && System.Diagnostics.Stopwatch.GetTimestamp() - _target.EnqueuedTicks
                                < pool._stealGraceTicks
                            && !pool.Closed)
                        spin.SpinOnce(-1);
                    stillIdle = Volatile.Read(ref lane.Queued) == 0 && !pool.Closed;
                }
                finally
                {
                    Volatile.Write(ref lane.Probe, 0);
                }
                if (stillIdle)
                    _target.TryRunOn(lane);
            }
        }
    }
}
