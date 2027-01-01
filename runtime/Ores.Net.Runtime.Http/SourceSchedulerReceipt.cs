using Microsoft.Win32.SafeHandles;
using System.Text.Json;

namespace Ores.Net.Runtime.Http;

/// <summary>Opt-in trusted launcher diagnostics. The output descriptor is
/// created exclusively by the host and never exposed to guest code. Final
/// serialization occurs after all managed dispatch carriers have joined.</summary>
internal sealed class SourceSchedulerReceipt(SafeFileHandle descriptor) : IDisposable
{
    internal static string? ConfiguredPath(bool split)
    {
        string? path = Environment.GetEnvironmentVariable("ATTO_SCHEDULER_RECEIPT");
        if (path is null) return null;
        if (!split)
            throw new InvalidOperationException("ATTO_SCHEDULER_RECEIPT requires the complete split carrier triple");
        if (!Path.IsPathFullyQualified(path))
            throw new InvalidOperationException("ATTO_SCHEDULER_RECEIPT must be an absolute new file path");
        return path;
    }

    internal static SourceSchedulerReceipt Open(string path)
    {
        // CreateNew rejects an existing name, including a symlink; do not
        // truncate an existing artifact. The host chooses this path.
        return new SourceSchedulerReceipt(File.OpenHandle(path, FileMode.CreateNew, FileAccess.Write,
            FileShare.None, FileOptions.Asynchronous));
    }

    internal static async Task ReportFailureAsync(string operation, Exception failure)
    {
        try
        {
            await Console.Error.WriteLineAsync($"ATTO_SCHEDULER_RECEIPT {operation} failed: {failure.Message}")
                .ConfigureAwait(false);
        }
        catch (Exception) { /* A broken diagnostic sink must not replace the guest outcome. */ }
    }

    internal async Task WriteAsync(ActorDispatchTopology? startup, ActorDispatchTopology final,
        bool completed, bool runtimeDisposed, bool reactorDisposed, int actors, int watches, Exception? reactorError,
        Exception? retirementError)
    {
        if (final.Control is null || !final.DetailedMetricsCaptured)
            throw new InvalidOperationException("Split receipt requires captured physical pool diagnostics");
        var domains = new (string Name, ActorPoolSnapshot? Startup, ActorPoolSnapshot Final)[]
        {
            ("control", startup?.Control, final.Control),
            ("shared", startup?.Shared, final.Shared),
            ("isolated", startup?.Isolated, final.Isolated),
        };
        // Guest completion and reactor health are independent of physical
        // retirement: a failed guest can still drain all of its owned work.
        ActorPoolSnapshot[] allPools = [final.Control, final.Shared, final.Isolated, final.Untrusted];
        int actorTimerPending = allPools.Sum(pool => pool.OwnedTimerReactor?.Pending ?? 0);
        bool timersDisposed = allPools.All(pool => pool.OwnedTimerReactor is null or { Disposed: true });
        bool drained = runtimeDisposed && reactorDisposed && actors == 0 && watches == 0 &&
            timersDisposed && actorTimerPending == 0 &&
            allPools.All(pool => pool.Queued == 0 && pool.Running == 0);
        using var memory = new MemoryStream();
        using (var json = new Utf8JsonWriter(memory, new JsonWriterOptions { Indented = true }))
        {
            json.WriteStartObject();
            json.WriteString("topology", "split-control-shared-coarse-isolated");
            json.WriteString("carrier_id_kind", "managed_thread_id");
            json.WriteBoolean("detailed_metrics_captured", final.DetailedMetricsCaptured);
            json.WriteStartObject("configured");
            foreach (var domain in domains) json.WriteNumber(domain.Name, domain.Final.Configured);
            json.WriteEndObject();
            json.WriteStartObject("started");
            foreach (var domain in domains) json.WriteNumber(domain.Name, domain.Final.Started);
            json.WriteEndObject();
            json.WriteStartObject("startup_started");
            foreach (var domain in domains)
            {
                if (domain.Startup is null) json.WriteNull(domain.Name);
                else json.WriteNumber(domain.Name, domain.Startup.Started);
            }
            json.WriteEndObject();
            json.WriteStartObject("pools");
            foreach (var domain in domains)
            {
                json.WriteStartObject(domain.Name);
                WritePool(json, domain.Final);
                json.WriteEndObject();
            }
            json.WriteEndObject();
            json.WriteNumber("untrusted_configured", final.Untrusted.Configured);
            json.WriteNumber("untrusted_started", final.Untrusted.Started);
            json.WriteStartObject("untrusted_pool");
            WritePool(json, final.Untrusted);
            json.WriteEndObject();
            json.WriteBoolean("completed", completed);
            json.WriteBoolean("runtime_disposed", runtimeDisposed);
            json.WriteBoolean("reactor_disposed", reactorDisposed);
            json.WriteBoolean("actor_timer_reactors_disposed", timersDisposed);
            json.WriteString("reactor_failure", reactorError?.GetType().FullName);
            json.WriteString("retirement_failure", retirementError?.GetType().FullName);
            json.WriteBoolean("drained", drained);
            json.WriteStartObject("pending");
            json.WriteNumber("actors", actors);
            json.WriteNumber("reactor_watches_and_timers", watches);
            json.WriteNumber("actor_timer_watches_and_timers", actorTimerPending);
            json.WriteEndObject();
            json.WriteEndObject();
        }
        await RandomAccess.WriteAsync(descriptor, memory.ToArray(), fileOffset: 0).ConfigureAwait(false);
    }

    private static void WritePool(Utf8JsonWriter json, ActorPoolSnapshot pool)
    {
        if (!pool.DetailedMetricsCaptured)
            throw new InvalidOperationException("Detailed pool diagnostics were not collected");
        json.WriteStartArray("carrier_ids");
        foreach (ActorCarrierSnapshot carrier in pool.Carriers) json.WriteNumberValue(carrier.Id);
        json.WriteEndArray();
        json.WriteStartArray("carriers");
        foreach (ActorCarrierSnapshot carrier in pool.Carriers)
        {
            json.WriteStartObject();
            json.WriteNumber("id", carrier.Id);
            json.WriteNumber("work_items", carrier.WorkItems!.Value);
            json.WriteNumber("io_polls", carrier.IoPolls!.Value);
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteNumber("work_items", pool.WorkItems);
        json.WriteNumber("host_work_items", pool.HostWorkItems!.Value);
        json.WriteNumber("actor_work_items", pool.ActorWorkItems!.Value);
        json.WriteNumber("http_actor_wake_segments", pool.HttpActorWakeSegments!.Value);
        json.WriteNumber("faulted", pool.Faulted);
        json.WriteNumber("rejected", pool.Rejected!.Value);
        json.WriteNumber("steals", pool.Steals);
        json.WriteNumber("io_polls", pool.IoPolls!.Value);
        if (pool.OwnedTimerReactor is { } timer)
        {
            json.WriteStartObject("owned_timer_reactor");
            json.WriteNumber("pending", timer.Pending);
            json.WriteBoolean("disposed", timer.Disposed);
            json.WriteString("failure", timer.Failure);
            json.WriteEndObject();
        }
        else json.WriteNull("owned_timer_reactor");
        json.WriteNumber("peak_running", pool.PeakRunning!.Value);
        json.WriteNumber("running", pool.Running);
        json.WriteNumber("queued", pool.Queued);
    }

    public void Dispose() => descriptor.Dispose();
}
