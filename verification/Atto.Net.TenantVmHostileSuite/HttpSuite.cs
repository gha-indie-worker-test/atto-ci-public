// Tenants that call web servers, run from .NET. The guest is relay.atto of tests/tenant-vm/lowered/typed in
// atto-source.llvm: it gets a page and posts it to another server, and where it cannot get it, it posts the reason instead.
// Both servers are here. What the service itself refuses, and TLS, is tested there.
using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Atto.Net.Tenancy;

internal sealed class HttpSuite : IDisposable
{
    private const int Http = 0, Relayer = 1;
    private readonly TenantVMHost _host;
    private readonly TenantHttp _http;
    private readonly TenantGuest _guest;
    private readonly ActorTypes _types;
    private readonly Server _server = new();

    public static int Run(string corePath, string guests)
    {
        using var suite = new HttpSuite(corePath, Path.Combine(guests, "atto_typed_relay"));
        suite.Permissions();
        suite.Refusals();
        suite.ManyAtOnce();
        Console.WriteLine("HTTP_SUITE_PASS");
        return 0;
    }

    private HttpSuite(string corePath, string guest)
    {
        _host = new TenantVMHost(corePath, 4, 100);
        using JsonDocument manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(guest, "manifest.json")));
        string library = manifest.RootElement.GetProperty("library").GetString()!, digest = manifest.RootElement.GetProperty("sha256").GetString()!;
        _guest = _host.LoadGuest(Path.Combine(guest, library), digest, GuestTrust.Reviewed);
        _types = _host.ReadActorTypes(File.ReadAllText(Path.Combine(guest, "actors.json")), digest);
        _http = new TenantHttp(_host, 2);
    }

    public void Dispose()
    {
        _server.Dispose();
        _http.Dispose();
        _types.Dispose();
        _guest.Dispose();
        _host.Dispose();
    }

    // /page/NAME is a page that says NAME, and what is posted to /seen/NAME is kept.
    private sealed class Server : IDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        public ConcurrentDictionary<string, string> Seen { get; } = new();
        public int Port { get; }

        public Server()
        {
            _listener.Start(512);
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _ = Accept();
        }
        public string At(string path) => $"http://127.0.0.1:{Port}{path}";
        public void Dispose() => _listener.Dispose();

        private async Task Accept()
        {
            try
            {
                while (true) _ = Serve(await _listener.AcceptTcpClientAsync());
            }
            catch (Exception error) when (error is SocketException or ObjectDisposedException) { }
        }

        private async Task Serve(TcpClient client)
        {
            using TcpClient owned = client;
            try
            {
                NetworkStream stream = client.GetStream();
                var bytes = new byte[4096];
                string request = "";
                int end, length = 0;
                do
                {
                    int count = await stream.ReadAsync(bytes);
                    if (count == 0) return;
                    if (request.Length == 0 && bytes[0] == 0x16) return; // TLS, which this server has not
                    request += Encoding.Latin1.GetString(bytes, 0, count);
                    end = request.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                    const string Length = "Content-Length: ";
                    string? line = end < 0 ? null : request[..end].Split("\r\n").FirstOrDefault(l => l.StartsWith(Length, StringComparison.Ordinal));
                    length = line is null ? 0 : int.Parse(line.AsSpan(Length.Length), System.Globalization.CultureInfo.InvariantCulture);
                } while (end < 0 || request.Length < end + 4 + length);
                string path = request.Split(' ')[1], page = "no such page";
                if (path == "/never")
                {
                    _ = await stream.ReadAsync(bytes); // until the caller hangs up
                    return;
                }
                if (path.StartsWith("/page/", StringComparison.Ordinal)) page = path[6..];
                if (path.StartsWith("/seen/", StringComparison.Ordinal))
                {
                    Seen[path[6..]] = request[(end + 4)..];
                    page = "";
                }
                await stream.WriteAsync(Encoding.Latin1.GetBytes($"HTTP/1.1 200 OK\r\nContent-Length: {page.Length}\r\n\r\n{page}"));
            }
            catch (IOException) { } // the caller hung up
        }
    }

    private sealed record Tenant(HttpSuite Suite, string Name, TenantVM Vm, TenantActor Http, TenantActor Relayer) : IDisposable
    {
        // What the server then got, or - if nothing.
        public string Relay(string from)
        {
            string to = Suite._server.At("/seen/" + Name);
            byte[] message = Suite._types.Message(HttpSuite.Relayer, $$"""{"from": "{{from}}", "to": "{{to}}"}""");
            Same(Relayer.Call(message, [], out _), TenantVMStatus.Ok);
            Same(Vm.WaitIdle(TimeSpan.FromSeconds(20)), true, "idle");
            return Suite._server.Seen.TryRemove(Name, out string? got) ? got : "-";
        }
        public void Dispose()
        {
            Http.Dispose();
            Relayer.Dispose();
            Vm.Dispose();
        }
    }

    private static void Same<T>(T got, T want, string what = "")
    {
        if (!EqualityComparer<T>.Default.Equals(got, want)) throw new InvalidOperationException($"{what} got {got}, want {want}");
    }

    private Tenant Open(string name, HttpGrant grant)
    {
        TenantVM vm = _host.Open(name, _guest, TimeSpan.FromSeconds(5));
        TenantActor http = _http.Open(vm, Http, _types, grant), relayer = vm.Spawn(Relayer);
        Same(relayer.Call(_types.Arguments(Relayer, """[{"ActorRef": 0}]""", [http]), [], out _), TenantVMStatus.Ok);
        return new Tenant(this, name, vm, http, relayer);
    }

    private static HttpScopes Allow(string servers) => new() { Allow = servers };

    // That each permission lands in the field with its name.
    private void Permissions()
    {
        string page = _server.At("/page/hello");
        var all = new HttpGrant(Allow("127.0.0.1"));
        using (Tenant tenant = Open("all", all))
        {
            Same(tenant.Relay(page), "200 hello");
            Same(tenant.Relay("http://10.0.0.1/"), "permission_denied");
            Same(tenant.Relay("ftp://127.0.0.1/"), "invalid_request");
            Same(_http.HasTls, true, "TLS in the core");
            Same(tenant.Relay($"https://127.0.0.1:{_server.Port}/"), "tls"); // the server has none
            Same(tenant.Http.Stop(), TenantVMStatus.Ok);
            Same(tenant.Relay(page), "-");
        }
        using (Tenant none = Open("none", new HttpGrant(new HttpScopes()))) Same(none.Relay(page), "-");
        using (Tenant hasty = Open("hasty", all with { Timeout = TimeSpan.FromMilliseconds(200) })) Same(hasty.Relay(_server.At("/never")), "timeout");
        using (Tenant small = Open("small", all with { MaxBodyBytes = 4 }))
        {
            Same(small.Relay(page), "resource_limit");
            Same(small.Relay(_server.At("/page/four")), "200 four");
        }

        Func<HttpScopes, HttpGrant>[] ceilings =
        [
            s => all with { Host = s }, s => all with { Artifact = s }, s => all with { Launch = s },
            s => all with { Tenant = s }, s => all with { Actor = s }, s => all with { Delegation = s }
        ];
        (HttpScopes Scopes, string Want)[] less =
        [
            (Allow("a.com,127.0.0.1:" + _server.Port), "200 hello"),
            (Allow("*"), "-"), // public servers only
            (Allow("127.0.0.1:1"), "-"),
            (new HttpScopes(), "-"),
            (Allow("127.0.0.1") with { Deny = "127.0.0.1" }, "-")
        ];
        for (int i = 0; i < less.Length; ++i)
        {
            for (int ceiling = 0; ceiling < ceilings.Length; ++ceiling)
            {
                using Tenant tenant = Open($"less.{i}.{ceiling}", ceilings[ceiling](less[i].Scopes));
                Same(tenant.Relay(page), less[i].Want, $"ceiling {ceiling} with {less[i].Scopes}");
            }
        }
    }

    private static string Refused(Action open)
    {
        try { open(); }
        catch (ValueRefusedException error) { return error.Message; }
        throw new InvalidOperationException("it was allowed");
    }

    private void Refusals()
    {
        using TenantVM vm = _host.Open("refusals", _guest, TimeSpan.FromSeconds(5));
        string Why(int kind, HttpGrant grant) => Refused(() => _http.Open(vm, kind, _types, grant));
        var all = new HttpGrant(Allow("*"));
        Same(Why(Http, new HttpGrant(Allow("a.com\0.b.com"))), "a text holds a NUL");
        Same(Why(Http, new HttpGrant(Allow("a.com,http://b.com"))), "\"http://b.com\" is no host, address or *");
        Same(Why(Relayer, all).Contains("HttpCall", StringComparison.Ordinal), true);
        foreach (HttpGrant never in (HttpGrant[])[all with { Timeout = TimeSpan.Zero }, all with { MaxOpen = 0 }, all with { MaxBodyBytes = 0 }])
            Same(Why(Http, never), "the grant allows no call at all");
        Refused(() => new TenantHttp(_host, 1, "/none.pem"));
        vm.Kill();
        vm.WaitClosed();
        try
        {
            _http.Open(vm, Http, _types, all);
            throw new InvalidOperationException("a tenant that has ended got web servers");
        }
        catch (TenantVMException) { }
    }

    private void ManyAtOnce()
    {
        Exception? failure = null;
        Thread[] threads = [.. Enumerable.Range(0, 20).Select(number => new Thread(() =>
        {
            try
            {
                string name = "many." + number;
                using Tenant tenant = Open(name, new HttpGrant(Allow("127.0.0.1")));
                for (int i = 0; i < 20; ++i) Same(tenant.Relay(_server.At("/page/" + name)), "200 " + name);
            }
            catch (Exception error) { failure = error; }
        }))];
        foreach (Thread thread in threads) thread.Start();
        foreach (Thread thread in threads) thread.Join();
        if (failure is not null) throw new InvalidOperationException("one of many tenants", failure);
    }
}
