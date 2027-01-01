using System;
using Ores.Net.Runtime;

public static class GuestPressureCheck {
    private static void Need(bool ok) { if (!ok) throw new InvalidOperationException("guest pressure"); }
    private static void Debt(MultiPoolReservationLedgerV1 ledger,ulong a,ulong b) {
        Span<ulong> debt=stackalloc ulong[2];
        Need(ledger.SnapshotInto(debt)&&debt[0]==a&&debt[1]==b);
    }
    private static void Run(MultiPoolReservationLedgerV1 ledger,int budget,long index,int status,params long[] expected) {
        Span<long> output=stackalloc long[32]; output.Fill(-123L);
        var result=Guest0.Run(ledger,index,budget,output);
        Need(result.Status==status&&result.Count==expected.Length);
        for(int i=0;i<output.Length;i++)Need(output[i]==(i<expected.Length?expected[i]:-123L));
    }
    public static void Main() {
        int runs=0,denied=0,retries=0;
        for(int budget=8;budget<=248;budget++) {
            var ledger=new MultiPoolReservationLedgerV1(new ulong[]{248,8},2);
            using(var peer=MultiPoolScopedAllocationV1.TryOpen(ledger,new ulong?[]{null,8})??throw new InvalidOperationException("peer")) {
                peer.Write(1,0,91);
                using(var blocker=GrowingArrayBackingV1.TryOpen(ledger,248)??throw new InvalidOperationException("blocker")) {
                    Need(blocker.Add(17));
                    Run(ledger,budget,0,12);denied++;
                    Need(blocker.Get(0)==17);Debt(ledger,248,8);
                }
                Debt(ledger,0,8);
                foreach(long index in new long[]{long.MinValue,-1,0,1,2,3,4294967296L,long.MaxValue}) {
                    if(budget<56)Run(ledger,budget,index,12,1);
                    else if(index<0||index>=3)Run(ledger,budget,index,10,1);
                    else Run(ledger,budget,index,0,1,42,3);
                    runs++;Debt(ledger,0,8);Need(peer.Read(1,0)==91);
                }
                retries++;
            }
            Debt(ledger,0,0);
            var slots=new MultiPoolReservationLedgerV1(new ulong[]{248,8},1);
            using(var peer=MultiPoolScopedAllocationV1.TryOpen(slots,new ulong?[]{null,8})??throw new InvalidOperationException("slot peer")) {
                Run(slots,budget,0,12);denied++;Debt(slots,0,8);
            }
            if(budget<56)Run(slots,budget,0,12,1);else Run(slots,budget,0,0,1,42,3);
            retries++;Debt(slots,0,0);
        }
        Need(runs==1928&&denied==482&&retries==482);
        Console.WriteLine($"MANAGED_GUEST_PRESSURE_PASS runs={runs} denied={denied} retries={retries}");
    }
}
