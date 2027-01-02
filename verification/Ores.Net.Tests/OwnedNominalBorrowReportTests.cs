using System.Text.Json;
using Ores.Net.Compiler;

internal static class OwnedNominalBorrowReportTests
{
    private const string Commit = "0123456789abcdef0123456789abcdef01234567";
    private const string Item = "define class Item as pub val int value; end\n";

    private static JsonElement[] Report(string source) => OresStructuredParser.EmitOwnedNominalBorrowReport(source, "test.atto", Commit)
        .Split('\n', StringSplitOptions.RemoveEmptyEntries)
        .Select(line => { using var document = JsonDocument.Parse(line); return document.RootElement.Clone(); }).ToArray();

    private static string[] Operations(JsonElement row) => row.GetProperty("mir").GetProperty("blocks").EnumerateArray()
        .SelectMany(block => block.GetProperty("instructions").EnumerateArray())
        .Select(operation => operation.GetProperty("op").GetProperty("op").GetString()!).ToArray();

    private static void RequireVerdict(JsonElement row, string verdict, string? code = null)
    {
        JsonElement local = row.GetProperty("local");
        if (local.GetProperty("verdict").GetString() != verdict || local.GetProperty("code").GetString() != code)
            throw new Exception("Unexpected local verdict " + row);
    }

    private static void RequireOps(JsonElement row, params string[] operations)
    {
        string[] actual = Operations(row);
        foreach (string operation in operations)
            if (!actual.Contains(operation, StringComparer.Ordinal)) throw new Exception("Missing typed ownership operation " + operation);
    }

    internal static void Run()
    {
        const string prefix = Item + "pub susp fnc main() -> int { val p = new Item(21); val view = borrow! p; ";
        JsonElement positive = Report(prefix + "val n = view.value; await process.sleep_async(1); return n + p.value; }").Single();
        RequireVerdict(positive, "accept");
        RequireOps(positive, "Init", "Borrow", "ReadThrough", "EndBorrow", "Suspend", "Return");
        string[] operations = Operations(positive);
        if (Array.IndexOf(operations, "EndBorrow") >= Array.IndexOf(operations, "Suspend"))
            throw new Exception("NLL expiration was not recorded before the independent await");
        JsonElement negative = Report(prefix + "await process.sleep_async(1); return view.value; }").Single();
        RequireVerdict(negative, "reject", "E_LOAN_SUSPEND");
        RequireOps(negative, "Borrow", "Suspend");
        if (Operations(negative).Contains("EndBorrow", StringComparer.Ordinal))
            throw new Exception("A loan needed after await was falsely retired");
        // These have no graph, and still say that the wait is the problem.
        foreach (string body in new[] {
            "val n = 0; if p.value > 1 do await process.sleep_async(1); fi return view.value; }",
            "let n = 0; while n < 3 do set n <- n + 1; await process.sleep_async(1); done return view.value; }" })
            RequireVerdict(Report(prefix + body).Single(), "reject", "E_LOAN_SUSPEND");
        RequireVerdict(Report(Item + "pub susp fnc main() -> int { let mut Item p = new Item(21); val view = borrow! mut p; " +
            "await process.sleep_async(1); return view.value; }").Single(), "reject", "E_LOAN_SUSPEND");

        // The callee holds this loan while its caller is parked. A graph that
        // ends it before Suspend would let the verifier certify a hidden loan.
        JsonElement retained = Report(Item + "susp fnc later(borrow! Item x) -> int { await process.sleep_async(1); return x.value; }\n" +
            "pub susp fnc main() -> int { val p = new Item(21); return await later(p); }")
            .Single(row => row.GetProperty("function").GetString()!.Contains("main", StringComparison.Ordinal));
        RequireVerdict(retained, "accept");
        if (!retained.TryGetProperty("mirUnavailable", out _) || retained.TryGetProperty("mir", out _))
            throw new Exception("A loan held by a suspended callee was exported as ended");

        // Only one arm ends the loan, so the exported join would be unproven.
        JsonElement oneArm = Report(prefix + "val n = view.value; if n eq 3 do await process.sleep_async(1); fi return p.value; }").Single();
        RequireVerdict(oneArm, "accept");
        if (!oneArm.TryGetProperty("mirUnavailable", out _))
            throw new Exception("A loan retired on one arm was exported without its other end");

        // A field name equal to the local loan is not a reference to the loan.
        OresStructuredParser.EmitOwnedNominalCSharp(Item + "define class View as pub val int view; end\n" +
            "pub susp fnc main() -> int { val p = new Item(21); val view = borrow! p; val n = view.value; " +
            "await process.sleep_async(1); val fresh = new View(21); return n + fresh.view; }");

        JsonElement[] named = Report(Item + "fnc pick<lt! a>(bool flag, Borrow<Item, lt=a> x, Borrow<Item, lt=a> y) -> Borrow<Item, lt=a> { if flag do return x; fi return y; }\n" +
            "pub fnc main() -> int { val p = new Item(21); val q = new Item(21); return pick(true, p, q).value + pick(false, p, q).value; }");
        if (named.Length != 2) throw new Exception("Missing named lifetime selector or caller graph");
        foreach (JsonElement row in named)
        {
            RequireVerdict(row, "accept"); RequireOps(row, "Borrow", "ReadThrough", "EndBorrow", "Return");
            if (!row.GetProperty("mir").GetProperty("blocks").EnumerateArray()
                .Any(block => block.GetProperty("successors").GetArrayLength() == 2))
                throw new Exception("Named lifetime branch paths were flattened");
        }
        JsonElement[] temporary = Report(Item + "fnc read(Item item): int { return item.value; } " +
            "pub fnc main(): int { return read(new Item(42)); }");
        RequireVerdict(temporary[^1], "accept");
        RequireOps(temporary[^1], "Init", "Borrow", "EndBorrow", "DropIfOwned", "Return");
        JsonElement[] temporaryOps = temporary[^1].GetProperty("mir").GetProperty("blocks").EnumerateArray()
            .SelectMany(block => block.GetProperty("instructions").EnumerateArray())
            .Select(instruction => instruction.GetProperty("op")).ToArray();
        JsonElement initialized = temporaryOps.Single(op => op.GetProperty("op").GetString() == "Init");
        JsonElement borrowed = temporaryOps.Single(op => op.GetProperty("op").GetString() == "Borrow");
        JsonElement ended = temporaryOps.Single(op => op.GetProperty("op").GetString() == "EndBorrow");
        JsonElement dropped = temporaryOps.Single(op => op.GetProperty("op").GetString() == "DropIfOwned");
        if (initialized.GetProperty("owner").GetInt32() != borrowed.GetProperty("owner").GetInt32() ||
            initialized.GetProperty("owner").GetInt32() != dropped.GetProperty("owner").GetInt32() ||
            borrowed.GetProperty("loan").GetInt32() != ended.GetProperty("loan").GetInt32() ||
            Array.IndexOf(temporaryOps, borrowed) >= Array.IndexOf(temporaryOps, ended) ||
            Array.IndexOf(temporaryOps, ended) >= Array.IndexOf(temporaryOps, dropped))
            throw new Exception("Temporary call loan must retain the checked owner until its loan expires");

        ArgumentUnwind();
        PanicBypassesCatch();
        ScalarDrop();

        JsonElement moved = Report(Item + "pub fnc main() -> int { val p = new Item(21); loop { if p.value eq 21 do val q = take! p; break; fi } return p.value; }").Single();
        RequireVerdict(moved, "reject", "E_MOVED"); RequireOps(moved, "Move", "Read", "DropIfOwned");
        JsonElement unsupported = Report(Item + "pub fnc main() -> int { let p = new Item(21); set p <- new Item(42); return p.value; }").Single();
        RequireVerdict(unsupported, "accept");
        if (!unsupported.TryGetProperty("mirUnavailable", out _) || unsupported.TryGetProperty("mir", out _))
            throw new Exception("Unexported ownership reinitialization must not produce partial affirmative MIR");
        JsonElement[] deferred = Report(Item + "susp fnc read_later(borrow! Item x) -> int { await process.sleep_async(1); return x.value; } " +
            "pub susp fnc main() -> int { val p = new Item(21); val pending = read_later(p); return await pending; }");
        RequireVerdict(deferred[^1], "reject", "E_BORROW");
        if (deferred.Any(row => !row.TryGetProperty("mirUnavailable", out _)))
            throw new Exception("Retained borrowed call requires source-level contract verification");
    }
    private static void ArgumentUnwind()
    {
        const string program = Item + """
            fnc inspect(take! Item first, Item second, int third): int {
                return first.value + second.value + third;
            }
            fnc fail(take! Item other): int { throw! new Error("expected"); }
            pub fnc main(): int {
                val x = new Item(21);
                val y = new Item(21);
                try { return inspect(first: take! x, second: new Item(21), third: fail(take! y)); }
                catch (e) { return 42; }
            }
            """;
        JsonElement row = Report(program)[^1];
        RequireVerdict(row, "accept");
        JsonElement[] blocks = row.GetProperty("mir").GetProperty("blocks").EnumerateArray().ToArray();
        static JsonElement[] Ops(JsonElement block) => block.GetProperty("instructions").EnumerateArray()
            .Select(instruction => instruction.GetProperty("op")).ToArray();
        static string Kind(JsonElement op) => op.GetProperty("op").GetString()!;
        int catchId = blocks[0].GetProperty("successors")[1].GetInt32();
        JsonElement[] transfers = blocks.SelectMany(Ops).Where(op => Kind(op) == "Move").ToArray();
        int firstMoved = transfers[0].GetProperty("into").GetInt32();
        int lastMoved = transfers[1].GetProperty("into").GetInt32();
        JsonElement borrow = blocks.SelectMany(Ops).Single(op => Kind(op) == "Borrow");
        int owner = borrow.GetProperty("owner").GetInt32();
        int loan = borrow.GetProperty("loan").GetInt32();
        JsonElement[] unwind = blocks.Where(block => block.GetProperty("successors").EnumerateArray()
                .Any(successor => successor.GetInt32() == catchId))
            .Select(Ops).Single(ops => ops.Any(op => Kind(op) == "EndBorrow"));
        if (unwind.Length != 4 ||
            Kind(unwind[0]) != "EndBorrow" || unwind[0].GetProperty("loan").GetInt32() != loan ||
            Kind(unwind[1]) != "Drop" || unwind[1].GetProperty("owner").GetInt32() != lastMoved ||
            Kind(unwind[2]) != "DropIfOwned" || unwind[2].GetProperty("owner").GetInt32() != owner ||
            Kind(unwind[3]) != "Drop" || unwind[3].GetProperty("owner").GetInt32() != firstMoved)
            throw new Exception("Exceptional call edge must end the operand loan and retire unpublished owners in reverse order before catch");

        string negative = program.Replace("catch (e) { return 42; }",
            "catch (e) { return x.value; }", StringComparison.Ordinal);
        RequireVerdict(Report(negative)[^1], "reject", "E_MOVED");
    }

    private static void PanicBypassesCatch()
    {
        const string body = "pub fnc main(): int { try { panic! new Error(\"fatal\"); } catch (e) { return 42; } }";
        string code = OresStructuredParser.EmitOwnedNominalCSharp(body);
        if (!code.Contains("is Ores.Net.Runtime.GuestThrowSignal or OverflowException or DivideByZeroException", StringComparison.Ordinal))
            throw new Exception("ordinary catch must not intercept panic, cancellation or host failure");
        JsonElement row = Report(body).Single();
        RequireVerdict(row, "accept");
        JsonElement[] blocks = row.GetProperty("mir").GetProperty("blocks").EnumerateArray().ToArray();
        int bodyId = blocks[0].GetProperty("successors")[0].GetInt32();
        JsonElement panic = blocks.Single(block => block.GetProperty("id").GetInt32() == bodyId);
        if (panic.GetProperty("successors").GetArrayLength() != 0 ||
            !panic.GetProperty("instructions").EnumerateArray().Any(instruction =>
                instruction.GetProperty("op").GetProperty("op").GetString() == "Return"))
            throw new Exception("panic ownership exit must be terminal without a guest catch successor");
    }

    private static void ScalarDrop()
    {
        const string prefix = "pub fnc main(): int { val int x = 42; drop! x; ";
        JsonElement positive = Report(prefix + "return 42; }").Single();
        RequireVerdict(positive, "accept");
        RequireOps(positive, "Init", "Drop", "Return");
        if (!OresStructuredParser.EmitOwnedNominalCSharp(prefix + "return 42; }")
                .Contains("Local_x_0 = default;", StringComparison.Ordinal))
            throw new Exception("scalar drop did not invalidate its physical binding slot");
        foreach (string tail in new[] { "return x; }", "drop! x; return 42; }" })
        {
            JsonElement rejected = Report(prefix + tail).Single();
            RequireVerdict(rejected, "reject", "E_DROPPED");
            RequireOps(rejected, "Drop", "Read");
        }
        JsonElement conditional = Report("pub fnc main(): int { val x = 42; if true do drop! x; fi return x; }").Single();
        RequireVerdict(conditional, "reject", "E_DROPPED");
        JsonElement resource = Report(Item + "pub fnc main(): int { val x = new Item(42); drop! x; return 42; }").Single();
        RequireVerdict(resource, "reject", "E_BORROW");
        if (!resource.TryGetProperty("mirUnavailable", out _))
            throw new Exception("owning resource drop must remain unavailable without a deterministic destructor");
    }

}
