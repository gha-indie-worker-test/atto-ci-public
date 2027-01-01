using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Channels;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

internal static class SourceHttpReadRelayProbe
{
    private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(5);

    internal static async Task Run()
    {
        string[] keys = ["ATTO_ROOT_CARRIERS", "ATTO_CONTROL_CARRIERS", "ATTO_SHARED_CARRIERS",
            "ATTO_ISOLATED_CARRIERS", "ATTO_SCHEDULER_RECEIPT"];
        string?[] previous = keys.Select(Environment.GetEnvironmentVariable).ToArray();
        try
        {
            string?[] split = [null, "1", "1", "1", null];
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], split[i]);
            await SourceHttpEnvironment.RunAsync(Verify).WaitAsync(TimeSpan.FromSeconds(20));
        }
        finally
        {
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], previous[i]);
        }
        Console.WriteLine("ATTO_NET_SOURCE_HTTP_READ_COMPLETION_PASS");
    }

    private static async Task Verify()
    {
        RequireControl();
        var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
        int receives = 0;
        var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
        {
            var mail = new SourceHttpMail(context, exchange);
            mail.BeginLogicalReceive(async () =>
            {
                Require(Thread.CurrentThread.Name?.StartsWith("ores-net-private-", StringComparison.Ordinal) == true,
                    "body delivery must run in the isolated owner domain");
                var request = mail.Claim();
                Require(request.BodyText() == "body", "every fragmented body octet retained");
                Interlocked.Increment(ref receives);
                await mail.Await(request.Respond(200, "text/plain", "body"));
                mail.End();
            });
        }) { SourceGeneralAsync = true });
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using var peer = new TcpClient();
        await peer.ConnectAsync(IPAddress.Loopback, (int)listener.Port, deadline.Token);
        using NetworkStream stream = peer.GetStream();
        Task<SourceHttpExchange> first = listener.AcceptAsync();
        await stream.WriteAsync("POST /fragment HTTP/1.1\r"u8.ToArray(), deadline.Token);
        await Eventually(() => listener.Active == 1);
        Require(!first.IsCompleted, "split request line must wait");
        await stream.WriteAsync("\nHost: localhost\r\nContent-Length: 4\r\n\r\nbo"u8.ToArray(), deadline.Token);
        await Task.Delay(10, deadline.Token);
        Require(!first.IsCompleted, "partial body must wait");
        await stream.WriteAsync("dy"u8.ToArray(), deadline.Token);
        handler.Dispatch(await first.WaitAsync(Deadline));
        RequireControl();
        await CheckResponse(stream, "body", deadline.Token);
        await Eventually(() => listener.Completed == 1 && listener.Active == 0);
        // The next bytes on the same connection must acquire a fresh root
        // request admission. Its idle prefill has no actor/mailbox authority.
        Task<SourceHttpExchange> second = listener.AcceptAsync();
        await stream.WriteAsync("GET /next HTTP/1.1\r\nHost: localhost\r\n\r\n"u8.ToArray(), deadline.Token);
        SourceHttpExchange request = await second.WaitAsync(Deadline);
        RequireControl();
        await request.Respond(200, "text/plain", "next");
        await CheckResponse(stream, "next", deadline.Token);
        await Eventually(() => listener.Completed == 2 && listener.Active == 0);
        // Retire both the idle keepalive refill and an admitted partial body
        // while neither has completed. Neither may publish another request.
        using var partial = new TcpClient();
        await partial.ConnectAsync(IPAddress.Loopback, (int)listener.Port, deadline.Token);
        await partial.GetStream().WriteAsync(
            "POST /cancel HTTP/1.1\r\nHost: localhost\r\nContent-Length: 4\r\n\r\na"u8.ToArray(), deadline.Token);
        Task<SourceHttpExchange> canceled = listener.AcceptAsync();
        await Eventually(() => listener.Active == 1);
        await Task.Delay(10, deadline.Token);
        Require(!canceled.IsCompleted, "cancelled partial request is still pending");
        await listener.ShutdownAsync(1000).WaitAsync(Deadline);
        RequireControl();
        try
        {
            _ = await canceled.WaitAsync(Deadline);
            throw new InvalidOperationException("Cancelled read published a source request");
        }
        catch (ChannelClosedException) { }
        Require(listener.Active == 0 && listener.Completed == 3 && receives == 1,
            "read cancellation retires one admission and never replays a request");
    }

    private static async Task CheckResponse(NetworkStream stream, string body, CancellationToken cancellation)
    {
        byte[] expected = Encoding.ASCII.GetBytes(
            $"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {body.Length}\r\n\r\n{body}");
        byte[] actual = new byte[expected.Length];
        await stream.ReadExactlyAsync(actual, cancellation);
        Require(actual.AsSpan().SequenceEqual(expected), "exact persistent HTTP response");
    }

    private static async Task Eventually(Func<bool> condition)
    {
        using var deadline = new CancellationTokenSource(Deadline);
        while (!condition()) await Task.Delay(5, deadline.Token);
    }

    private static void RequireControl() =>
        Require(Thread.CurrentThread.Name?.StartsWith("ores-net-control-", StringComparison.Ordinal) == true,
            "framing delivery must resume the owning control carrier");

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new InvalidOperationException("HTTP read completion probe failed: " + label);
    }
}
