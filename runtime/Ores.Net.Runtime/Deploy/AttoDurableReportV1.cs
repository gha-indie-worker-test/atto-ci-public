using System.Diagnostics;
using System.Globalization;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <param name="Node">Where it stopped.</param>
public sealed record AttoDurableStoppedKeyV1(string Key, int Shard, string Node, string Reason);

/// <summary>The writes of this process, each with its wait for the drive.</summary>
/// <param name="Failed">How many threw an error, which are in the other numbers too.</param>
/// <param name="Nanoseconds">The time of all together.</param>
/// <param name="Within">How many took at most 1, 5, 25, 100, 500, 2500 and 10000 ms, and at last all.</param>
public sealed record AttoDurableSavesV1(long Failed, long Nanoseconds, IReadOnlyList<long> Within)
{
    public long Count => Within[^1];
}

/// <summary>How a table of durable actors is doing, for the people who run it. See <see cref="AttoDurableKeyedActorsV1.Report"/>.</summary>
/// <param name="Shards">Those that this process runs.</param>
/// <param name="Active">Keys of this process that are in memory.</param>
/// <param name="Stopped">Keys of this process that stopped and wait for <c>Resume</c>.</param>
/// <param name="StoppedKeys">The first of them, by shard and key.</param>
/// <param name="Nodes">What each node did since the table was made.</param>
/// <param name="WaitingMessages">Accepted and not run yet, of all keys in the store.</param>
/// <param name="WaitingOutputs">Saved and not delivered yet, of all keys in the store.</param>
/// <param name="RemovalProblem">Why the last removal of old message IDs failed, else empty.</param>
public sealed record AttoDurableReportV1(string ActorType, int Shards, long Active, long Stopped,
    IReadOnlyList<AttoDurableStoppedKeyV1> StoppedKeys, IReadOnlyDictionary<string, AttoDurableNodeStatsV1> Nodes,
    long WaitingMessages, long WaitingOutputs, AttoDurableSavesV1 Saves, string RemovalProblem)
{
    /// <summary>In seconds. A save on a healthy drive takes one of the first three.</summary>
    private static readonly string[] Bounds = ["0.001", "0.005", "0.025", "0.1", "0.5", "2.5", "10.0"];
    private static readonly long[] BoundsInNanoseconds = [1_000_000, 5_000_000, 25_000_000, 100_000_000, 500_000_000, 2_500_000_000, 10_000_000_000];

    /// <summary>Counts saves. Any thread.</summary>
    internal sealed class Clock
    {
        private long _failed, _nanoseconds;
        private readonly long[] _took = new long[BoundsInNanoseconds.Length + 1];

        public T Time<T>(Func<T> save)
        {
            var began = Stopwatch.GetTimestamp();
            var saved = false;
            try {
                var result = save();
                saved = true;
                return result;
            }
            finally {
                var time = Stopwatch.GetElapsedTime(began).Ticks * 100;
                var i = 0;
                while (i < BoundsInNanoseconds.Length && time > BoundsInNanoseconds[i]) i++;
                Interlocked.Increment(ref _took[i]);
                Interlocked.Add(ref _nanoseconds, time);
                if (!saved) Interlocked.Increment(ref _failed);
            }
        }

        public AttoDurableSavesV1 Read()
        {
            var within = new long[_took.Length];
            long sum = 0;
            for (var i = 0; i < within.Length; i++) within[i] = sum += Interlocked.Read(ref _took[i]);
            return new(Interlocked.Read(ref _failed), Interlocked.Read(ref _nanoseconds), within);
        }
    }

    /// <summary>
    /// The numbers in the OpenMetrics text format, which Prometheus and others read. Keys and reasons
    /// are not in it, as they can be private and there may be very many.
    /// </summary>
    public string OpenMetrics()
    {
        var text = new StringBuilder();
        var actor = $"actor=\"{Label(ActorType)}\"";
        One("shards", "Shards that this process runs.", Shards);
        One("keys_active", "Keys in the memory of this process.", Active);
        One("keys_stopped", "Keys of this process that stopped and wait for resume.", Stopped);
        One("messages_waiting", "Messages of all processes that are accepted and have not run.", WaitingMessages);
        One("outputs_waiting", "Outputs of all processes that are saved and not delivered.", WaitingOutputs);
        One("removal_failing", "1 if the last removal of old message IDs failed.", RemovalProblem.Length == 0 ? 0 : 1);
        ByNode("messages_run", "Messages that were run and saved.", node => node.Saved);
        ByNode("key_stops", "Times that a key stopped.", node => node.Stopped);
        ByNode("keys_converted", "Keys whose state was converted from another version.", node => node.Converted);
        Family("saves_failed", "counter", "Writes to the store that failed.");
        Sample("saves_failed_total", actor, Saves.Failed);
        text.Append("# TYPE atto_durable_save_seconds histogram\n# UNIT atto_durable_save_seconds seconds\n"
            + "# HELP atto_durable_save_seconds Time of each write to the store.\n");
        for (var i = 0; i <= Bounds.Length; i++)
            Sample("save_seconds_bucket", $"{actor},le=\"{(i == Bounds.Length ? "+Inf" : Bounds[i])}\"", Saves.Within[i]);
        Sample("save_seconds_count", actor, Saves.Count);
        text.Append(CultureInfo.InvariantCulture, $"atto_durable_save_seconds_sum{{{actor}}} {Saves.Nanoseconds / 1_000_000_000}.{Saves.Nanoseconds % 1_000_000_000:D9}\n");
        return text.Append("# EOF\n").ToString();

        void One(string name, string help, long value)
        {
            Family(name, "gauge", help);
            Sample(name, actor, value);
        }
        void ByNode(string name, string help, Func<AttoDurableNodeStatsV1, long> value)
        {
            Family(name, "counter", help);
            foreach (var (node, did) in Nodes.OrderBy(one => one.Key, StringComparer.Ordinal))
                Sample(name + "_total", $"{actor},node=\"{Label(node)}\"", value(did));
        }
        void Family(string name, string type, string help) =>
            text.Append($"# TYPE atto_durable_{name} {type}\n# HELP atto_durable_{name} {help}\n");
        void Sample(string name, string labels, long value) =>
            text.Append(CultureInfo.InvariantCulture, $"atto_durable_{name}{{{labels}}} {value}\n");
    }

    private static string Label(string value) => value.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n");
}
