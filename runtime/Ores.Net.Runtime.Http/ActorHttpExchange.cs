using System.Security.Cryptography;
using System.Diagnostics;
using System.Globalization;
using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>Single-use, destination-bound authority. This is not wire data.</summary>
public sealed class HttpExchangeTicket
{
    internal HttpExchangeTicket(HttpExchangeLease lease, ulong generation, ActorRef owner)
    { Lease = lease; Generation = generation; Owner = owner; }
    internal HttpExchangeLease Lease { get; }
    internal ulong Generation { get; }
    internal ActorRef Owner { get; }
    internal bool Consumed { get; set; }
}

/// <summary>Nominal request view for typed unary HTTP receives. The
/// underlying lease still checks the exact actor turn on every read.</summary>
public sealed class ActorHttpRequest
{
    private readonly ActorHttpExchange _exchange;
    internal ActorHttpRequest(ActorHttpExchange exchange) => _exchange = exchange;
    public string Method(ActorContext actor) => _exchange.Method(actor);
    public string Path(ActorContext actor) => _exchange.Path(actor);
    public string Header(ActorContext actor, string name) => _exchange.Header(actor, name);
    public string ReadBodyText(ActorContext actor) => _exchange.ReadBodyText(actor);
}

/// <summary>The compiler-visible unary response payload. It carries values,
/// never the private correlation slot or socket authority.</summary>
public sealed record ActorHttpResponse(int Status, string ContentType, string Body);

/// <summary>
/// Actor-visible authority over one exchange. The connection and HTTP framing
/// remain transport-owned. Every operation requires a live physical actor turn.
/// </summary>
public sealed class ActorHttpExchange
{
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly HttpExchangeLease _lease;
    private readonly ulong _generation;
    internal ActorHttpExchange(HttpExchangeLease lease, ulong generation)
    { _lease = lease; _generation = generation; }

    public static ActorHttpExchange Claim(ActorContext actor, HttpExchangeTicket ticket) =>
        ticket.Lease.Claim(actor, ticket);

    public string Method(ActorContext actor) => _lease.Read(actor, _generation, c => c.Method);
    public string Path(ActorContext actor) => _lease.Read(actor, _generation, c => c.Path);
    public string RequestId(ActorContext actor) =>
        _lease.Read(actor, _generation, _ => _lease.RequestId);
    public string Header(ActorContext actor, string name) =>
        _lease.Read(actor, _generation, c => c.Headers.GetValueOrDefault(name, ""));
    public int BodyLength(ActorContext actor) => _lease.BodyLength(actor, _generation);
    public void CopyBody(ActorContext actor, Span<byte> destination) =>
        _lease.CopyBody(actor, _generation, destination);
    public string ReadBodyText(ActorContext actor)
    {
        byte[] bytes = new byte[BodyLength(actor)];
        try
        {
            CopyBody(actor, bytes);
            return StrictUtf8.GetString(bytes);
        }
        catch (DecoderFallbackException) { throw new HttpFramingException(400); }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    public HttpExchangeTicket Move(ActorContext actor, ActorRef destination) =>
        _lease.Move(actor, _generation, destination);

    public void SetResponseHeader(ActorContext actor, string name, string value) =>
        _lease.SetResponseHeader(actor, _generation, name, value);

    internal void SetSourceResponseHeader(ActorContext actor, string name, string value) =>
        _lease.SetResponseHeader(actor, _generation, name, value, sourceValidation: true);

    /// <summary>Starts native async response I/O; never blocks the actor carrier.</summary>
    public void Respond(ActorContext actor, int status, string contentType, string body) =>
        _lease.Respond(actor, _generation, status, contentType, body);

    internal void RespondBytes(ActorContext actor, int status, string contentType, IEnumerable<long> values) =>
        _lease.RespondBytes(actor, _generation, status, contentType, values);

    internal CancellationToken SourceCancellation => _lease.SourceCancellation;
    internal string SourceTiming(ActorContext actor) => _lease.ServerTiming(actor, _generation);
    internal long MoveToClaimNs(ActorContext actor) => _lease.MoveToClaimNs(actor, _generation);
    internal Task StartStream(ActorContext actor, int status, string contentType) =>
        _lease.StartStream(actor, _generation, status, contentType);
    internal Task WriteChunk(ActorContext actor, byte[] body) =>
        _lease.WriteChunk(actor, _generation, body);
    internal Task FinishStream(ActorContext actor) => _lease.FinishStream(actor, _generation);
    internal long[] ReadChunk(ActorContext actor, int maximum) =>
        _lease.ReadChunk(actor, _generation, maximum);
    internal void Abort(ActorContext actor) => _lease.Abort(actor, _generation);
    internal InboundRequest TakeInbound(ActorContext actor, long maximum) => _lease.TakeInbound(actor, _generation, maximum);
    internal Task Relay(ActorContext actor, int status, string? contentType, SourceHttpClientHost.Lease origin,
        long maximum, Action respondable) => _lease.Relay(actor, _generation, status, contentType, origin, maximum, respondable);
    internal Task Tunnel(ActorContext actor, int port, int idle, Action respondable) =>
        _lease.Tunnel(actor, _generation, port, idle, respondable);

    internal void StageUnaryResponse(ActorContext actor, ActorHttpResponse response) =>
        _lease.StageUnaryResponse(actor, _generation, response);

    internal SourceHttpMetadata SourceMetadata(ActorContext actor) =>
        _lease.ReadSourceMetadata(actor, _generation);
    internal Task SourceResponseCompletion => _lease.Completion;
    internal void RetireSourceBody(ActorContext actor) => _lease.RetireSourceBody(actor, _generation);
    internal void ScheduleSourceTimer(ActorContext actor, long milliseconds, Action<ActorContext> continuation) =>
        _lease.ScheduleSourceTimer(actor, _generation, milliseconds, continuation);
    internal void BindSourceTask(ActorContext actor, Task task, SourceHttpMail mail) =>
        _lease.BindSourceTask(actor, _generation, task, mail);
    internal void ScheduleSourceAwait(ActorContext actor, Task task, Action<ActorContext> continuation) =>
        _lease.ScheduleSourceAwait(actor, _generation, task, continuation);
    internal void ScheduleSourceCooperate(ActorContext actor, Action<ActorContext> continuation) =>
        _lease.ScheduleSourceCooperate(actor, _generation, continuation);
    internal void ValidateSourceOwner(ActorContext actor) =>
        _lease.Read(actor, _generation, _ => true);
}

/// <summary>How long one exchange may take. A host copy can prolong it.</summary>
internal sealed class RequestDeadline
{
    private readonly CancellationTokenSource _timeout;
    internal long At { get; }

    internal RequestDeadline(CancellationTokenSource timeout, TimeSpan length)
    {
        _timeout = timeout;
        At = Environment.TickCount64 + (long)length.TotalMilliseconds;
        timeout.CancelAfter(length);
    }

    /// <summary>Gives the actor this long after the deadline, or after now if that is later.</summary>
    internal void Extend(int milliseconds)
    {
        long left = Math.Max(0, At - Environment.TickCount64) + milliseconds;
        _timeout.CancelAfter(TimeSpan.FromMilliseconds(left));
    }

    internal void Suspend() => _timeout.CancelAfter(Timeout.InfiniteTimeSpan);
}

internal sealed class HttpExchangeLease
{
    private const int MaxResponseHeaders = 32;
    private const int MaxResponseHeaderBytes = 8192;
    private static readonly HashSet<string> TransportHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Connection", "Content-Length", "Content-Type", "Keep-Alive",
        "Proxy-Connection", "TE", "Trailer", "Transfer-Encoding", "Upgrade"
    };
    private readonly object _gate = new();
    private CarrierHttpConnection? _http;
    private readonly ActorRuntime _runtime;
    private readonly HostContinuationScheduler _scheduler;
    private CancellationToken _cancellation;
    private CancellationTokenSource? _sourceRevocation;
    private bool _sourceRevoked;
    private readonly int _maxResponseBytes;
    private readonly SourceHttpMetadata? _sourceMetadata;
    private ISourceReceiveControl? _sourceReceive;
    private readonly Dictionary<string, string> _responseHeaders = new(StringComparer.OrdinalIgnoreCase);
    private readonly TaskCompletionSource _completion = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource<bool> _transportReady;
    private ActorRef _owner;
    private ulong _generation = 1;
    private bool _claimed;
    private int _retainsAdmissionAfterResponse;
    private bool _pending;
    private bool _streaming, _streamBusy, _streamFinished;
    private int _streamStatus, _streamBytes, _bodyOffset;
    private readonly long _acceptedAt = Stopwatch.GetTimestamp();
    private long _admittedAt, _claimedAt;
    private bool _closed;
    private Task? _physicalOperation;
    private byte[] _transitBody;
    // Owns the body once a proxy has asked for it, because a send outlives a retired exchange.
    private InboundRequest? _inbound;
    private ActorArenaHandle? _body;
    private readonly RequestDeadline? _deadline;

    internal HttpExchangeLease(ActorRuntime runtime, HostContinuationScheduler scheduler, CarrierHttpConnection http, byte[] body, int maxResponseBytes,
        CancellationToken cancellation, TaskCompletionSource<bool> transportReady, SourceHttpMetadata? sourceMetadata = null,
        RequestDeadline? deadline = null)
    {
        _deadline = deadline;
        _runtime = runtime; _scheduler = scheduler; _http = http; _transitBody = body;
        _maxResponseBytes = maxResponseBytes; _cancellation = cancellation; _sourceMetadata = sourceMetadata;
        _transportReady = transportReady;
        RequestId = sourceMetadata?.RequestId ?? HostTokens.Next().ToString("D");
        if (sourceMetadata is not null)
            foreach (var (name, value) in sourceMetadata.ResponseHeaders)
                ValidateResponseHeader(_responseHeaders, name, value);
    }
    internal Task Completion => _completion.Task;
    // A client may already have received the final bytes while the carrier
    // still needs to publish the write completion and retire the owning actor.
    // This is only a reason to wait briefly for an actual permit; it grants
    // no new admission or authority and never releases the actor early.
    internal bool MayRetireResponse => Volatile.Read(ref _retainsAdmissionAfterResponse) == 0 &&
        (_completion.Task.IsCompletedSuccessfully || Volatile.Read(ref _http)?.HasStarted == true);
    internal void RetainAdmissionAfterResponse() => Volatile.Write(ref _retainsAdmissionAfterResponse, 1);
    internal string RequestId { get; }
    internal Task OwnerTermination { get; private set; } = Task.CompletedTask;
    /// <summary>The version that answers, if the program can be deployed to.</summary>
    internal SourceHttpVersion? SourceVersion;
    /// <summary>The status that the actor answered with, or 0.</summary>
    internal int ResponseStatus { get; private set; }
    internal void Fail(Exception failure) => _completion.TrySetException(failure);
    internal bool ResponseBelongsToInitialOwner(ActorRef actor)
    {
        lock (_gate) return _owner == actor && _generation == 1;
    }

    internal Task StopOwner()
    {
        lock (_gate)
        {
            if (_owner.Id != 0)
            {
                try { _runtime.Stop(_owner); }
                catch (InvalidOperationException) { }
            }
            return OwnerTermination;
        }
    }

    internal HttpExchangeTicket Admit(ActorRef destination)
    {
        lock (_gate)
        {
            if (_owner.Id != 0 || destination.Id == 0) throw new InvalidOperationException("Exchange already admitted or invalid actor");
            OwnerTermination = _runtime.ObserveTermination(destination);
            _owner = destination;
            _admittedAt = Stopwatch.GetTimestamp();
            return new HttpExchangeTicket(this, _generation, destination);
        }
    }

    internal ActorHttpExchange Claim(ActorContext actor, HttpExchangeTicket ticket)
    {
        actor.ValidateActiveTurn();
        lock (_gate)
        {
            if (_closed || _sourceRevoked || !ReferenceEquals(ticket.Lease, this) || ticket.Consumed ||
                _claimed || ticket.Generation != _generation || ticket.Owner != actor.Self || _owner != actor.Self)
                throw new InvalidOperationException("Stale, foreign or consumed HTTP transfer");
            // Publish claim only after actor-owned allocation succeeds. A
            // source actor may only pass the body on, so its copy waits
            // until the guest reads some of it.
            if (_sourceMetadata is null) OwnBody(actor);
            ticket.Consumed = true;
            _claimed = true;
            _claimedAt = Stopwatch.GetTimestamp();
            return new ActorHttpExchange(this, _generation);
        }
    }

    // Caller holds _gate.
    private void OwnBody(ActorContext actor)
    {
        ReadOnlyMemory<byte> bytes = _inbound?.Body ?? _transitBody;
        if (_body is not null || bytes.Length == 0) return;
        _body = actor.AllocatePersistent(bytes.Length);
        actor.Write(_body, 0, bytes.Span);
        CryptographicOperations.ZeroMemory(_transitBody);
        _transitBody = [];
    }

    private void RequireOwner(ActorContext actor, ulong generation)
    {
        actor.ValidateActiveTurn();
        if (_closed || _sourceRevoked || !_claimed || _generation != generation || _owner != actor.Self)
            throw new InvalidOperationException("Stale or foreign HTTP exchange owner");
        _cancellation.ThrowIfCancellationRequested();
    }

    internal T Read<T>(ActorContext actor, ulong generation, Func<CarrierHttpConnection, T> read)
    {
        lock (_gate) { RequireOwner(actor, generation); return read(_http!); }
    }

    internal void BindSourceReceive(ISourceReceiveControl receive)
    {
        lock (_gate)
        {
            if (_sourceReceive is not null || _owner.Id == 0 || _claimed)
                throw new InvalidOperationException("HTTP invocation already bound");
            _sourceReceive = receive;
            _sourceRevocation = CancellationTokenSource.CreateLinkedTokenSource(_cancellation);
            _cancellation = _sourceRevocation.Token;
        }
    }

    internal void RevokeSourceReceive()
    {
        CancellationTokenSource? source;
        lock (_gate)
        {
            if (_sourceRevoked) return;
            _sourceRevoked = true;
            source = _sourceRevocation;
        }
        try { source?.Cancel(); }
        catch (ObjectDisposedException) { }
    }

    internal void BindSourceTask(ActorContext actor, ulong generation, Task task, SourceHttpMail mail)
    {
        ISourceReceiveControl control;
        lock (_gate)
        {
            RequireOwner(actor, generation);
            control = _sourceReceive ?? throw new InvalidOperationException("Source logical receive is unbound");
        }
        control.BindTask(task, mail);
    }

    internal void ScheduleSourceAwait(ActorContext actor, ulong generation, Task task,
        Action<ActorContext> continuation)
    {
        ISourceReceiveControl control;
        lock (_gate)
        {
            RequireOwner(actor, generation);
            control = _sourceReceive ?? throw new InvalidOperationException("Source logical receive is unbound");
        }
        control.ScheduleAwait(actor, task, continuation);
    }

    internal void ScheduleSourceCooperate(ActorContext actor, ulong generation, Action<ActorContext> continuation)
    {
        ISourceReceiveControl control;
        lock (_gate)
        {
            RequireOwner(actor, generation);
            control = _sourceReceive ?? throw new InvalidOperationException("Source logical receive is unbound");
        }
        control.ScheduleCooperate(actor, continuation);
    }

    internal CancellationToken SourceCancellation => _cancellation;

    internal void ScheduleSourceTimer(ActorContext actor, ulong generation, long milliseconds,
        Action<ActorContext> continuation)
    {
        ISourceReceiveControl control;
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("Response already pending");
            control = _sourceReceive ??
                throw new InvalidOperationException("Timed source receive requires pooled invocation admission");
        }
        control.ScheduleTimer(actor, milliseconds, continuation);
    }

    internal SourceHttpMetadata ReadSourceMetadata(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            return _sourceMetadata ?? throw new InvalidOperationException("Source HTTP metadata unavailable");
        }
    }

    internal void RetireSourceBody(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);

            if (_body is not null)
            {
                actor.ReleasePersistent(_body);
                _body = null;
            }
            CryptographicOperations.ZeroMemory(_transitBody);
            _transitBody = [];
        }
    }

    internal int BodyLength(ActorContext actor, ulong generation)
    {
        lock (_gate) { RequireOwner(actor, generation); return _body?.Length ?? _inbound?.Body.Length ?? _transitBody.Length; }
    }

    internal void CopyBody(ActorContext actor, ulong generation, Span<byte> destination)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            OwnBody(actor);
            if (destination.Length != (_body?.Length ?? 0)) throw new ArgumentException("Body destination length mismatch");
            if (_body is not null) actor.Read(_body, 0, destination);
        }
    }

    internal HttpExchangeTicket Move(ActorContext actor, ulong generation, ActorRef destination)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending || destination.Id == 0 || destination == actor.Self || _generation == ulong.MaxValue)
                throw new InvalidOperationException("HTTP transfer not admissible");
            Task targetTermination = _runtime.ObserveTermination(destination);
            if (_body is not null)
            {
                byte[] transit = new byte[_body.Length];
                actor.Read(_body, 0, transit);
                actor.ReleasePersistent(_body);
                _body = null;
                _transitBody = transit;
            }
            _claimed = false;
            _owner = destination;
            OwnerTermination = targetTermination;
            _generation++;
            return new HttpExchangeTicket(this, _generation, destination);
        }
    }

    internal void Respond(ActorContext actor, ulong generation, int status, string contentType, string body)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            ValidateResponse(status, contentType, body);
            // Admit the lifetime pin before copying the response or committing
            // the exchange. A quota denial leaves the response retryable.
            var pin = actor.PinLifetime();
            byte[]? bytes = null;
            try
            {
                bytes = Encoding.UTF8.GetBytes(body);
                _physicalOperation = _scheduler.Run(() => WritePinnedResponseAsync(status, contentType, bytes, pin));
                _pending = true;
                ResponseStatus = status;
            }
            catch
            {
                if (bytes is not null) CryptographicOperations.ZeroMemory(bytes);
                pin.Dispose();
                throw;
            }
        }
    }

    internal void RespondBytes(ActorContext actor, ulong generation, int status, string contentType, IEnumerable<long> values)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            ValidateResponse(status, contentType, "");
            var pin = actor.PinLifetime();
            byte[]? bytes = null;
            try
            {
                if (!values.TryGetNonEnumeratedCount(out int count) || count > _maxResponseBytes)
                    throw GuestResults.Throw(new GuestError("ResourceLimitError", "HTTP response byte quota exceeded"));
                bytes = new byte[count];
                int offset = 0;
                foreach (long value in values)
                {
                    if (value is < 0 or > 255) throw GuestResults.Throw(new GuestError("HttpError", "Invalid response octet"));
                    bytes[offset++] = (byte)value;
                }
                _physicalOperation = _scheduler.Run(() => WritePinnedResponseAsync(status, contentType, bytes, pin, guestErrors: true));
                _pending = true;
                ResponseStatus = status;
            }
            catch
            {
                if (bytes is not null) CryptographicOperations.ZeroMemory(bytes);
                pin.Dispose();
                throw;
            }
        }
    }

    private void ValidateResponse(int status, string contentType, string body)
    {
        if (status is < 200 or > 599 || string.IsNullOrWhiteSpace(contentType) ||
            contentType.AsSpan().ContainsAnyExceptInRange(' ', '~'))
            throw new ArgumentException("Invalid HTTP response metadata");
        if (Encoding.UTF8.GetByteCount(body) > _maxResponseBytes)
            throw new ArgumentOutOfRangeException(nameof(body), "HTTP response body limit exceeded");
    }

    internal void StageUnaryResponse(ActorContext actor, ulong generation, ActorHttpResponse response)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            ValidateResponse(response.Status, response.ContentType, response.Body);
            var pin = actor.PinLifetime();
            byte[]? bytes = null;
            try
            {
                bytes = Encoding.UTF8.GetBytes(response.Body);
                byte[] ownedBody = bytes;
                actor.StageHostReply(
                    commit: () =>
                    {
                        lock (_gate)
                        {
                            if (_closed || _generation != generation || _owner != actor.Self)
                                throw new InvalidOperationException("Unary reply owner retired");
                            _cancellation.ThrowIfCancellationRequested();
                            _physicalOperation = _scheduler.Run(() =>
                                WritePinnedResponseAsync(response.Status, response.ContentType, ownedBody, pin));
                        }
                    },
                    discard: () =>
                    {
                        CryptographicOperations.ZeroMemory(ownedBody);
                        pin.Dispose();
                        _completion.TrySetException(new InvalidOperationException("Unary receive did not complete successfully"));
                    });
                _pending = true;
                ResponseStatus = response.Status;
            }
            catch
            {
                if (bytes is not null) CryptographicOperations.ZeroMemory(bytes);
                pin.Dispose();
                throw;
            }
        }
    }

    internal long MoveToClaimNs(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            return checked((long)((Int128)(_claimedAt - _admittedAt) * 1_000_000_000 / Stopwatch.Frequency));
        }
    }

    internal string ServerTiming(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            string startup = Stopwatch.GetElapsedTime(_acceptedAt, _claimedAt).TotalMilliseconds
                .ToString("F4", CultureInfo.InvariantCulture);
            string transfer = Stopwatch.GetElapsedTime(_admittedAt, _claimedAt).TotalMilliseconds
                .ToString("F4", CultureInfo.InvariantCulture);
            return $"actor-startup;dur={startup}, move-to-claim;dur={transfer}";
        }
    }

    internal long[] ReadChunk(ActorContext actor, ulong generation, int maximum)
    {
        if (maximum is < 1 or > 65_536) throw new ArgumentOutOfRangeException(nameof(maximum));
        lock (_gate)
        {
            RequireOwner(actor, generation);
            OwnBody(actor);
            int count = Math.Min(maximum, (_body?.Length ?? 0) - _bodyOffset);
            if (count == 0) return [];
            byte[] bytes = new byte[count];
            try
            {
                actor.Read(_body!, _bodyOffset, bytes);
                _bodyOffset += count;
                return Array.ConvertAll(bytes, value => (long)value);
            }
            finally { CryptographicOperations.ZeroMemory(bytes); }
        }
    }

    internal Task StartStream(ActorContext actor, ulong generation, int status, string contentType)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            ValidateResponse(status, contentType, "");
            _streamStatus = status;
            Task operation = ScheduleStreamOperation(actor,
                () => _http!.StartChunkedAsync(status, contentType, _responseHeaders, _cancellation));
            _streaming = true;
            _pending = true;
            ResponseStatus = status;
            return operation;
        }
    }

    internal Task WriteChunk(ActorContext actor, ulong generation, byte[] body)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (!_streaming || _streamBusy || _streamFinished)
                throw new InvalidOperationException("Streaming response is not writable");
            if (body.Length > _maxResponseBytes - _streamBytes)
                throw new ArgumentOutOfRangeException(nameof(body), "HTTP stream response byte limit exceeded");
            byte[] owned = body.ToArray();
            try
            {
                Task operation = ScheduleStreamOperation(actor, async () =>
                {
                    try { await _http!.WriteChunkAsync(owned, _streamStatus, _cancellation); }
                    finally { CryptographicOperations.ZeroMemory(owned); }
                });
                _streamBytes += owned.Length;
                return operation;
            }
            catch { CryptographicOperations.ZeroMemory(owned); throw; }
        }
    }

    internal Task FinishStream(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (!_streaming || _streamBusy || _streamFinished)
                throw new InvalidOperationException("Streaming response cannot finish");
            Task operation = ScheduleStreamOperation(actor,
                () => _http!.FinishChunkedAsync(_streamStatus, _cancellation), terminal: true);
            _streamFinished = true;
            return operation;
        }
    }

    private Task ScheduleStreamOperation(ActorContext actor, Func<Task> operation, bool terminal = false)
    {
        var pin = actor.PinLifetime();
        try
        {
            _streamBusy = true;
            Task physical = _scheduler.Run(async () =>
            {
                Exception? failure = null;
                try { await operation(); }
                catch (Exception error) { failure = error; }
                finally
                {
                    pin.Dispose();
                    lock (_gate) _streamBusy = false;
                }
                if (failure is not null)
                {
                    _completion.TrySetException(failure);
                    throw failure;
                }
                if (terminal) CompletePhysicalResponse();
            });
            _physicalOperation = physical;
            return physical;
        }
        catch
        {
            _streamBusy = false;
            pin.Dispose();
            throw;
        }
    }

    /// <summary>What a proxy sends on. The body goes to one origin only, so
    /// that no request is ever repeated.</summary>
    internal InboundRequest TakeInbound(ActorContext actor, ulong generation, long maximum)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_inbound is { Sent: true }) throw GuestResults.Throw(new GuestError("HttpError", "HTTP request body was already sent to an origin"));
            int length = (_inbound?.Body.Length ?? _body?.Length ?? _transitBody.Length) - (_inbound is null ? _bodyOffset : 0);
            if (length > maximum) throw GuestResults.Throw(new GuestError("ResourceLimitError", "HTTP request body exceeds quota"));
            if (_inbound is not null) return _inbound;
            byte[] body = _transitBody;
            _transitBody = [];
            if (_body is not null)
            {
                body = new byte[length];
                if (length != 0) actor.Read(_body, _bodyOffset, body);
            }
            return _inbound = new InboundRequest(_http!.Fields, body, _http.BodyChunked, _http.BodyDeclared, Deadline);
        }
    }

    private long Deadline => _deadline?.At ?? long.MaxValue;

    internal Task Relay(ActorContext actor, ulong generation, int status, string? contentType,
        SourceHttpClientHost.Lease origin, long maximum, Action respondable)
    {
        if (contentType is not null) ValidateResponse(status, contentType, "");
        return ScheduleTransfer(actor, generation, status, respondable, commit =>
            origin.RelayAsync(_http!, status, contentType, _responseHeaders, maximum, Deadline, _cancellation, () =>
            {
                // The copy has its own deadline, and ends before the exchange does.
                _deadline?.Extend(5000);
                commit();
            }));
    }

    internal Task Tunnel(ActorContext actor, ulong generation, int port, int idle, Action respondable) =>
        ScheduleTransfer(actor, generation, 200, respondable, async commit =>
        {
            SocketReadinessReactor reactor = _runtime.SharedSocketReactor!.Local;
            using var origin = new System.Net.Sockets.Socket(System.Net.Sockets.AddressFamily.InterNetwork,
                System.Net.Sockets.SocketType.Stream, System.Net.Sockets.ProtocolType.Tcp) { Blocking = false, NoDelay = true };
            long patience = Math.Min(Deadline - Environment.TickCount64, int.MaxValue);
            await HttpTunnel.ConnectAsync(reactor, origin, port, Environment.TickCount64 + patience - Math.Clamp(patience / 10, 1, 250), _cancellation);
            // From here on only silence ends it.
            _deadline?.Suspend();
            commit();
            _http!.CommitTransfer();
            _http.ForceClose();
            try { await HttpTunnel.RunAsync(reactor, _http, origin, idle, _cancellation); }
            finally { _deadline?.Extend(5000); }
        });

    /// <summary>Runs a host copy that writes the whole response itself. If it fails
    /// before <c>commit</c> the exchange can still be answered. If it fails later,
    /// the client connection ends where it is, so that the response cannot look
    /// complete. Either way only this exchange fails, not its actor, which may
    /// have other requests.</summary>
    private Task ScheduleTransfer(ActorContext actor, ulong generation, int status, Action respondable, Func<Action, Task> transfer)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            var pin = actor.PinLifetime();
            var result = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            try
            {
                _physicalOperation = _scheduler.Run(async () =>
                {
                    Exception? failure = null;
                    bool committed = false;
                    try { await transfer(() => committed = true); }
                    catch (Exception error) { failure = error; }
                    finally { pin.Dispose(); }
                    if (failure is null)
                    {
                        CompletePhysicalResponse();
                        result.TrySetResult();
                        return;
                    }
                    if (committed)
                    {
                        _http!.ForceClose();
                        if (_completion.TrySetResult()) _transportReady.TrySetResult(false);
                    }
                    else
                    {
                        lock (_gate) { _pending = false; ResponseStatus = 0; }
                        respondable();
                    }
                    result.TrySetException(failure is IOException or System.Net.Sockets.SocketException
                        ? GuestResults.Throw(new GuestError("HttpError", failure.Message)) : failure);
                });
                _pending = true;
                ResponseStatus = status;
                return result.Task;
            }
            catch
            {
                pin.Dispose();
                throw;
            }
        }
    }

    internal void Abort(ActorContext actor, ulong generation)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            _completion.TrySetException(new IOException("HTTP exchange aborted by source actor"));
        }
    }

    internal void SetResponseHeader(ActorContext actor, ulong generation, string name, string value,
        bool sourceValidation = false)
    {
        lock (_gate)
        {
            RequireOwner(actor, generation);
            if (_pending) throw new InvalidOperationException("HTTP response already started");
            ValidateResponseHeader(_responseHeaders, name, value, sourceValidation);
        }
    }

    internal static void ValidateResponseHeader(Dictionary<string, string> headers, string name, string value,
        bool sourceValidation = false)
    {
        ArgumentNullException.ThrowIfNull(name);
        ArgumentNullException.ThrowIfNull(value);
        if (name.Length is < 1 or > 128 || name.Any(c => !IsHeaderNameCharacter(c)) ||
            TransportHeaders.Contains(name))
            throw sourceValidation
                ? GuestResults.Throw(new GuestError("HttpError", "Invalid or transport-owned HTTP response header"))
                : new ArgumentException("Invalid or transport-owned HTTP response header");

        bool replaces = headers.TryGetValue(name, out string? previous);
        int oldSize = replaces ? name.Length + previous!.Length + 4 : 0;
        int responseHeaderBytes = headers.Sum(pair => pair.Key.Length + pair.Value.Length + 4);
        int remaining = MaxResponseHeaderBytes - responseHeaderBytes + oldSize;
        if ((!replaces && headers.Count == MaxResponseHeaders) ||
            value.Length > remaining - name.Length - 4)
            throw sourceValidation
                ? GuestResults.Throw(new GuestError("ResourceLimitError", "HTTP response header budget exceeded"))
                : new ArgumentOutOfRangeException(nameof(value), "HTTP response header budget exceeded");
        if (value.AsSpan().ContainsAnyExceptInRange(' ', '~'))
            throw sourceValidation
                ? GuestResults.Throw(new GuestError("HttpError", "Invalid HTTP response header value"))
                : new ArgumentException("Invalid HTTP response header value", nameof(value));
        headers[name] = value;
    }

    private static bool IsHeaderNameCharacter(char c) =>
        c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' ||
        "!#$%&'*+-.^_`|~".Contains(c);

    private async Task WriteResponseAsync(int status, string contentType, byte[] bytes)
    {
        try
        {
            await _http!.WriteResponseAsync(status, contentType, bytes, _responseHeaders, _cancellation);
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }

    private async Task WritePinnedResponseAsync(int status, string contentType, byte[] bytes,
        ActorArenaLifetimePin pin, bool guestErrors = false)
    {
        Exception? failure = null;
        try { await WriteResponseAsync(status, contentType, bytes); }
        catch (Exception error) { failure = error; }
        finally { pin.Dispose(); }
        // Publish only after the physical write and pin retirement, on the
        // same shared carrier scheduler that executes transport work.
        if (failure is null) CompletePhysicalResponse();
        else _completion.TrySetException(guestErrors && failure is IOException
            ? GuestResults.Throw(new GuestError("HttpError", failure.Message)) : failure);
    }

    private void CompletePhysicalResponse()
    {
        // Only the physical writer can publish successful completion. It has
        // already finished writing and released its lifetime pin. Snapshot the
        // same exchange's reuse decision before notifying the actor and session.
        // If cancellation/failure won the completion race, DispatchAsync still
        // owns the final error path and transport decision.
        bool reusable = _http!.CanReuse;
        if (_completion.TrySetResult()) _transportReady.TrySetResult(reusable);
    }

    internal async Task CloseAsync()
    {
        Task physical;
        lock (_gate)
        {
            _closed = true;
            CryptographicOperations.ZeroMemory(_transitBody);
            _transitBody = [];
            physical = _physicalOperation ?? Task.CompletedTask;
        }
        try { await physical; }
        catch (Exception) when (_completion.Task.IsFaulted) { }
        CancellationTokenSource? source;
        lock (_gate)
        {
            _http = null;
            source = _sourceRevocation;
            _sourceRevocation = null;
        }
        source?.Dispose();
    }
}
