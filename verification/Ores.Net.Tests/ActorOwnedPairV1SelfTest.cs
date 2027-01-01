using Ores.Net.Runtime;

internal static class ActorOwnedPairV1SelfTest
{
    public static void Run()
    {
        using var arena = new ActorArena(6200, incarnation: 1,
            persistentBytes: 2 * 1024 * 1024, scratchBytes: 64 * 1024,
            maxAllocations: 32, maxLifetimePins: 8, maxReadLoans: 8);
        using var foreignArena = new ActorArena(6201, incarnation: 1,
            persistentBytes: 2 * 1024 * 1024, scratchBytes: 64 * 1024,
            maxAllocations: 32, maxLifetimePins: 8, maxReadLoans: 8);
        using var turn = arena.EnterTurn(6200, 1);
        using var foreign = foreignArena.EnterTurn(6201, 1);
        var owner = new ActorOwnedPairV1(arena, turn, "Pair", 256);
        owner.ValidateEmpty(turn, 1, "Pair", 256, "left", "right", true, false, false);
        Reject(() => owner.ValidateEmpty(turn, 1, "Other", 256, "left", "right", true, false, false));
        Reject(() => owner.ValidateEmpty(turn, 1, "Pair", 256, "right", "left", true, false, false));
        Reject(() => owner.ValidateEmpty(turn, 1, "Pair", 256, "left", "right", true, true, false));
        Reject(() => owner.ValidateEmpty(turn, 1, "Pair", 255, "left", "right", true, false, false));
        Reject(() => owner.Append(foreign, 1, 0, 99, 99));
        Reject(() => owner.Append(turn, 1, 1, 99, 99));
        Require(owner.State(turn) == (0, 1UL));
        ulong generation = 1;
        for (int row = 0; row < 256; row++)
        {
            ulong prior = generation;
            generation = owner.Append(turn, prior, row, row, -row);
            Require(generation == prior + 1);
            Reject(() => owner.Read(turn, prior, row, 0));
            Reject(() => owner.Read(foreign, generation, row, 0));
            Reject(() => owner.Write(turn, generation, row, 1, 99));
            Reject(() => owner.Read(turn, generation, row, 2));
            Require(owner.Read(turn, generation, row, 0) == row);
            Require(owner.Read(turn, generation, row, 1) == -row);
            owner.Write(turn, generation, row, 0, 42);
        }
        Reject(() => owner.Append(turn, generation, 256, 99, 99));
        Reject(() => owner.Read(turn, generation, 256, 0));
        Require(owner.State(turn) == (256, 257UL));
        for (int row = 0; row < 256; row++)
        {
            Require(owner.Read(turn, generation, row, 0) == 42);
            Require(owner.Read(turn, generation, row, 1) == -row);
        }
        owner.Close(turn, generation);
        Require(arena.PersistentLiveBytes == 0);
        Reject(() => owner.Read(turn, generation, 0, 0));
        Console.WriteLine("NET_OWNER_PAIR_PASS rows=256");
    }

    private static void Reject(Action action)
    {
        try { action(); }
        catch (ArgumentException) { return; }
        catch (InvalidOperationException) { return; }
        throw new Exception("Invalid owner pair operation admitted");
    }
    private static void Require(bool ok)
    {
        if (!ok) throw new Exception("Owner pair invariant failed");
    }
}
