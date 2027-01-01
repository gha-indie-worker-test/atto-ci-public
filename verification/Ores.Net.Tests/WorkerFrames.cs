using Ores.Net.Runtime;

/// <summary>
/// Blocking shorthand for the worker tests. Their streams are in memory, so
/// every call has already finished. The runtime itself has only async I/O.
/// </summary>
internal static class WorkerFrames
{
    internal static void Write(Stream output, WorkerFrame frame) =>
        WorkerProtocol.WriteFrameAsync(output, frame).AsTask().GetAwaiter().GetResult();

    internal static WorkerFrame? Read(Stream input) =>
        WorkerProtocol.ReadFrameAsync(input).AsTask().GetAwaiter().GetResult();

    internal static int Run(Func<long> entry, Stream input, Stream output, TextWriter error,
        Func<long>? unixMilliseconds = null, WorkerRuntimeSettings? settings = null) =>
        WorkerRuntime.RunAsync(entry, input, output, error, unixMilliseconds, settings).GetAwaiter().GetResult();

    internal static int RunText(Func<string, string> entry, Stream input, Stream output, TextWriter error,
        Func<long>? unixMilliseconds = null, WorkerRuntimeSettings? settings = null) =>
        WorkerRuntime.RunTextAsync(entry, input, output, error, unixMilliseconds, settings).GetAwaiter().GetResult();
}
