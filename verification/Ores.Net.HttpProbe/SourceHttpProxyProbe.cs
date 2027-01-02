using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

/// <summary>The failure rules of the proxy data path: relay, relay_response,
/// forward, tunnel and listen_proxy. One pooled worker serves every case, so a
/// failure that also retired its actor would show in the cases after it. Grants
/// come from the command line, so the cases run in a child.</summary>
internal static class SourceHttpProxyProbe
{
    private const string Marker = "http-proxy-child";

    internal static async Task RunAsync()
    {
        await using var origin = new ScriptedOrigin();
        string host = Environment.ProcessPath ?? throw new InvalidOperationException("probe path");
        foreach (string carriers in new[] { "1", "4" })
        {
            var start = new ProcessStartInfo(host);
            if (Path.GetFileNameWithoutExtension(host) == "dotnet")
                start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "Ores.Net.HttpProbe.dll"));
            foreach (string argument in new[] { $"--allow-net-connect=127.0.0.1:{origin.Port}", $"--allow-net-connect=127.0.0.1:{ClosedPort()}",
                "--allow-net-listen=127.0.0.1:0", "--", Marker, origin.Port.ToString() })
                start.ArgumentList.Add(argument);
            start.Environment["ATTO_ROOT_CARRIERS"] = carriers;
            using Process child = Process.Start(start)!;
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(90));
            try { await child.WaitForExitAsync(deadline.Token); }
            catch (OperationCanceledException) { child.Kill(); throw new TimeoutException("HTTP proxy probe hung"); }
            Require(child.ExitCode == 0, $"child with {carriers} carriers exit {child.ExitCode}");
        }
        Console.WriteLine("ATTO_NET_HTTP_PROXY_DATA_PATH_PASS");
    }

    internal static async Task<bool> TryRunChildAsync(string[] args)
    {
        int marker = Array.IndexOf(args, Marker);
        if (marker < 0) return false;
        string refused = args[1][(args[1].LastIndexOf(':') + 1)..];
        long code = await SourceHttpEnvironment.RunProcessAsync(async () =>
        {
            await new Cases(int.Parse(args[marker + 1]), int.Parse(refused)).RunAsync();
            return 0;
        }, outboundHttp: true);
        Require(code == 0, "child root exit");
        return true;
    }

    private static int ClosedPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static void Require(bool value, string label)
    { if (!value) throw new Exception("HTTP proxy probe failed: " + label); }

    /// <summary>What the worker saw when its copy ended.</summary>
    private sealed record Outcome(string Error, bool CanRespond);

    private sealed class Cases(int origin, int refused)
    {
        private readonly System.Collections.Concurrent.ConcurrentDictionary<string, Outcome> _outcomes = new();
        private SourceHttpListener _proxy = null!;
        private int _incarnations;
        private string Origin => $"127.0.0.1:{origin}";

        internal async Task RunAsync()
        {
            foreach (int port in new[] { origin, refused })
                Require(SourceHttpEnvironment.ConfigureHttpPool($"http://127.0.0.1:{port}", 4, 1024, 10000, 10000, 20000) is null, "pool configured");
            _proxy = SourceHttpEnvironment.ListenProxy("127.0.0.1", 0, 64, 1 << 20, 20000);
            SourceHttpListener plain = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 5000);
            var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Shared, (context, exchange) =>
                throw new InvalidOperationException("no incarnation"))
            {
                SourceGeneralAsync = true,
                CreateSourceIncarnation = _ =>
                {
                    Interlocked.Increment(ref _incarnations);
                    return new ActorHttpEndpoint(ActorKind.Shared, Receive) { SourceGeneralAsync = true };
                }
            }).Pooled(1);
            Task serving = SourceHttpEnvironment.StartTask<long>(async () =>
            {
                try { while (true) handler.Dispatch(await _proxy.AcceptAsync()); }
                catch (System.Threading.Channels.ChannelClosedException) { return 0; }
            }).JoinAsync();
            await Task.Run(() =>
            {
                Copies(); Lengths(); Failures(); Forwarding(); Tunnels(); Targets((int)plain.Port);
            });
            Require(_incarnations == 1, $"one worker served every case, not {_incarnations}");
            await plain.ShutdownAsync(1000);
            await _proxy.ShutdownAsync(1000);
            await serving;
        }

        // /OPERATION/LIMIT/PATH picks the operation; PATH goes to the origin.
        private void Receive(ActorContext context, ActorHttpExchange exchange)
        {
            var mail = new SourceHttpMail(context, exchange);
            mail.BeginLogicalReceive(async () =>
            {
                SourceHttpExchange request = mail.Claim();
                string id = request.Header("X-Case"), error = "none";
                try
                {
                    if (request.Method == "CONNECT")
                        await mail.Await(request.Tunnel(request.Target, 700));
                    else
                    {
                        string[] part = new Uri(request.Target).AbsolutePath.Split('/', 4);
                        long limit = long.Parse(part[2]);
                        string port = part[1] == "refused" ? refused.ToString() : part[1] == "denied" ? "1" : origin.ToString();
                        string url = $"http://127.0.0.1:{port}/{part[3]}";
                        if (part[1] == "tunnel") await mail.Await(request.Tunnel(Origin, 700));
                        else if (part[1] == "body")
                        {
                            SourceClientResponse response = await mail.Await(SourceHttpEnvironment.HttpRequest("GET", url, [], mail));
                            try { await mail.Await(request.Relay(response.Status, "text/x", response.TakeBody(), limit)); }
                            finally { await mail.Await(response.Close()); }
                        }
                        else
                        {
                            var headers = request.Header("X-Replace").Split(';', StringSplitOptions.RemoveEmptyEntries)
                                .Select(entry => new KeyValuePair<string, string>(entry.Split('=')[0], entry.Split('=')[1])).ToList();
                            long inbound = part[1] == "small" ? 3 : int.MaxValue;
                            SourceClientResponse response = await mail.Await(
                                SourceHttpEnvironment.HttpForward(request, request.Method, url, headers, inbound, mail));
                            if (part[1] == "twice")
                            {
                                await mail.Await(response.Close());
                                response = await mail.Await(SourceHttpEnvironment.HttpForward(request, request.Method, url, headers, inbound, mail));
                            }
                            request.SetHeader("X-Kept", "proxy");
                            await mail.Await(request.RelayResponse(response, limit));
                        }
                    }
                }
                catch (GuestThrowSignal failure) { error = failure.Error.Name; }
                bool open = request.CanRespond;
                if (id.Length != 0) _outcomes[id] = new(error, open);
                if (error != "none" && open) await mail.Await(request.Respond(502, "text/plain", error));
            });
        }

        // ---- Cases. Each has its own client socket. ----

        private void Copies()
        {
            foreach (string framing in new[] { "length", "chunked", "close" })
                foreach (int size in new[] { 0, 1, 1000, 8192, 65536, 300_000 })
                    foreach (string operation in new[] { "all", "body" })
                    {
                        using Client client = Get($"/{operation}/1000000/{framing}/{size}");
                        Reply reply = client.Read();
                        Require(reply.Status == 200 && reply.Body.AsSpan().SequenceEqual(ScriptedOrigin.Pattern(size)),
                            $"{operation} {framing} {size}: status {reply.Status}, {reply.Body.Length} octets");
                        Require((reply.Value("Content-Length") is not null) == (framing == "length"), $"{operation} {framing} keeps its framing");
                        client.Get(Url("/all/1000/length/5"));
                        Require(client.Read().Body.Length == 5, $"{operation} {framing} {size} keeps the client connection");
                    }
            using Client fields = Get("/all/1000/headers");
            Reply all = fields.Read();
            Require(all.Values("Set-Cookie").SequenceEqual(["a=1", "b=2"]), "duplicate response fields");
            Require(all.Values("X-Kept").SequenceEqual(["proxy"]), "a guest header replaces the origin's");
            Require(all.Status == 418 && all.Value("Content-Type") is null && all.Value("X-Hop") is null && all.Value("Keep-Alive") is null, "origin status and end-to-end fields only");
        }

        private void Lengths()
        {
            using (Client client = Send("HEAD", "/all/10/length/1000"))
            {
                Reply reply = client.Read(head: true);
                Require(reply.Status == 200 && reply.Value("Content-Length") == "1000", "HEAD keeps the length");
                client.Get(Url("/all/1000/nothing"));
                Require(client.Read(head: true).Status == 204, "204");
                client.Get(Url("/all/1000/length/1"));
                Require(client.Read().Body.Length == 1, "no body octets after HEAD and 204");
            }
            foreach (string operation in new[] { "all", "body" })
            {
                Refused($"/{operation}/999/length/1000", "ResourceLimitError", "declared length above the limit");
                using Client client = Get($"/{operation}/100000/chunked/300000", "over" + operation);
                Require(!client.Read().Complete, "an undeclared body over the limit never looks complete");
                Ended("over" + operation, "ResourceLimitError");
            }
        }

        private void Failures()
        {
            Refused("/all/1000/dead", "HttpError", "origin closes without an answer");
            Refused("/all/100000/headonly", "HttpError", "origin closes before the first body octet");
            Refused("/all/100000/twolengths", "HttpError", "conflicting origin lengths");
            Refused("/all/100000/badchunk", "HttpError", "bad origin chunk");
            Refused("/refused/1000/x", "HttpError", "origin refuses the connection");
            Refused("/denied/1000/x", "PermissionError", "origin was not granted");
            foreach (string framing in new[] { "length", "chunked" })
            {
                using Client client = Get($"/all/1000000/truncated/{framing}", "cut" + framing);
                Reply reply = client.Read();
                Require(reply.Status == 200 && !reply.Complete, $"a truncated {framing} body never looks complete");
                Ended("cut" + framing, "HttpError");
            }
            // The client leaves. The origin may not keep sending to nobody.
            int before = Asked("/closed");
            using (Client client = Get("/all/2000000000/endless", "left")) client.Head();
            Ended("left", "HttpError");
            Eventually("the origin connection of a lost client closes", () => Asked("/closed") > before);
            // The client stops reading. Then the proxy may not read on either.
            using (Client client = Get("/all/2000000000/endless", "slow"))
            {
                client.Head();
                Thread.Sleep(300);
                int first = Asked("/sent");
                Thread.Sleep(300);
                int second = Asked("/sent");
                Require(second - first < 300_000 && second < 64 << 20, $"backpressure: {first} then {second} octets");
            }
            Ended("slow", "HttpError");
        }

        private void Forwarding()
        {
            string Echo(string method, string head, string body, string operation = "all")
            {
                using var client = new Client((int)_proxy.Port);
                client.Write($"{method} {Url($"/{operation}/2000000/echo")} HTTP/1.1\r\nHost: client.test\r\n{head}\r\n{body}");
                return Encoding.Latin1.GetString(client.Read().Body);
            }
            string seen = Echo("POST", "Content-Length: 4\r\nX-A: 1\r\nX-A: 2\r\nConnection: X-Private\r\nX-Private: 1\r\nProxy-Authorization: s\r\nTE: trailers\r\n" +
                "X-Gone: 1\r\nX-Old: 1\r\nX-Replace: x-gone=;X-Old=new;X-Add=3\r\n", "body");
            Require(seen.StartsWith($"POST /echo HTTP/1.1\r\nHost: {Origin}\r\n", StringComparison.Ordinal), "origin-form request with the origin's host: " + seen);
            Require(seen.Contains("X-A: 1\r\nX-A: 2\r\n") && seen.Contains("X-Old: new\r\n") && !seen.Contains("X-Old: 1") && seen.Contains("X-Add: 3\r\n"), "end-to-end fields: " + seen);
            foreach (string gone in new[] { "X-Private", "Proxy-Authorization", "TE:", "X-Gone:", "Connection", "client.test" })
                Require(!seen.Contains(gone), gone + " stops at the proxy");
            Require(seen.Contains("Content-Length: 4\r\n") && seen.EndsWith("\r\n\r\nbody", StringComparison.Ordinal), "a length stays a length");
            seen = Echo("PUT", "Transfer-Encoding: chunked\r\n", "3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n");
            Require(seen.Contains("Transfer-Encoding: chunked\r\n") && !seen.Contains("Content-Length") && seen.EndsWith("abcde", StringComparison.Ordinal), "chunked stays chunked: " + seen);
            foreach (string method in new[] { "GET", "DELETE", "OPTIONS" })
            {
                seen = Echo(method, "", "");
                Require(!seen.Contains("Transfer-Encoding") && !seen.Contains("Content-Length"), method + " without a body has no framing");
            }
            string large = new('z', 1 << 20);
            Require(Echo("PATCH", $"Content-Length: {large.Length}\r\n", large).EndsWith("\r\n\r\n" + large, StringComparison.Ordinal), "a large body arrives");
            Require(Echo("POST", "Content-Length: 1\r\nX-Replace: Expect=1\r\n", "x") == "HttpError", "a hop-by-hop name is refused");
            int before = Asked("/requests");
            Require(Echo("POST", "Content-Length: 4\r\n", "body", "small") == "ResourceLimitError", "a body over the quota");
            Require(Asked("/requests") == before + 1, "a body over the quota reaches no origin");
            Require(Echo("POST", "Content-Length: 4\r\n", "body", "twice") == "HttpError", "no body is sent twice");
            Require(Asked("/requests") == before + 3, "one of two sends reached the origin");
            // The answer comes before the origin has read the body.
            using (var client = new Client((int)_proxy.Port))
            {
                client.Write($"POST {Url("/all/1000/early")} HTTP/1.1\r\nHost: a\r\nContent-Length: {large.Length}\r\n\r\n{large}");
                Reply reply = client.Read();
                Require(reply.Status == 413 && Encoding.ASCII.GetString(reply.Body) == "early", $"early answer, got {reply.Status}");
            }
            using Client next = Get("/all/1000/length/7");
            Reply after = next.Read();
            Require(after.Body.Length == 7 && after.Status == 200, $"no later request uses that connection: {after.Status} {Encoding.ASCII.GetString(after.Body)}");
        }

        private void Tunnels()
        {
            Refused("/tunnel/0/x", "HttpError", "a tunnel without CONNECT");
            Connect($"127.0.0.1:{refused}", "nobody", 502);
            Ended("nobody", "HttpError", open: true);
            Connect("127.0.0.1:1", "forbidden", 502);
            Ended("forbidden", "PermissionError", open: true);
            Connect("localhost:80", "name", 502);
            Ended("name", "HttpError", open: true);

            // The client finishes first, and the answer still arrives.
            using (Client client = Connect(Origin, "half", 200, "RAW total\n123"))
            {
                client.Write(new string('x', 500_000));
                client.Socket.Shutdown(SocketShutdown.Send);
                Require(client.Rest() == "total 500003", "half-close by the client");
            }
            Ended("half", "none");
            // The origin finishes first, and it still gets the rest.
            using (Client client = Connect(Origin, "reverse", 200, "RAW first\n"))
            {
                Require(client.Rest() == "done", "half-close by the origin");
                client.Write("late");
                client.Socket.Shutdown(SocketShutdown.Send);
            }
            Ended("reverse", "none");
            Eventually("octets after the origin finished", () => Asked("/late") == 4);
            using (Client client = Connect(Origin, "idle", 200, "RAW total\n"))
            {
                // Traffic in one direction keeps both alive for longer than idle_ms.
                for (int at = 0; at < 6; at++) { Thread.Sleep(200); client.Write("."); }
                var clock = Stopwatch.StartNew();
                client.Rest();
                Require(clock.ElapsedMilliseconds is > 400 and < 5000, $"an idle tunnel ends after idle_ms, not {clock.ElapsedMilliseconds}");
            }
            Ended("idle", "HttpError");
            using (Client client = Connect(Origin, "reset", 200, "RAW total\n")) client.Socket.LingerState = new LingerOption(true, 0);
            Ended("reset", "HttpError");
        }

        private void Targets(int plain)
        {
            int Status(int port, string line)
            {
                using var client = new Client(port);
                client.Write(line + " HTTP/1.1\r\nHost: a\r\n\r\n");
                return client.Head().Status;
            }
            Require(Status(plain, $"GET {Url("/all/10/length/1")}") == 400 && Status(plain, $"CONNECT {Origin}") == 400, "an ordinary listener refuses proxy targets");
            foreach (string line in new[] { "CONNECT /x", "CONNECT 127.0.0.1", "CONNECT 127.0.0.1:", "CONNECT http://a:1/", "GET a:1", "GET http://u@a/", "GET http:///x", "GET ftp://a/" })
                Require(Status((int)_proxy.Port, line) == 400, "malformed target: " + line);
        }

        // ---- Tools. ----

        private static string Url(string path) => "http://proxied.test" + path;
        private Client Get(string path, string id = "") => Send("GET", path, id);
        private Client Send(string method, string path, string id = "")
        {
            var client = new Client((int)_proxy.Port);
            client.Write($"{method} {Url(path)} HTTP/1.1\r\nHost: a\r\nX-Case: {id}\r\n\r\n");
            return client;
        }

        private Client Connect(string authority, string id, int status, string first = "")
        {
            var client = new Client((int)_proxy.Port);
            client.Write($"CONNECT {authority} HTTP/1.1\r\nHost: a\r\nX-Case: {id}\r\n\r\n{first}");
            Reply head = client.Head();
            Require(head.Status == status, $"CONNECT {authority}: {head.Status}");
            Require(status != 200 || head.Fields.Count == 0, "a tunnel answer has no fields");
            return client;
        }

        private void Refused(string path, string error, string label)
        {
            using Client client = Get(path, path);
            Reply reply = client.Read();
            Require(reply.Status == 502 && Encoding.ASCII.GetString(reply.Body) == error, $"{label}: {reply.Status} {Encoding.ASCII.GetString(reply.Body)}");
            Ended(path, error, open: true);
        }

        private void Ended(string id, string error, bool open = false)
        {
            Eventually(id + " ends", () => _outcomes.ContainsKey(id));
            Require(_outcomes[id] == new Outcome(error, open), $"{id}: {_outcomes[id]}");
        }

        // The origin's own counters, without the proxy.
        private int Asked(string path)
        {
            using var client = new Client(origin);
            client.Write($"GET {path} HTTP/1.1\r\nHost: a\r\n\r\n");
            return int.Parse(Encoding.ASCII.GetString(client.Read().Body));
        }

        private static void Eventually(string label, Func<bool> condition)
        {
            var clock = Stopwatch.StartNew();
            while (!condition())
            {
                Require(clock.ElapsedMilliseconds < 10_000, label);
                Thread.Sleep(5);
            }
        }
    }

    private sealed record Reply(int Status, List<(string Name, string Value)> Fields, byte[] Body, bool Complete)
    {
        internal string[] Values(string name) => Fields.Where(field => field.Name.Equals(name, StringComparison.OrdinalIgnoreCase)).Select(field => field.Value).ToArray();
        internal string? Value(string name) => Values(name).FirstOrDefault();
    }

    private sealed class Client : IDisposable
    {
        internal Socket Socket { get; } = new(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { ReceiveTimeout = 15000, SendTimeout = 15000, NoDelay = true };
        private readonly NetworkStream _stream;
        internal Client(int port) { Socket.Connect(IPAddress.Loopback, port); _stream = new NetworkStream(Socket); }
        internal void Get(string url) => Write($"GET {url} HTTP/1.1\r\nHost: a\r\n\r\n");
        internal void Write(string text)
        {
            // A proxy that has answered already may close.
            try { _stream.Write(Encoding.Latin1.GetBytes(text)); } catch (IOException) { }
        }
        private string Line()
        {
            var line = new StringBuilder();
            for (int next; (next = _stream.ReadByte()) != '\n';) line.Append(next < 0 ? throw new EndOfStreamException() : (char)next);
            return line.ToString().TrimEnd('\r');
        }
        internal Reply Head()
        {
            int status = int.Parse(Line().Split(' ')[1]);
            var fields = new List<(string, string)>();
            for (string line; (line = Line()).Length != 0;) fields.Add((line[..line.IndexOf(':')], line[(line.IndexOf(':') + 1)..].Trim()));
            return new(status, fields, [], true);
        }
        internal Reply Read(bool head = false)
        {
            Reply reply = Head();
            if (head) return reply;
            var body = new MemoryStream();
            bool complete = false;
            try
            {
                void Take(int count)
                {
                    byte[] part = new byte[count];
                    int got = _stream.ReadAtLeast(part, count, throwOnEndOfStream: false);
                    body.Write(part, 0, got);
                    if (got != count) throw new EndOfStreamException();
                }
                if (reply.Value("Content-Length") is { } length) Take(int.Parse(length));
                else
                {
                    Require(reply.Value("Transfer-Encoding") == "chunked", "a response has framing");
                    for (int size; (size = Convert.ToInt32(Line(), 16)) != 0;) { Take(size); Require(Line() == "", "chunk end"); }
                    Require(Line() == "", "last chunk end");
                }
                complete = true;
            }
            catch (IOException) { }
            return reply with { Body = body.ToArray(), Complete = complete };
        }
        internal string Rest()
        {
            var rest = new MemoryStream();
            try { _stream.CopyTo(rest); } catch (IOException) { }
            return Encoding.ASCII.GetString(rest.ToArray());
        }
        public void Dispose() => Socket.Dispose();
    }

    /// <summary>An origin whose path says how it behaves. Its threads are in the parent process.</summary>
    private sealed class ScriptedOrigin : IAsyncDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private int _requests, _closed, _late;
        private long _sent;
        internal int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;
        internal static byte[] Pattern(int size) => [.. Enumerable.Range(0, size).Select(at => (byte)(at * 31 + (at >> 8)))];

        internal ScriptedOrigin()
        {
            // So that a large upload cannot disappear into socket buffers.
            _listener.Server.ReceiveBufferSize = 16384;
            _listener.Start(64);
            new Thread(() =>
            {
                try { while (true) { Socket peer = _listener.AcceptSocket(); new Thread(() => Serve(peer)) { IsBackground = true }.Start(); } }
                catch (SocketException) { }
            }) { IsBackground = true }.Start();
        }

        private void Serve(Socket peer)
        {
            peer.NoDelay = true;
            using (peer)
            using (var stream = new NetworkStream(peer))
            try
            {
                string Line()
                {
                    var line = new StringBuilder();
                    for (int next; (next = stream.ReadByte()) != '\n';) line.Append(next < 0 ? throw new EndOfStreamException() : (char)next);
                    return line.ToString().TrimEnd('\r');
                }
                void Text(string text) => stream.Write(Encoding.Latin1.GetBytes(text));
                void Whole(string fields, byte[] body) { Text($"HTTP/1.1 200 OK\r\n{fields}Content-Length: {body.Length}\r\n\r\n"); stream.Write(body); }
                while (true)
                {
                    string request = Line();
                    if (request.StartsWith("RAW ", StringComparison.Ordinal)) { Raw(request[4..]); return; }
                    var seen = new StringBuilder(request + "\r\n");
                    int length = 0; bool chunked = false;
                    for (string line; (line = Line()).Length != 0;)
                    {
                        seen.Append(line).Append("\r\n");
                        if (line.StartsWith("Content-Length: ", StringComparison.Ordinal)) length = int.Parse(line[16..]);
                        if (line == "Transfer-Encoding: chunked") chunked = true;
                    }
                    string[] path = request.Split(' ')[1].Split('/');
                    int size = path.Length > 2 && int.TryParse(path[2], out int parsed) ? parsed : 0;
                    Interlocked.Increment(ref _requests);
                    if (path[1] == "early") { Text("HTTP/1.1 413 Large\r\nContent-Length: 5\r\n\r\nearly"); Thread.Sleep(1000); return; }
                    var body = new MemoryStream();
                    void Take(int count) { byte[] part = new byte[count]; stream.ReadExactly(part); body.Write(part); }
                    if (chunked) { for (int next; (next = Convert.ToInt32(Line(), 16)) != 0;) { Take(next); Line(); } Line(); }
                    else Take(length);
                    switch (path[1])
                    {
                        case "length":
                            Text($"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {size}\r\n\r\n");
                            if (!request.StartsWith("HEAD", StringComparison.Ordinal)) stream.Write(Pattern(size));
                            break;
                        case "chunked":
                            Text("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n");
                            foreach (byte[] part in Pattern(size).Chunk(7001)) { Text($"{part.Length:x}\r\n"); stream.Write(part); Text("\r\n"); }
                            Text("0\r\n\r\n");
                            break;
                        case "close": Text("HTTP/1.1 200 OK\r\n\r\n"); stream.Write(Pattern(size)); return;
                        case "nothing": Text("HTTP/1.1 204 None\r\n\r\n"); break;
                        case "headers":
                            Text("HTTP/1.1 418 T\r\nSet-Cookie: a=1\r\nX-Kept: origin\r\nSet-Cookie: b=2\r\nKeep-Alive: 1\r\nConnection: X-Hop\r\nX-Hop: 1\r\nX-Kept: again\r\nContent-Length: 0\r\n\r\n");
                            break;
                        case "echo": Whole("", [.. Encoding.Latin1.GetBytes(seen + "\r\n"), .. body.ToArray()]); break;
                        case "dead": return;
                        case "headonly": Text("HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n"); return;
                        case "twolengths": Text("HTTP/1.1 200 OK\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nxx"); return;
                        case "badchunk": Text("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n"); return;
                        case "truncated":
                            Text(path[2] == "length" ? "HTTP/1.1 200 OK\r\nContent-Length: 50000\r\n\r\npart" : "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\npart\r\n");
                            Thread.Sleep(50);
                            return;
                        case "endless":
                            Text("HTTP/1.1 200 OK\r\nContent-Length: 2000000000\r\n\r\n");
                            Interlocked.Exchange(ref _sent, 0);
                            byte[] block = new byte[65536];
                            try { while (true) { stream.Write(block); Interlocked.Add(ref _sent, block.Length); } }
                            catch (IOException) { Interlocked.Increment(ref _closed); return; }
                        case "requests": Whole("", Encoding.ASCII.GetBytes(_requests.ToString())); break;
                        case "closed": Whole("", Encoding.ASCII.GetBytes(_closed.ToString())); break;
                        case "sent": Whole("", Encoding.ASCII.GetBytes(Interlocked.Read(ref _sent).ToString())); break;
                        case "late": Whole("", Encoding.ASCII.GetBytes(Volatile.Read(ref _late).ToString())); break;
                        default: Text("HTTP/1.1 404 No\r\nContent-Length: 0\r\n\r\n"); break;
                    }
                }

                void Raw(string script)
                {
                    if (script == "first") { Text("done"); peer.Shutdown(SocketShutdown.Send); }
                    byte[] buffer = new byte[65536];
                    int total = 0;
                    for (int count; (count = stream.Read(buffer)) != 0;) total += count;
                    if (script == "first") Volatile.Write(ref _late, total); else Text($"total {total}");
                }
            }
            catch (IOException) { }
        }

        public ValueTask DisposeAsync() { _listener.Stop(); return default; }
    }
}
