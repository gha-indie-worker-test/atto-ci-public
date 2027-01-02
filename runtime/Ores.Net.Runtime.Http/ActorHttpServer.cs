using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;

namespace Ores.Net.Runtime.Http;

/// <summary>Compiler-bound handler slot; guest closures cannot populate this API.</summary>
public sealed record ActorHttpEndpoint(ActorKind Kind, Action<ActorContext, ActorHttpExchange> Handle)
{
    /// <summary>Optional continuation after a successful response from the initial owner.</summary>
    public Action<ActorContext, ActorRuntime>? AfterResponse { get; init; }
    /// <summary>Source self.end retires a reused handler after its successful response.</summary>
    public bool SourceEndsAfterResponse { get; init; }
    /// <summary>Optional compiled incarnation constructor. It executes on
    /// the owning actor's first physical turn and binds private state. An actor
    /// that changes its code gives its stored values, in the order of the new
    /// version's fields, and does not start again.</summary>
    public Func<object?[]?, ActorHttpEndpoint>? CreateSourceIncarnation { get; init; }
    /// <summary>The values of an incarnation's state fields, in their order.</summary>
    public Func<object?[]>? SourceState { get; init; }
    /// <summary>The name of the compiled actor.</summary>
    public string? SourceName { get; init; }
    public bool SourceSerial { get; init; }
    public bool SourceGeneralAsync { get; init; }

    /// <summary>A typed unary receive exposes request reads but no explicit
    /// reply or claim operation. The return is staged for successful turn exit.</summary>
    public static ActorHttpEndpoint Unary(ActorKind kind,
        Func<ActorContext, ActorHttpRequest, ActorHttpResponse> receive)
    {
        ArgumentNullException.ThrowIfNull(receive);
        return new ActorHttpEndpoint(kind, (actor, exchange) =>
        {
            ActorHttpResponse response = receive(actor, new ActorHttpRequest(exchange));
            ArgumentNullException.ThrowIfNull(response);
            exchange.StageUnaryResponse(actor, response);
        })
        {
            AfterResponse = static (actor, runtime) => runtime.Stop(actor.Self)
        };
    }
}

public sealed class ActorHttpServerOptions
{
    public IPAddress Address { get; init; } = IPAddress.Loopback;
    public int Port { get; init; }
    public int MaxRequests { get; init; } = 128;
    public int MaxBodyBytes { get; init; } = 1024 * 1024;
    public int MaxResponseBytes { get; init; } = 1024 * 1024;
    /// <summary>Also admit absolute-form targets, and authority-form for CONNECT.</summary>
    public bool Proxy { get; init; }
    public TimeSpan RequestTimeout { get; init; } = TimeSpan.FromSeconds(30);
    // Explicit capability admission: neither a TCP HTTP listener nor an
    // HTTP actor ticket currently grants an Oreslang guest WebSocket socket.
    public bool EnableWebSocketUpgrade { get; init; }
    public bool EnableLiveViewUpdates { get; init; }

    internal void Validate()
    {
        if (EnableWebSocketUpgrade || EnableLiveViewUpdates)
            throw new NotSupportedException(
                "Oreslang .NET WebSocket/LiveView actor guest transport is not implemented");
        if (Port is < 0 or > 65535 || MaxRequests is < 1 or > 65536 ||
            MaxBodyBytes is < 0 or > 16 * 1024 * 1024 ||
            MaxResponseBytes is < 0 or > 16 * 1024 * 1024 ||
            RequestTimeout < TimeSpan.FromMilliseconds(1) || RequestTimeout > TimeSpan.FromMinutes(10))
            throw new ArgumentOutOfRangeException(nameof(ActorHttpServerOptions));
        ArgumentNullException.ThrowIfNull(Address);
    }
}

/// <summary>
/// Native-AOT-compatible asynchronous HTTP transport. Compiled Spin supplies
/// routing; this host provider does not replace the Oreslang source frontend.
/// </summary>
public sealed class ActorHttpServer : IAsyncDisposable
{
    private readonly Socket _listener;
    private readonly SocketReadinessReactor _reactor;
    private readonly HostContinuationScheduler _scheduler;
    private readonly ActorRuntime _actors;
    private readonly ActorHttpServerOptions _options;
    private readonly Func<string, string, ActorHttpEndpoint>? _resolve;
    private readonly Action<SourceHttpExchange>? _publishSource;
    private readonly SourceStdout? _sourceStdout;
    private readonly SourceHttpClientHost? _sourceClient;
    private long _accepted, _rejected, _completed, _retirementAdmissionWaits;
    private int _active, _peakActive;
    private readonly SemaphoreSlim _admission;
    private readonly SemaphoreSlim _connections;
    private readonly SemaphoreSlim _retirementWaitSlots;
    private readonly int _retirementWaitCapacity;
    private int _peakRetirementWaiters;
    private readonly SemaphoreSlim _rejections = new(16, 16);
    private readonly CancellationTokenSource _stopping = new();
    private readonly object _stopGate = new();
    private Task? _stopTask;
    private Task _acceptLoop = Task.CompletedTask;
    private readonly object _retirementGate = new();
    private sealed class Session
    {
        internal Task Completion = Task.CompletedTask;
    }

    private readonly HashSet<Session> _retirements = [];
    private readonly Dictionary<CarrierHttpConnection, HttpExchangeLease?> _requestAdmissions = [];
    private static readonly TimeSpan RetirementAdmissionGrace = TimeSpan.FromMilliseconds(50);
    private Exception? _retirementFailure;
    private readonly HashSet<SourceHttpHandler> _sourcePools = [];

    private ActorHttpServer(ActorRuntime actors, ActorHttpServerOptions options,
        Func<string, string, ActorHttpEndpoint>? resolve, Action<SourceHttpExchange>? publishSource = null, SourceStdout? sourceStdout = null, SourceHttpClientHost? sourceClient = null)
    {
        _actors = actors; _options = options; _resolve = resolve; _publishSource = publishSource; _sourceStdout = sourceStdout; _sourceClient = sourceClient;
        _reactor = actors.SharedSocketReactor ??
            throw new InvalidOperationException("HTTP transport requires a socket reactor on the actor runtime's shared carrier pool");
        // One outstanding accept, one request task, its response completion
        // and observation/retirement continuations per admitted connection.
        // Reserve before binding so accepted operations can always retire.
        _scheduler = actors.CreateHostContinuationScheduler(4 * (options.MaxRequests + 16) + 8);
        _admission = new SemaphoreSlim(options.MaxRequests, options.MaxRequests);
        _retirementWaitCapacity = Math.Min(options.MaxRequests, 16);
        _retirementWaitSlots = new SemaphoreSlim(_retirementWaitCapacity, _retirementWaitCapacity);
        int connections = Math.Min(4095, checked(options.MaxRequests * 2 + 16));
        _connections = new SemaphoreSlim(connections, connections);
        _listener = new Socket(options.Address.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
        try
        {
            _listener.Blocking = false;
            _listener.Bind(new IPEndPoint(options.Address, options.Port));
            _listener.Listen(Math.Min(options.MaxRequests, 512));
            var local = (IPEndPoint)_listener.LocalEndPoint!;
            Address = new UriBuilder("http", local.Address.ToString(), local.Port).Uri;
        }
        catch
        {
            _listener.Dispose(); _admission.Dispose(); _retirementWaitSlots.Dispose(); _connections.Dispose(); _rejections.Dispose(); _stopping.Dispose(); _scheduler.Dispose();
            throw;
        }
    }

    public Uri Address { get; }
    public int ActiveRequests => _options.MaxRequests - _admission.CurrentCount;
    public long Accepted => Interlocked.Read(ref _accepted);
    public long Rejected => Interlocked.Read(ref _rejected);
    public long Completed => Interlocked.Read(ref _completed);
    public long RetirementAdmissionWaits => Interlocked.Read(ref _retirementAdmissionWaits);
    public int RetirementAdmissionWaiters => _retirementWaitCapacity - _retirementWaitSlots.CurrentCount;
    public int PeakRetirementAdmissionWaiters => Volatile.Read(ref _peakRetirementWaiters);
    public int PeakActive => Volatile.Read(ref _peakActive);

    private async Task<bool> TryAdmissionAsync()
    {
        bool admitted = await _admission.WaitAsync(0);
        if (!admitted)
        {
            bool responseRetiring;
            lock (_retirementGate) responseRetiring = _requestAdmissions.Any(entry =>
                entry.Value?.MayRetireResponse ?? entry.Key.HasStarted);
            // Genuine live overload stays immediate. A response already
            // committed to transport can still be unwinding its actor turn:
            // allow one bounded scheduler wait for the same physical permit.
            admitted = responseRetiring ? await WaitForRetirementAdmissionAsync() : await _admission.WaitAsync(0);
            if (!admitted)
            {
                Interlocked.Increment(ref _rejected);
                return false;
            }
        }
        Interlocked.Increment(ref _accepted);
        int active = Interlocked.Increment(ref _active);
        int previous = Volatile.Read(ref _peakActive);
        while (active > previous)
        {
            int observed = Interlocked.CompareExchange(ref _peakActive, active, previous);
            if (observed == previous) break;
            previous = observed;
        }
        return true;
    }

    private async Task<bool> WaitForRetirementAdmissionAsync()
    {
        // At most min(MaxRequests, 16) existing connections can hold this
        // short wait, and each retains its existing connection admission.
        // Refuse before allocating a timer or cancellation registration.
        if (!await _retirementWaitSlots.WaitAsync(0)) return await _admission.WaitAsync(0);
        int active = RetirementAdmissionWaiters;
        int previous = Volatile.Read(ref _peakRetirementWaiters);
        while (active > previous)
        {
            int observed = Interlocked.CompareExchange(ref _peakRetirementWaiters, active, previous);
            if (observed == previous) break;
            previous = observed;
        }
        try
        {
            using var waiting = CancellationTokenSource.CreateLinkedTokenSource(_stopping.Token);
            SocketReadinessReactor.Watch? deadline = _reactor.TryTimer(RetirementAdmissionGrace, outcome =>
            {
                // The waiter's continuation is admitted to the same carrier
                // scheduler. The readiness callback itself runs no guest code.
                if (outcome == SocketReadiness.Cancelled) return;
                try { waiting.Cancel(); }
                catch (ObjectDisposedException) { }
            });
            if (deadline is null) return await _admission.WaitAsync(0);
            Interlocked.Increment(ref _retirementAdmissionWaits);
            try
            {
                await _admission.WaitAsync(waiting.Token);
                return true;
            }
            catch (OperationCanceledException) when (waiting.IsCancellationRequested) { return false; }
            finally { _reactor.Cancel(deadline); }
        }
        finally { _retirementWaitSlots.Release(); }
    }

    public static Task<ActorHttpServer> StartAsync(ActorRuntime actors,
        Func<string, string, ActorHttpEndpoint> resolve, ActorHttpServerOptions? options = null,
        CancellationToken cancellation = default)
    {
        ArgumentNullException.ThrowIfNull(actors);
        ArgumentNullException.ThrowIfNull(resolve);
        options ??= new ActorHttpServerOptions(); options.Validate();
        cancellation.ThrowIfCancellationRequested();
        var server = new ActorHttpServer(actors, options, resolve);
        server._acceptLoop = server._scheduler.Run(server.AcceptAsync);
        return Task.FromResult(server);
    }

    internal static ActorHttpServer StartSource(ActorRuntime actors,
        Action<SourceHttpExchange> publish, ActorHttpServerOptions options, SourceStdout stdout, SourceHttpClientHost? client)
    {
        ArgumentNullException.ThrowIfNull(actors);
        ArgumentNullException.ThrowIfNull(publish);
        options.Validate();
        var server = new ActorHttpServer(actors, options, null, publish, stdout, client);
        server._acceptLoop = server._scheduler.Run(server.AcceptAsync);
        return server;
    }

    private async Task AcceptAsync()
    {
        int failures = 0;
        while (!_stopping.IsCancellationRequested)
        {
            var ready = new TaskCompletionSource<(SocketReadiness State, Socket? Socket)>(
                TaskCreationOptions.RunContinuationsAsynchronously);
            var watch = _reactor.TryAccept(_listener, Timeout.InfiniteTimeSpan,
                (state, socket) => ready.TrySetResult((state, socket)));
            if (watch is null)
            {
                await AcceptBackoffAsync(++failures);
                continue;
            }
            using var registration = _stopping.Token.Register(() => _reactor.Cancel(watch));
            var accepted = await ready.Task;
            if (_stopping.IsCancellationRequested)
            {
                accepted.Socket?.Dispose();
                break;
            }
            if (accepted.State == SocketReadiness.Retry) continue;
            if (accepted.State is SocketReadiness.Closed or SocketReadiness.Cancelled)
                throw new IOException($"HTTP accept readiness ended: {accepted.State}");
            if (accepted.State != SocketReadiness.Ready || accepted.Socket is null)
            {
                // A client can exhaust descriptors or abort its handshake.
                // Neither may stop the listener for every later client.
                await AcceptBackoffAsync(++failures);
                continue;
            }
            failures = 0;
            try { accepted.Socket.NoDelay = true; }
            catch (SocketException) { accepted.Socket.Dispose(); continue; }
            var http = new CarrierHttpConnection(accepted.Socket, _actors.NextSocketReactor(), _options.Proxy);
            if (!await _connections.WaitAsync(0))
            {
                http.Dispose();
                continue;
            }
            bool admitted = await TryAdmissionAsync();
            if (admitted) http.MarkAdmitted();
            if (!admitted && !await _rejections.WaitAsync(0))
            {
                http.Dispose();
                _connections.Release();
                continue;
            }
            var session = new Session();
            lock (_retirementGate) _retirements.Add(session);
            session.Completion = RunSessionAsync(session, http, admitted);
        }
    }

    private async Task AcceptBackoffAsync(int failures)
    {
        // A failed reactor never reports readiness again. Retrying would leave
        // a listener that looks alive and accepts nobody.
        if (_reactor.Failure is { } failure)
            throw new IOException("HTTP accept readiness ended", failure);
        try
        {
            await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(1000, 5 << Math.Min(failures, 8))), _stopping.Token);
        }
        catch (OperationCanceledException) { }
    }

    private async Task RejectAsync(CarrierHttpConnection http)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(_stopping.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(1));
            // Consume the bounded header/body before sending the overload
            // response. Closing with unread request bytes can reset TCP before
            // the peer sees a correctly framed 503.
            try
            {
                byte[] discarded = await http.ReadRequestAsync(_options.MaxBodyBytes, timeout.Token);
                CryptographicOperations.ZeroMemory(discarded);
            }
            catch (HttpFramingException) { }
            await ErrorAsync(http, 503);
        }
        catch (IOException) { }
        catch (OperationCanceledException) { }
        finally { http.Dispose(); _rejections.Release(); }
    }

    private async Task ErrorAsync(CarrierHttpConnection http, int status, bool drain = false)
    {
        // Once an exchange has begun its response, physical completion
        // (or lack of it) owns the connection decision. A later logical
        // actor failure cannot revoke a new sequential exchange.
        if (http.HasStarted) return;
        http.ForceClose();
        if (_stopping.IsCancellationRequested) return;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(_stopping.Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(1));
        try
        {
            await http.WriteResponseAsync(status, "", ReadOnlyMemory<byte>.Empty,
                new Dictionary<string, string>(), timeout.Token);
            // Closing with unread request bytes resets the connection, which
            // can discard the response before the peer reads it.
            if (drain) await http.DrainRefusedRequestAsync(timeout.Token);
        }
        catch (IOException) { }
        catch (OperationCanceledException) { }
        catch (InvalidOperationException) when (http.HasStarted) { }
    }

    private async Task DispatchAsync(CarrierHttpConnection http, TaskCompletionSource<bool> transportReady)
    {
        var timeout = CancellationTokenSource.CreateLinkedTokenSource(_stopping.Token);
        var deadline = new RequestDeadline(timeout, _options.RequestTimeout);
        HttpExchangeLease? lease = null; ActorRef actor = default; byte[]? body = null;
        SourceHttpExchange? sourceExchange = null;
        SourceHttpHandler? sourceHandler = null;
        SourceHttpVersion? fresh = null;
        Task rootTermination = Task.CompletedTask;
        Task responseContinuation = Task.CompletedTask;
        lock (_retirementGate) _requestAdmissions.Add(http, null);
        try
        {
            body = await http.ReadRequestAsync(_options.MaxBodyBytes, timeout.Token);
            SourceHttpMetadata? metadata = null;
            ActorHttpEndpoint endpoint;
            if (_publishSource is not null)
            {
                metadata = new SourceHttpMetadata(http, _sourceStdout, _sourceClient);
                sourceExchange = new SourceHttpExchange(metadata, timeout.Token);
                _publishSource(sourceExchange);
                await sourceExchange.Selection.Until(timeout.Token);
                SourceHttpSelection selected = await sourceExchange.Selection;
                if (selected.Direct is { } direct)
                {
                    if (direct.Status is < 200 or > 599 || direct.ContentType.AsSpan().ContainsAnyExceptInRange(' ', '~') ||
                        System.Text.Encoding.UTF8.GetByteCount(direct.Body) > _options.MaxResponseBytes)
                        throw new ArgumentException("Invalid supervisor HTTP response");
                    byte[] response = System.Text.Encoding.UTF8.GetBytes(direct.Body);
                    try
                    {
                        await http.WriteResponseAsync(direct.Status, direct.ContentType, response,
                            metadata.ResponseHeaders, timeout.Token);
                        sourceExchange.CompleteDirect(null);
                        transportReady.TrySetResult(http.CanReuse);
                    }
                    finally { CryptographicOperations.ZeroMemory(response); }
                    return;
                }
                sourceHandler = selected.Handler ?? throw new InvalidOperationException("No source HTTP handler selected");
                endpoint = sourceHandler.Endpoint;
                if (sourceHandler.PoolSize != 0)
                    lock (_retirementGate) _sourcePools.Add(sourceHandler);
                else if (sourceHandler.Cohort is { } cohort)
                    endpoint = (fresh = cohort.EnterFresh()).Endpoint;
            }
            else endpoint = _resolve!(http.Method, http.Path);
            ArgumentNullException.ThrowIfNull(endpoint);
            ArgumentNullException.ThrowIfNull(endpoint.Handle);
            if (endpoint.Kind is not (ActorKind.Private or ActorKind.Shared))
                throw new ArgumentException("HTTP route requires a shared or isolated actor");
            lease = new HttpExchangeLease(_actors, _scheduler, http, body, _options.MaxResponseBytes, timeout.Token,
                transportReady, metadata, deadline) { SourceVersion = fresh };
            lock (_retirementGate) _requestAdmissions[http] = lease;
            body = null;
            if (sourceHandler?.PoolSize > 0)
            {
                await sourceHandler.GetPool(_actors, _scheduler, this).DispatchAsync(lease, timeout.Token);
                Answered(null);
                return;
            }
            if (sourceHandler is not null && endpoint.SourceGeneralAsync)
            {
                await using var single = new SourceHttpActorPool(_actors, _scheduler, sourceHandler, 1, ephemeral: true, fresh);
                await single.DispatchAsync(lease, timeout.Token);
                Answered(null);
                return;
            }
            HttpExchangeTicket? ticket = null;
            byte[]? responseTicket = endpoint.AfterResponse is null
                ? null : RandomNumberGenerator.GetBytes(16);
            bool dispatched = false, resumed = false;
            ActorHttpEndpoint? incarnation = null;
            actor = _actors.Spawn(endpoint.Kind, (context, mail) =>
            {
                if (dispatched)
                {
                    if (resumed || responseTicket is null || endpoint.AfterResponse is null ||
                        !mail.Span.SequenceEqual(responseTicket))
                        throw new InvalidOperationException("Invalid HTTP response continuation");
                    resumed = true;
                    _actors.RecordHttpActorWake(context);
                    (incarnation ?? endpoint).AfterResponse!(context, _actors);
                    return;
                }
                if (!mail.IsEmpty)
                    throw new InvalidOperationException("Invalid initial HTTP actor delivery");
                dispatched = true;
                try
                {
                    incarnation = endpoint.CreateSourceIncarnation?.Invoke(null) ?? endpoint;
                    incarnation.Handle(context, ActorHttpExchange.Claim(context, ticket!));
                }
                catch (Exception failure) { lease.Fail(failure); throw; }
            });
            sourceHandler?.RecordCreation();
            ticket = lease.Admit(actor);
            rootTermination = lease.OwnerTermination;
            _actors.PostHostMessage(actor);
            if (responseTicket is not null)
                responseContinuation = EnqueueResponseContinuationAsync(lease, actor, responseTicket, timeout.Token);
            await lease.Completion.Until(timeout.Token);
            Answered(null);
        }
        catch (HttpFramingException failure)
        {
            sourceExchange?.CompleteDirect(failure);
            await ErrorAsync(http, failure.Status, drain: true);
        }
        catch (EndOfStreamException failure) { http.ForceClose(); sourceExchange?.CompleteDirect(failure); }
        catch (OperationCanceledException failure)
        {
            Answered(failure);
            sourceExchange?.CompleteDirect(failure);
            await ErrorAsync(http, lease is null ? 408 : 504);
        }
        catch (Exception failure)
        {
            Answered(failure);
            sourceExchange?.CompleteDirect(failure);
            await ErrorAsync(http, 500);
        }
        finally
        {
            if (body is not null) CryptographicOperations.ZeroMemory(body);
            try
            {
                if (lease is not null)
                {
                    await lease.CloseAsync();
                    if (lease.Completion.IsFaulted) _ = lease.Completion.Exception;
                }
            }
            finally
            {
                // Error paths have finished their final physical write by
                // this point. The successful physical writer may already have
                // released the socket for a new exchange. Keep this request's
                // admission until both actor generations physically retire.
                transportReady.TrySetResult(http.CanReuse);
                fresh?.Leave();
                await RetireAsync(sourceHandler is not null && (sourceHandler.PoolSize > 0 ||
                    (fresh?.Endpoint ?? sourceHandler.Endpoint).SourceGeneralAsync) ? null : lease, actor,
                    rootTermination, responseContinuation, timeout, http);
            }
        }

        // For a canary. An answer below 500 is a good one. A client that left,
        // and a server that stops, say nothing about the code.
        void Answered(Exception? failure)
        {
            if (lease?.SourceVersion is not { } version || sourceHandler?.Cohort is not { } cohort) return;
            // An actor may stay after its answer until the deadline.
            Exception? first = lease.Completion.Exception?.InnerException ??
                (failure is OperationCanceledException && lease.Completion.IsCompletedSuccessfully ? null : failure);
            if (first is IOException or System.Net.Sockets.SocketException || _stopping.IsCancellationRequested) return;
            cohort.Answered(version, first is null && lease.ResponseStatus < 500);
        }
    }

    private async Task EnqueueResponseContinuationAsync(HttpExchangeLease lease,
        ActorRef actor, byte[] ticket, CancellationToken cancellation)
    {
        try
        {
            await lease.Completion.Until(cancellation);
        }
        catch (Exception)
        {
            // Dispatch owns the HTTP fault/timeout and terminates the actor.
            return;
        }
        if (cancellation.IsCancellationRequested || !lease.ResponseBelongsToInitialOwner(actor)) return;
        try { _actors.PostHostMessage(actor, ticket); }
        catch (InvalidOperationException)
        {
            // STOP or a dispatch fence won. Never run a guest continuation inline.
            try { _actors.Stop(actor); } catch (InvalidOperationException) { }
        }
    }

    private async Task RetireAsync(HttpExchangeLease? lease, ActorRef actor,
        Task rootTermination, Task responseContinuation, CancellationTokenSource timeout, CarrierHttpConnection admittedTransport)
    {
        try
        {
            if (lease is not null)
            {
                try
                {
                    await AwaitPhysicalRetirementAsync(lease.OwnerTermination)
                        .WaitAsync(timeout.Token);
                }
                catch (OperationCanceledException) { }
                await AwaitPhysicalRetirementAsync(lease.StopOwner());
            }
        }
        finally
        {
            timeout.Cancel();
            if (actor.Id != 0) { try { _actors.Stop(actor); } catch (InvalidOperationException) { } }
            await responseContinuation;
            await AwaitPhysicalRetirementAsync(rootTermination);
            timeout.Dispose();
            Interlocked.Decrement(ref _active);
            Interlocked.Increment(ref _completed);
            lock (_retirementGate)
            {
                _admission.Release();
                _requestAdmissions.Remove(admittedTransport);
            }
        }
    }

    private static async Task AwaitPhysicalRetirementAsync(Task termination)
    {
        try { await termination; }
        catch (InvalidOperationException) when (termination.IsFaulted)
        {
            // ActorRuntime publishes the fault outcome only after physical
            // finalization. The HTTP 500 and the recovered permit are independent.
        }
    }

    private async Task RunSessionAsync(Session session, CarrierHttpConnection http, bool admitted)
    {
        var actorRetirements = new List<Task>();
        try
        {
            while (true)
            {
                if (!admitted)
                {
                    await RejectAsync(http);
                    return;
                }
                // Observe completed retirement tasks before allowing this
                // connection to accumulate further logical actor admissions.
                for (int i = actorRetirements.Count - 1; i >= 0; i--)
                {
                    if (!actorRetirements[i].IsCompleted) continue;
                    try { await actorRetirements[i]; }
                    catch (Exception failure)
                    {
                        lock (_retirementGate) _retirementFailure ??= failure;
                    }
                    actorRetirements.RemoveAt(i);
                }
                var transportReady = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                Task retirement = DispatchAsync(http, transportReady);
                actorRetirements.Add(retirement);
                // Dispatch sets this on every path, before it ends.
                bool reusable = await transportReady.Task;
                if (retirement.IsFaulted) await retirement;
                if (!reusable || _stopping.IsCancellationRequested) return;
                using var idle = CancellationTokenSource.CreateLinkedTokenSource(_stopping.Token);
                idle.CancelAfter(_options.RequestTimeout);
                try
                {
                    // Keep idle persistent sockets outside the request
                    // admission budget until their next bytes arrive.
                    CarrierHttpConnection next = http.NextRequest();
                    await next.FillAsync(idle.Token);
                    idle.Token.ThrowIfCancellationRequested();
                    http = next;
                }
                catch (IOException) { return; }
                catch (OperationCanceledException) { return; }
                admitted = await TryAdmissionAsync();
                if (admitted) http.MarkAdmitted();
                if (!admitted && !await _rejections.WaitAsync(0)) return;
            }
        }
        catch (Exception failure)
        {
            // Preserve unexpected teardown faults for the server's disposal
            // receipt when a session retires before shutdown begins.
            lock (_retirementGate) _retirementFailure ??= failure;
        }
        finally
        {
            http.Dispose();
            try { await Task.WhenAll(actorRetirements); }
            catch (Exception failure)
            {
                lock (_retirementGate) _retirementFailure ??= failure;
            }
            _connections.Release();
            lock (_retirementGate) _retirements.Remove(session);
        }
    }

    public ValueTask DisposeAsync()
    {
        lock (_stopGate) return new ValueTask(_stopTask ??= StopAsync());
    }

    private async Task StopAsync()
    {
        _stopping.Cancel();
        try { await _acceptLoop; }
        finally
        {
            _listener.Dispose();
            Task[] retirements;
            lock (_retirementGate) retirements = _retirements.Select(session => session.Completion).ToArray();
            try
            {
                await Task.WhenAll(retirements);
                foreach (SourceHttpHandler handler in _sourcePools)
                    await handler.DisposePoolAsync(this);
                if (_retirementFailure is not null)
                    throw new InvalidOperationException("HTTP retirement failed", _retirementFailure);
            }
            finally { _stopping.Dispose(); _admission.Dispose(); _retirementWaitSlots.Dispose(); _connections.Dispose(); _rejections.Dispose(); _scheduler.Dispose(); }
        }
    }
}
