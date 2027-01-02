using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

/// <summary>Regressions for the hosted source root: continuation admission,
/// accept recovery, the outbound client limits and exact file grants. Cases
/// that need launch grants or a private descriptor limit run in a child.</summary>
internal static partial class SourceHttpRegressionProbe
{
    private const string ChildMarker = "http-regression-child";
    private const int BodyLimit = 8 * 1024 * 1024;

    internal static async Task RunAsync()
    {
        await ManyParkedReadersResume();
        Console.WriteLine("ATTO_NET_SOURCE_PARKED_READERS_RESUME_PASS");
        await RefusedRequestStillAnswers();
        Console.WriteLine("ATTO_NET_HTTP_REFUSED_REQUEST_RESPONSE_PASS");
        await using (var origin = new Origin())
            await RunChild("client", $"--allow-net-connect=127.0.0.1:{origin.Port}");
        Console.WriteLine("ATTO_NET_HTTP_CLIENT_LIMITS_PASS");
        // Descriptor limits and source file reads are POSIX-only.
        if (OperatingSystem.IsWindows()) return;
        await RunChild("accept");
        Console.WriteLine("ATTO_NET_HTTP_ACCEPT_RECOVERY_PASS");
        await ExactFileGrants();
        Console.WriteLine("ATTO_NET_SOURCE_READ_NOFOLLOW_PASS");
    }

    internal static async Task<bool> TryRunChildAsync(string[] args)
    {
        int marker = Array.IndexOf(args, ChildMarker);
        if (marker < 0) return false;
        string[] rest = args[(marker + 2)..];
        await (args[marker + 1] switch
        {
            "accept" => AcceptRecovery(),
            "client" => ClientLimits(args[0][(args[0].IndexOf('=') + 1)..]),
            "read" => ReadGranted(rest[0], bool.Parse(rest[1])),
            _ => throw new ArgumentException("unknown regression child")
        });
        return true;
    }

    private static void Require(bool value, string label)
    { if (!value) throw new Exception("HTTP regression failed: " + label); }

    private static async Task RunChild(string mode, string? grant = null, params string[] arguments)
    {
        string host = Environment.ProcessPath ?? throw new InvalidOperationException("probe path");
        var start = new ProcessStartInfo(host);
        if (Path.GetFileNameWithoutExtension(host) == "dotnet")
            start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "Ores.Net.HttpProbe.dll"));
        if (grant is not null) { start.ArgumentList.Add(grant); start.ArgumentList.Add("--"); }
        start.ArgumentList.Add(ChildMarker);
        start.ArgumentList.Add(mode);
        foreach (string argument in arguments) start.ArgumentList.Add(argument);
        using Process child = Process.Start(start)!;
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        try { await child.WaitForExitAsync(deadline.Token); }
        catch (OperationCanceledException) { child.Kill(); throw new TimeoutException($"{mode} regression hung"); }
        Require(child.ExitCode == 0, $"{mode} child exit {child.ExitCode}");
    }

    // Far more parked awaits than the root scheduler reserves places for.
    private static async Task ManyParkedReadersResume()
    {
        const int readers = 500;
        int resumed = 0;
        Task root = SourceHttpEnvironment.RunAsync(async () =>
        {
            var channels = new List<SourceChannel<long>>();
            var tasks = new List<SourceTaskHandle<long>>();
            for (int at = 0; at < readers; at++)
            {
                SourceChannel<long> channel = SourceHttpEnvironment.CreateChannel<long>(1);
                channels.Add(channel);
                tasks.Add(SourceHttpEnvironment.StartTask<long>(async () =>
                {
                    long value = await channel.ReadAsync(SourceHttpEnvironment.CurrentSourceCancellation());
                    Interlocked.Increment(ref resumed);
                    return value;
                }));
                await Task.Yield();
            }
            foreach (SourceChannel<long> channel in channels)
                await channel.WriteAsync(1, SourceHttpEnvironment.CurrentSourceCancellation());
            foreach (SourceTaskHandle<long> task in tasks) await task.JoinAsync();
        });
        try { await root.WaitAsync(TimeSpan.FromSeconds(20)); }
        catch (TimeoutException) { throw new TimeoutException($"only {resumed} of {readers} parked readers resumed"); }
        Require(resumed == readers, "every parked reader resumed once");
    }

    // Closing with unread request bytes sends a reset, which can destroy the
    // response before the peer reads it.
    private static async Task RefusedRequestStillAnswers()
    {
        await SourceHttpEnvironment.RunAsync(async () =>
        {
            SourceHttpListener listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 5000);
            for (int attempt = 0; attempt < 20; attempt++)
            {
                string response = await Task.Run(() =>
                {
                    using var peer = Connect(listener.Port);
                    peer.Send(Encoding.ASCII.GetBytes("GET / HTTP/1.1\r\nHost: a\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\n" +
                        new string('x', 32 * 1024)));
                    Thread.Sleep(20);
                    return ReadAll(peer);
                });
                Require(response.StartsWith("HTTP/1.1 400 ", StringComparison.Ordinal), "refused request received its 400");
            }
            await listener.ShutdownAsync(1000);
        });
    }

    private static Socket Connect(long port)
    {
        var peer = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
        { ReceiveTimeout = 5000, SendTimeout = 5000 };
        peer.Connect(IPAddress.Loopback, (int)port);
        return peer;
    }

    private static string ReadAll(Socket peer)
    {
        var text = new StringBuilder();
        byte[] buffer = new byte[4096];
        for (int count; (count = peer.Receive(buffer)) != 0;) text.Append(Encoding.ASCII.GetString(buffer, 0, count));
        return text.ToString();
    }

    private static async Task AcceptRecovery()
    {
        await SourceHttpEnvironment.RunAsync(async () =>
        {
            SourceHttpListener listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 5000);
            Task serving = listener.ServeAsync(async exchange => { await exchange.Respond(200, "text/plain", "ok"); }, 1);
            await Task.Run(() =>
            {
                byte[] request = "GET / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n"u8.ToArray();
                using (Socket warm = Connect(listener.Port))
                {
                    warm.Send(request);
                    Require(ReadAll(warm).EndsWith("ok", StringComparison.Ordinal), "request before exhaustion");
                }
                using var peer = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
                { ReceiveTimeout = 5000, SendTimeout = 5000 };
                // This test blocks one pool thread, and the accept delay ends on
                // another. CoreCLR cannot start a thread without a descriptor.
                using (var together = new Barrier(3))
                    Task.WaitAll([.. Enumerable.Range(0, 2).Select(_ => Task.Run(() => together.SignalAndWait())), Task.Run(() => together.SignalAndWait())]);
                LimitDescriptors(256);
                var held = new List<int>();
                for (int fd; (fd = Duplicate(0)) >= 0;) held.Add(fd);
                Require(held.Count != 0, "descriptor table filled");
                peer.Connect(IPAddress.Loopback, (int)listener.Port);
                Thread.Sleep(300);
                foreach (int fd in held) Close(fd);
                // Linux keeps the refused connection queued. The macOS kernel
                // closes it when accept fails, so the next client must work.
                using Socket? next = OperatingSystem.IsMacOS() ? Connect(listener.Port) : null;
                Socket served = next ?? peer;
                served.Send(request);
                Require(ReadAll(served).EndsWith("ok", StringComparison.Ordinal), "listener accepts again after exhaustion");
            });
            await listener.ShutdownAsync(1000);
            try { await serving; } catch (Exception error) when (error is OperationCanceledException or System.Threading.Channels.ChannelClosedException) { }
        });
    }

    private static unsafe void LimitDescriptors(nuint count)
    {
        int resource = OperatingSystem.IsMacOS() ? 8 : 7;
        nuint* limit = stackalloc nuint[2];
        Require(GetLimit(resource, limit) == 0, "read descriptor limit");
        limit[0] = count;
        Require(SetLimit(resource, limit) == 0, "lower descriptor limit");
    }

    private static async Task ClientLimits(string endpoint)
    {
        string origin = "http://" + endpoint;
        long code = await SourceHttpEnvironment.RunProcessAsync(async () =>
        {
            GuestError? configured = SourceHttpEnvironment.ConfigureHttpPool(origin, 1, 32, 10000, 10000, 30000);
            Require(configured is null, "pool configured");
            foreach (string name in new[] { "Host", "connection", "Content-Length", "Transfer-Encoding", "Upgrade",
                "Keep-Alive", "proxy-connection", "TE", "Trailer" })
                Require(await Failure(() => Get(origin + "/length/0", name)) == "HttpError", $"{name} belongs to the transport");
            Require(await Length(origin + "/length/3", "X-Ordinary") == 3, "ordinary header accepted");
            foreach (string framing in new[] { "length", "chunked", "close" })
            {
                Require(await Length($"{origin}/{framing}/{BodyLimit}") == BodyLimit, $"{framing} body at the limit");
                Require(await Failure(() => Length($"{origin}/{framing}/{BodyLimit + 1}")) == "ResourceLimitError",
                    $"{framing} body above the limit");
            }

            // One connection: released slots are granted in arrival order.
            SourceClientResponse first = await Get(origin + "/length/0");
            var order = new List<int>();
            var waiting = new List<Task>();
            for (int at = 0; at < 16; at++)
            {
                int index = at;
                waiting.Add(Queued());
                async Task Queued()
                {
                    SourceClientResponse response = await Get(origin + "/length/0");
                    lock (order) order.Add(index);
                    await response.Close();
                }
                await Task.Delay(5);
            }
            await first.Close();
            await Task.WhenAll(waiting);
            Require(order.SequenceEqual(Enumerable.Range(0, 16)), "FIFO pool admission " + string.Join(',', order));
            return 0;
        }, outboundHttp: true);
        Require(code == 0, "client root exit");
    }

    private static Task<SourceClientResponse> Get(string url, string? header = null) =>
        SourceHttpEnvironment.HttpRequest("GET", url,
            header is null ? [] : [new KeyValuePair<string, string>(header, "1")], null);

    private static async Task<int> Length(string url, string? header = null)
    {
        SourceClientResponse response = await Get(url, header);
        try
        {
            SourceClientBody body = response.TakeBody();
            int total = 0;
            for (int count; (count = await body.ReadChunk(8192, bytes => bytes.Length)) != 0;) total += count;
            return total;
        }
        finally { await response.Close(); }
    }

    private static async Task<string> Failure<T>(Func<Task<T>> operation)
    {
        try { await operation(); return "none"; }
        catch (GuestThrowSignal failure) { return failure.Error.Name; }
    }

    // /FRAMING/SIZE returns SIZE octets with the named response framing.
    private sealed class Origin : IAsyncDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly Task _accepting;
        internal int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;
        internal Origin() { _listener.Start(); _accepting = Accept(); }

        private async Task Accept()
        {
            try { while (true) _ = Serve(await _listener.AcceptTcpClientAsync()); }
            catch (Exception error) when (error is SocketException or ObjectDisposedException or OperationCanceledException) { }
        }

        private static async Task Serve(TcpClient peer)
        {
            using (peer)
            try
            {
                NetworkStream stream = peer.GetStream();
                using var reader = new StreamReader(stream, Encoding.ASCII, false, 1024, leaveOpen: true);
                while (await reader.ReadLineAsync() is { } line)
                {
                    while (await reader.ReadLineAsync() is { Length: > 0 }) { }
                    string[] target = line.Split(' ')[1].Split('/');
                    byte[] body = new byte[int.Parse(target[2])];
                    string framing = target[1] switch
                    {
                        "length" => $"Content-Length: {body.Length}",
                        "chunked" => "Transfer-Encoding: chunked",
                        _ => "Connection: close"
                    };
                    await stream.WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\n{framing}\r\n\r\n"));
                    for (int at = 0; at < body.Length;)
                    {
                        int count = Math.Min(65536, body.Length - at);
                        if (target[1] == "chunked") await stream.WriteAsync(Encoding.ASCII.GetBytes($"{count:x}\r\n"));
                        await stream.WriteAsync(body.AsMemory(at, count));
                        if (target[1] == "chunked") await stream.WriteAsync("\r\n"u8.ToArray());
                        at += count;
                    }
                    if (target[1] == "chunked") await stream.WriteAsync("0\r\n\r\n"u8.ToArray());
                    if (target[1] == "close") return;
                }
            }
            catch (IOException) { /* The client refuses an oversized body. */ }
        }

        public async ValueTask DisposeAsync() { _listener.Stop(); await _accepting; }
    }

    private static async Task ExactFileGrants()
    {
        string temporary = Path.GetTempPath();
        if (OperatingSystem.IsMacOS() && !temporary.StartsWith("/private/", StringComparison.Ordinal) &&
            (temporary.StartsWith("/var/", StringComparison.Ordinal) || temporary.StartsWith("/tmp/", StringComparison.Ordinal)))
            temporary = "/private" + temporary;
        string root = Path.Combine(temporary, "atto-read-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(root, "real"));
        try
        {
            string file = Path.Combine(root, "real", "file");
            await File.WriteAllTextAsync(file, "line\n");
            File.CreateSymbolicLink(Path.Combine(root, "link"), file);
            Directory.CreateSymbolicLink(Path.Combine(root, "directory"), Path.Combine(root, "real"));
            foreach (var (path, readable) in new[] { (file, true), (Path.Combine(root, "link"), false),
                (Path.Combine(root, "directory", "file"), false) })
                await RunChild("read", "--allow-read=" + path, path, readable.ToString());
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    private static Task ReadGranted(string path, bool readable) => SourceHttpEnvironment.RunProcessAsync(async () =>
    {
        SourceOperation<SourceTextTail, SourceIoError> opened = await SourceHttpEnvironment.OpenTextTailAsync(path, 1);
        if ((opened.Error is null) != readable)
            throw new Exception($"HTTP regression failed: {path} readable={!readable} ({opened.Error?.Message})");
        return 0;
    });

    [LibraryImport("libc", EntryPoint = "getrlimit")]
    private static unsafe partial int GetLimit(int resource, nuint* limit);
    [LibraryImport("libc", EntryPoint = "setrlimit")]
    private static unsafe partial int SetLimit(int resource, nuint* limit);
    [LibraryImport("libc", EntryPoint = "dup")]
    private static partial int Duplicate(int descriptor);
    [LibraryImport("libc", EntryPoint = "close")]
    private static partial int Close(int descriptor);
}
