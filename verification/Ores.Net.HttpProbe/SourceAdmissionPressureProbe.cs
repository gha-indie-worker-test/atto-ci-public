using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using Ores.Net.Runtime.Http;

/// <summary>Resource pressure must not strand admitted tasks, stop the
/// listener or destroy the response to a refused request.</summary>
internal static partial class SourceAdmissionPressureProbe
{
    private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(10);

    internal static async Task Run()
    {
        await SourceHttpEnvironment.RunAsync(ManyReadyTasks).WaitAsync(TimeSpan.FromSeconds(30));
        await SourceHttpEnvironment.RunAsync(RefusedRequestKeepsItsResponse).WaitAsync(TimeSpan.FromSeconds(30));
        if (OperatingSystem.IsMacOS() || OperatingSystem.IsLinux())
            await SourceHttpEnvironment.RunAsync(ListenerSurvivesDescriptorExhaustion).WaitAsync(TimeSpan.FromSeconds(30));
        Console.WriteLine("ATTO_NET_SOURCE_ADMISSION_PRESSURE_PASS");
    }

    private static async Task ManyReadyTasks()
    {
        const int count = 500;
        var channels = new SourceChannel<int>[count];
        var tasks = new SourceTaskHandle<int>[count];
        for (int i = 0; i < count; i++)
        {
            SourceChannel<int> channel = channels[i] = SourceHttpEnvironment.CreateChannel<int>(1);
            tasks[i] = SourceHttpEnvironment.StartTask(async () => await channel.ReadAsync(CancellationToken.None));
        }
        await SourceHttpEnvironment.SleepAsync(20);
        // One turn makes every task ready before any of them can run.
        for (int i = 0; i < count; i++) channels[i].TryWriteImmediate(i);
        long total = 0;
        foreach (SourceTaskHandle<int> task in tasks) total += await task.JoinAsync();
        Require(total == (long)count * (count - 1) / 2, "every ready task resumed");
    }

    private static async Task RefusedRequestKeepsItsResponse()
    {
        var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
        for (int attempt = 0; attempt < 20; attempt++)
        {
            using var peer = new TcpClient();
            await peer.ConnectAsync(IPAddress.Loopback, (int)listener.Port);
            NetworkStream stream = peer.GetStream();
            byte[] request = Encoding.ASCII.GetBytes("BROKEN\r\n" + new string('x', 100_000));
            await stream.WriteAsync(request.AsMemory(0, 50_000));
            await Task.Delay(2);
            await stream.WriteAsync(request.AsMemory(50_000));
            peer.Client.Shutdown(SocketShutdown.Send);
            using var response = new MemoryStream();
            await stream.CopyToAsync(response).WaitAsync(Deadline);
            Require(Encoding.ASCII.GetString(response.ToArray()).StartsWith("HTTP/1.1 400 ", StringComparison.Ordinal),
                "refused request received its complete response");
        }
        await listener.ShutdownAsync(1000).WaitAsync(Deadline);
    }

    private static async Task ListenerSurvivesDescriptorExhaustion()
    {
        var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
        using var early = new TcpClient();
        using var late = new TcpClient();
        // Create the client sockets first. Then fill the descriptor table so
        // the server cannot accept them.
        _ = early.Client; _ = late.Client;
        var held = new List<int>();
        try
        {
            while (true)
            {
                int descriptor = Dup(0);
                if (descriptor < 0) break;
                held.Add(descriptor);
                Require(held.Count < 1_100_000, "descriptor limit is finite");
            }
            await early.ConnectAsync(IPAddress.Loopback, (int)listener.Port).WaitAsync(Deadline);
            await Task.Delay(100);
        }
        finally { foreach (int descriptor in held) Close(descriptor); }
        await late.ConnectAsync(IPAddress.Loopback, (int)listener.Port).WaitAsync(Deadline);
        NetworkStream stream = late.GetStream();
        await stream.WriteAsync("GET /alive HTTP/1.1\r\nHost: localhost\r\n\r\n"u8.ToArray());
        SourceHttpExchange request = await listener.AcceptAsync().WaitAsync(Deadline);
        await request.Respond(200, "text/plain", "alive");
        var buffer = new byte[256];
        int count = await stream.ReadAsync(buffer).AsTask().WaitAsync(Deadline);
        Require(Encoding.ASCII.GetString(buffer, 0, count).StartsWith("HTTP/1.1 200 ", StringComparison.Ordinal),
            "listener serves again after descriptors are released");
        early.Close(); late.Close();
        await listener.ShutdownAsync(1000).WaitAsync(Deadline);
    }

    [LibraryImport("libc", EntryPoint = "dup")]
    private static partial int Dup(int descriptor);
    [LibraryImport("libc", EntryPoint = "close")]
    private static partial int Close(int descriptor);

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
}
