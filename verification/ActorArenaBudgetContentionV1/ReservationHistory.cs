using System.Text;
using System.Text.Json;
using Ores.Net.Runtime;

// Actual production reservation receipts. No guest/native allocation claim:
// the accounting-only fixture uses already-settled synthetic reservations.
internal static class ReservationHistory
{
    private const int Rounds = 64;
    internal static void Run()
    {
        string? output = Environment.GetEnvironmentVariable("ATTO_HISTORY_PATH");
        string? head = Environment.GetEnvironmentVariable("ATTO_HISTORY_HEAD");
        string? tree = Environment.GetEnvironmentVariable("ATTO_HISTORY_TREE");
        string? adapter = Environment.GetEnvironmentVariable("ATTO_HISTORY_ADAPTER");
        if (output is not null && (!Hex(head, 40) || !Hex(tree, 40) || !Hex(adapter, 64)))
            throw new InvalidOperationException("Missing exact history identity");
        var records = new List<string>();
        for (int round = 0; round < Rounds; round++)
        {
            var a = new ActorArenaBudget(2);
            var b = new ActorArenaBudget(3);
            var process = new ActorArenaBudget(5);
            var receiptA = ActorArenaBudget.Reservation.Acquire(a, process, 2);
            var receiptB = ActorArenaBudget.Reservation.Acquire(b, process, 3);
            Require(a.ReservedBytes == 2 && b.ReservedBytes == 3 && process.ReservedBytes == 5);
            var receipts = new[] { receiptA, receiptA, receiptB };
            int sequence = 0;
            int[] start = new int[3], end = new int[3];
            bool[] results = new bool[3];
            Exception?[] errors = new Exception?[3];
            using var begin = new Barrier(4);
            using var invoked = new Barrier(4);
            var threads = Enumerable.Range(0, 3).Select(i => new Thread(() =>
            {
                try
                {
                    Require(begin.SignalAndWait(TimeSpan.FromSeconds(10)));
                    start[i] = Interlocked.Increment(ref sequence);
                    Require(invoked.SignalAndWait(TimeSpan.FromSeconds(10)));
                    results[i] = receipts[i].AcknowledgeReclaim();
                    end[i] = Interlocked.Increment(ref sequence);
                }
                catch (Exception error) { errors[i] = error; }
            }) { IsBackground = true }).ToArray();
            foreach (var thread in threads) thread.Start();
            Require(begin.SignalAndWait(TimeSpan.FromSeconds(10)));
            Require(invoked.SignalAndWait(TimeSpan.FromSeconds(10)));
            foreach (var thread in threads) Require(thread.Join(TimeSpan.FromSeconds(10)));
            Require(errors.All(e => e is null));
            Require(sequence == 6 && results[0] != results[1] && results[2]);
            Require(a.ReservedBytes == 0 && b.ReservedBytes == 0 && process.ReservedBytes == 0);
            Require(!receiptA.AcknowledgeReclaim() && !receiptB.AcknowledgeReclaim());
            if (output is not null)
            {
                using var buffer = new MemoryStream();
                using (var json = new Utf8JsonWriter(buffer))
                {
                    json.WriteStartObject();
                    json.WriteNumber("version", 1);
                    json.WriteString("scope", "UNAUTHENTICATED_OBSERVATIONS_ONLY");
                    json.WriteStartObject("identity");
                    json.WriteString("backend", "net");
                    json.WriteString("head", head);
                    json.WriteString("tree", tree);
                    json.WriteString("adapterSha256", adapter);
                    json.WriteEndObject();
                    json.WriteString("case", "duplicate-peer");
                    json.WriteStartArray("events");
                    for (int at = 1; at <= 6; at++)
                    {
                        int id = Array.IndexOf(start, at);
                        bool invocation = id >= 0;
                        if (!invocation) id = Array.IndexOf(end, at);
                        Require(id >= 0);
                        json.WriteStartObject();
                        json.WriteNumber("id", id);
                        json.WriteString("kind", invocation ? "invoke" : "return");
                        if (invocation) json.WriteString("op", id == 2 ? "B" : "A");
                        else json.WriteBoolean("result", results[id]);
                        json.WriteEndObject();
                    }
                    json.WriteEndArray();
                    json.WriteStartObject("final");
                    json.WriteNumber("a", a.ReservedBytes);
                    json.WriteNumber("b", b.ReservedBytes);
                    json.WriteNumber("p", process.ReservedBytes);
                    json.WriteBoolean("doneA", results[0] || results[1]);
                    json.WriteBoolean("doneB", results[2]);
                    json.WriteEndObject();
                    json.WriteEndObject();
                }
                records.Add(Encoding.UTF8.GetString(buffer.ToArray()));
            }
        }
        if (output is not null) File.WriteAllLines(output, records, new UTF8Encoding(false));
        Console.WriteLine("NET_RESERVATION_HISTORY_PASS rounds=64 calls=192");
    }

    private static bool Hex(string? s, int n) => s is not null && s.Length == n &&
        s.Any(c => c != '0') && s.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    private static void Require(bool condition)
    {
        if (!condition) throw new InvalidOperationException("reservation history invariant");
    }
}
