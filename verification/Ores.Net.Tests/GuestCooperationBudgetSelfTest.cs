using Ores.Net.Runtime;

internal static class GuestCooperationBudgetSelfTest
{
    private static void Require(bool value, string message)
    {
        if (!value) throw new Exception("Guest cooperation budget: " + message);
    }

    public static void Run()
    {
        var budget = new GuestCooperationBudget(10_000);
        int polls = 0;
        for (int step = 1; step <= 2048; step++)
        {
            bool due = budget.ChargeBackedge();
            Require(due == (step % 128 == 0),
                "expensive poll may never become per-backedge after cap");
            if (due) polls++;
        }
        Require(polls == 16 && budget.RemainingFuel == 7952,
            "exact 128 cadence and fuel consumption");

        var resumed = new GuestCooperationBudget(256);
        for (int turn = 0; turn < 8; turn++)
        {
            resumed.BeginDispatch();
            for (int i = 0; i < 32; i++)
                Require(resumed.ChargeBackedge() == (turn % 4 == 3 && i == 31),
                    "global phase must survive short resumptions");
            Require(resumed.BackedgesThisDispatch == 32, "dispatch fairness reset");
        }
        Require(resumed.RemainingFuel == 0,
            "a new dispatch must not refill logical fuel");
        resumed.BeginDispatch();
        bool exhausted = false;
        try { resumed.ChargeBackedge(); }
        catch (InvalidOperationException) { exhausted = true; }
        Require(exhausted, "exhausted tenant must fail closed");

        var helpers = new GuestCooperationBudget(6);
        helpers.ChargeOperation(4);
        Require(!helpers.ChargeBackedge(2), "helper charging");
        exhausted = false;
        try { helpers.ChargeOperation(1); }
        catch (InvalidOperationException) { exhausted = true; }
        Require(exhausted, "recursion and helper entry consume shared fuel");

        foreach (ulong invalid in new[] { 0UL, 100_000_001UL })
        {
            bool invalidRejected = false;
            try { _ = new GuestCooperationBudget(invalid); }
            catch (ArgumentOutOfRangeException) { invalidRejected = true; }
            Require(invalidRejected, "invalid budget must fail");
        }
        // Eight 127-step turns cannot defeat the lifetime sampling cadence.
        var shortTurns = new GuestCooperationBudget(10_000);
        int charged = 0, shortPolls = 0;
        for (int turn = 0; turn < 8; turn++)
        {
            shortTurns.BeginDispatch();
            for (int i = 0; i < 127; i++)
            {
                charged++;
                bool due = shortTurns.ChargeBackedge();
                Require(due == (charged % 128 == 0), "short-turn evasion");
                if (due) shortPolls++;
            }
            Require(shortTurns.BackedgesThisDispatch == 127,
                "dispatch fairness count");
        }
        Require(shortPolls == 7 && shortTurns.RemainingFuel == 10_000 - 8UL * 127,
            "short-turn sampling and fuel conservation");

        // A rejected weighted charge must not advance the slow-poll counter.
        var rejected = new GuestCooperationBudget(129);
        for (int i = 0; i < 127; i++)
            Require(!rejected.ChargeBackedge(), "unexpected early poll");
        bool denied = false;
        try { rejected.ChargeBackedge(3); }
        catch (InvalidOperationException) { denied = true; }
        Require(denied && rejected.RemainingFuel == 2, "atomic rejected charge");
        Require(rejected.ChargeBackedge(2) && rejected.RemainingFuel == 0,
            "next successful charge must reach exactly tick 128");
        // Pure recursion must advance the same logical polling cadence.
        var recursion = new GuestCooperationBudget(600);
        int recursionPolls = 0;
        for (int i = 0; i < 256; i++)
            if (recursion.ChargeOperation(1)) recursionPolls++;
        Require(recursionPolls == 2 && recursion.RemainingFuel == 344,
            "recursive-only calls must request slow checkpoints");
        Require(recursion.BackedgesThisDispatch == 0,
            "call checks must not invent loop backedges");

        var weighted = new GuestCooperationBudget(650);
        Require(!weighted.ChargeOperation(127), "first weighted charge");
        Require(weighted.ChargeOperation(2), "weighted crossing at tick 128");
        for (int i = 0; i < 4; i++)
            Require(weighted.ChargeOperation(128), "split bounded basic block");
        Require(weighted.RemainingFuel == 9, "weighted quota accounting");
        bool invalidWeight = false;
        try { weighted.ChargeOperation(129); }
        catch (ArgumentOutOfRangeException) { invalidWeight = true; }
        Require(invalidWeight && weighted.RemainingFuel == 9,
            "oversized basic block must fail without spending fuel");
        bool insufficient = false;
        try { weighted.ChargeOperation(10); }
        catch (InvalidOperationException) { insufficient = true; }
        Require(insufficient && weighted.RemainingFuel == 9,
            "failed charge is atomic");
        var admitted = new GuestCooperationBudget(1025);
        for (int i=0;i<4;i++)
            Require(admitted.AdmitOperation(128)==GuestCooperationBudget.Admission.Poll,
                "exact 512 dispatch");
        Require(admitted.AdmitOperation(1)==GuestCooperationBudget.Admission.DispatchFull &&
            admitted.RemainingFuel==513,"full dispatch must not debit");
        admitted.BeginDispatch();
        for (int i=0;i<4;i++)
            Require(admitted.AdmitOperation(128)==GuestCooperationBudget.Admission.Poll,"second slice");
        Require(admitted.AdmitOperation(1)==GuestCooperationBudget.Admission.DispatchFull,
            "second slice cap");
        admitted.BeginDispatch();
        Require(admitted.AdmitOperation(1)==GuestCooperationBudget.Admission.Continue &&
            admitted.RemainingFuel==0,"last unit");
        bool empty=false;
        try { admitted.AdmitOperation(1); } catch(InvalidOperationException) { empty=true; }
        Require(empty,"lifetime exhaustion");

        // Independently model 20,000 mixed weights and dispatch transitions.
        var meter=new GuestCooperationBudget(10_000_000);
        ulong total=0, dispatch=0; uint seed=0x12345678;
        for(int i=0;i<20000;i++) {
            seed=unchecked(seed*1664525u+1013904223u);
            ulong weight=seed%128u+1u;
            var actual=meter.AdmitOperation(weight);
            if(dispatch+weight>512) {
                Require(actual==GuestCooperationBudget.Admission.DispatchFull &&
                    meter.RemainingFuel==10_000_000-total,"atomic dispatch denial");
                meter.BeginDispatch(); dispatch=0;
                actual=meter.AdmitOperation(weight);
            }
            var expected=(total+weight)/128!=total/128 ?
                GuestCooperationBudget.Admission.Poll : GuestCooperationBudget.Admission.Continue;
            Require(actual==expected,"persistent polling phase");
            total+=weight; dispatch+=weight;
            Require(meter.RemainingFuel==10_000_000-total,"fuel conservation");
        }
        Console.WriteLine("PASS .NET guest cooperation budget: 128 ticks, persistent fuel (host-only)");
    }
}
