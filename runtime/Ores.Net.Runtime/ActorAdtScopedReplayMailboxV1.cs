using System;
using System.Collections.Generic;

namespace Ores.Net.Runtime;

/// <summary>Exclusive trusted-host DATA replay adapter. Not scheduler authority,
/// guest lowering, or a physical completion acknowledgement.</summary>
public sealed class ActorAdtScopedReplayMailboxV1 : IDisposable
{
    public readonly record struct Id(ulong Sender, ulong SenderIncarnation, ulong Sequence,
        ulong Receiver, ulong ReceiverIncarnation);
    public sealed record Message(Id Identity, ActorAdtDataWireV1.Value Value);
    private readonly object _gate = new();
    private readonly ActorAdtMailboxV1 _inner;
    private readonly Queue<Message> _live;
    private readonly HashSet<Id> _seen = new();
    private readonly int _slots, _budget;
    private ActorRef _scope;
    private bool _closed, _disposed;

    public ActorAdtScopedReplayMailboxV1(ulong receiver, int slots, int bytes, int budget)
    {
        if (budget < 1 || budget > 65536) throw new ArgumentOutOfRangeException(nameof(budget));
        _inner = new ActorAdtMailboxV1(receiver, slots, bytes);
        _scope = _inner.CurrentRef;
        _slots = slots;
        _budget = budget;
        _live = new Queue<Message>(slots);
    }

    public int QueuedMessages { get { lock (_gate) return _inner.QueuedMessages; } }

    public void Send(Id id, ActorAdtDataWireV1.Value value)
    {
        lock (_gate)
        {
            if (_closed || id.Sender == 0 || id.SenderIncarnation == 0 || id.Sequence == 0 ||
                id.Receiver != _scope.Id || id.ReceiverIncarnation != _scope.Generation || _seen.Contains(id))
                throw new InvalidOperationException("identity or closed");
            if (_seen.Count >= _budget) throw new InvalidOperationException("identity budget");
            if (_live.Count >= _slots) throw new InvalidOperationException("mailbox full");
            // Preallocate the mapping before actual FIFO admission; only this
            // adapter can access the underlying queue. No fallible growth after commit.
            var staged = new Message(id, value);
            _seen.Add(id);
            try { _inner.Send(_scope, value); }
            catch { _seen.Remove(id); throw; }
            _live.Enqueue(staged);
        }
    }

    public Message? ReplayHead()
    {
        lock (_gate)
        {
            if (_inner.QueuedMessages != _live.Count) throw new InvalidOperationException("mapping count");
            return _live.TryPeek(out var head) ? head : null;
        }
    }

    public bool ReplayPoll(Message expected, out ActorAdtDataWireV1.Value? value)
    {
        lock (_gate)
        {
            value = null;
            var actual = ReplayHead();
            if (actual is null || actual != expected) return false;
            try
            {
                var status = _inner.Poll(_scope, out var item);
                if (status != ActorMailbox.PollStatus.Message || item != actual.Value)
                    throw new InvalidOperationException("mapping mismatch");
                _live.Dequeue();
                value = item;
                return true;
            }
            catch { Stop(); throw; }
        }
    }

    // Preserve native managed-mailbox semantics: Stop discards, not graceful drain.
    public void Stop()
    {
        lock (_gate)
        {
            _inner.Stop(); _live.Clear(); _closed = true;
        }
    }

    public void RestartStopped()
    {
        lock (_gate)
        {
            if (_disposed || !_closed || _live.Count != 0)
                throw new InvalidOperationException("restart requires stopped mailbox");
            _scope = _inner.Restart(); _seen.Clear(); _closed = false;
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _inner.Dispose(); _live.Clear(); _closed = true; _disposed = true;
        }
    }
}
