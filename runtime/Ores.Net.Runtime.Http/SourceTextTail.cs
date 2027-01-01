using Microsoft.Win32.SafeHandles;
using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>Read-only complete-line follower with a bounded initial snapshot.
/// The live cursor begins at the exact captured byte boundary. Selection
/// losers retain physically read bytes without consuming their line.</summary>
public sealed class SourceTextTail : IDisposable, ISourceLineEndpoint
{
    private const int MaximumLineBytes = 65_536, MaximumInitialBytes = 16_777_216;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly SafeFileHandle _file;
    private readonly SourceReadFile.Identity _identity;
    private readonly string _path;
    private readonly SocketReadinessReactor _reactor;
    private readonly byte[] _buffer = new byte[MaximumLineBytes + 2];
    private readonly object _gate = new();
    private long _cursor;
    private int _start, _end;
    private string[] _initial = [];
    private bool _closed;
    private Reservation? _active;

    private SourceTextTail(SafeFileHandle file, SourceReadFile.Identity identity, string path, SocketReadinessReactor reactor)
    { _file = file; _identity = identity; _path = path; _reactor = reactor; }

    internal static async Task<SourceOperation<SourceTextTail, SourceIoError>> OpenAsync(string path, long window,
        SocketReadinessReactor reactor, CancellationToken cancellation)
    {
        if (window is < 1 or > 10000) return Fail<SourceTextTail>(1, "Invalid source tail window");
        SafeFileHandle? file = null;
        try
        {
            string authorized = SourceProcessLaunch.AuthorizeRead(path);
            file = SourceReadFile.Open(authorized, out var identity);
            var tail = new SourceTextTail(file, identity, authorized, reactor);
            await tail.SeedAsync((int)window, cancellation);
            file = null;
            return SourceOperation<SourceTextTail, SourceIoError>.Success(tail);
        }
        catch (UnauthorizedAccessException error) { return Fail<SourceTextTail>(5, error.Message); }
        catch (Exception error) when (error is IOException or DecoderFallbackException or ArgumentException)
        { return Fail<SourceTextTail>(3, error.Message); }
        finally { file?.Dispose(); }
    }

    private async Task SeedAsync(int window, CancellationToken cancellation)
    {
        long snapshot = RandomAccess.GetLength(_file);
        var lines = new Queue<(string Text, int Bytes)>();
        int retainedBytes = 0;
        while (true)
        {
            while (TryFrame(out string? line, out int boundary, out int bytes))
            {
                if (lines.Count == window) retainedBytes -= lines.Dequeue().Bytes;
                if (bytes > MaximumInitialBytes - retainedBytes) throw new IOException("Initial tail snapshot exceeds byte quota");
                lines.Enqueue((line!, bytes));
                retainedBytes += bytes;
                _start = boundary;
            }
            if (_cursor == snapshot) break;
            if (await ReadChunkAsync(snapshot, cancellation) == 0) throw new IOException("Tail file truncated during initial snapshot");
        }
        if (CheckCurrentLength() < snapshot) throw new IOException("Tail file truncated during initial snapshot");
        _initial = lines.Select(line => line.Text).ToArray();
    }

    public long InitialCount() { lock (_gate) { RequireOpen(); return _initial.LongLength; } }
    public string InitialAt(long index)
    {
        lock (_gate)
        {
            RequireOpen();
            return _initial[checked((int)index)];
        }
    }
    public void ReleaseInitial() { lock (_gate) { RequireOpen(); _initial = []; } }

    internal sealed class Reservation(SourceTextTail owner, string text, int boundary, CancellationToken cancellation) : ISourceLineReservation
    {
        internal string Text { get; } = text;
        internal int Boundary { get; } = boundary;
        internal CancellationToken Cancellation { get; } = cancellation;
        public string Commit() => owner.Commit(this);
        public void Dispose() => owner.Release(this);
    }

    private bool _pending;
    async Task<ISourceLineReservation> ISourceLineEndpoint.ReserveLineAsync(CancellationToken cancellation)
    {
        lock (_gate)
        {
            RequireOpen();
            if (_pending || _active is not null) throw new InvalidOperationException("Tail already has a reader lease");
            _pending = true;
        }
        try
        {
            while (true)
            {
                cancellation.ThrowIfCancellationRequested();
                long available = CheckCurrentLength();
                if (available < _cursor) throw new IOException("Tail file was truncated");
                if (TryFrame(out string? line, out int boundary, out _))
                {
                    var reservation = new Reservation(this, line!, boundary, cancellation);
                    lock (_gate) _active = reservation;
                    return reservation;
                }
                if (available > _cursor)
                {
                    if (await ReadChunkAsync(available, cancellation) == 0) throw new IOException("Tail file truncated during read");
                    continue;
                }
                var completion = new TaskCompletionSource<SocketReadiness>(TaskCreationOptions.RunContinuationsAsynchronously);
                var watch = _reactor.TryTimer(TimeSpan.FromMilliseconds(10), state => completion.TrySetResult(state))
                    ?? throw new IOException("Tail readiness admission exhausted");
                using var registration = cancellation.Register(() => _reactor.Cancel(watch));
                SocketReadiness state = await completion.Task;
                cancellation.ThrowIfCancellationRequested();
                if (state != SocketReadiness.Ready) throw new IOException("Tail readiness failed");
            }
        }
        finally { lock (_gate) _pending = false; }
    }

    private bool TryFrame(out string? text, out int boundary, out int bytes)
    {
        int newline = Array.IndexOf(_buffer, (byte)'\n', _start, _end - _start);
        if (newline >= 0)
        {
            bytes = newline - _start;
            if (bytes > 0 && _buffer[newline - 1] == '\r') bytes--;
            if (bytes > MaximumLineBytes) throw new IOException("Tail line exceeds byte quota");
            text = StrictUtf8.GetString(_buffer, _start, bytes);
            boundary = newline + 1;
            return true;
        }
        int buffered = _end - _start;
        if (buffered > MaximumLineBytes &&
            (buffered != MaximumLineBytes + 1 || _buffer[_end - 1] != '\r'))
            throw new IOException("Tail line exceeds byte quota");
        text = null;
        boundary = bytes = 0;
        return false;
    }

    private async Task<int> ReadChunkAsync(long available, CancellationToken cancellation)
    {
        if (_start != 0)
        {
            Buffer.BlockCopy(_buffer, _start, _buffer, 0, _end - _start);
            _end -= _start;
            _start = 0;
        }
        int amount = (int)Math.Min(Math.Min(4096, _buffer.Length - _end), available - _cursor);
        var completion = new TaskCompletionSource<(SocketReadiness State, int Count)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var watch = _reactor.TryReadFileAt(_file, _buffer.AsMemory(_end, amount), _cursor,
            (state, count) => completion.TrySetResult((state, count))) ?? throw new IOException("Tail file readiness admission exhausted");
        using var registration = cancellation.Register(() => _reactor.Cancel(watch));
        var result = await completion.Task;
        if (result.State == SocketReadiness.Ready)
        {
            _end += result.Count;
            _cursor += result.Count;
        }
        // Preserve physically received bytes when a competing selection has
        // canceled its read reservation in the same scheduler interval.
        cancellation.ThrowIfCancellationRequested();
        if (result.State != SocketReadiness.Ready) throw new IOException("Tail file positioned read failed");
        return result.Count;
    }

    private long CheckCurrentLength()
    {
        using SafeFileHandle current = SourceReadFile.Open(_path, out var identity);
        if (identity != _identity) throw new IOException("Tail file identity changed (rotation)");
        return RandomAccess.GetLength(_file);
    }

    private string Commit(Reservation reservation)
    {
        lock (_gate)
        {
            if (_closed || !ReferenceEquals(_active, reservation)) throw new OperationCanceledException("Tail reservation retired");
            try
            {
                reservation.Cancellation.ThrowIfCancellationRequested();
                _start = reservation.Boundary;
                return reservation.Text;
            }
            finally { _active = null; }
        }
    }

    private void Release(Reservation reservation)
    { lock (_gate) { if (ReferenceEquals(_active, reservation)) _active = null; } }

    private void RequireOpen() => ObjectDisposedException.ThrowIf(_closed, this);

    public SourceOperation<bool, SourceIoError> Close()
    {
        lock (_gate)
        {
            if (_closed || _pending || _active is not null) return Fail<bool>(4, "Tail is retired or has a live read");
            _closed = true;
            _initial = [];
            _file.Dispose();
            return SourceOperation<bool, SourceIoError>.Success(true);
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_closed) return;
            if (Close().Error is { } error) throw new IOException(error.Message);
        }
    }

    private static SourceOperation<T, SourceIoError> Fail<T>(long code, string message) =>
        SourceOperation<T, SourceIoError>.Failure(new SourceIoError(code, message));
}
