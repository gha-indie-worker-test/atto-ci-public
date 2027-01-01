using System;
using System.Security.Cryptography;

namespace Ores.Net.Runtime;

/// <summary>Trusted host typed copy transport over the existing managed mailbox.
/// No guest lowering, native-pool ownership, or supervisor CONTROL authority.</summary>
public sealed class ActorAdtMailboxV1 : IDisposable
{
    private readonly ActorMailbox _mailbox;
    private readonly int _slots;
    private readonly int _bytes;
    public ActorAdtMailboxV1(ulong id, int slots, int bytes)
    {
        if (slots < 1 || slots > ActorMailbox.MaxMailboxMessages ||
            bytes < 7 || bytes > 4096 * 265) throw new ArgumentOutOfRangeException();
        _mailbox = new ActorMailbox(id, slots, bytes);
        _slots = slots;
        _bytes = bytes;
    }
    public ActorRef CurrentRef => _mailbox.CurrentRef;
    public int QueuedMessages => _mailbox.QueuedMessages;
    public void Send(ActorRef destination, ActorAdtDataWireV1.Value value)
    {
        if (!_mailbox.Authorizes(destination)) throw new InvalidOperationException("stale or closed actor");
        byte[] frame = ActorAdtDataWireV1.Encode(value);
        try { _mailbox.Send(destination, frame); }
        finally { CryptographicOperations.ZeroMemory(frame); }
    }
    // A complete typed batch is staged before any publication. The raw
    // mailbox validates capacity and authority again under its publication lock.
    public void SendBatchAtomic(ActorRef destination, ReadOnlySpan<ActorAdtDataWireV1.Value> values)
    {
        if (!_mailbox.Authorizes(destination)) throw new InvalidOperationException("stale or closed actor");
        if (values.Length > _slots) throw new InvalidOperationException("batch slot budget");
        var frames = new ReadOnlyMemory<byte>[values.Length];
        var owned = new byte[values.Length][];
        int total = 0;
        try
        {
            for (int i = 0; i < values.Length; i++)
            {
                byte[] frame = ActorAdtDataWireV1.Encode(values[i]);
                owned[i] = frame;
                if (frame.Length > _bytes - total) throw new InvalidOperationException("batch byte budget");
                total += frame.Length;
                frames[i] = frame;
            }
            _mailbox.SendBatchAtomic(destination, frames);
        }
        finally
        {
            foreach (byte[]? frame in owned)
                if (frame is not null) CryptographicOperations.ZeroMemory(frame);
        }
    }
    // Dequeue is not handler completion or durable settlement.
    public ActorMailbox.PollStatus Poll(ActorRef expected, out ActorAdtDataWireV1.Value? value)
    {
        value = null;
        var status = _mailbox.Poll(expected, out byte[]? frame);
        if (status != ActorMailbox.PollStatus.Message) return status;
        if (frame is null) throw new InvalidOperationException("missing admitted DATA");
        try { value = ActorAdtDataWireV1.Decode(frame); return status; }
        finally { CryptographicOperations.ZeroMemory(frame); }
    }

    public bool TryReceive(out ActorAdtDataWireV1.Value? value)
    {
        value = null;
        if (!_mailbox.TryReceive(out byte[]? frame)) return false;
        if (frame is null) throw new InvalidOperationException("missing admitted DATA");
        try { value = ActorAdtDataWireV1.Decode(frame); return true; }
        finally { CryptographicOperations.ZeroMemory(frame); }
    }
    public void Stop() => _mailbox.Stop();
    public ActorRef Restart() => _mailbox.Restart();
    public void Dispose() => _mailbox.Dispose();
}
