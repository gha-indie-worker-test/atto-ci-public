using Ores.Net.Runtime;

internal static class SupervisorStopLedgerSelfTest
{
    private static void Require(bool ok, string why)
    {
        if (!ok) throw new Exception("STOP ledger: " + why);
    }

    private static void Reject(Action operation, string why)
    {
        try { operation(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("STOP ledger admitted: " + why);
    }

    internal static void Run()
    {
        var supervisor = Guid.NewGuid();
        var group = Guid.NewGuid();
        var ledger = new SupervisorStopLedger(supervisor, group, 2);
        var mailbox = new ActorMailbox(617);
        var actor = mailbox.CurrentRef;
        var child = ledger.Register(actor);
        Require(ledger.Snapshot(child, actor) == SupervisorStopLedger.Phase.Active,
            "registration not active");
        Reject(() => ledger.ReserveStop(child, actor), "STOP before finalization");
        var wrong = new ActorMailbox(618).CurrentRef;
        Reject(() => ledger.AssertPhysicallyFinalized(child, wrong), "foreign actor finalization");
        ledger.AssertPhysicallyFinalized(child, actor);
        Reject(() => ledger.AssertPhysicallyFinalized(child, actor), "duplicate finalization");
        var permit = ledger.ReserveStop(child, actor);
        Require(permit.Incarnation == actor.Generation && permit.Turn == 1,
            "incorrect STOP incarnation/turn");
        Reject(() => ledger.ReserveStop(child, actor), "duplicate STOP reservation");
        Reject(() => ledger.MarkApplied(permit), "host receipt without invocation");
        ledger.ClaimHostInvocation(permit);
        Reject(() => ledger.ClaimHostInvocation(permit), "duplicate host invocation");
        ledger.MarkUncertain(permit);
        ledger.MarkUncertain(permit);
        Require(ledger.StopReceipt(permit) == SupervisorStopLedger.Receipt.Uncertain,
            "uncertainty not retained");
        var forged = permit with { Nonce = Guid.NewGuid() };
        Reject(() => ledger.ReconcileVerifiedStop(forged), "forged STOP nonce");
        var wrongTurn = permit with { Turn = permit.Turn + 1 };
        Reject(() => ledger.ReconcileVerifiedStop(wrongTurn), "replayed/foreign turn");
        Reject(() => ledger.AcknowledgeApplied(permit), "uncertain STOP falsely acknowledged");
        ledger.ReconcileVerifiedStop(permit);
        Require(ledger.Snapshot(child, actor) == SupervisorStopLedger.Phase.Stopped,
            "confirmed STOP not terminal");
        Reject(() => ledger.ReconcileVerifiedStop(permit), "STOP receipt replay");
        Reject(() => ledger.ReserveStop(child, actor), "reopened stopped incarnation");

        var secondMailbox = new ActorMailbox(619);
        var secondActor = secondMailbox.CurrentRef;
        var second = ledger.Register(secondActor);
        ledger.AssertPhysicallyFinalized(second, secondActor);
        var secondPermit = ledger.ReserveStop(second, secondActor);
        Require(secondPermit.Turn == 2, "CONTROL turn must monotonically increase");
        ledger.ClaimHostInvocation(secondPermit);
        ledger.MarkApplied(secondPermit);
        Reject(() => ledger.MarkUncertain(secondPermit), "confirmed receipt downgraded");
        ledger.AcknowledgeApplied(secondPermit);
        Require(ledger.Snapshot(second, secondActor) == SupervisorStopLedger.Phase.Stopped,
            "applied STOP receipt not acknowledged");
        Reject(() => ledger.Register(new ActorMailbox(620).CurrentRef),
            "bounded child capacity");
        Reject(() => ledger.AssertPhysicallyFinalized(
            new SupervisorStopLedger.Child(Guid.NewGuid(), group, child.LogicalId), actor),
            "forged supervisor domain");
        Require(!permit.ToString().Contains(permit.Nonce.ToString(),
            StringComparison.OrdinalIgnoreCase), "STOP nonce leaked through ToString");
        // Competing host CONTROL callbacks must linearize through one
        // invocation claim. Every loser sees the exact same reserved ticket
        // but cannot call the host effect a second time.
        var competing = new SupervisorStopLedger(supervisor, Guid.NewGuid(), 1);
        var competingActor = new ActorMailbox(711).CurrentRef;
        var competingChild = competing.Register(competingActor);
        competing.AssertPhysicallyFinalized(competingChild, competingActor);
        var competingTicket = competing.ReserveStop(competingChild, competingActor);
        int winners = 0;
        Parallel.For(0, 64, _ =>
        {
            try
            {
                competing.ClaimHostInvocation(competingTicket);
                Interlocked.Increment(ref winners);
            }
            catch (InvalidOperationException) { }
        });
        Require(winners == 1, "concurrent callers claimed duplicate host STOP");
        competing.MarkUncertain(competingTicket);
        competing.ReconcileVerifiedStop(competingTicket);
        Require(competing.Snapshot(competingChild, competingActor)
                == SupervisorStopLedger.Phase.Stopped, "contended STOP did not reconcile");
        // A restored runtime can reuse the same supervisor/group and actor
        // capability, but cannot reuse an earlier ledger's STOP ticket.
        var replayOld = new SupervisorStopLedger(supervisor, group, 1);
        var replayNew = new SupervisorStopLedger(supervisor, group, 1);
        var oldChild = replayOld.Register(actor);
        var newChild = replayNew.Register(actor);
        replayOld.AssertPhysicallyFinalized(oldChild, actor);
        replayNew.AssertPhysicallyFinalized(newChild, actor);
        var oldTicket = replayOld.ReserveStop(oldChild, actor);
        var newTicket = replayNew.ReserveStop(newChild, actor);
        Require(oldTicket.Turn == newTicket.Turn
                && oldTicket.Incarnation == newTicket.Incarnation,
                "cross-ledger replay fixture did not reuse numeric identities");
        Reject(() => replayNew.ClaimHostInvocation(oldTicket),
            "old ledger STOP ticket claimed in new runtime");
        Reject(() => replayNew.ReconcileVerifiedStop(oldTicket),
            "old ledger STOP receipt reconciled in new runtime");
        Require(replayNew.StopReceipt(newTicket) == SupervisorStopLedger.Receipt.Pending,
            "foreign STOP replay mutated live ledger receipt");
        replayNew.ClaimHostInvocation(newTicket);
        replayNew.MarkApplied(newTicket);
        replayNew.AcknowledgeApplied(newTicket);
        Require(replayNew.Snapshot(newChild, actor) == SupervisorStopLedger.Phase.Stopped,
            "valid current STOP receipt cannot commit after rejected replay");
        ExhaustiveTransitions();
        Console.WriteLine("NET_SUPERVISOR_STOP_LEDGER=PASS cases=4");
    }

    // Independent abstract state relation: active, finalized, reserved,
    // invoked, applied, uncertain, stopped. -1 means reject without mutation.
    private static readonly int[,] Next = {
        { 1,-1,-1,-1,-1,-1,-1 },
        {-1, 2,-1,-1,-1,-1,-1 },
        {-1,-1, 3,-1,-1,-1,-1 },
        {-1,-1,-1, 4, 5,-1,-1 },
        {-1,-1,-1,-1,-1, 6, 6 },
        {-1,-1,-1,-1, 5,-1, 6 },
        {-1,-1,-1,-1,-1,-1,-1 }
    };
    private static readonly int[][] Prefix = {
        [], [0], [0,1], [0,1,2], [0,1,2,3], [0,1,2,4], [0,1,2,3,5]
    };

    private static void ExhaustiveTransitions()
    {
        int accepted = 0, rejected = 0, identityRejected = 0;
        for (int state = 0; state < 7; state++)
        for (int action = 0; action < 7; action++)
        {
            var ledger = new SupervisorStopLedger(Guid.NewGuid(), Guid.NewGuid(), 2);
            var actor = new ActorMailbox(801).CurrentRef;
            var child = ledger.Register(actor);
            var peer = new ActorMailbox(802).CurrentRef;
            var sibling = ledger.Register(peer);
            SupervisorStopLedger.StopTicket ticket = default;

            void Apply(int operation)
            {
                switch (operation)
                {
                    case 0: ledger.AssertPhysicallyFinalized(child, actor); break;
                    case 1: ticket = ledger.ReserveStop(child, actor); break;
                    case 2: ledger.ClaimHostInvocation(ticket); break;
                    case 3: ledger.MarkApplied(ticket); break;
                    case 4: ledger.MarkUncertain(ticket); break;
                    case 5: ledger.AcknowledgeApplied(ticket); break;
                    case 6: ledger.ReconcileVerifiedStop(ticket); break;
                    default: throw new ArgumentOutOfRangeException(nameof(operation));
                }
            }
            void Check(int expected)
            {
                var phase = expected switch
                {
                    0 => SupervisorStopLedger.Phase.Active,
                    1 => SupervisorStopLedger.Phase.Finalized,
                    6 => SupervisorStopLedger.Phase.Stopped,
                    _ => SupervisorStopLedger.Phase.Stopping
                };
                Require(ledger.Snapshot(child, actor) == phase, "abstract phase mismatch");
                Require(ledger.Snapshot(sibling, peer) == SupervisorStopLedger.Phase.Active,
                    "transition mutated sibling");
                if (expected is >= 2 and <= 5)
                {
                    var receipt = expected switch
                    {
                        4 => SupervisorStopLedger.Receipt.Applied,
                        5 => SupervisorStopLedger.Receipt.Uncertain,
                        _ => SupervisorStopLedger.Receipt.Pending
                    };
                    Require(ledger.StopReceipt(ticket) == receipt, "abstract receipt mismatch");
                }
            }

            foreach (int prior in Prefix[state]) Apply(prior);
            Check(state);
            int target = Next[state, action];
            if (target < 0)
            {
                Reject(() => Apply(action), $"state={state} action={action}");
                rejected++;
                Check(state);
            }
            else
            {
                Apply(action);
                accepted++;
                Check(target);
            }
            int final = target < 0 ? state : target;
            if (final is >= 2 and <= 5)
            {
                // Reuse the genuine ticket but substitute exactly one field.
                // All attempts must leave the live receipt and sibling intact.
                foreach (var wrong in new[] {
                    ticket with { Incarnation = ticket.Incarnation + 1 },
                    ticket with { Turn = ticket.Turn + 1 },
                    ticket with { Nonce = Guid.Empty },
                    ticket with { Actor = peer },
                    ticket with { Child = sibling }
                })
                {
                    Reject(() => ledger.ClaimHostInvocation(wrong), "wrong ticket claim");
                    Reject(() => ledger.ReconcileVerifiedStop(wrong), "wrong ticket reconciliation");
                    identityRejected += 2;
                    Check(final);
                }
            }
        }
        Require(accepted == 9 && rejected == 40, "relation coverage");
        Require(identityRejected == 260, "identity mutation coverage");
        Console.WriteLine($"NET_STOP_DIFFERENTIAL pairs={accepted + rejected} accepted={accepted} rejected={rejected} identityRejected={identityRejected}");
    }
}
