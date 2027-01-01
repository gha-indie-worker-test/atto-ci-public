using System;
using System.Text;

namespace Ores.Net.Runtime;

// Trusted serialized descriptor owner. No guest ABI, OS reader, or authority.
public sealed class StdinLeaseHost
{
    public enum Kind { Read, Stream }
    public enum Status { Ok, Pending, Record, Eof, ConsumerBusy, ReadBusy, StaleLease, StalePhysical, Revoked, InvalidRecord, SourceFailure }
    public sealed class Lease { internal Lease() {} }
    public sealed class Physical { internal Physical() {} }
    public readonly record struct Claim(Status Status, Lease? Token);
    public readonly record struct StartResult(Status Status, Physical? Ticket);
    public readonly record struct ReadResult(Status Status, string? Record = null);
    public readonly record struct Accounting(bool Lease, bool Pending, bool Physical, bool Staged, int StagedBytes);
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly int limit;
    private Lease? lease;
    private Physical? physical;
    private Kind kind;
    private bool pending, eof, revoked;
    private byte[]? staged;
    private Status? failure;

    public StdinLeaseHost(int maxBytes = 65536)
    {
        if (maxBytes is < 1 or > 65536) throw new ArgumentOutOfRangeException(nameof(maxBytes));
        limit = maxBytes;
    }
    public Accounting State => new(lease is not null, pending, physical is not null, staged is not null, staged?.Length ?? 0);
    public Claim Acquire(Kind mode)
    {
        if (mode is not (Kind.Read or Kind.Stream)) throw new ArgumentOutOfRangeException(nameof(mode));
        if (revoked) return new(Status.Revoked, null);
        if (lease is not null) return new(Status.ConsumerBusy, null);
        lease = new Lease(); kind = mode;
        return new(Status.Ok, lease);
    }
    private bool Owns(Lease? token) => lease is not null && ReferenceEquals(lease, token);
    private void Delivered(bool terminal)
    {
        pending = false;
        if (terminal || kind == Kind.Read) lease = null;
    }
    // Non-consuming admission, including already staged outcomes.
    public ReadResult Reserve(Lease? token)
    {
        if (!Owns(token)) return new(Status.StaleLease);
        if (pending) return new(Status.ReadBusy);
        pending = true;
        return new(Status.Pending);
    }
    public ReadResult Request(Lease? token)
    {
        var r=Reserve(token);
        return r.Status==Status.Pending?Poll(token):r;
    }
    public ReadResult Poll(Lease? token)
    {
        if (!Owns(token)) return new(Status.StaleLease);
        if (!pending) return new(Status.ReadBusy);
        if (staged is not null)
        {
            string value = StrictUtf8.GetString(staged);
            Array.Clear(staged); staged = null; Delivered(false);
            return new(Status.Record, value);
        }
        if (failure is Status error) { Delivered(true); return new(error); }
        if (eof) { Delivered(true); return new(Status.Eof); }
        return new(Status.Pending);
    }
    public StartResult Start()
    {
        if (revoked || !pending || physical is not null || staged is not null || eof || failure.HasValue)
            return new(Status.Pending, null);
        physical = new Physical();
        return new(Status.Ok, physical);
    }
    // Null is EOF; supplied bytes are already framed by the trusted provider.
    public Status Complete(Physical? ticket, byte[]? bytes, bool failed = false)
    {
        if (physical is null || !ReferenceEquals(physical, ticket)) return Status.StalePhysical;
        byte[]? copy = null;
        Status? error = null;
        if (!revoked && !failed && bytes is not null)
        {
            if (bytes.Length > limit) error = Status.InvalidRecord;
            else
            {
                copy = (byte[])bytes.Clone();
                try { _ = StrictUtf8.GetCharCount(copy); }
                catch (DecoderFallbackException) { Array.Clear(copy); copy = null; error = Status.InvalidRecord; }
            }
        }
        physical = null;
        if (revoked) return Status.Ok;
        if (failed) failure = Status.SourceFailure;
        else if (error.HasValue) failure = error;
        else if (bytes is null) eof = true;
        else staged = copy;
        return Status.Ok;
    }
    public bool Ready(Lease? token)=>Owns(token)&&pending&&(staged is not null||eof||failure.HasValue);
    // Cancel one demand without releasing the stream or physical ticket.
    public bool CancelPending(Lease? token)
    {
        if (!Owns(token) || kind != Kind.Stream || !pending) return false;
        pending = false; return true;
    }
    public bool Cancel(Lease? token)
    {
        if (!Owns(token)) return false;
        lease = null; pending = false; return true;
    }
    public void Revoke()
    {
        revoked = true; lease = null; pending = false;
        if (staged is not null) Array.Clear(staged);
        staged = null;
    }
    public bool Quiescent => revoked && physical is null;
}
