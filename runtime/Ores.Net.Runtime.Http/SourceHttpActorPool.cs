namespace Ores.Net.Runtime.Http;

internal interface ISourceReceiveControl
{
    void ScheduleTimer(ActorContext actor, long milliseconds, Action<ActorContext> continuation);
    void BindTask(Task task, SourceHttpMail mail);
    void ScheduleAwait(ActorContext actor, Task task, Action<ActorContext> continuation);
    void ScheduleCooperate(ActorContext actor, Action<ActorContext> continuation);
}

/// <summary>
/// Source receive admission is separate from physical actor execution. Each
/// admitted logical receive owns its exchange, private continuation tokens,
/// and optional monotonic timer. An ordinary actor admits several logical
/// frames while suspended; a serial actor holds one permit until the final
/// validated continuation. ActorRuntime still grants only one physical turn
/// on an incarnation at any instant.
/// </summary>
internal sealed class SourceHttpActorPool : IAsyncDisposable
{
    private enum Phase { Initial, Timer, Response, Await }
    private sealed record Delivery(Invocation Invocation, Phase Phase, AwaitSuspension? Await = null);

    private sealed class Slot
    {
        internal ActorRef Actor;
        internal Task Termination = Task.CompletedTask;
        internal ActorHttpEndpoint? Incarnation;
        /// <summary>What it runs. The version is null if the program cannot change it.</summary>
        internal required ActorHttpEndpoint Code;
        internal SourceHttpVersion? Version;
        /// <summary>Gets no new requests, so that it can change to this version.</summary>
        internal SourceHttpVersion? Next;
        internal long DrainSince, NotBefore;
        /// <summary>The carrier that gave it its last request, or -1.</summary>
        internal int Lane = -1;
        internal HashSet<Invocation> Active { get; } = [];
        internal Dictionary<Guid, Delivery> Tokens { get; } = [];
        internal bool Retiring;
        internal TaskCompletionSource Retired { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    private sealed class Invocation(SourceHttpActorPool pool, Slot slot, HttpExchangeLease lease,
        HttpExchangeTicket ticket) : ISourceReceiveControl
    {
        internal Slot Slot { get; } = slot;
        internal HttpExchangeLease Lease { get; } = lease;
        /// <summary>The worker keeps its code for as long as it has a request.</summary>
        internal ActorHttpEndpoint Code { get; } = slot.Code;
        internal HttpExchangeTicket Ticket { get; } = ticket;
        internal Guid Initial { get; } = HostTokens.Next();
        internal Guid Response { get; } = HostTokens.Next();
        internal TaskCompletionSource Finished { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal ActorHttpExchange? Claimed;
        internal bool Delivered, Resumed, Revoked;
        internal TimerSuspension? Timer;

        internal readonly List<AwaitSuspension> Awaits = [];
        internal Task? SourceTask;
        internal SourceHttpMail? Mail;
        internal bool LogicalCompleted;

        public void BindTask(Task task, SourceHttpMail mail)
        {
            if (SourceTask is not null) throw new InvalidOperationException("Logical source task already bound");
            SourceTask = task;
            Mail = mail;
        }

        public void ScheduleAwait(ActorContext actor, Task task, Action<ActorContext> continuation) =>
            pool.ScheduleAwait(this, actor, task, continuation);

        public void ScheduleCooperate(ActorContext actor, Action<ActorContext> continuation) =>
            pool.ScheduleCooperate(this, actor, continuation);

        public void ScheduleTimer(ActorContext actor, long milliseconds, Action<ActorContext> continuation) =>
            pool.ScheduleTimer(this, actor, milliseconds, continuation);
    }

    private sealed class TimerSuspension(Action<ActorContext> continuation, SocketReadinessReactor reactor)
    {
        internal SocketReadinessReactor Reactor { get; } = reactor;
        internal Guid Token { get; } = HostTokens.Next();
        internal Action<ActorContext> Continuation { get; } = continuation;
        internal SocketReadinessReactor.Watch? Watch;
        internal TaskCompletionSource Retired { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    private sealed class AwaitSuspension(Action<ActorContext> continuation)
    {
        internal Guid Token { get; } = HostTokens.Next();
        internal Action<ActorContext> Continuation { get; } = continuation;
        internal TaskCompletionSource Retired { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    private readonly object _gate = new();
    private volatile bool _someEnded;
    private readonly ActorRuntime _runtime;
    private readonly HostContinuationScheduler _scheduler;
    private const int RetryMilliseconds = 1000;
    private readonly SourceHttpHandler _handler;
    private readonly SourceHttpVersion? _version;
    private readonly SourceHttpCohort? _cohort;
    private int _credit;
    private readonly bool _ephemeral;
    private readonly SemaphoreSlim _permits;
    private readonly int _size, _logicalLimit;
    private int _nextSlot;
    private bool _severalLanes;
    private readonly List<Slot> _slots = [];
    private TaskCompletionSource _changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private bool _closed;

    internal SourceHttpActorPool(ActorRuntime runtime, HostContinuationScheduler scheduler,
        SourceHttpHandler handler, int size, bool ephemeral = false, SourceHttpVersion? version = null)
    {
        // The one actor of an ephemeral pool has its version already.
        _version = version;
        _cohort = ephemeral ? null : handler.Cohort;
        _runtime = runtime;
        _scheduler = scheduler;
        _ephemeral = ephemeral;
        _ = runtime.SharedSocketReactor ??
            throw new InvalidOperationException("Pooled source HTTP requires the shared scheduler reactor");
        _handler = handler;
        _size = size;
        _logicalLimit = ephemeral || handler.Endpoint.SourceSerial ? 1 : 64;
        _permits = new SemaphoreSlim(checked(size * _logicalLimit), checked(size * _logicalLimit));
        _cohort?.Add(this);
    }

    internal async Task DispatchAsync(HttpExchangeLease lease, CancellationToken cancellation)
    {
        await _permits.WaitAsync(cancellation);
        Invocation? invocation = null;
        bool retain = false;
        try
        {
            invocation = await AcquireAsync(lease, cancellation);
            _runtime.PostHostMessage(invocation.Slot.Actor, invocation.Initial.ToByteArray());
            await lease.Completion.Until(cancellation);
            if (invocation.Code.SourceGeneralAsync)
            {
                await invocation.Finished.Task.Until(cancellation);
                bool ended = invocation.Mail?.EndRequested ?? false;
                // A fresh receive which explicitly returns without self.end
                // retains its admission through its configured deadline.
                if (_ephemeral && !ended)
                {
                    lease.RetainAdmissionAfterResponse();
                    await invocation.Slot.Termination.Until(cancellation);
                }
                retain = !_ephemeral && !ended;
            }
            else
            {
                lock (_gate)
                {
                    if (invocation.Revoked) throw new InvalidOperationException("HTTP actor invocation retired");
                    invocation.Slot.Tokens.Add(invocation.Response, new Delivery(invocation, Phase.Response));
                }
                _runtime.PostHostMessage(invocation.Slot.Actor, invocation.Response.ToByteArray());
                await invocation.Finished.Task.Until(cancellation);
                retain = !invocation.Code.SourceEndsAfterResponse;
            }
        }
        finally
        {
            try
            {
                if (invocation is not null)
                {
                    if (retain) await ReleaseInvocationAsync(invocation);
                    else await RetireSlotAsync(invocation.Slot);
                }
            }
            finally { _permits.Release(); }
        }
    }

    private async Task<Invocation> AcquireAsync(HttpExchangeLease lease, CancellationToken cancellation)
    {
        while (true)
        {
            Task changed;
            lock (_gate)
            {
                if (_closed) throw new ObjectDisposedException(nameof(SourceHttpActorPool));
                if (_someEnded)
                {
                    _someEnded = false;
                    _slots.RemoveAll(slot => !slot.Retiring && slot.Active.Count == 0 && slot.Termination.IsCompleted);
                    // One that still has requests goes another time.
                    _someEnded |= _slots.Exists(slot => slot.Termination.IsCompleted);
                }
                Slot? slot = SelectSlot();
                if (slot is not null)
                {
                    HttpExchangeTicket ticket = lease.Admit(slot.Actor);
                    var invocation = new Invocation(this, slot, lease, ticket);
                    lease.SourceVersion = slot.Version;
                    lease.BindSourceReceive(invocation);
                    slot.Active.Add(invocation);
                    slot.Tokens.Add(invocation.Initial, new Delivery(invocation, Phase.Initial));
                    return invocation;
                }
                changed = _changed.Task;
            }
            await changed.Until(cancellation);
        }
    }

    // Caller holds _gate. Fill the bounded incarnation pool before rotating
    // among its available logical permits, including for sequential traffic.
    private Slot? SelectSlot()
    {
        int lane = ActorDispatchDomains.CurrentLane;
        Slot? selected = SelectSlot(lane);
        if (selected is null || selected.Lane == lane) return selected;
        _severalLanes |= selected.Lane >= 0;
        selected.Lane = lane;
        return selected;
    }

    private Slot? SelectSlot(int lane)
    {
        if (_slots.Count < _size)
        {
            SourceHttpVersion? version = _cohort is null ? _version : ChooseNew(_cohort);
            var slot = new Slot { Code = version?.Endpoint ?? _handler.Endpoint, Version = version };
            slot.Actor = _runtime.Spawn(slot.Code.Kind, (context, bytes) => Receive(slot, context, bytes));
            slot.Termination = _runtime.ObserveTermination(slot.Actor);
            slot.Termination.ContinueWith(_ => _someEnded = true, CancellationToken.None,
                TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
            _slots.Add(slot);
            _handler.RecordCreation();
            return slot;
        }
        // With several carriers, an idle worker that this one used last comes
        // first: its turns then need no other carrier, which may be busy.
        for (int pass = _severalLanes && lane >= 0 ? 0 : 1; pass < 2; pass++)
        for (int offset = 0; offset < _slots.Count; offset++)
        {
            int index = (_nextSlot + offset) % _slots.Count;
            Slot slot = _slots[index];
            if (slot.Retiring || slot.Next is not null || slot.Active.Count >= _logicalLimit) continue;
            if (pass == 0 && (slot.Lane != lane || slot.Active.Count != 0)) continue;
            _nextSlot = (index + 1) % _slots.Count;
            _handler.RecordReuse();
            return slot;
        }
        return null;
    }

    // ---- Changing the code of the workers. ----

    // Caller holds _gate. The version of a new worker, so that a full pool has
    // the right number of each. Workers that end after each request never fill
    // the pool, and so the same share of them gets the candidate.
    private SourceHttpVersion ChooseNew(SourceHttpCohort cohort)
    {
        SourceHttpRollout rollout = cohort.Rollout;
        if (rollout.Candidate is not { } candidate || rollout.Bps == 0 || cohort.Failing) return rollout.Stable;
        int share = rollout.Share(_size), live = 0, running = 0;
        foreach (Slot slot in _slots)
        {
            if (slot.Retiring) continue;
            ++live;
            if (ReferenceEquals(slot.Next ?? slot.Version, candidate)) ++running;
        }
        if (running >= share) return rollout.Stable;
        return live - running >= _size - share || SourceHttpCohort.Due(ref _credit, rollout.Bps) ? candidate : rollout.Stable;
    }

    internal SourceHttpMembers Settle() { lock (_gate) return SettleLocked(); }

    internal bool Runs(SourceHttpVersion version)
    {
        lock (_gate) return _slots.Any(slot => ReferenceEquals(slot.Version, version) || ReferenceEquals(slot.Next, version));
    }

    // Caller holds _gate. Idle workers switch at once. Busy ones take turns to
    // refuse new requests, until they are idle or have had enough time.
    private SourceHttpMembers SettleLocked()
    {
        if (_cohort is not { } cohort) return default;
        SourceHttpRollout rollout = cohort.Rollout;
        SourceHttpVersion? candidate = rollout.Candidate;
        Slot[] live = [.. _slots.Where(slot => !slot.Retiring)];
        bool On(Slot slot) => candidate is not null && ReferenceEquals(slot.Version, candidate);
        int share = rollout.Share(_size);
        share = Math.Clamp(live.Count(On), Math.Max(0, live.Length - (_size - share)), share);
        // Those that run the candidate keep it first, then those on the way to it, then idle ones.
        Slot[] order = [.. live.OrderBy(slot => On(slot) ? slot.Active.Count != 0 ? 0 : 1 :
            candidate is not null && ReferenceEquals(slot.Next, candidate) ? 2 : slot.Active.Count == 0 ? 3 : 4)];
        long now = Environment.TickCount64;
        bool changed = false;
        int onStable = 0, onCandidate = 0;
        for (int at = 0; at < order.Length; ++at)
        {
            Slot slot = order[at];
            SourceHttpVersion right = at < share ? candidate! : rollout.Stable;
            if (slot.Next is not null && !ReferenceEquals(slot.Next, right)) (slot.Next, changed) = (null, true);
            // No further worker tries a version that has failed already.
            if (!ReferenceEquals(slot.Version, right) && slot.Active.Count == 0 && !(at < share && cohort.Failing))
            {
                if (slot.Incarnation is { } worker) slot.Incarnation = slot.Version!.Move(right, worker);
                (slot.Version, slot.Code, slot.Next, changed) = (right, right.Endpoint, null, true);
            }
            if (ReferenceEquals(slot.Version, right)) { if (at < share) ++onCandidate; else ++onStable; }
            else if (slot.Next is not null && now - slot.DrainSince >= (long)cohort.Drain.TotalMilliseconds)
                (slot.Next, slot.NotBefore, changed) = (null, now + RetryMilliseconds, true);
        }
        if (onStable + onCandidate != order.Length && !order.Any(slot => slot.Next is not null))
            for (int at = 0; at < order.Length; ++at)
            {
                Slot slot = order[at];
                SourceHttpVersion right = at < share ? candidate! : rollout.Stable;
                if (ReferenceEquals(slot.Version, right) || now < slot.NotBefore || at < share && cohort.Failing) continue;
                (slot.Next, slot.DrainSince) = (right, now);
                break;
            }
        if (changed) SignalChanged();
        return new(live.Length - share, share, live.Length - share - onStable, share - onCandidate);
    }

    private void Receive(Slot slot, ActorContext context, ReadOnlyMemory<byte> bytes)
    {
        if (bytes.Length != 16) throw new InvalidOperationException("Invalid HTTP continuation token");
        Delivery? delivery;
        lock (_gate)
        {
            // A cancellation may retire a timer after readiness posted its
            // token but before delivery. Unknown/retired host tokens carry no
            // authority and can never enter a different invocation.
            if (!slot.Tokens.Remove(new Guid(bytes.Span), out delivery) || delivery.Invocation.Revoked ||
                delivery.Invocation.Lease.SourceCancellation.IsCancellationRequested)
                return;
        }
        Invocation invocation = delivery.Invocation;
        try
        {
            if (delivery.Phase != Phase.Initial) _runtime.RecordHttpActorWake(context);
            switch (delivery.Phase)
            {
                case Phase.Initial:
                    if (invocation.Delivered) throw new InvalidOperationException("Duplicate HTTP receive");
                    invocation.Delivered = true;
                    invocation.Claimed = ActorHttpExchange.Claim(context, invocation.Ticket);
                    slot.Incarnation ??= slot.Code.CreateSourceIncarnation?.Invoke(null) ?? slot.Code;
                    slot.Incarnation.Handle(context, invocation.Claimed);
                    break;
                case Phase.Timer:
                    TimerSuspension timer = invocation.Timer ??
                        throw new InvalidOperationException("Invalid HTTP timer continuation");
                    timer.Continuation(context);
                    break;
                case Phase.Await:
                    AwaitSuspension awaiter = delivery.Await ??
                        throw new InvalidOperationException("Missing source await continuation");
                    awaiter.Continuation(context);
                    break;
                case Phase.Response:
                    if (!invocation.Delivered || invocation.Resumed)
                        throw new InvalidOperationException("Invalid pooled response continuation");
                    invocation.Resumed = true;
                    invocation.Claimed!.RetireSourceBody(context);
                    context.StageHostReply(
                        commit: () => invocation.Finished.TrySetResult(),
                        discard: () => invocation.Finished.TrySetException(
                            new InvalidOperationException("Pooled receive continuation failed")));
                    break;
            }
            if (invocation.Code.SourceGeneralAsync)
                CheckLogicalCompletion(invocation, context);
        }
        catch (Exception failure)
        {
            invocation.Lease.Fail(failure);
            invocation.Finished.TrySetException(failure);
            throw;
        }
    }

    private void CheckLogicalCompletion(Invocation invocation, ActorContext context)
    {
        invocation.Mail?.ValidateAwaitRegistration();
        Task? task = invocation.SourceTask;
        if (task is null || !task.IsCompleted || invocation.LogicalCompleted) return;
        // Async guest frame completion is observed only on its owning physical
        // carrier and after the custom continuation returns.
        GuestAwaitResults.ObserveCompleted(task);
        invocation.LogicalCompleted = true;
        invocation.Claimed!.RetireSourceBody(context);
        context.StageHostReply(
            commit: () => invocation.Finished.TrySetResult(),
            discard: () => invocation.Finished.TrySetException(
                new InvalidOperationException("Logical HTTP receive frame failed validation")));
    }

    private AwaitSuspension RegisterAwait(Invocation invocation, ActorContext actor,
        Action<ActorContext> continuation)
    {
        actor.ValidateActiveTurn();
        lock (_gate)
        {
            if (invocation.Revoked || invocation.Slot.Actor != actor.Self)
                throw new InvalidOperationException("Await outside admitted source receive");
            invocation.Awaits.RemoveAll(prior => prior.Retired.Task.IsCompleted);
            var suspension = new AwaitSuspension(continuation);
            invocation.Awaits.Add(suspension);
            return suspension;
        }
    }

    private void PublishAwait(Invocation invocation, AwaitSuspension suspension)
    {
        try
        {
            bool publish;
            lock (_gate)
            {
                publish = !invocation.Revoked && !invocation.Lease.SourceCancellation.IsCancellationRequested;
                if (publish) invocation.Slot.Tokens.Add(suspension.Token,
                    new Delivery(invocation, Phase.Await, suspension));
            }
            if (publish) _runtime.PostHostMessage(invocation.Slot.Actor, suspension.Token.ToByteArray());
        }
        catch (Exception failure)
        {
            invocation.Lease.Fail(failure);
            invocation.Finished.TrySetException(failure);
        }
        finally { suspension.Retired.TrySetResult(); }
    }

    private void ScheduleAwait(Invocation invocation, ActorContext actor, Task task,
        Action<ActorContext> continuation)
    {
        AwaitSuspension suspension = RegisterAwait(invocation, actor, continuation);
        try
        {
            // Resume delivers the actual typed terminal outcome.
            task.Until(invocation.Lease.SourceCancellation).Start(_scheduler, () => PublishAwait(invocation, suspension));
        }
        catch
        {
            suspension.Retired.TrySetResult();
            throw;
        }
    }

    private void ScheduleCooperate(Invocation invocation, ActorContext actor,
        Action<ActorContext> continuation)
    {
        AwaitSuspension suspension = RegisterAwait(invocation, actor, continuation);
        try
        {
            // The current actor carrier publishes its own runnable token only
            // after physical frame/arena exit has been validated. ActorRuntime
            // then relinquishes the current dispatch before consuming new mail.
            actor.StageHostCooperativeHandoff(
                commit: () => PublishAwait(invocation, suspension),
                discard: () =>
                {
                    try
                    {
                        var failure = new InvalidOperationException("Cooperative HTTP receive was retired");
                        invocation.Lease.Fail(failure);
                        invocation.Finished.TrySetException(failure);
                    }
                    finally { suspension.Retired.TrySetResult(); }
                });
        }
        catch
        {
            suspension.Retired.TrySetResult();
            throw;
        }
    }

    private void ScheduleTimer(Invocation invocation, ActorContext actor, long milliseconds,
        Action<ActorContext> continuation)
    {
        actor.ValidateActiveTurn();
        if (milliseconds < 0 || milliseconds > 600_000)
            throw new ArgumentOutOfRangeException(nameof(milliseconds));
        lock (_gate)
        {
            if (invocation.Revoked || invocation.Slot.Actor != actor.Self || invocation.Timer is not null)
                throw new InvalidOperationException("Timer is outside the admitted single-suspension receive frame");
            var timer = new TimerSuspension(continuation, _runtime.TimerReactor(actor.Kind));
            invocation.Timer = timer;
            timer.Watch = timer.Reactor.TryTimer(TimeSpan.FromMilliseconds(milliseconds),
                outcome => PublishTimer(invocation, timer, outcome));
            if (timer.Watch is null)
            {
                invocation.Timer = null;
                throw new InvalidOperationException("Actor timer admission exhausted");
            }
        }
    }

    private void PublishTimer(Invocation invocation, TimerSuspension timer, SocketReadiness outcome)
    {
        try
        {
            bool publish;
            lock (_gate)
            {
                publish = outcome == SocketReadiness.Ready && !invocation.Revoked &&
                    !invocation.Lease.SourceCancellation.IsCancellationRequested;
                if (publish)
                    invocation.Slot.Tokens.Add(timer.Token, new Delivery(invocation, Phase.Timer));
            }
            if (publish)
                _runtime.PostHostMessage(invocation.Slot.Actor, timer.Token.ToByteArray());
        }
        catch (Exception failure)
        {
            invocation.Lease.Fail(failure);
            invocation.Finished.TrySetException(failure);
        }
        finally { timer.Retired.TrySetResult(); }
    }

    // Caller holds _gate. Mark first, then cancel reactor registration outside
    // this lock. Late timer publishers cannot bind a replacement invocation.
    private static void Revoke(Invocation invocation)
    {
        invocation.Revoked = true;
        Slot slot = invocation.Slot;
        slot.Tokens.Remove(invocation.Initial);
        slot.Tokens.Remove(invocation.Response);
        if (invocation.Timer is { } timer) slot.Tokens.Remove(timer.Token);
        foreach (AwaitSuspension awaiter in invocation.Awaits) slot.Tokens.Remove(awaiter.Token);
    }

    private async Task DrainTimerAsync(Invocation invocation)
    {
        TimerSuspension? timer = invocation.Timer;
        if (timer?.Watch is { } watch)
        {
            timer.Reactor.Cancel(watch);
            await timer.Retired.Task;
        }
        AwaitSuspension[] awaiters;
        lock (_gate) awaiters = invocation.Awaits.ToArray();
        foreach (AwaitSuspension awaiter in awaiters) await awaiter.Retired.Task;
    }

    private async Task ReleaseInvocationAsync(Invocation invocation)
    {
        lock (_gate) Revoke(invocation);
        invocation.Lease.RevokeSourceReceive();
        await DrainTimerAsync(invocation);
        lock (_gate)
        {
            invocation.Slot.Active.Remove(invocation);
            if (invocation.Slot is { Next: not null, Active.Count: 0 }) SettleLocked();
            SignalChanged();
        }
    }

    private async Task RetireSlotAsync(Slot slot)
    {
        Invocation[]? revoked = null;
        lock (_gate)
        {
            if (!slot.Retiring)
            {
                slot.Retiring = true;
                revoked = slot.Active.ToArray();
                foreach (Invocation invocation in revoked) Revoke(invocation);
            }
        }
        if (revoked is null)
        {
            await slot.Retired.Task;
            return;
        }
        try
        {
            var failure = new InvalidOperationException("HTTP actor incarnation retired");
            foreach (Invocation invocation in revoked)
            {
                invocation.Lease.RevokeSourceReceive();
                invocation.Lease.Fail(failure);
                invocation.Finished.TrySetException(failure);
            }
            foreach (Invocation invocation in revoked) await DrainTimerAsync(invocation);
            try { _runtime.Stop(slot.Actor); }
            catch (InvalidOperationException) { }
            try { await slot.Termination; }
            catch (InvalidOperationException) when (slot.Termination.IsFaulted) { }
        }
        finally
        {
            lock (_gate)
            {
                slot.Active.Clear();
                slot.Tokens.Clear();
                _slots.Remove(slot);
                SignalChanged();
            }
            slot.Retired.TrySetResult();
        }
    }

    // Caller holds _gate. Wake blocked admission attempts on the shared
    // carrier scheduler after a logical or physical capacity change.
    private void SignalChanged()
    {
        _changed.TrySetResult();
        _changed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public async ValueTask DisposeAsync()
    {
        Slot[] slots;
        lock (_gate)
        {
            if (_closed) return;
            _closed = true;
            slots = _slots.ToArray();
            SignalChanged();
        }
        _cohort?.Remove(this);
        await Task.WhenAll(slots.Select(RetireSlotAsync));
        _permits.Dispose();
    }
}
