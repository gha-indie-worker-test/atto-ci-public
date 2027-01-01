using System.Threading.Channels;

namespace Ores.Net.Runtime.Http;

public enum SourceChannelWriteKind { Accepted, Full, Closed }

/// <summary>The rejected write result temporarily owns the identical payload.
/// An exhaustive checked match may remove that owner exactly once.</summary>
public sealed class SourceTryWriteResult<T>
{
    private T _payload;
    private int _available;
    public SourceChannelWriteKind Kind { get; }
    internal SourceTryWriteResult(SourceChannelWriteKind kind, T payload)
    {
        Kind = kind;
        _payload = payload;
        _available = kind == SourceChannelWriteKind.Accepted ? 0 : 1;
    }
    public T TakePayload(SourceChannelWriteKind expected)
    {
        if (Kind != expected || Interlocked.Exchange(ref _available, 0) != 1)
            throw new InvalidOperationException("Channel probe payload is unavailable");
        T result = _payload;
        _payload = default!;
        return result;
    }
}

public readonly record struct SourceChannelReadProbe<T>(bool HasValue, T Value);

/// <summary>Bounded local typed channel. Select reservations wait for
/// readability without dequeuing a value; only the winning token commits.</summary>
public sealed class SourceChannel<T> : IDisposable
{
    private readonly Channel<T> _queue;
    private int _readerLease, _writers;
    private readonly object _admission = new();
    private bool _closed;
    private Action<SourceChannel<T>>? _onClosed;

    public long Depth => _queue.Reader.Count;

    internal SourceChannel(int capacity, Action<SourceChannel<T>>? onClosed = null)
    {
        if (capacity is < 1 or > 65536) throw new ArgumentOutOfRangeException(nameof(capacity));
        _onClosed = onClosed;
        _queue = Channel.CreateBounded<T>(new BoundedChannelOptions(capacity)
        { FullMode = BoundedChannelFullMode.Wait, SingleReader = false, SingleWriter = false, AllowSynchronousContinuations = false });
    }

    public async Task WriteAsync(T value, CancellationToken cancellation)
    {
        if (Interlocked.Increment(ref _writers) > 128)
        {
            Interlocked.Decrement(ref _writers);
            throw new InvalidOperationException("Source channel pending writer quota exceeded");
        }
        try { await _queue.Writer.WriteAsync(value, cancellation); }
        catch (ChannelClosedException) { throw ClosedError(); }
        finally { Interlocked.Decrement(ref _writers); }
    }

    public SourceTryWriteResult<T> TryWriteImmediate(T value)
    {
        // Close and this single immediate Writer.TryWrite share one admission
        // lock. Ordinary writers and readers use the same underlying queue.
        // No waiter is registered and a rejected value remains owned here.
        lock (_admission)
        {
            if (_closed) return new(SourceChannelWriteKind.Closed, value);
            if (_queue.Writer.TryWrite(value)) return new(SourceChannelWriteKind.Accepted, default!);
            return new(SourceChannelWriteKind.Full, value);
        }
    }

    public SourceChannelReadProbe<T> TryReadImmediate()
    {
        // A pending select or suspending reader exclusively owns its
        // reservation. The probe cannot consume that reservation's value.
        if (Interlocked.CompareExchange(ref _readerLease, 1, 0) != 0)
        {
            lock (_admission)
                if (_closed && _queue.Reader.Count == 0) throw ClosedError();
            return new(false, default!);
        }
        try
        {
            lock (_admission)
            {
                if (_queue.Reader.TryRead(out T? value)) return new(true, value);
                if (_closed) throw ClosedError();
                return new(false, default!);
            }
        }
        finally { Volatile.Write(ref _readerLease, 0); }
    }

    private static Exception ClosedError() =>
        GuestResults.Throw(new GuestError("ChannelClosedError", "Source channel is closed and unavailable"));

    private sealed class Reservation(SourceChannel<T> channel, CancellationToken cancellation) : ISourceSelectionReservation
    {
        private int _released;
        internal T Take()
        {
            if (Volatile.Read(ref _released) != 0) throw new InvalidOperationException("Channel read reservation retired");
            try
            {
                cancellation.ThrowIfCancellationRequested();
                if (!channel._queue.Reader.TryRead(out T? value)) throw new InvalidOperationException("Channel reservation lost its value");
                return value;
            }
            finally { Dispose(); }
        }
        object ISourceSelectionReservation.Commit() => Take()!;
        public void Dispose()
        {
            if (Interlocked.Exchange(ref _released, 1) == 0) Volatile.Write(ref channel._readerLease, 0);
        }
    }

    private async Task<Reservation> ReserveAsync(CancellationToken cancellation)
    {
        if (Interlocked.CompareExchange(ref _readerLease, 1, 0) != 0)
            throw new InvalidOperationException("Source channel already has a read reservation");
        try
        {
            if (!await _queue.Reader.WaitToReadAsync(cancellation)) throw new ChannelClosedException();
            return new Reservation(this, cancellation);
        }
        catch
        {
            Volatile.Write(ref _readerLease, 0);
            throw;
        }
    }

    internal async Task<ISourceSelectionReservation> SelectReadAsync(CancellationToken cancellation) =>
        await ReserveAsync(cancellation);

    public async Task<T> ReadAsync(CancellationToken cancellation)
    {
        try
        {
            using Reservation lease = await ReserveAsync(cancellation);
            return lease.Take();
        }
        catch (ChannelClosedException) { throw ClosedError(); }
    }

    public void Close()
    {
        lock (_admission)
        {
            if (_closed) return;
            _closed = true;
            _queue.Writer.TryComplete();
        }
        Interlocked.Exchange(ref _onClosed, null)?.Invoke(this);
    }

    public void Dispose() => Close();
}
