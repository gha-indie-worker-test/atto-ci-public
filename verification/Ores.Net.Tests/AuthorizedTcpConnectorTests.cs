using System.Net;
using System.Net.Sockets;
using Ores.Net.Runtime;

internal static class AuthorizedTcpConnectorTests
{
    private static ScopedPermissionPolicy Policy(params ScopedPermissionPolicy.Rule[] rules) =>
        ScopedPermissionPolicy.FromHost(
            new[] { ScopedPermissionPolicy.Kind.Net }, rules);

    private static void Denied(Action action, string label)
    {
        try { action(); }
        catch (UnauthorizedAccessException) { return; }
        throw new Exception("Unchecked TCP admission: " + label);
    }

    public static void Run()
    {
        // Raw sockets must not be exposed as a public guest-callable API.
        if (typeof(ScopedTcpConnector).IsPublic)
            throw new Exception("raw socket connector escaped trusted assembly boundary");

        Denied(() => AuthorizedTcpConnector.ConnectAsync(
            ScopedPermissionPolicy.DefaultDeny(), "127.0.0.1", 443).GetAwaiter().GetResult(),
            "default deny before DNS");

        var broad = Policy(new ScopedPermissionPolicy.Rule(ScopedPermissionPolicy.Kind.Net, "*"));
        var blocked = Policy(new ScopedPermissionPolicy.Rule(ScopedPermissionPolicy.Kind.Net, "*"),
            new(ScopedPermissionPolicy.Kind.Net, "127.0.0.1", true));
        Denied(() => AuthorizedTcpConnector.ConnectAsync(blocked, "127.0.0.1", 443).GetAwaiter().GetResult(),
            "numeric selected IPv4 denied");
        Denied(() => AuthorizedTcpConnector.ConnectAsync(blocked, "localhost", 443).GetAwaiter().GetResult(),
            "DNS hostname cannot override resolved IPv4 denial");

        foreach (var alias in new[] { "127.1", "0x7f.0.0.1", "127.0.0.01" })
            Denied(() => AuthorizedTcpConnector.ConnectAsync(broad, alias, 443).GetAwaiter().GetResult(),
                "ambiguous IPv4 alias: " + alias);

        // A malformed timeout must fail before DNS or socket I/O.
        try
        {
            _ = AuthorizedTcpConnector.ConnectAsync(broad, "unresolvable.invalid", 443,
                TimeSpan.Zero).GetAwaiter().GetResult();
            throw new Exception("invalid timeout admitted to host resolver");
        }
        catch (ArgumentOutOfRangeException) { }

        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            var granted = Policy(new ScopedPermissionPolicy.Rule(ScopedPermissionPolicy.Kind.Net,
                "127.0.0.1:" + port));
            using var socket = AuthorizedTcpConnector.ConnectAsync(granted,
                "127.0.0.1", port, TimeSpan.FromSeconds(3)).GetAwaiter().GetResult();
            using var accepted = listener.AcceptSocket();
            if (!socket.Connected || !accepted.Connected ||
                !Equals(socket.RemoteEndPoint, new IPEndPoint(IPAddress.Loopback, port)))
                throw new Exception("TCP did not connect to the checked numeric IPv4 endpoint");

            // Exercise the asynchronous host adapter against a real loopback
            // socket, not just the address-authorizer predicate.
            using (var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(3)))
            using (var asyncSocket = ScopedTcpConnector.ConnectAsync(
                       granted, "127.0.0.1", port, deadline.Token)
                       .GetAwaiter().GetResult())
            using (var asyncAccepted = listener.AcceptSocket())
            {
                if (!asyncSocket.Connected || !asyncAccepted.Connected ||
                    !Equals(asyncSocket.RemoteEndPoint,
                        new IPEndPoint(IPAddress.Loopback, port)))
                    throw new Exception("async TCP connected to an unchecked endpoint");
            }
            Denied(() => ScopedTcpConnector.ConnectAsync(
                    ScopedPermissionPolicy.DefaultDeny(), "127.0.0.1", port)
                    .GetAwaiter().GetResult(), "async default deny");
            Denied(() => ScopedTcpConnector.ConnectAsync(
                    blocked, "127.0.0.1", port)
                    .GetAwaiter().GetResult(), "async selected IPv4 deny");
            Denied(() => ScopedTcpConnector.ConnectAsync(
                    broad, "127.1", port)
                    .GetAwaiter().GetResult(), "async numeric alias reject");
            // An unspecified IPv4 peer can alias to the loopback listener
            // on Linux; neither host adapter may connect it.
            Denied(() => AuthorizedTcpConnector.ConnectAsync(
                broad, "0.0.0.0", port, TimeSpan.FromSeconds(2)).GetAwaiter().GetResult(),
                "deadline-bound unspecified IPv4 alias");
            Denied(() => ScopedTcpConnector.ConnectAsync(
                broad, "0.0.0.0", port).GetAwaiter().GetResult(),
                "async unspecified IPv4 alias");

            var deniedPort = Policy(new ScopedPermissionPolicy.Rule(ScopedPermissionPolicy.Kind.Net, "*"),
                new(ScopedPermissionPolicy.Kind.Net, "127.0.0.1:" + port, true));
            Denied(() => AuthorizedTcpConnector.ConnectAsync(
                deniedPort, "127.0.0.1", port).GetAwaiter().GetResult(), "selected port deny");
        }
        finally
        {
            listener.Stop();
        }
        Console.WriteLine("NET_PINNED_TCP_HOST_BOUNDARY_PASS");
    }
}
