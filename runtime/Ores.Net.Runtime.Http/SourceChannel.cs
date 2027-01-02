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

/// <summary>Local typed channel. Capacity 0 passes each value directly from a
/// writer to a reader. Waiting readers are served in the order they came.
/// A select reserves the next value without removing it, and only the arm that
/// wins commits. No other reader runs while a value is reserved.</summary>
public sealed class SourceChannel<T> : IDisposable
{
    private const int MaximumPendingWriters = 128;

    private sealed class Reader(bool selects)
    {
        internal readonly bool Selects = selects;
        internal readonly TaskCompletionSource<T> Value = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly TaskCompletionSource<ISourceSelectionReservation> Lease = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal void Fail(Exception error)
        {
            if (Selects) Lease.TrySetException(error); else Value.TrySetException(error);
        }
        internal void Cancel(CancellationToken token)
        {
            if (Selects) Lease.TrySetCanceled(token); else Value.TrySetCanceled(token);
        }
    }

    private sealed class Writer(T value)
    {
        internal readonly T Value = value;
        internal readonly TaskCompletionSource Done = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal CancellationToken? Cancelled;
    }

    private readonly int _capacity;
    private readonly object _gate = new();
    private readonly Queue<T> _values = new();
    private readonly LinkedList<Reader> _readers = new();
    private readonly LinkedList<Writer> _writers = new();
    private Reservation? _reserved;
    private bool _closed;

    public long Depth { get { lock (_gate) return _values.Count; } }
    public bool IsClosed { get { lock (_gate) return _closed; } }

    internal SourceChannel(int capacity)
    {
        if (capacity is < 0 or > 65536) throw new ArgumentOutOfRangeException(nameof(capacity));
        _capacity = capacity;
    }

    private bool Available => _values.Count != 0 || _writers.Count != 0;

    // The writer whose value is reserved. Only without a buffer, because a
    // reserved value in the buffer no longer belongs to a writer.
    private Writer? ReservedWriter => _reserved is not null && _values.Count == 0 ? _writers.First?.Value : null;

    private T TakeNext()
    {
        bool buffered = _values.TryDequeue(out T? value);
        if (_writers.First is { } first)
        {
            _writers.RemoveFirst();
            if (buffered) _values.Enqueue(first.Value.Value); else value = first.Value.Value;
            first.Value.Done.TrySetResult();
        }
        return value!;
    }

    private void ServeReaders()
    {
        while (_reserved is null && _readers.First is { } first && Available)
        {
            _readers.RemoveFirst();
            if (!first.Value.Selects) first.Value.Value.TrySetResult(TakeNext());
            else first.Value.Lease.TrySetResult(_reserved = new Reservation(this));
        }
        if (!_closed || _reserved is not null || Available) return;
        foreach (Reader reader in _readers) reader.Fail(ClosedError());
        _readers.Clear();
    }

    public async Task WriteAsync(T value, CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        LinkedListNode<Writer> node;
        lock (_gate)
        {
            if (_closed) throw ClosedError();
            if (_writers.Count == 0 && _values.Count < _capacity)
            {
                _values.Enqueue(value);
                ServeReaders();
                return;
            }
            if (_writers.Count >= MaximumPendingWriters)
                throw new InvalidOperationException("Source channel pending writer quota exceeded");
            node = _writers.AddLast(new Writer(value));
            ServeReaders();
        }
        using (cancellation.Register(() => CancelWriter(node, cancellation))) await node.Value.Done.Task;
    }

    private void CancelWriter(LinkedListNode<Writer> node, CancellationToken cancellation)
    {
        lock (_gate)
        {
            if (node.List is null) return;
            if (ReservedWriter == node.Value) { node.Value.Cancelled = cancellation; return; }
            _writers.Remove(node);
            node.Value.Done.TrySetCanceled(cancellation);
        }
    }

    public SourceTryWriteResult<T> TryWriteImmediate(T value)
    {
        // No waiter is registered, and a rejected value stays with the caller.
        lock (_gate)
        {
            if (_closed) return new(SourceChannelWriteKind.Closed, value);
            if (_writers.Count == 0 && _values.Count < _capacity)
            {
                _values.Enqueue(value);
                ServeReaders();
                return new(SourceChannelWriteKind.Accepted, default!);
            }
            // A waiting select may still choose another arm, so it is not a reader yet.
            if (_capacity == 0 && _reserved is null && _writers.Count == 0)
                for (LinkedListNode<Reader>? node = _readers.First; node is not null; node = node.Next)
                {
                    if (node.Value.Selects) continue;
                    _readers.Remove(node);
                    node.Value.Value.TrySetResult(value);
                    return new(SourceChannelWriteKind.Accepted, default!);
                }
            return new(SourceChannelWriteKind.Full, value);
        }
    }

    public SourceChannelReadProbe<T> TryReadImmediate()
    {
        lock (_gate)
        {
            if (_reserved is null && Available) return new(true, TakeNext());
            if (_closed && !Available) throw ClosedError();
            return new(false, default!);
        }
    }

    private static Exception ClosedError() =>
        GuestResults.Throw(new GuestError("ChannelClosedError", "Source channel is closed and unavailable"));

    private sealed class Reservation(SourceChannel<T> channel) : ISourceSelectionReservation
    {
        public object Commit()
        {
            lock (channel._gate)
            {
                if (channel._reserved != this) throw new InvalidOperationException("Channel read reservation retired");
                T value = channel.TakeNext();
                channel._reserved = null;
                channel.ServeReaders();
                return value!;
            }
        }

        public void Dispose()
        {
            lock (channel._gate)
            {
                if (channel._reserved != this) return;
                Writer? writer = channel.ReservedWriter;
                channel._reserved = null;
                if (writer is not null && (channel._closed || writer.Cancelled is not null))
                {
                    channel._writers.RemoveFirst();
                    if (writer.Cancelled is { } token) writer.Done.TrySetCanceled(token);
                    else writer.Done.TrySetException(ClosedError());
                }
                channel.ServeReaders();
            }
        }
    }

    private LinkedListNode<Reader> AddReader(bool selects)
    {
        lock (_gate)
        {
            LinkedListNode<Reader> node = _readers.AddLast(new Reader(selects));
            ServeReaders();
            return node;
        }
    }

    private void CancelReader(LinkedListNode<Reader> node, CancellationToken cancellation)
    {
        lock (_gate)
        {
            if (node.List is null) return;
            _readers.Remove(node);
            node.Value.Cancel(cancellation);
        }
    }

    internal async Task<ISourceSelectionReservation> SelectReadAsync(CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        LinkedListNode<Reader> node = AddReader(selects: true);
        using (cancellation.Register(() => CancelReader(node, cancellation))) return await node.Value.Lease.Task;
    }

    public async Task<T> ReadAsync(CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        LinkedListNode<Reader> node = AddReader(selects: false);
        using (cancellation.Register(() => CancelReader(node, cancellation))) return await node.Value.Value.Task;
    }

    /// <summary>`nb readch`: takes its place among the readers before it returns.</summary>
    public SourceTaskReady<T> StartRead() => SourceHttpEnvironment.StartPending(ReadAsync);

    /// <summary>`nb writech`: the value is in the channel, or waits for its turn, when it returns.</summary>
    public SourceVoidReady StartWrite(T value) => new(SourceHttpEnvironment.StartPending(async token =>
    {
        await WriteAsync(value, token);
        return true;
    }));

    public void Close()
    {
        lock (_gate)
        {
            if (_closed) return;
            _closed = true;
            Writer? reserved = ReservedWriter;
            for (LinkedListNode<Writer>? node = _writers.First, next; node is not null; node = next)
            {
                next = node.Next;
                if (node.Value == reserved) continue;
                _writers.Remove(node);
                node.Value.Done.TrySetException(ClosedError());
            }
            ServeReaders();
        }
    }

    public void Dispose() => Close();
}
