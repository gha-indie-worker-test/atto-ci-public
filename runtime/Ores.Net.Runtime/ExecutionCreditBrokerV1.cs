// Trusted host prototype: physical quiescence is established by the host.
// CONTROL pending publication is single-owner. No guest or scheduler wiring.
namespace Ores.Net.Runtime;

public enum CreditLane { Shared, Private, Untrusted, Control }
public enum CreditStatus { Ok, Busy, Denied }

public sealed class ExecutionCreditBrokerV1
{
    private enum Phase { Idle, Running, Cancelling }
    private struct Slot { public Phase Phase; public ulong Epoch; }
    private readonly object _gate = new();
    private readonly object _identity = new();
    private readonly Slot[] _slots = new Slot[4];
    private readonly int _capacity;
    private readonly ulong _maxEpoch;
    private int _used;
    private bool _pending;

    public sealed class Lease
    {
        private readonly object _identity;
        public CreditLane Lane { get; }
        public ulong Epoch { get; }
        internal Lease(object identity, CreditLane lane, ulong epoch)
        { _identity = identity; Lane = lane; Epoch = epoch; }
        internal bool BelongsTo(object identity) => ReferenceEquals(_identity, identity);
    }
    public readonly record struct Admission(CreditStatus Status, Lease? Lease);
    public readonly record struct State(int Used, int Capacity, bool ControlPending);

    public ExecutionCreditBrokerV1(int capacity, ulong maxEpoch = ulong.MaxValue)
    {
        if (capacity is < 1 or > 4) throw new ArgumentOutOfRangeException(nameof(capacity));
        if (maxEpoch == 0) throw new ArgumentOutOfRangeException(nameof(maxEpoch));
        _capacity = capacity;
        _maxEpoch = maxEpoch;
    }

    public State? Snapshot()
    {
        if (!Monitor.TryEnter(_gate)) return null;
        try { return new State(_used, _capacity, _pending); }
        finally { Monitor.Exit(_gate); }
    }

    public CreditStatus SetControlPending(bool pending)
    {
        if (!Monitor.TryEnter(_gate)) return CreditStatus.Busy;
        try { _pending = pending; return CreditStatus.Ok; }
        finally { Monitor.Exit(_gate); }
    }

    public Admission TryAcquire(CreditLane lane)
    {
        if (!Monitor.TryEnter(_gate)) return new(CreditStatus.Busy, null);
        try
        {
            int index = (int)lane;
            if ((uint)index >= 4) return new(CreditStatus.Denied, null);
            ref Slot slot = ref _slots[index];
            if (slot.Phase != Phase.Idle || _used >= _capacity ||
                (lane != CreditLane.Control && _pending && _capacity - _used == 1) ||
                slot.Epoch == _maxEpoch) return new(CreditStatus.Denied, null);
            // Construct the immutable receipt before changing accounting.
            var lease = new Lease(_identity, lane, slot.Epoch + 1);
            slot.Epoch++;
            slot.Phase = Phase.Running;
            _used++;
            return new(CreditStatus.Ok, lease);
        }
        finally { Monitor.Exit(_gate); }
    }

    private bool Authentic(Lease? lease)
    {
        if (lease is null || !lease.BelongsTo(_identity)) return false;
        int i = (int)lease.Lane;
        return (uint)i < 4 && _slots[i].Phase != Phase.Idle && _slots[i].Epoch == lease.Epoch;
    }

    public CreditStatus Cancel(Lease? lease)
    {
        if (!Monitor.TryEnter(_gate)) return CreditStatus.Busy;
        try
        {
            if (!Authentic(lease)) return CreditStatus.Denied;
            ref Slot slot = ref _slots[(int)lease!.Lane];
            if (slot.Phase != Phase.Running) return CreditStatus.Denied;
            slot.Phase = Phase.Cancelling;
            return CreditStatus.Ok;
        }
        finally { Monitor.Exit(_gate); }
    }

    public CreditStatus Retire(Lease? lease, bool physicallyQuiescent)
    {
        if (!Monitor.TryEnter(_gate)) return CreditStatus.Busy;
        try
        {
            if (!physicallyQuiescent || !Authentic(lease) || _used == 0)
                return CreditStatus.Denied;
            _slots[(int)lease!.Lane].Phase = Phase.Idle;
            _used--;
            return CreditStatus.Ok;
        }
        finally { Monitor.Exit(_gate); }
    }
}
