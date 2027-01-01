using System.Security.Cryptography;
using System.Text;
using System.Threading.Channels;

namespace Ores.Net.Runtime.Http;

/// <summary>One bounded output admission channel and physical writer,
/// executing exclusively on the root actor carrier scheduler. Admission
/// copies one complete UTF-8 record before it can be observed by the sink.
/// Drain retains partial writes until the reactor completes each suffix.</summary>
internal sealed class SourceStdout : IAsyncDisposable
{
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly int _maximumRecordBytes;
    private sealed record Record(byte[] Bytes, TaskCompletionSource? Flushed = null);
    private readonly Channel<Record> _records = Channel.CreateBounded<Record>(new BoundedChannelOptions(64)
    {
        FullMode = BoundedChannelFullMode.Wait,
        SingleReader = true,
        SingleWriter = false
    });
    private readonly SocketReadinessReactor _reactor;
    private readonly HostContinuationScheduler _scheduler;
    private readonly PosixProcessDescriptor? _descriptor;
    // Windows standard handles have no readiness poll. Their stream completes
    // off the carriers and resumes the drain on the same host scheduler.
    private readonly Stream? _stream;
    private readonly Task _drain;
    private readonly CancellationTokenSource _drainDeadline = new();
    internal Task Completion => _drain;

    internal SourceStdout(SocketReadinessReactor reactor, HostContinuationScheduler scheduler, int descriptor = 1,
        int maximumRecordBytes = 65_536)
    {
        if (maximumRecordBytes is < 1 or > 1_048_577) throw new ArgumentOutOfRangeException(nameof(maximumRecordBytes));
        _maximumRecordBytes = maximumRecordBytes;
        _reactor = reactor;
        _scheduler = scheduler;
        if (OperatingSystem.IsWindows())
            _stream = descriptor switch
            {
                1 => Console.OpenStandardOutput(),
                2 => Console.OpenStandardError(),
                _ => throw new ArgumentOutOfRangeException(nameof(descriptor))
            };
        else _descriptor = new PosixProcessDescriptor(descriptor, System.Net.Sockets.SelectMode.SelectWrite);
        try { _drain = scheduler.Run(DrainAsync); }
        catch { _descriptor?.Dispose(); throw; }
    }

    internal Task WriteLineAsync(string text, CancellationToken cancellation) => WriteAsync(text + "\n", cancellation);

    internal Task WriteAsync(string text, CancellationToken cancellation)
    {
        ArgumentNullException.ThrowIfNull(text);
        if (StrictUtf8.GetByteCount(text) > _maximumRecordBytes)
            throw new IOException("Source output record exceeds bounded admission");
        byte[] record = StrictUtf8.GetBytes(text);
        // Register admission before leaving the caller's turn. The channel
        // holds the pending record until its exact admission or cancellation.
        // No new physical thread or continuation is needed for immediate
        // admission; pending cleanup is reserved on the same carrier pool.
        ValueTask admission;
        try { admission = _records.Writer.WriteAsync(new Record(record), cancellation); }
        catch { CryptographicOperations.ZeroMemory(record); throw; }
        if (admission.IsCompletedSuccessfully) return Task.CompletedTask;
        Task pending = admission.AsTask();
        try
        {
            return _scheduler.Run(async () =>
            {
                try { await pending; }
                catch { CryptographicOperations.ZeroMemory(record); throw; }
            });
        }
        catch (InvalidOperationException)
        {
            // Registration already transferred the pending payload to the
            // channel. Preserve that exact outcome; erasing the record here
            // could corrupt an admitted write. No guest continuation escapes
            // the source awaiter's carrier admission.
            return pending;
        }
    }

    internal async Task FlushAsync(CancellationToken cancellation)
    {
        var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await _records.Writer.WriteAsync(new Record([], completion), cancellation);
        // Once the marker is admitted it belongs to the physical writer.
        // Cancellation of the waiter does not revoke preceding records.
        await completion.Task.WaitAsync(cancellation);
    }

    private async Task DrainAsync()
    {
        try
        {
            await foreach (Record record in _records.Reader.ReadAllAsync())
            {
                try
                {
                    ReadOnlyMemory<byte> remaining = record.Bytes;
                    if (_stream is { } stream)
                    {
                        // A blocked Windows pipe write ignores its token, so
                        // the deadline must also end the wait itself.
                        await stream.WriteAsync(remaining, _drainDeadline.Token).AsTask().WaitAsync(_drainDeadline.Token);
                        await stream.FlushAsync(_drainDeadline.Token).WaitAsync(_drainDeadline.Token);
                        remaining = default;
                    }
                    while (!remaining.IsEmpty)
                    {
                        var completion = new TaskCompletionSource<(SocketReadiness State, int Count)>(
                            TaskCreationOptions.RunContinuationsAsynchronously);
                        var watch = _reactor.TryWriteOutput(_descriptor!, remaining[..Math.Min(65_536, remaining.Length)],
                            (state, count) => completion.TrySetResult((state, count)));
                        if (watch is null) throw new IOException("Source output readiness admission exhausted");
                        using var deadline = _drainDeadline.Token.Register(() => _reactor.Cancel(watch));
                        var result = await completion.Task;
                        if (result.State == SocketReadiness.Retry) continue;
                        if (result.State != SocketReadiness.Ready || result.Count <= 0)
                            throw new IOException("Source output physical write failed");
                        remaining = remaining[result.Count..];
                    }
                }
                finally { CryptographicOperations.ZeroMemory(record.Bytes); }
                record.Flushed?.TrySetResult();
            }
        }
        catch (Exception failure)
        {
            _records.Writer.TryComplete(failure);
            while (_records.Reader.TryRead(out Record? pending))
            {
                CryptographicOperations.ZeroMemory(pending.Bytes);
                pending.Flushed?.TrySetException(failure);
            }
            throw;
        }
    }

    public async ValueTask DisposeAsync()
    {
        _records.Writer.TryComplete();
        _drainDeadline.CancelAfter(TimeSpan.FromSeconds(10));
        try { await _drain; }
        finally
        {
            _drainDeadline.Dispose();
            _descriptor?.Dispose();
        }
    }
}
