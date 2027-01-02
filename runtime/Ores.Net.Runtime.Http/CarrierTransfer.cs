using System.Collections.Concurrent;
using System.Net.Sockets;
using System.Threading.Tasks.Sources;

namespace Ores.Net.Runtime.Http;

/// <summary>When a transfer gives up. Two directions of a tunnel share one
/// clock, and each byte in either moves it on.</summary>
internal sealed class TransferClock
{
    internal static readonly TransferClock Never = new(long.MaxValue, 0);
    private readonly int _idle;
    private long _at;

    private TransferClock(long at, int idle) { _at = at; _idle = idle; }
    internal static TransferClock Until(long tickCount) => new(tickCount, 0);
    internal static TransferClock Idle(int milliseconds) => new(Environment.TickCount64 + milliseconds, milliseconds);

    internal void Touch() { if (_idle != 0) Volatile.Write(ref _at, Environment.TickCount64 + _idle); }
    internal long Remaining
    {
        get
        {
            long at = Volatile.Read(ref _at);
            return at == long.MaxValue ? long.MaxValue : Math.Max(0, at - Environment.TickCount64);
        }
    }
}

/// <summary>Sequential nonblocking socket transfers for host code on a carrier.
/// It asks the reactor only whether a socket is ready and moves the bytes on
/// its own carrier, so the carrier that polls does not copy for all others.
/// One instance has one waiter. Cancelling it is final. A socket may be disposed
/// only after the waiting call has returned, because the reactor may poll it until then.</summary>
internal sealed class CarrierTransfer : IValueTaskSource<SocketReadiness>
{
    private readonly object _gate = new();
    private readonly SocketReadinessReactor _reactor;
    private readonly Action<SocketReadiness> _publish;
    private ManualResetValueTaskSourceCore<SocketReadiness> _source = new() { RunContinuationsAsynchronously = true };
    private SocketReadinessReactor.Watch? _watch;
    private bool _cancelled;
    internal TransferClock Clock;

    internal CarrierTransfer(SocketReadinessReactor reactor, TransferClock? clock = null)
    {
        _reactor = reactor;
        _publish = Publish;
        Clock = clock ?? TransferClock.Never;
    }

    internal void Cancel()
    {
        lock (_gate)
        {
            _cancelled = true;
            if (_watch is { } watch) _reactor.Cancel(watch);
        }
    }

    private void Publish(SocketReadiness outcome)
    {
        lock (_gate) _watch = null;
        _source.SetResult(outcome);
    }

    private ValueTask<SocketReadiness> ReadinessAsync(Socket socket, SelectMode direction)
    {
        long remaining = Clock.Remaining;
        lock (_gate)
        {
            if (_cancelled) return new(SocketReadiness.Cancelled);
            if (remaining == 0) return new(SocketReadiness.TimedOut);
            _source.Reset();
            _watch = _reactor.TryWatch(socket, direction, remaining == long.MaxValue
                ? Timeout.InfiniteTimeSpan : TimeSpan.FromMilliseconds(remaining), _publish)
                ?? throw new IOException("HTTP readiness admission exhausted");
            return new(this, _source.Version);
        }
    }

    internal async ValueTask WaitAsync(Socket socket, SelectMode direction)
    {
        while (true)
        {
            switch (await ReadinessAsync(socket, direction))
            {
                case SocketReadiness.Ready or SocketReadiness.Retry: return;
                // The other direction may have moved the clock on meanwhile.
                case SocketReadiness.TimedOut when Clock.Remaining != 0: continue;
                case SocketReadiness.TimedOut: throw new IOException("HTTP transfer deadline exceeded");
                case SocketReadiness.Cancelled: throw new OperationCanceledException("HTTP transfer cancelled");
                case var state: throw new IOException($"HTTP socket readiness ended: {state}");
            }
        }
    }

    /// <summary>At least one octet, or 0 at the end of the stream.</summary>
    /// <param name="expected">The bytes are probably there, so ask the socket before the reactor.</param>
    internal async ValueTask<int> ReadAsync(Socket socket, Memory<byte> destination, bool expected = true)
    {
        while (true)
        {
            if (expected && TryRead(socket, destination.Span, out int count)) return count;
            expected = true;
            await WaitAsync(socket, SelectMode.SelectRead);
        }
    }

    /// <summary>False if the socket has nothing now.</summary>
    internal bool TryRead(Socket socket, Span<byte> destination, out int count)
    {
        SocketReadiness state = _reactor.TryReadOnCarrier(socket, destination[..Math.Min(destination.Length, 65536)], out count);
        if (state == SocketReadiness.Ready) return true;
        if (state == SocketReadiness.Retry) return false;
        throw new IOException($"HTTP socket readiness ended: {state}");
    }

    internal async ValueTask WriteAsync(Socket socket, ReadOnlyMemory<byte> bytes)
    {
        while (!bytes.IsEmpty)
        {
            lock (_gate) if (_cancelled) throw new OperationCanceledException("HTTP transfer cancelled");
            SocketReadiness state = _reactor.TryWriteOnCarrier(socket, bytes.Span[..Math.Min(bytes.Length, 65536)], out int count);
            if (state == SocketReadiness.Retry)
            {
                await WaitAsync(socket, SelectMode.SelectWrite);
                continue;
            }
            if (state != SocketReadiness.Ready || count == 0)
                throw new IOException($"HTTP peer stopped accepting bytes: {state}");
            Clock.Touch();
            bytes = bytes[count..];
        }
    }

    SocketReadiness IValueTaskSource<SocketReadiness>.GetResult(short token) => _source.GetResult(token);
    ValueTaskSourceStatus IValueTaskSource<SocketReadiness>.GetStatus(short token) => _source.GetStatus(token);
    void IValueTaskSource<SocketReadiness>.OnCompleted(Action<object?> continuation, object? state, short token,
        ValueTaskSourceOnCompletedFlags flags) => _source.OnCompleted(continuation, state, token, flags);
}

/// <summary>Copy buffers of exactly the largest size that one socket operation
/// takes. Each holder sends only what it has read, so they are not cleared.</summary>
internal static class TransferBuffers
{
    internal const int Size = 65536;
    private const int Kept = 256;
    private static readonly ConcurrentBag<byte[]> Free = [];
    private static int _free;

    internal static byte[] Rent()
    {
        if (!Free.TryTake(out byte[]? buffer)) return GC.AllocateUninitializedArray<byte>(Size, pinned: true);
        Interlocked.Decrement(ref _free);
        return buffer;
    }

    internal static void Return(byte[] buffer)
    {
        if (Interlocked.Increment(ref _free) <= Kept) Free.Add(buffer);
        else Interlocked.Decrement(ref _free);
    }
}

/// <summary>Writes an HTTP head into a buffer that is large enough for every admitted head.</summary>
internal ref struct HeadWriter(Span<byte> target)
{
    private readonly Span<byte> _target = target;
    internal int Length { get; private set; }

    internal void Add(ReadOnlySpan<byte> text) { text.CopyTo(_target[Length..]); Length += text.Length; }
    internal void Add(string text) => Length += System.Text.Encoding.Latin1.GetBytes(text, _target[Length..]);
    internal void Add(long number)
    {
        number.TryFormat(_target[Length..], out int count, provider: System.Globalization.CultureInfo.InvariantCulture);
        Length += count;
    }
    internal void Field(string name, string value) { Add(name); Add(": "u8); Add(value); Add("\r\n"u8); }
}

/// <summary>Fields that belong to one connection and never cross a proxy.</summary>
internal static class HopByHop
{
    private static readonly HashSet<string> Names = new(StringComparer.OrdinalIgnoreCase)
    {
        "Host", "Content-Length", "Transfer-Encoding", "Connection", "Keep-Alive", "Proxy-Connection",
        "Proxy-Authorization", "Proxy-Authenticate", "TE", "Trailer", "Upgrade", "Expect"
    };

    internal static bool Owns(string name) => Names.Contains(name);

    /// <summary>The fields that this message's Connection fields name, or null.</summary>
    internal static HashSet<string>? Named(List<KeyValuePair<string, string>> fields)
    {
        HashSet<string>? named = null;
        foreach (var (name, value) in fields)
            if (name.Equals("Connection", StringComparison.OrdinalIgnoreCase))
                foreach (string token in value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
                    if (!token.Equals("close", StringComparison.OrdinalIgnoreCase) && !token.Equals("keep-alive", StringComparison.OrdinalIgnoreCase))
                        (named ??= new(StringComparer.OrdinalIgnoreCase)).Add(token);
        return named;
    }
}
