using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Ores.Net.Runtime.Deploy;

/// <summary>
/// .NET host conformance for atto-common-source contracts/v1/hot-deploy:
/// normative bucket vectors, code-image lease vectors, and the CohortRouting
/// decisions of std/deployment.atto (scenario of tests/hot-deploy-route.test.mjs).
/// </summary>
internal static class AttoHotDeployContractV1Tests
{
    private static void Require(bool value, string why)
    {
        if (!value) throw new Exception("FAILED: hot-deploy contract v1: " + why);
    }

    private static void Eq(long expected, long actual, string why) =>
        Require(expected == actual, $"{why}: expected {expected}, got {actual}");

    private static string ContractDir()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int depth = 0; dir is not null && depth < 16; depth++, dir = dir.Parent)
        {
            string candidate = Path.Combine(dir.FullName, "contracts", "atto-hot-deploy-v1");
            if (Directory.Exists(candidate)) return candidate;
        }
        throw new Exception("FAILED: hot-deploy contract v1: vendored contracts/atto-hot-deploy-v1 not found");
    }

    public static void Run()
    {
        string dir = ContractDir();
        CheckProvenance(dir);
        CheckKeys(dir);
        int signatures = CheckSignatures(dir);
        int buckets = CheckBuckets(dir);
        (int cases, int steps) = CheckLeases(dir);
        int canaries = CheckCanaryDecisions(dir);
        CheckCanaryStepsAndAdmission();
        int receipts = CheckReceipts(dir);
        CheckCohortScenario();
        CheckEdges();
        CheckMigratingCandidate();
        CheckMigrationBudgetPassThrough();
        Console.WriteLine($"ATTO_HOT_DEPLOY_CONTRACT_V1_PASS buckets={buckets} lease_cases={cases} lease_steps={steps} canary_cases={canaries} receipt_cases={receipts} signatures={signatures}");
    }

    private static void CheckProvenance(string dir)
    {
        int checkedFiles = 0;
        foreach (string line in File.ReadAllLines(Path.Combine(dir, "PROVENANCE.txt")))
        {
            Match m = Regex.Match(line, "^([0-9a-f]{64})  (\\S+)$");
            if (!m.Success) continue;
            string actual = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(dir, m.Groups[2].Value)))).ToLowerInvariant();
            Require(actual == m.Groups[1].Value, m.Groups[2].Value + " was edited; re-vendor from atto-common-source");
            checkedFiles++;
        }
        Eq(8, checkedFiles, "provenance entries");
    }

    private static int CheckBuckets(string dir)
    {
        int rows = 0;
        foreach (string raw in File.ReadAllLines(Path.Combine(dir, "bucket-vectors-v1.txt")))
        {
            string line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            string[] f = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            ulong salt = Convert.ToUInt64(f[0], 16);
            ulong key = Convert.ToUInt64(f[1], 16);
            Eq(int.Parse(f[2]), AttoDeployRouteV1.Bucket(salt, key), "bucket " + line);
            rows++;
        }
        Eq(32, rows, "bucket vector rows");
        return rows;
    }

    private static void CheckKeys(string dir)
    {
        int rows = 0;
        foreach (string raw in File.ReadAllLines(Path.Combine(dir, "key-vectors-v1.txt")))
        {
            if (raw.Length == 0 || raw.StartsWith('#')) continue;
            string[] f = raw.Split(' ');
            ulong key = f[0] == "int" ? (ulong)long.Parse(f[1], System.Globalization.CultureInfo.InvariantCulture)
                : AttoDeployRouteV1.TextKey(f[1] == "-" ? "" : System.Text.Encoding.UTF8.GetString(Convert.FromHexString(f[1])));
            Require(Convert.ToUInt64(f[2], 16) == key, "key " + raw);
            Eq(int.Parse(f[3]), AttoDeployRouteV1.Bucket(0xa770de9107, key), "bucket of key " + raw);
            rows++;
        }
        Eq(28, rows, "key vector rows");
    }

    private static int CheckSignatures(string dir)
    {
        string file = Path.Combine(Directory.CreateTempSubdirectory("atto-trust-").FullName, "keys");
        int rows = 0, accepted = 0;
        foreach (string raw in File.ReadAllLines(Path.Combine(dir, "image-signature-vectors-v1.txt")))
        {
            if (raw.Length == 0 || raw.StartsWith('#')) continue;
            string[] f = raw.Split(' ');
            File.WriteAllText(file, $"p256 {f[1]} {f[0]}\n");
            bool got;
            // A key that is not valid stops the start of the program, so it accepts nothing either.
            try { got = AttoDeployTrustV1.ReadAsync(file).GetAwaiter().GetResult().Signed(System.Text.Encoding.UTF8.GetString(Convert.FromHexString(f[2])), f[3], f[4]); }
            catch (InvalidOperationException) { got = false; }
            Require(got == (f[5] == "1"), "signature " + f[0]);
            rows++;
            accepted += got ? 1 : 0;
        }
        Directory.Delete(Path.GetDirectoryName(file)!, recursive: true);
        Eq(24, rows, "signature vector rows");
        Eq(5, accepted, "signatures that are accepted");
        return rows;
    }

    private static int CheckCanaryDecisions(string dir)
    {
        var byAction = new int[3];
        foreach (string raw in File.ReadAllLines(Path.Combine(dir, "canary-vectors-v1.txt")))
        {
            string line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            long[] f = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(long.Parse).ToArray();
            Eq(f[7], AttoCanaryControlV1.Decide(f[0], f[1], f[2], f[3], f[4], f[5], f[6]), "canary " + line);
            byAction[f[7]]++;
        }
        Eq(4608, byAction.Sum(), "canary vector rows");
        Require(byAction.All(count => count > 0), "every canary action occurs");
        return byAction.Sum();
    }

    private static int CheckReceipts(string dir)
    {
        var rows = new Dictionary<string, int>();
        foreach (string raw in File.ReadAllLines(Path.Combine(dir, "receipt-vectors-v1.txt")))
        {
            string line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            string[] words = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            long[] f = words.Skip(1).Select(long.Parse).ToArray();
            long got = words[0] switch
            {
                "admit" => AttoDeployReceiptV1.Admit(f[0] != 0, f[1], f[2], f[3], f[4] != 0, f[5] != 0),
                "issue" => AttoDeployReceiptV1.Issue(f[0]),
                "slot" => AttoDeployReceiptV1.Slot(f[0], f[1]),
                _ => throw new Exception("FAILED: unknown receipt rule " + line)
            };
            Eq(f[^1], got, "receipt " + line);
            rows[words[0]] = rows.GetValueOrDefault(words[0]) + 1;
        }
        Eq(3, rows.Count, "receipt rules");
        Eq(610, rows.Values.Sum(), "receipt vector rows");
        return rows.Values.Sum();
    }

    private static void CheckCanaryStepsAndAdmission()
    {
        Require(AttoCanaryControlV1.StepValid(0, 1) && AttoCanaryControlV1.StepValid(9999, 10_000), "valid steps");
        foreach (var (previous, next) in new[] { (0L, 0L), (500, 500), (500, 499), (500, 10_001), (-1, 5) })
            Require(!AttoCanaryControlV1.StepValid(previous, next), $"invalid step {previous} -> {next}");
        for (int bits = 0; bits < 16; bits++)
        {
            bool on = (bits & 1) != 0, fenced = (bits & 2) != 0, stopped = (bits & 4) != 0, failed = (bits & 8) != 0;
            bool expected = stopped ? false : on ? !(fenced || failed) : true;
            Require(expected == AttoCanaryControlV1.Admits(on, fenced, stopped, failed), "admission case " + bits);
        }
    }

    private static (int, int) CheckLeases(string dir)
    {
        string json = File.ReadAllText(Path.Combine(dir, "lease-vectors-v1.json"));
        Require(json.Contains("\"schema\": \"atto.hot-deploy.code-lease-v1\"", StringComparison.Ordinal), "lease schema id");
        var caseRx = new Regex("\\{\"name\":\"([^\"]+)\",\"id\":(-?\\d+),\"steps\":\\[(.*?)\\]\\}(?=,\\s*\\{\"name\"|\\s*\\])", RegexOptions.Singleline);
        var stepRx = new Regex("\\[\"(\\w+)\",(-?\\d+),(\\d+),(\\d+),(true|false)\\]");
        int cases = 0, steps = 0;
        foreach (Match c in caseRx.Matches(json))
        {
            var ledger = AttoCodeImageLedgerV1.Open(long.Parse(c.Groups[2].Value));
            int caseSteps = 0;
            foreach (Match s in stepRx.Matches(c.Groups[3].Value))
            {
                long got = s.Groups[1].Value switch
                {
                    "acquire_lease" => ledger.AcquireLease(),
                    "release_lease" => ledger.ReleaseLease(),
                    "add_reference" => ledger.AddReference(),
                    "drop_reference" => ledger.DropReference(),
                    "retire" => ledger.Retire(),
                    _ => throw new Exception("FAILED: unknown lease op " + s.Groups[1].Value)
                };
                string at = $"{c.Groups[1].Value} step {caseSteps} {s.Value}";
                Eq(long.Parse(s.Groups[2].Value), got, at + " result");
                Eq(long.Parse(s.Groups[3].Value), ledger.LeaseCount, at + " leases");
                Eq(long.Parse(s.Groups[4].Value), ledger.ReferenceCount, at + " references");
                Require(bool.Parse(s.Groups[5].Value) == ledger.IsRetired, at + " retired");
                caseSteps++;
            }
            Require(caseSteps > 0, c.Groups[1].Value + " has no steps");
            steps += caseSteps;
            cases++;
        }
        Eq(7, cases, "lease cases");
        Eq(42, steps, "lease steps");
        return (cases, steps);
    }

    private static void CheckCohortScenario()
    {
        var c = AttoCohortRoutingV1.Open(1);
        Eq(AttoDeployRouteV1.NoCandidate, c.SetTraffic(100, 1), "no candidate");
        Eq(AttoDeployRouteV1.Incompatible, c.Stage(2, false), "incompatible refused");
        Eq(AttoDeployRouteV1.Ok, c.Stage(2, true), "stage");
        Eq(AttoDeployRouteV1.Busy, c.Stage(3, true), "one candidate at a time");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(100, 1), "1% canary");
        Eq(AttoDeployRouteV1.StaleEpoch, c.SetTraffic(5000, 1), "stale epoch");
        Eq(2, c.RestartImage(99), "canary key restarts on candidate");
        Eq(1, c.RestartImage(100), "others on stable");
        Eq(AttoDeployRouteV1.Busy, c.Promote(2), "not fully rolled out");
        Eq(AttoDeployRouteV1.Busy, c.Abort(2), "traffic still on candidate");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(0, 2), "traffic rollback");
        Eq(1, c.RestartImage(99), "restart after rollback runs stable");
        Eq(AttoDeployRouteV1.Ok, c.Abort(3), "abort");
        Eq(AttoDeployRouteV1.Ok, c.Stage(2, true), "restage");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(10_000, 4), "full traffic");
        Eq(AttoDeployRouteV1.Ok, c.Promote(5), "promote");
        Eq(2, c.Stable, "stable after promote");
        Eq(2, c.RestartImage(9999), "restart after promote");
        Eq(6, c.RoutingEpoch, "final epoch");
    }

    // common-source #378 tests/hot-deploy-route.test.mjs, step for step, plus check order.
    private static void CheckMigratingCandidate()
    {
        const int R = AttoDeployRouteV1.RollbackUnavailable;
        Eq(9, R, "status 9");
        var c = AttoCohortRoutingV1.Open(1);
        Eq(AttoDeployRouteV1.Incompatible, c.StageMigrating(2, true, false), "not derivable");
        Eq(AttoDeployRouteV1.Ok, c.StageMigrating(2, true, true), "stage migrating");
        Eq(R, c.SetTraffic(100, 1), "no partial canary");
        Eq(1, c.RoutingEpoch, "refused calls do not advance");
        Eq(AttoDeployRouteV1.Ok, c.Abort(1), "abort before routing");
        Require(!c.CandidateMigrates, "abort clears migrating");
        Eq(AttoDeployRouteV1.Ok, c.StageMigrating(2, true, true), "restage");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(10_000, 2), "promote-all traffic");
        Eq(R, c.SetTraffic(0, 3), "migrated members cannot go back");
        Eq(R, c.SetTraffic(5_000, 3), "no reduction");
        Eq(2, c.RestartImage(0), "restarts land on the new schema");
        Eq(AttoDeployRouteV1.Ok, c.Promote(3), "promote");
        Eq(2, c.Stable, "stable is new image");
        Require(!c.CandidateMigrates, "promote clears migrating");
        Eq(AttoDeployRouteV1.Ok, c.Stage(3, true), "later code-only candidate");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(100, 4), "code-only canary");

        var o = AttoCohortRoutingV1.Open(1);
        Eq(AttoDeployRouteV1.Ok, o.StageMigrating(2, true, true), "order: stage");
        Eq(AttoDeployRouteV1.InvalidArgument, o.SetTraffic(10_001, 1), "7 before 9");
        Eq(AttoDeployRouteV1.StaleEpoch, o.SetTraffic(100, 7), "3 before 9");
        Eq(AttoDeployRouteV1.Busy, o.StageMigrating(3, true, true), "busy");
        var full = AttoCohortRoutingV1.OpenAtEpoch(1, AttoDeployRouteV1.GenerationLimit);
        Eq(AttoDeployRouteV1.Ok, full.StageMigrating(2, true, true), "order: exhausted stage");
        Eq(AttoDeployRouteV1.ResourceLimit, full.SetTraffic(100, AttoDeployRouteV1.GenerationLimit), "8 before 9");
    }

    // Cohort budget flows into #1263 MigrateActorStateV1: staged-1 refuses before any
    // allocation (member keeps old block), staged succeeds. Mirrors llvm #2495 HU14.
    private static void CheckMigrationBudgetPassThrough()
    {
        var c = AttoCohortRoutingV1.Open(1);
        Eq(long.MaxValue, c.MigrationBudget, "default unlimited");
        Eq(AttoDeployRouteV1.InvalidArgument, c.SetMigrationBudget(0), "0 invalid");
        Eq(AttoDeployRouteV1.InvalidArgument, c.SetMigrationBudget(-1), "negative invalid");
        Eq(long.MaxValue, c.MigrationBudget, "refused set keeps budget");
        Eq(AttoDeployRouteV1.Ok, c.StageMigrating(2, true, true), "stage migrating");

        var host = new Ores.Net.Runtime.OresVmHost(maxTenants: 1);
        var t = host.CreateIsolate("deploy-budget", maxActors: 1);
        host.Start(t);
        var a = host.RegisterActor(t, 1);
        var v1 = new[] { new Ores.Net.Runtime.OresVmHost.ActorStateField(Ores.Net.Runtime.OresVmHost.ActorStateScalarKind.Int64, Int64Default: 5),
                         new Ores.Net.Runtime.OresVmHost.ActorStateField(Ores.Net.Runtime.OresVmHost.ActorStateScalarKind.Boolean) };
        var v2 = new[] { new Ores.Net.Runtime.OresVmHost.ActorStateField(Ores.Net.Runtime.OresVmHost.ActorStateScalarKind.Int64),
                         new Ores.Net.Runtime.OresVmHost.ActorStateField(Ores.Net.Runtime.OresVmHost.ActorStateScalarKind.Int64, Int64Default: 9) };
        host.ConfigureNamedActorState(t, a, "Counter", "Counter|2:IB", v1);
        const string D1 = "atto.actor.state.v1|Counter|0:total:int:mut|1:dirty:bool:mut|";
        const string D2 = "atto.actor.state.v1|Counter|0:total:int:let|1:seen:int:mut|";
        var init = new HashSet<string> { "seen" };
        var drops = new HashSet<string> { "dirty" };
        long staged = Ores.Net.Runtime.OresVmHost.ActorStateMigrateStagedBytesV1(2, 2);
        var before = host.ActorStateBlockForTest(a);

        Eq(AttoDeployRouteV1.Ok, c.SetMigrationBudget(staged - 1), "set budget staged-1");
        Require(host.MigrateActorStateV1(t, a, D1, D2, v2, init, drops, c.MigrationBudget)
            == Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus.NoMemory, "staged-1 is NoMemory");
        Require(ReferenceEquals(before, host.ActorStateBlockForTest(a)), "refusal keeps the old block");
        Eq(AttoDeployRouteV1.Ok, c.SetMigrationBudget(staged), "set budget staged");
        Require(host.MigrateActorStateV1(t, a, D1, D2, v2, init, drops, c.MigrationBudget)
            == Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus.Ok, "staged is Ok");
        Eq(1, c.RoutingEpoch, "budget changes never advance the routing epoch");
    }

    private static void CheckEdges()
    {
        var c = AttoCohortRoutingV1.Open(1);
        Eq(AttoDeployRouteV1.InvalidArgument, c.SetTraffic(10_001, 99), "bps checked before epoch");
        Eq(AttoDeployRouteV1.StaleEpoch, c.Promote(99), "promote checks epoch first");
        Eq(AttoDeployRouteV1.StaleEpoch, c.Abort(0), "abort checks epoch first");
        Eq(AttoDeployRouteV1.NoCandidate, c.Promote(1), "promote without candidate");
        Eq(AttoDeployRouteV1.Ok, c.SetTraffic(0, 1), "zero traffic without a candidate");
        Eq(AttoDeployRouteV1.Incompatible, c.Stage(1, true), "candidate equal to stable");

        var exhausted = AttoCohortRoutingV1.OpenAtEpoch(1, AttoDeployRouteV1.GenerationLimit);
        Eq(AttoDeployRouteV1.ResourceLimit, exhausted.SetTraffic(0, AttoDeployRouteV1.GenerationLimit), "epoch exhaustion");
        Eq(AttoDeployRouteV1.GenerationLimit, exhausted.RoutingEpoch, "refused mutation publishes nothing");

        Eq(-1, AttoDeployRouteV1.GenerationNext(0), "generation 0");
        Eq(-1, AttoDeployRouteV1.GenerationNext(AttoDeployRouteV1.GenerationLimit), "generation limit");
        Require(!AttoDeployRouteV1.RoutesToCandidate(100, 100), "bucket < bps strictly");
        Require(!AttoDeployRouteV1.RoutesToCandidate(-1, 10_000), "negative bucket");
        Require(!AttoDeployRouteV1.RoutesToCandidate(5, 10_001), "bps out of range");
        Require(AttoDeployRouteV1.CodeAbiCompatible(3, 7, 9, 11, 0, 3, 7, 9, 11, 0), "identical ABI");
        Require(!AttoDeployRouteV1.CodeAbiCompatible(3, 7, 9, 11, 0, 3, 7, 9, 12, 0), "parent CONTROL seam");
        Require(!AttoDeployRouteV1.CodeAbiCompatible(3, 7, 9, 0, 0, 3, 7, 9, 0, 0), "CONTROL id 0");
        Require(!AttoDeployRouteV1.CodeAbiCompatible(3, 7, 9, 11, 1, 3, 7, 9, 11, 0), "suspending profile");

        int hits = 0;
        for (ulong key = 0; key < 200_000; key++)
            if (AttoDeployRouteV1.RoutesToCandidate(AttoDeployRouteV1.Bucket(0x00a770de9107UL, key), 100)) hits++;
        Require(Math.Abs(hits - 2000) < 270, "1% cohort size " + hits);
    }
}
