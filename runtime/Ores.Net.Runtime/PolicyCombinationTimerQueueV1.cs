namespace Ores.Net.Runtime;

using System.Diagnostics;

/// Trusted host deadline adapter for PolicyCombinationWaitV1.
/// One physical timer per bounded service, not per arm or waiting actor.
/// All deadlines use this service's monotone nanosecond clock.
/// Only advisory receipt publication runs on timer carriers; no Pump, guest,
/// or actor continuation execution. CloseAsync drains physical callbacks.
public sealed class PolicyCombinationTimerQueueV1 : IAsyncDisposable
{
    private readonly object _gate = new();
    private readonly long _origin = Stopwatch.GetTimestamp();
    private readonly Timer _timer;
    private readonly Entry?[] _slots;
    private ulong _next;
    private bool _closed, _dispatching;
    private Task? _drain;

    public PolicyCombinationTimerQueueV1(int capacity)
    {
        if (capacity < 1 || capacity > 4096)
            throw new ArgumentOutOfRangeException(nameof(capacity));
        _slots = new Entry?[capacity];
        _timer = new Timer(static state => ((PolicyCombinationTimerQueueV1)state!).Fire(),
            this, Timeout.Infinite, Timeout.Infinite);
    }

    public long Now
    {
        get
        {
            long ticks = Math.Max(0, Stopwatch.GetElapsedTime(_origin).Ticks);
            return ticks > long.MaxValue / 100 ? long.MaxValue : ticks * 100;
        }
    }

    public int Outstanding
    {
        get { lock (_gate) return _slots.Count(static x => x is not null); }
    }

    public sealed class Registration
    {
        private readonly PolicyCombinationTimerQueueV1 _owner;
        internal readonly int Slot;
        internal readonly ulong Id;
        internal Registration(PolicyCombinationTimerQueueV1 owner, int slot, ulong id)
        { _owner = owner; Slot = slot; Id = id; }

        /// False if already cancelled, delivered or physically claimed.
        /// Cancelling a logical wait is the owner's separate operation.
        public bool Cancel() => _owner.Cancel(this);
    }

    // Public tickets do not retain the wait or callback payload after removal.
    private sealed class Entry(Registration handle, PolicyCombinationWaitV1 wait,
        PolicyCombinationWaitV1.DeadlineToken token)
    {
        internal readonly Registration Handle = handle;
        internal readonly PolicyCombinationWaitV1 Wait = wait;
        internal readonly PolicyCombinationWaitV1.DeadlineToken Token = token;
        internal bool Claimed;
    }

    public Registration Arm(PolicyCombinationWaitV1 wait, PolicyCombinationWaitV1.DeadlineToken token)
    {
        ArgumentNullException.ThrowIfNull(wait);
        ArgumentNullException.ThrowIfNull(token);
        lock (_gate)
        {
            ObjectDisposedException.ThrowIf(_closed, this);
            if (!ReferenceEquals(wait.Deadline, token))
                throw new InvalidOperationException("stale combination deadline");
            int slot = -1;
            for (int i = 0; i < _slots.Length; i++)
            {
                var old = _slots[i];
                if (old is null) { if (slot < 0) slot = i; }
                else if (ReferenceEquals(old.Token, token))
                    throw new InvalidOperationException("duplicate combination deadline");
            }
            if (slot < 0) throw new InvalidOperationException("combination timer capacity exhausted");
            if (_next == ulong.MaxValue) throw new OverflowException("combination timer identity exhausted");
            var handle = new Registration(this, slot, _next + 1);
            var entry = new Entry(handle, wait, token);
            _next++;
            _slots[slot] = entry;
            if (!_dispatching) RearmLocked();
            return handle;
        }
    }

    private bool Cancel(Registration entry)
    {
        lock (_gate)
        {
            if (_slots[entry.Slot] is not { } current || !ReferenceEquals(current.Handle, entry) || current.Claimed)
                return false;
            _slots[entry.Slot] = null;
            if (!_closed && !_dispatching) RearmLocked();
            return true;
        }
    }

    private Entry? EarliestLocked()
    {
        Entry? next = null;
        foreach (var e in _slots)
            if (e is not null && !e.Claimed && (next is null ||
                e.Token.Tick < next.Token.Tick || e.Token.Tick == next.Token.Tick && e.Handle.Id < next.Handle.Id))
                next = e;
        return next;
    }

    private void RearmLocked()
    {
        var next = EarliestLocked();
        if (next is null) { _timer.Change(Timeout.Infinite, Timeout.Infinite); return; }
        long now = Now;
        long delta = next.Token.Tick > now ? next.Token.Tick - now : 0;
        // Round upward, not downward. Limit long horizons to periodic
        // rechecks; Fire still checks the original exact deadline.
        long ms = delta / 1_000_000 + (delta % 1_000_000 == 0 ? 0 : 1);
        _timer.Change((int)Math.Min(ms, 86_400_000L), Timeout.Infinite);
    }

    private void Fire()
    {
        lock (_gate)
        {
            if (_closed || _dispatching) return;
            _dispatching = true;
        }
        try
        {
            // Bound one callback's work even with concurrent arms.
            for (int i = 0; i < _slots.Length; i++)
            {
                Entry? next;
                long now;
                lock (_gate)
                {
                    if (_closed) break;
                    now = Now;
                    next = EarliestLocked();
                    if (next is null || next.Token.Tick > now) break;
                    next.Claimed = true; // physical debt pins capacity
                }
                try { next.Wait.NotifyDeadline(next.Token, now); }
                finally
                {
                    lock (_gate)
                    {
                        // A claimed entry cannot be cancelled or reused.
                        _slots[next.Handle.Slot] = null;
                    }
                }
            }
        }
        finally
        {
            lock (_gate)
            {
                _dispatching = false;
                if (!_closed) RearmLocked();
            }
        }
    }

    public ValueTask DisposeAsync()
    {
        lock (_gate)
        {
            if (_drain is not null) return new ValueTask(_drain);
            _closed = true;
            for (int i = 0; i < _slots.Length; i++)
                if (_slots[i] is { Claimed: false }) _slots[i] = null;
            // Timer.DisposeAsync completes only after its callbacks return.
            // Do not synchronously wait while holding the service gate.
            _drain = _timer.DisposeAsync().AsTask();
            return new ValueTask(_drain);
        }
    }
}
