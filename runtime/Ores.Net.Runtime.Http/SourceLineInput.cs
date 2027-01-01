using System.Net.Sockets;
using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>Checked process text read failure. The numeric code and message
/// remain data through the source Result boundary.</summary>
public sealed record SourceIoError(long Code, string Message);

public sealed record SourceLineOutcome(string? Line, SourceIoError? Error);

internal interface ISourceLineReservation : IDisposable
{
    string? Commit();
}

internal interface ISourceLineEndpoint
{
    Task<ISourceLineReservation> ReserveLineAsync(CancellationToken cancellation);
}

/// <summary>Exclusive bounded process input. Reading from the descriptor
/// fills owned framing storage; a selection reservation consumes a line only
/// when the winning invocation commits it.</summary>
internal sealed class SourceLineInput : IAsyncDisposable, ISourceLineEndpoint
{
    private const int MaximumLineBytes = 65_536;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly byte[] _buffer = new byte[MaximumLineBytes + 2];
    private readonly object _gate = new();
    private readonly SocketReadinessReactor _reactor;
    private readonly PosixProcessDescriptor _descriptor;
    private readonly CancellationTokenSource _closing = new();
    private int _start, _end;
    private bool _eof, _disposed;
    private Reservation? _active;

    internal SourceLineInput(SocketReadinessReactor reactor)
    {
        _reactor = reactor;
        _descriptor = new PosixProcessDescriptor(0, SelectMode.SelectRead);
    }

    internal sealed class Reservation(SourceLineInput owner, CancellationTokenSource cancellation) : ISourceLineReservation
    {
        internal CancellationTokenSource Cancellation { get; } = cancellation;
        internal TaskCompletionSource Retired { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal string? Line;
        internal int Boundary;
        internal bool Ready;
        public string? Commit() => owner.Commit(this);
        public void Dispose() => owner.Abandon(this);
    }

    internal async Task<Reservation> ReserveAsync(CancellationToken cancellation)
    {
        Reservation reservation;
        lock (_gate)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            if (_active is not null)
                throw new InvalidOperationException("Process input already has a reader lease");
            reservation = new Reservation(this, CancellationTokenSource.CreateLinkedTokenSource(cancellation, _closing.Token));
            _active = reservation;
        }
        try
        {
            await FillAsync(reservation);
            lock (_gate)
            {
                reservation.Cancellation.Token.ThrowIfCancellationRequested();
                reservation.Ready = true;
            }
            return reservation;
        }
        catch
        {
            Abandon(reservation);
            throw;
        }
    }

    async Task<ISourceLineReservation> ISourceLineEndpoint.ReserveLineAsync(CancellationToken cancellation) =>
        await ReserveAsync(cancellation);

    private async Task FillAsync(Reservation reservation)
    {
        CancellationToken cancellation = reservation.Cancellation.Token;
        while (true)
        {
            cancellation.ThrowIfCancellationRequested();
            if (TryFrame(reservation)) return;
            int available = PrepareRead();
            var completion = new TaskCompletionSource<(SocketReadiness State, int Count)>(TaskCreationOptions.RunContinuationsAsynchronously);
            SocketReadinessReactor.Watch? watch = _reactor.TryReadInput(_descriptor, _buffer.AsMemory(_end, available),
                (state, count) => completion.TrySetResult((state, count)));
            if (watch is null) throw new IOException("Process input readiness admission exhausted");
            using var registration = cancellation.Register(() => _reactor.Cancel(watch));
            var result = await completion.Task;
            // A completed read belongs to the endpoint's framing buffer even
            // when a simultaneous selection cancellation won the reservation.
            if (result.State == SocketReadiness.Ready)
            {
                if (result.Count == 0) _eof = true;
                else _end += result.Count;
            }
            cancellation.ThrowIfCancellationRequested();
            if (result.State is not (SocketReadiness.Ready or SocketReadiness.Retry))
                throw new IOException("Process input physical read failed");
        }
    }

    private bool TryFrame(Reservation reservation)
    {
        int newline = Array.IndexOf(_buffer, (byte)'\n', _start, _end - _start);
        if (newline >= 0)
        {
            int length = newline - _start;
            if (length != 0 && _buffer[newline - 1] == '\r') length--;
            if (length > MaximumLineBytes)
                throw new IOException("Process input line exceeds the 65536-byte limit");
            reservation.Line = StrictUtf8.GetString(_buffer, _start, length);
            reservation.Boundary = newline + 1;
            return true;
        }
        int buffered = _end - _start;
        if (buffered > MaximumLineBytes &&
            (buffered != MaximumLineBytes + 1 || _buffer[_end - 1] != '\r' || _eof))
            throw new IOException("Process input line exceeds the 65536-byte limit");
        if (_eof)
        {
            reservation.Line = _start == _end ? null : StrictUtf8.GetString(_buffer, _start, _end - _start);
            reservation.Boundary = _end;
            return true;
        }
        return false;
    }

    private int PrepareRead()
    {
        if (_start != 0)
        {
            Buffer.BlockCopy(_buffer, _start, _buffer, 0, _end - _start);
            _end -= _start;
            _start = 0;
        }
        return Math.Min(4096, _buffer.Length - _end);
    }

    // A try-read acquires the same exclusive framing lease but never waits
    // for a new readiness publication. Already-read partial bytes remain
    // owned by this endpoint when no complete line can be admitted.
    internal SourceLineOutcome? TryReadImmediate(CancellationToken cancellation)
    {
        lock (_gate)
        {
            cancellation.ThrowIfCancellationRequested();
            ObjectDisposedException.ThrowIf(_disposed, this);
            if (_active is not null)
                throw new InvalidOperationException("Process input already has a reader lease");
            using var reservation = new Reservation(this, CancellationTokenSource.CreateLinkedTokenSource(cancellation, _closing.Token));
            _active = reservation;
            try
            {
                // At most one maximum-sized line can be filled on this turn.
                for (int attempt = 0; attempt <= (MaximumLineBytes + 2) / 4096 + 1; attempt++)
                {
                    cancellation.ThrowIfCancellationRequested();
                    if (TryFrame(reservation))
                    {
                        reservation.Ready = true;
                        return new SourceLineOutcome(reservation.Commit(), null);
                    }
                    SocketReadiness state = _descriptor.ProbeReadiness();
                    if (state == SocketReadiness.Retry) return null;
                    if (state != SocketReadiness.Ready) throw new IOException("Process input physical read failed");
                    int available = PrepareRead();
                    var transfer = _descriptor.ReadReady(_buffer.AsSpan(_end, available));
                    if (transfer.State == SocketReadiness.Retry) return null;
                    if (transfer.State != SocketReadiness.Ready) throw new IOException("Process input physical read failed");
                    if (transfer.Count == 0) _eof = true;
                    else _end += transfer.Count;
                }
                return null;
            }
            catch (DecoderFallbackException failure) { return new SourceLineOutcome(null, new SourceIoError(1, failure.Message)); }
            catch (IOException failure) { return new SourceLineOutcome(null, new SourceIoError(3, failure.Message)); }
        }
    }

    private string? Commit(Reservation reservation)
    {
        lock (_gate)
        {
            if (!ReferenceEquals(_active, reservation) || !reservation.Ready)
                throw new OperationCanceledException("Process input reservation retired");
            try
            {
                reservation.Cancellation.Token.ThrowIfCancellationRequested();
                _start = reservation.Boundary;
                return reservation.Line;
            }
            finally { RetireLocked(reservation); }
        }
    }

    private void Abandon(Reservation reservation)
    {
        lock (_gate)
            if (ReferenceEquals(_active, reservation)) RetireLocked(reservation);
    }

    private void RetireLocked(Reservation reservation)
    {
        _active = null;
        reservation.Cancellation.Dispose();
        reservation.Retired.TrySetResult();
    }

    internal async Task<SourceLineOutcome> ReadAsync(CancellationToken cancellation)
    {
        try
        {
            using Reservation reservation = await ReserveAsync(cancellation);
            return new SourceLineOutcome(reservation.Commit(), null);
        }
        catch (OperationCanceledException failure) { return new SourceLineOutcome(null, new SourceIoError(2, failure.Message)); }
        catch (DecoderFallbackException failure) { return new SourceLineOutcome(null, new SourceIoError(1, failure.Message)); }
        catch (IOException failure) { return new SourceLineOutcome(null, new SourceIoError(3, failure.Message)); }
        catch (InvalidOperationException failure) { return new SourceLineOutcome(null, new SourceIoError(4, failure.Message)); }
    }

    public async ValueTask DisposeAsync()
    {
        Reservation? pending;
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            pending = _active;
        }
        _closing.Cancel();
        lock (_gate)
            if (pending is { Ready: true } && ReferenceEquals(_active, pending)) RetireLocked(pending);
        if (pending is not null) await pending.Retired.Task;
        _closing.Dispose();
        _descriptor.Dispose();
    }
}
