using System;

namespace Ores.Net.Runtime;

// Trusted serialized descriptor-local framing. The broker retains unread tails;
// StdinLeaseHost validates UTF-8 and owns physical tickets.
public sealed class StdinByteFramer
{
    public enum Status { NeedInput, Record, Eof, Quota, Busy }
    public readonly record struct Step(Status Status, int Consumed);
    private readonly byte[] buffer;
    private int used, length;
    private bool ready, ended, failed;

    public StdinByteFramer(int limit)
    {
        if (limit is < 1 or > 65536) throw new ArgumentOutOfRangeException(nameof(limit));
        buffer = new byte[limit + 1];
    }
    private void Clear()
    {
        Array.Clear(buffer, 0, used);
        used = length = 0; ready = false;
    }
    private Status Quota() { Clear(); failed = true; return Status.Quota; }
    public Step Feed(ReadOnlySpan<byte> input)
    {
        if (failed) return new(Status.Quota, 0);
        if (ready) return new(Status.Busy, 0);
        if (ended) return new(Status.Eof, 0);
        int limit = buffer.Length - 1;
        for (int i = 0; i < input.Length; i++)
        {
            byte b = input[i];
            if (b == 10)
            {
                length = used - (used > 0 && buffer[used - 1] == 13 ? 1 : 0);
                ready = true;
                return new(Status.Record, i + 1);
            }
            if (used == buffer.Length || (used == limit && b != 13))
                return new(Quota(), i + 1);
            buffer[used++] = b;
        }
        return new(Status.NeedInput, input.Length);
    }
    public Status Finish()
    {
        if (failed) return Status.Quota;
        if (ready) return Status.Busy;
        if (ended) return Status.Eof;
        ended = true;
        if (used == 0) return Status.Eof;
        if (used == buffer.Length) return Quota();
        length = used; ready = true; return Status.Record;
    }
    // Owned copy; null is no ready record, not an empty record.
    public byte[]? Record() => ready ? buffer.AsSpan(0, length).ToArray() : null;
    public bool Acknowledge()
    {
        if (!ready) return false;
        Clear(); return true;
    }
}
