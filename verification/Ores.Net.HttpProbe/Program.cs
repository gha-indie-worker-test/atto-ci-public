using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

if (await SourceHttpRegressionProbe.TryRunChildAsync(args)) return;
if (await SourceHttpProxyProbe.TryRunChildAsync(args)) return;
if (args is ["proxy"]) { await SourceHttpProxyProbe.RunAsync(); return; }

static void Require(bool value, string label)
{ if (!value) throw new Exception("HTTP probe failed: " + label); }
static bool Denied(Action action)
{ try { action(); return false; } catch (InvalidOperationException) { return true; } }
static bool BadHeader(Action action)
{ try { action(); return false; } catch (ArgumentException) { return true; } }
static async Task Until(Func<bool> condition, Func<string>? describe = null)
{
    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    try { while (!condition()) await Task.Delay(5, deadline.Token); }
    catch (OperationCanceledException) when (deadline.IsCancellationRequested)
    {
        throw new TimeoutException("HTTP probe did not quiesce " + describe?.Invoke());
    }
}

await StageOperationProbe.Run();
await SourceHeaderValidationProbe.Run();
await SourceHttpMemberReturnProbe.Run();
await SourceHttpReadRelayProbe.Run();
await SourceAdmissionPressureProbe.Run();

using var reactor = new SocketReadinessReactor(256);
using var actors = new ActorRuntime(new ActorRuntimeOptions
{
    MaxActors = 32, ActorPersistentBytes = 4096, ActorScratchBytes = 1024,
    NativeBudgetBytes = 1024 * 1024, ActorMaxLifetimePins = 1,
    Dispatcher = new ActorDispatcherOptions
    { PrivateWorkers = 1, SharedWorkers = 1, UntrustedWorkers = 1, QueueCapacityPerDomain = 32, SharedReactor = reactor }
});
var ids = new ConcurrentDictionary<ulong, bool>();
ActorHttpExchange? retained = null;
ActorContext? retainedContext = null;
int denials = 0;
int responseContinuations = 0;
void Resume(ActorContext context, ActorRuntime runtime)
{
    Interlocked.Increment(ref responseContinuations);
    runtime.Stop(context.Self);
}
ActorHttpEndpoint Resolve(string method, string path)
{
    Require(ActorDispatchDomains.CurrentLane >= 0 &&
        TaskScheduler.Current is HostContinuationScheduler, "HTTP routing admitted on shared carrier");
    if (path is "/unary" or "/unary-fault" or "/unary-invalid-turn" or "/unary-stop")
    {
        return ActorHttpEndpoint.Unary(ActorKind.Shared, (context, request) =>
        {
            Require(ids.TryAdd(context.Self.Id, true), "fresh unary actor per request");
            if (path == "/unary-fault") throw new Exception("deliberate unary receive fault");
            // Stage a typed return, then let the runtime catch the unresolved
            // guest frame at physical turn exit. The 200 must never reach TCP.
            if (path == "/unary-invalid-turn") _ = context.GuestPushStackFrame(8);
            if (path == "/unary-stop") actors.Stop(context.Self);
            return new ActorHttpResponse(200, "text/plain", request.ReadBodyText(context));
        });
    }
    return new(
    path == "/private" ? ActorKind.Private : ActorKind.Shared,
    (context, exchange) =>
    {
        Require(ids.TryAdd(context.Self.Id, true), "fresh actor per request");
        if (path == "/fault") throw new Exception("deliberate handler fault");
        if (path == "/timeout") return;
        if (path == "/move")
        {
            retained = exchange; retainedContext = context;
            HttpExchangeTicket? ticket = null;
            var target = actors.Spawn(ActorKind.Private, (receiver, _) =>
            {
                var moved = ActorHttpExchange.Claim(receiver, ticket!);
                Require(Denied(() => ActorHttpExchange.Claim(receiver, ticket!)), "double claim denied");
                Interlocked.Increment(ref denials);
                byte[] body = new byte[moved.BodyLength(receiver)];
                moved.CopyBody(receiver, body);
                Require(Encoding.UTF8.GetString(body) == "owned-body", "body transferred to private arena");
                moved.Respond(receiver, 200, "text/plain", "moved");
                actors.Stop(receiver.Self);
            });
            ticket = exchange.Move(context, target);
            Require(Denied(() => exchange.Path(context)), "sender alias revoked before delivery");
            Require(Denied(() => exchange.SetResponseHeader(context, "X-Former-Owner", "stale")),
                "former exchange owner cannot alter headers");
            Interlocked.Increment(ref denials);
            var wrong = actors.Spawn(ActorKind.Shared, (intruder, _) =>
            {
                Require(Denied(() => ActorHttpExchange.Claim(intruder, ticket)), "wrong owner rejected without consuming claim");
                Interlocked.Increment(ref denials);
                actors.Send(target, []);
                actors.Stop(intruder.Self);
            });
            actors.Send(wrong, []);
            actors.Stop(context.Self);
            return;
        }
        string response = path == "/private" ? "private" : "shared";
        if (path == "/echo")
        {
            byte[] body = new byte[exchange.BodyLength(context)];
            exchange.CopyBody(context, body);
            response = Encoding.UTF8.GetString(body);
        }
        if (path == "/header-value") response = exchange.Header(context, "X-Read");
        if (path == "/oversized-response") response = new string('x', 2048);
        if (path == "/metadata")
        {
            Require(BadHeader(() => exchange.SetResponseHeader(context, "cOnTeNt-LeNgTh", "0")),
                "actor cannot set message framing");
            Require(BadHeader(() => exchange.SetResponseHeader(context, "X-Probe", "before\r\nafter")),
                "multiline header value denied");
            for (int i = 0; i < 31; i++)
                exchange.SetResponseHeader(context, $"X-Probe-{i}", new string('x', 240));
            Require(BadHeader(() => exchange.SetResponseHeader(context, "X-Over-Budget", new string('x', 1024))),
                "aggregate header bytes bounded");
            exchange.SetResponseHeader(context, "X-Request-Id", exchange.RequestId(context));
            Require(BadHeader(() => exchange.SetResponseHeader(context, "X-Extra-Header", "no")),
                "header count bounded");
        }
        if (path == "/pin-quota")
        {
            using var occupied = context.PinLifetime();
            Require(Denied(() => exchange.Respond(context, 200, "text/plain", "not-admitted")),
                "pin quota rejects before response commitment");
            exchange.SetResponseHeader(context, "X-Pin-Retry", "admitted");
        }
        exchange.Respond(context, 200, "text/plain", response);
        if (path == "/metadata")
            Require(Denied(() => exchange.SetResponseHeader(context, "X-Probe-0", "late")),
                "headers cannot change after response admission");
        if (path == "/duplicate")
        {
            Require(Denied(() => exchange.Respond(context, 200, "text/plain", "duplicate")), "one writer");
            Interlocked.Increment(ref denials);
        }
        if (path is not ("/linger" or "/resume")) actors.Stop(context.Self);
    })
    {
        AfterResponse = path is "/resume" or "/fault" or "/oversized-response" or "/timeout"
            ? Resume : null
    };
}

// TCP HTTP does not imply an actor-owned, generation-fenced WebSocket
// guest transport. Unsupported options must be denied before a port is bound.
foreach (var (upgrade, live) in new[] { (true, false), (false, true), (true, true) })
{
    try
    {
        await using var unexpected = await ActorHttpServer.StartAsync(
            actors, Resolve, new ActorHttpServerOptions
            { EnableWebSocketUpgrade = upgrade, EnableLiveViewUpdates = live });
        throw new Exception("Unsupported WebSocket/LiveView transport was admitted");
    }
    catch (NotSupportedException ex) when (
        ex.Message.Contains("WebSocket/LiveView actor guest transport",
            StringComparison.Ordinal)) { }
}
await using var server = await ActorHttpServer.StartAsync(actors, Resolve,
    new ActorHttpServerOptions { MaxRequests = 16, MaxBodyBytes = 1024, MaxResponseBytes = 1024, RequestTimeout = TimeSpan.FromSeconds(2) });
// Exercise the provider directly from raw sockets, in addition to HttpClient.
// The framing checks use the existing actor routes and cannot pass if an
// invalid duplicate or conflicting framing reaches the guest.
async Task<string> RawAsync(string request, int fragment = 17, bool stagger = false)
{
    using var peer = new TcpClient();
    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    await peer.ConnectAsync(IPAddress.Loopback, server.Address.Port, deadline.Token);
    using NetworkStream stream = peer.GetStream();
    byte[] wire = Encoding.Latin1.GetBytes(request);
    // Fragmented headers/body test the reactor's partial-read state. A
    // staggered one-byte delivery forces CR/LF across refill boundaries.
    foreach (var chunk in wire.Chunk(fragment))
    {
        await stream.WriteAsync(chunk, deadline.Token);
        if (stagger) await Task.Delay(1, deadline.Token);
    }
    peer.Client.Shutdown(SocketShutdown.Send);
    using var reply = new MemoryStream();
    byte[] buffer = new byte[4096];
    int count;
    try
    {
        while ((count = await stream.ReadAsync(buffer, deadline.Token)) != 0)
            reply.Write(buffer, 0, count);
    }
    catch (IOException) when (reply.Length > 0) { }
    return Encoding.UTF8.GetString(reply.ToArray());
}
if (args.SequenceEqual(new[] { "--wire-server" }))
{
    // Allows the existing external Spin raw-wire corpus to drive this host
    // prerequisite without treating the probe as the compiled application.
    Console.WriteLine(server.Address.Port);
    Console.Out.Flush();
    await Console.In.ReadLineAsync();
    return;
}
string wirePrefix = "POST /echo HTTP/1.1\r\nHost: localhost\r\n";
string sentinel = "GET /shared HTTP/1.1\r\nHost: localhost\r\n\r\n";
foreach (string invalid in new[]
{
    wirePrefix + "Transfer-Encoding: chunked\r\nContent-Length: 4\r\n\r\n0\r\n\r\n" + sentinel,
    wirePrefix + "Content-Length: 0\r\nContent-Length: 0\r\n\r\n" + sentinel,
    wirePrefix + "Transfer-Encoding: chunked\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n" + sentinel,
    wirePrefix + "Transfer-Encoding: chunked\r\n\r\nZ\r\n" + sentinel,
    "GET /shared HTTP/1.1\r\nHost: localhost:bogus\r\n\r\n",
    "GET /shared HTTP/1.1\r\nHost: localhost\r\nhOSt: another.example\r\n\r\n"
})
{
    string reply = await RawAsync(invalid);
    Require(reply.StartsWith("HTTP/1.1 400 ") && !reply.Contains("HTTP/1.1 200 ") &&
        reply.EndsWith("\r\n\r\n"), "strict framing rejects invalid or ambiguous requests");
}
string goodChunk = await RawAsync(wirePrefix + "Transfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\n\r\n");
Require(goodChunk.StartsWith("HTTP/1.1 200 ") && goodChunk.EndsWith("\r\n\r\nabc"),
    "fragmented chunked request decoded into owned actor body");
string obsText = "GET /header-value HTTP/1.1\r\nHost: localhost\r\nX-Read: \t café \t\r\n\r\n";
foreach (var (fragment, stagger) in new[] { (8192, false), (1, true) })
{
    string reply = await RawAsync(obsText, fragment, stagger);
    Require(reply.StartsWith("HTTP/1.1 200 ") && reply.EndsWith("\r\n\r\ncafé"),
        "buffered and split lines preserve Latin1 octets and SP/HTAB trimming");
}
foreach (string malformed in new[]
{
    "GET /shared HTTP/1.1\nHost: localhost\r\n\r\n",
    "GET /shared HTTP/1.1\rXHost: localhost\r\n\r\n",
    "GET /shared HTTP/1.1\r\nHost: local\0host\r\n\r\n",
    "GET  /shared HTTP/1.1\r\nHost: localhost\r\n\r\n",
    "GET /shared HTTP/1.1 extra\r\nHost: localhost\r\n\r\n"
})
{
    string reply = await RawAsync(malformed, 8192);
    Require(reply.StartsWith("HTTP/1.1 400 ") && !reply.Contains("HTTP/1.1 200 "),
        "buffered line rejects invalid delimiter and request-line spacing");
}
const string padPrefix = "GET /shared HTTP/1.1\r\nHost: localhost\r\nX-Pad: ";
string maximum = padPrefix + new string('a', 8192 - padPrefix.Length - 4) + "\r\n\r\n";
Require((await RawAsync(maximum, 8192)).StartsWith("HTTP/1.1 200 "), "exact header aggregate byte limit");
Require((await RawAsync(maximum.Insert(maximum.Length - 4, "a"), 8192)).StartsWith("HTTP/1.1 400 "),
    "one byte beyond header aggregate limit rejected across refill");
Require(reactor.Failure is null && actors.SharedReactorFailure is null,
    "HTTP work leaves the shared reactor healthy");
Console.WriteLine("ATTO_NET_HTTP_CARRIER_FRAMING_PASS");
using var client = new HttpClient { BaseAddress = server.Address, Timeout = TimeSpan.FromSeconds(6) };
Require(await client.GetStringAsync("/shared") == "shared", "shared HTTP actor");
Require(await client.GetStringAsync("/private") == "private", "isolated HTTP actor");
using (var echo = await client.PostAsync("/echo", new StringContent("body-roundtrip")))
    Require(await echo.Content.ReadAsStringAsync() == "body-roundtrip", "actor-owned body");
using (var moved = await client.PostAsync("/move", new StringContent("owned-body")))
    Require(await moved.Content.ReadAsStringAsync() == "moved", "exchange transfer over real HTTP");
Require(Denied(() => retained!.Path(retainedContext!)), "retained physical turn denied");
Require(Denied(() => retained!.SetResponseHeader(retainedContext!, "X-Stale-Turn", "rejected")),
    "retained turn cannot edit headers");
Interlocked.Increment(ref denials);
Require(await client.GetStringAsync("/duplicate") == "shared", "duplicate response rejected");
using (var retry = await client.GetAsync("/pin-quota"))
    Require(await retry.Content.ReadAsStringAsync() == "shared" &&
        retry.Headers.GetValues("X-Pin-Retry").Single() == "admitted",
        "quota denial preserves exchange and retry succeeds");
Console.WriteLine("ATTO_NET_HTTP_PIN_QUOTA_RETRY_PASS");
Require(await client.GetStringAsync("/resume") == "shared", "response precedes continuation");
using (var metadata = await client.GetAsync("/metadata"))
    Require(metadata.IsSuccessStatusCode &&
        Guid.TryParseExact(metadata.Headers.GetValues("X-Request-Id").Single(), "D", out _) &&
        metadata.Headers.GetValues("X-Probe-0").Single() == new string('x', 240),
        "bounded staged headers commit with the response");
using (var head = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, "/shared")))
    Require((await head.Content.ReadAsByteArrayAsync()).Length == 0 && head.Content.Headers.ContentLength == 6, "HEAD body suppression");
using (var unary = await client.PostAsync("/unary", new StringContent("typed-reply")))
    Require(unary.IsSuccessStatusCode && await unary.Content.ReadAsStringAsync() == "typed-reply",
        "successful unary return commits one typed response");
foreach (string path in new[] { "/unary-fault", "/unary-invalid-turn", "/unary-stop" })
{
    using var unaryFailure = await client.PostAsync(path, new StringContent("must-not-publish"));
    Require(unaryFailure.StatusCode is HttpStatusCode.InternalServerError or HttpStatusCode.GatewayTimeout &&
        !(await unaryFailure.Content.ReadAsStringAsync()).Contains("must-not-publish", StringComparison.Ordinal),
        "failed unary receive discards staged result");
}
Console.WriteLine("ATTO_NET_HTTP_UNARY_COMMIT_PASS");
using (var tooLarge = await client.PostAsync("/echo", new ByteArrayContent(new byte[1025])))
    Require(tooLarge.StatusCode == HttpStatusCode.RequestEntityTooLarge, "body admission limit");
using (var fault = await client.GetAsync("/fault")) Require(fault.StatusCode == HttpStatusCode.InternalServerError, "handler fault containment");
using (var bad = await client.GetAsync("/oversized-response")) Require(bad.StatusCode == HttpStatusCode.InternalServerError, "response bound");
var requests = Enumerable.Range(0, 12).Select(i => client.GetStringAsync(i % 2 == 0 ? "/private" : "/shared"));
Require((await Task.WhenAll(requests)).Length == 12, "concurrent single-carrier progress");
using (var timeout = await client.GetAsync("/timeout")) Require(timeout.StatusCode == HttpStatusCode.GatewayTimeout, "deadline retires nonresponding actor");
string DescribeMainServer() =>
    $"alive={actors.LiveActors}, native bytes={actors.NativeReservedBytes}, admitted={server.ActiveRequests}";
await Until(() => actors.LiveActors == 0 && actors.NativeReservedBytes == 0 && server.ActiveRequests == 0,
    DescribeMainServer);
using (var canceled = new CancellationTokenSource(TimeSpan.FromMilliseconds(80)))
{
    try { await client.GetAsync("/timeout", canceled.Token); throw new Exception("client cancellation did not interrupt request"); }
    catch (OperationCanceledException) when (canceled.IsCancellationRequested) { }
}
await Until(() => actors.LiveActors == 0 && actors.NativeReservedBytes == 0 && server.ActiveRequests == 0,
    DescribeMainServer);
Require(await client.GetStringAsync("/shared") == "shared", "disconnect recovery");
Require(responseContinuations == 1, "only a completed response resumes its actor");

await using (var bounded = await ActorHttpServer.StartAsync(actors, Resolve,
    new ActorHttpServerOptions { MaxRequests = 1, MaxBodyBytes = 1024, RequestTimeout = TimeSpan.FromMilliseconds(350) }))
{
    int physicalConnections = 0;
    using var connectionHandler = new SocketsHttpHandler
    {
        MaxConnectionsPerServer = 1,
        ConnectCallback = async (connection, cancellation) =>
        {
            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp);
            try
            {
                await socket.ConnectAsync(connection.DnsEndPoint, cancellation);
                Interlocked.Increment(ref physicalConnections);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch { socket.Dispose(); throw; }
        }
    };
    using var boundedClient = new HttpClient(connectionHandler)
    { BaseAddress = bounded.Address, Timeout = TimeSpan.FromSeconds(5) };
    Require(await boundedClient.GetStringAsync("/linger") == "shared", "response before actor completion");
    Require(bounded.ActiveRequests == 1, "completed response retains the actor admission");
    using var overload = await boundedClient.GetAsync("/shared");
    Require(overload.StatusCode == HttpStatusCode.ServiceUnavailable, "admission retained until actor finalization");
    Require(physicalConnections == 1, "admission overload observed on the same persistent connection");
    await Until(() => bounded.ActiveRequests == 0);
    Require(await boundedClient.GetStringAsync("/private") == "private", "admission recovers after deadline");
}
// Hold the physical retirement of an already-responded private actor while
// the shared carrier admits a second connection. The test barrier is confined
// to this probe: the runtime must wait through its reactor without borrowing
// the occupied admission or parking another carrier.
var retirementEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
using var retirementRelease = new ManualResetEventSlim();
await using (var retirementServer = await ActorHttpServer.StartAsync(actors,
    (method, path) => path == "/retire-after-response"
        ? new ActorHttpEndpoint(ActorKind.Private, (actor, exchange) =>
            exchange.Respond(actor, 200, "text/plain", "first"))
        {
            AfterResponse = (actor, runtime) =>
            {
                retirementEntered.TrySetResult();
                if (!retirementRelease.Wait(TimeSpan.FromSeconds(3)))
                    throw new InvalidOperationException("Retirement regression barrier did not open");
                runtime.Stop(actor.Self);
            }
        }
        : Resolve(method, path),
    new ActorHttpServerOptions { MaxRequests = 1, RequestTimeout = TimeSpan.FromSeconds(3) }))
{
    using var retirementClient = new HttpClient { BaseAddress = retirementServer.Address };
    try
    {
        Require(await retirementClient.GetStringAsync("/retire-after-response") == "first", "first physical response");
        await retirementEntered.Task.WaitAsync(TimeSpan.FromSeconds(3));
        Task<HttpResponseMessage> next = retirementClient.GetAsync("/shared");
        await Until(() => retirementServer.RetirementAdmissionWaits == 1);
        Require(retirementServer.ActiveRequests == 1 && !next.IsCompleted,
            "transient admission waits for the occupied physical retirement");
        retirementRelease.Set();
        using HttpResponseMessage admitted = await next;
        Require(admitted.IsSuccessStatusCode && await admitted.Content.ReadAsStringAsync() == "shared",
            "retired permit resumes the next real request");
        Require(retirementServer.PeakActive == 1 && retirementServer.Rejected == 0,
            "retirement wait never exceeds the actor admission bound");
    }
    finally { retirementRelease.Set(); }
}
Console.WriteLine("ATTO_NET_HTTP_RETIREMENT_ADMISSION_WAIT_PASS");

ActorHttpEndpoint HeldRetirement(TaskCompletionSource entered, ManualResetEventSlim release) =>
    new(ActorKind.Private, (actor, exchange) => exchange.Respond(actor, 200, "text/plain", "held"))
    {
        AfterResponse = (actor, runtime) =>
        {
            entered.TrySetResult();
            if (!release.Wait(TimeSpan.FromSeconds(5))) throw new InvalidOperationException("Retirement probe barrier expired");
            runtime.Stop(actor.Self);
        }
    };
var saturatedEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
using var saturatedRelease = new ManualResetEventSlim();
await using (var saturated = await ActorHttpServer.StartAsync(actors,
    (method, path) => path == "/held-retirement" ? HeldRetirement(saturatedEntered, saturatedRelease) : Resolve(method, path),
    new ActorHttpServerOptions { MaxRequests = 1, RequestTimeout = TimeSpan.FromSeconds(5) }))
{
    // Every client owns its own already-admitted keepalive transport. Their
    // next requests reach concurrent session admission independently of accept.
    HttpClient[] peers = Enumerable.Range(0, 12).Select(_ => new HttpClient { BaseAddress = saturated.Address }).ToArray();
    using var owner = new HttpClient { BaseAddress = saturated.Address };
    try
    {
        foreach (HttpClient peer in peers)
        {
            Require(await peer.GetStringAsync("/shared") == "shared", "persistent cohort warmup");
            await Until(() => saturated.ActiveRequests == 0);
        }
        long priorWaits = saturated.RetirementAdmissionWaits;
        Require(await owner.GetStringAsync("/held-retirement") == "held", "held physical response");
        await saturatedEntered.Task.WaitAsync(TimeSpan.FromSeconds(3));
        var burst = await Task.WhenAll(peers.Select(peer => peer.GetAsync("/shared")));
        try
        {
            Require(burst.All(response => response.StatusCode == HttpStatusCode.ServiceUnavailable),
                "saturated retirement cohort reaches bounded deadline without admitting early");
        }
        finally { foreach (HttpResponseMessage response in burst) response.Dispose(); }
        Require(saturated.RetirementAdmissionWaits > priorWaits && saturated.PeakRetirementAdmissionWaiters == 1 &&
            saturated.RetirementAdmissionWaiters == 0 && saturated.ActiveRequests == 1 && saturated.PeakActive == 1,
            "one exact waiter quota and deadline retirement under 12 simultaneous persistent clients");
        saturatedRelease.Set();
        await Until(() => saturated.ActiveRequests == 0);
        Require(await owner.GetStringAsync("/shared") == "shared", "bounded wait timeout restores admission");
    }
    finally
    {
        saturatedRelease.Set();
        foreach (HttpClient peer in peers) peer.Dispose();
    }
}

await using (var live = await ActorHttpServer.StartAsync(actors, Resolve,
    new ActorHttpServerOptions { MaxRequests = 2, RequestTimeout = TimeSpan.FromSeconds(2) }))
using (var liveClient = new HttpClient { BaseAddress = live.Address })
{
    // Pre-establish every transport while the listener is idle. A simultaneous
    // TCP connect burst against backlog two can otherwise defer a request
    // until after the two actor deadlines, when successful admission is legal.
    HttpClient[] peers = Enumerable.Range(0, 12).Select(_ => new HttpClient { BaseAddress = live.Address }).ToArray();
    try
    {
        foreach (HttpClient peer in peers)
        {
            Require(await peer.GetStringAsync("/shared") == "shared", "live cohort warmup");
            await Until(() => live.ActiveRequests == 0);
        }
        long priorWaits = live.RetirementAdmissionWaits;
        var first = liveClient.GetAsync("/timeout");
        var second = liveClient.GetAsync("/timeout");
        await Until(() => live.ActiveRequests == 2);
        var burst = await Task.WhenAll(peers.Select(peer => peer.GetAsync("/shared")));
        try
        {
            Require(burst.All(response => response.StatusCode == HttpStatusCode.ServiceUnavailable) &&
                live.RetirementAdmissionWaits == priorWaits && live.RetirementAdmissionWaiters == 0 && live.ActiveRequests == 2,
                "genuine nonresponding overload refuses without scheduling retirement waits");
        }
        finally { foreach (HttpResponseMessage response in burst) response.Dispose(); }
        using var firstTimeout = await first; using var secondTimeout = await second;
        Require(firstTimeout.StatusCode == HttpStatusCode.GatewayTimeout && secondTimeout.StatusCode == HttpStatusCode.GatewayTimeout,
            "live actors retain both permits until their configured deadlines");
        await Until(() => live.ActiveRequests == 0);
    }
    finally { foreach (HttpClient peer in peers) peer.Dispose(); }
}

var cancellationEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
using var cancellationRelease = new ManualResetEventSlim();
var cancelledWait = await ActorHttpServer.StartAsync(actors,
    (method, path) => path == "/held-retirement" ? HeldRetirement(cancellationEntered, cancellationRelease) : Resolve(method, path),
    new ActorHttpServerOptions { MaxRequests = 1, RequestTimeout = TimeSpan.FromSeconds(5) });
using (var cancellationClient = new HttpClient { BaseAddress = cancelledWait.Address })
try
{
    Require(await cancellationClient.GetStringAsync("/held-retirement") == "held", "shutdown wait seed");
    await cancellationEntered.Task.WaitAsync(TimeSpan.FromSeconds(3));
    Task<HttpResponseMessage> pending = cancellationClient.GetAsync("/shared");
    await Until(() => cancelledWait.RetirementAdmissionWaiters == 1);
    Task stopping = cancelledWait.DisposeAsync().AsTask();
    cancellationRelease.Set();
    await stopping.WaitAsync(TimeSpan.FromSeconds(3));
    try
    {
        using HttpResponseMessage outcome = await pending;
        Require(!outcome.IsSuccessStatusCode, "shutdown never commits the waiting request");
    }
    catch (HttpRequestException) { }
    Require(cancelledWait.ActiveRequests == 0 && cancelledWait.RetirementAdmissionWaiters == 0,
        "shutdown cancels pending retirement wait and restores every permit");
}
finally { cancellationRelease.Set(); await cancelledWait.DisposeAsync(); }
Console.WriteLine("ATTO_NET_HTTP_BOUNDED_RETIREMENT_WAIT_SATURATION_PASS");

await Until(() => actors.LiveActors == 0 && actors.NativeReservedBytes == 0);
var shutdown = await ActorHttpServer.StartAsync(actors, Resolve,
    new ActorHttpServerOptions { MaxRequests = 1, RequestTimeout = TimeSpan.FromSeconds(30) });
using (var shutdownClient = new HttpClient { BaseAddress = shutdown.Address })
{
    Require(await shutdownClient.GetStringAsync("/linger") == "shared", "live actor before shutdown");
    await shutdown.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(3));
}
await Until(() => actors.LiveActors == 0 && actors.NativeReservedBytes == 0);
Require(denials == 5, "all ownership/write denials exercised");

// Force the cancellation window between evaluating an incomplete await and
// registering its CLR continuation. The test synchronizes a private actor
// with the shared root's actual shutdown call; no production carrier waits
// on these test barriers.
var enteredReceive = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var neverComplete = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
using var registerAwait = new ManualResetEventSlim();
int registrationAttempts = 0, canceledResumptions = 0;
await SourceHttpEnvironment.RunAsync(async () =>
{
    var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
    var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
    {
        var mail = new SourceHttpMail(context, exchange);
        mail.BeginLogicalReceive(async () =>
        {
            var request = mail.Claim();
            enteredReceive.TrySetResult();
            Require(registerAwait.Wait(TimeSpan.FromSeconds(5)), "registration race barrier");
            Interlocked.Increment(ref registrationAttempts);
            await mail.Await(neverComplete.Task);
            Interlocked.Increment(ref canceledResumptions);
            await request.Respond(200, "text/plain", "must-not-publish");
        });
    }) { SourceGeneralAsync = true });
    using var sourceClient = new HttpClient
    {
        BaseAddress = new Uri($"http://127.0.0.1:{listener.Port}"), Timeout = TimeSpan.FromSeconds(10)
    };
    Task<HttpResponseMessage> pending = sourceClient.GetAsync("/cancel-registration");
    try
    {
        SourceHttpExchange request = await listener.AcceptAsync().WaitAsync(TimeSpan.FromSeconds(5));
        handler.Dispatch(request);
        await enteredReceive.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Task stopping = listener.ShutdownAsync(1000);
        registerAwait.Set();
        await stopping.WaitAsync(TimeSpan.FromSeconds(5));
        try
        {
            using HttpResponseMessage canceledResponse = await pending;
            Require(!canceledResponse.IsSuccessStatusCode, "canceled await did not publish a response");
        }
        catch (HttpRequestException) { /* Shutdown may close a canceled transport. */ }
        Require(listener.Active == 0 && listener.Completed == 1, "canceled registration retired one admission");
    }
    finally { registerAwait.Set(); }
});
Require(registrationAttempts == 1 && canceledResumptions == 0,
    "cancellation during await registration must never resume a retired source frame");
Console.WriteLine("ATTO_NET_SOURCE_CANCELED_AWAIT_REGISTRATION_PASS");
// A ready cooperative handoff stages its authenticated token but cannot
// resume until the physical receive has committed. Shutdown racing the
// staged token must revoke it rather than publish an obsolete continuation.
var stagedCooperation = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
using var releaseCooperation = new ManualResetEventSlim();
int cooperationResumptions = 0;
await SourceHttpEnvironment.RunAsync(async () =>
{
    var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
    var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
    {
        var mail = new SourceHttpMail(context, exchange);
        mail.BeginLogicalReceive(async () =>
        {
            var request = mail.Claim();
            await mail.Cooperate();
            Interlocked.Increment(ref cooperationResumptions);
            await request.Respond(200, "text/plain", "stale-cooperate");
        });
        stagedCooperation.TrySetResult();
        Require(releaseCooperation.Wait(TimeSpan.FromSeconds(5)), "cooperation cancellation barrier");
    }) { SourceGeneralAsync = true });
    using var sourceClient = new HttpClient
    {
        BaseAddress = new Uri($"http://127.0.0.1:{listener.Port}"), Timeout = TimeSpan.FromSeconds(10)
    };
    Task<HttpResponseMessage> pending = sourceClient.GetAsync("/cancel-cooperate");
    try
    {
        SourceHttpExchange request = await listener.AcceptAsync().WaitAsync(TimeSpan.FromSeconds(5));
        handler.Dispatch(request);
        await stagedCooperation.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Require(Volatile.Read(ref cooperationResumptions) == 0,
            "cooperative segment cannot resume before owning physical turn exits");
        Task stopping = listener.ShutdownAsync(1000);
        releaseCooperation.Set();
        await stopping.WaitAsync(TimeSpan.FromSeconds(5));
        try
        {
            using HttpResponseMessage canceledResponse = await pending;
            Require(!canceledResponse.IsSuccessStatusCode, "cancelled cooperation did not publish a response");
        }
        catch (HttpRequestException) { /* Shutdown may close a canceled transport. */ }
        Require(listener.Active == 0 && listener.Completed == 1,
            "cancelled cooperation retired one admission");
    }
    finally { releaseCooperation.Set(); }
});
Require(cooperationResumptions == 0,
    "cancellation before cooperative handoff commit fenced the stale source continuation");
Console.WriteLine("ATTO_NET_SOURCE_CANCELED_COOPERATIVE_HANDOFF_PASS");

// Immediate typed channel admission shares the root carrier queue and keeps
// the original object in rejected outcomes. A probe must never register a
// write or bypass a committed reader reservation.
await SourceHttpEnvironment.RunAsync(async () =>
{
    var channel = SourceHttpEnvironment.CreateChannel<object>(1);
    var token = SourceHttpEnvironment.CurrentSourceCancellation();
    object first = new(), queued = new(), recovered = new();
    Require(channel.TryWriteImmediate(first).Kind == SourceChannelWriteKind.Accepted && channel.Depth == 1,
        "immediate channel accepted one owner");
    Task pendingWriter = channel.WriteAsync(queued, token);
    Require(!pendingWriter.IsCompleted, "ordinary writer parked at capacity");
    SourceTryWriteResult<object> full = channel.TryWriteImmediate(recovered);
    Require(full.Kind == SourceChannelWriteKind.Full &&
        ReferenceEquals(full.TakePayload(SourceChannelWriteKind.Full), recovered) &&
        Denied(() => full.TakePayload(SourceChannelWriteKind.Full)), "Full returns original owner once");
    Require(ReferenceEquals(await channel.ReadAsync(token), first), "FIFO before parked writer");
    await pendingWriter;
    Require(ReferenceEquals(await channel.ReadAsync(token), queued) && channel.Depth == 0 &&
        !channel.TryReadImmediate().HasValue, "rejected probe did not register a delayed writer");
    Task<object> reserved = channel.ReadAsync(token);
    Require(!reserved.IsCompleted && !channel.TryReadImmediate().HasValue, "probe does not steal read reservation");
    Require(channel.TryWriteImmediate(recovered).Kind == SourceChannelWriteKind.Accepted &&
        ReferenceEquals(await reserved, recovered), "reserved reader receives recovered original");
    channel.Close();
    channel.Close();
    SourceTryWriteResult<object> closed = channel.TryWriteImmediate(first);
    Require(closed.Kind == SourceChannelWriteKind.Closed &&
        ReferenceEquals(closed.TakePayload(SourceChannelWriteKind.Closed), first), "closed channel returns original owner");

    for (int attempt = 0; attempt < 64; ++attempt)
    {
        var race = SourceHttpEnvironment.CreateChannel<object>(1);
        object identity = new();
        Task<SourceTryWriteResult<object>> writer = Task.Factory.StartNew(() => race.TryWriteImmediate(identity),
            CancellationToken.None, TaskCreationOptions.DenyChildAttach, TaskScheduler.Current);
        Task closer = Task.Factory.StartNew(race.Close, CancellationToken.None,
            TaskCreationOptions.DenyChildAttach, TaskScheduler.Current);
        await Task.WhenAll(writer, closer);
        SourceTryWriteResult<object> result = await writer;
        if (result.Kind == SourceChannelWriteKind.Accepted)
        {
            var read = race.TryReadImmediate();
            Require(read.HasValue && ReferenceEquals(read.Value, identity), "write-before-close owner drained once");
        }
        else Require(result.Kind == SourceChannelWriteKind.Closed &&
            ReferenceEquals(result.TakePayload(SourceChannelWriteKind.Closed), identity), "close-before-write recovered owner");
        try
        {
            race.TryReadImmediate();
            throw new Exception("closed drained channel must signal failure");
        }
        catch (GuestThrowSignal failure)
        { Require(failure.Error.Name == "ChannelClosedError", "typed closed-drained read failure"); }
    }
}, processIo: true);
Console.WriteLine("ATTO_NET_TYPED_CHANNEL_IMMEDIATE_RECOVERY_PASS");
await SourceHttpRegressionProbe.RunAsync();
await SourceHttpProxyProbe.RunAsync();
Console.WriteLine("PASS .NET HTTP real sockets: fresh shared/private actors, transfer/claim revocation, arena body, one writer, HEAD, limits, concurrency, faults, deadlines, finalization and zero native leaks");
