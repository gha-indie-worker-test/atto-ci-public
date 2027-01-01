using System;
using System.Collections.Generic;
using System.Linq;
using Atto.Cil.Compiler;

static class LifetimeRegionsV1Proof
{
    static bool Sub(ulong a, ulong b) => (a & b) == a;
    static void Require(bool condition)
    {
        if (!condition) throw new Exception("lifetime proof mismatch");
    }

    static void Main()
    {
        (int,int)[] pairs = {(0,1),(0,2),(1,0),(1,2),(2,0),(2,1)};
        var masks = Enumerable.Range(0,64)
            .Select(i => new ulong[]{(ulong)i&3,(ulong)(i>>2)&3,(ulong)(i>>4)&3}).ToArray();
        int cases=0, feasible=0, assignments=0;
        for (int g=0; g<64; g++)
        {
            var edges = pairs.Where((_,i)=>(g&(1<<i))!=0).ToArray();
            var candidates = masks.Where(a=>edges.All(e=>Sub(a[e.Item2],a[e.Item1]))).ToArray();
            foreach (var r in masks)
            foreach (var u in masks)
            {
                ulong[]? least=null;
                foreach (var a in candidates)
                {
                    assignments++;
                    if (!Enumerable.Range(0,3).All(i=>Sub(r[i],a[i])&&Sub(a[i],u[i]))) continue;
                    if (least is null) least=(ulong[])a.Clone();
                    else for (int i=0;i<3;i++) least[i]&=a[i];
                }
                var actual=LifetimeRegionsV1.Solve(2,r,u,edges);
                Require(actual is null ? least is null : least is not null && actual.SequenceEqual(least));
                cases++; if (actual is not null) feasible++;
            }
        }
        Require((cases,feasible,cases-feasible,assignments)==(262144,23094,239050,3702784));
        ulong[] full=new ulong[64], upper=Enumerable.Repeat(ulong.MaxValue,64).ToArray();
        full[63]=1UL<<63;
        var chain=Enumerable.Range(0,63).Select(i=>(i,i+1)).ToArray();
        Require(LifetimeRegionsV1.Solve(64,full,upper,chain)!.All(x=>x==(1UL<<63)));
        var cycle=chain.Append((63,0)).ToArray();
        Require(LifetimeRegionsV1.Solve(64,full,upper,cycle)!.All(x=>x==(1UL<<63)));
        Require(full[0]==0);
        upper[0]=0;
        Require(LifetimeRegionsV1.Solve(64,full,upper,cycle) is null);
        int malformed=0;
        try { LifetimeRegionsV1.Solve(65,full,upper,cycle); } catch (ArgumentException) {malformed++;}
        try { LifetimeRegionsV1.Solve(1,new ulong[]{2},new ulong[]{3},Array.Empty<(int,int)>()); } catch (ArgumentException) {malformed++;}
        try { LifetimeRegionsV1.Solve(1,new ulong[]{1},new ulong[]{0},new[]{(0,1)}); } catch (ArgumentException) {malformed++;}
        Require(malformed==3);
        Console.WriteLine($"cases={cases} feasible={feasible} rejected={cases-feasible} assignments={assignments} malformed={malformed}");
    }
}
