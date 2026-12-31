using System;
using Ores.Net.Runtime;
static void Require(bool value) { if (!value) throw new Exception("peak parity assertion"); }
static void Scenario(long limit, bool admit) {
    var budget=new ActorArenaBudget(limit);
    using(var arena=new ActorNativeArena(8192,4,budget)) {
        var root=arena.Allocate(4096,8);
        Require(root!=0 && arena.BackingBytes==4096 && budget.ReservedBytes==4096);
        Require(arena.WriteByte(root,0,42));
        bool denied=false;
        ulong next=0;
        try { next=arena.Allocate(1,1); }
        catch(InvalidOperationException) { denied=true; }
        Require(denied==!admit);
        Require(arena.ReadInt64(root)==42);
        if(admit) {
            Require(next!=0 && arena.BackingBytes==8192 && budget.ReservedBytes==8192);
        } else {
            Require(next==0 && arena.BackingBytes==4096 && budget.ReservedBytes==4096);
            Require(arena.UsedBytes==4096 && arena.LiveAllocations==1);
        }
    }
    Require(budget.ReservedBytes==0);
}
Scenario(8192,false);
Scenario(12287,false);
Scenario(12288,true);
Scenario(16384,true);
Console.WriteLine("NATIVE_PEAK_PARITY_PASS cases=4 denied=2 admitted=2");
