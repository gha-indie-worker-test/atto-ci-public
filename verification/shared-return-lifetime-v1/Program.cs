using System;
using System.Linq;
using Atto.Cil.Compiler;
using Status=Atto.Cil.Compiler.SharedReturnLifetimeV1.Status;

static class SharedReturnProof
{
    static bool Bit(int v,int i)=>(v&(1<<i))!=0;
    static void Require(bool value){if(!value)throw new Exception("independent oracle mismatch");}

    static void FullWidth()
    {
        var slots=Enumerable.Range(0,64).ToArray();
        var chain=Enumerable.Range(0,63).Select(i=>(i,i+1)).ToArray();
        var reverse=chain.Reverse().ToArray();
        var cut=chain.Where((_,i)=>i!=31).ToArray();
        var zero=new ulong[64];var allowed=Enumerable.Repeat(ulong.MaxValue,64).ToArray();
        int cases=0;
        for(int p=0;p<64;p++){
            ulong uses=1UL<<p;
            foreach(var edges in new[]{chain,reverse}){
                var a=SharedReturnLifetimeV1.Instantiate(64,64,slots,63,slots,edges,zero,allowed,uses);
                Require(a.Outcome==Status.Accepted&&a.OriginSlots==ulong.MaxValue&&a.Regions.SequenceEqual(Enumerable.Repeat(uses,64)));cases++;
            }
            var b=SharedReturnLifetimeV1.Instantiate(64,64,slots,63,slots,cut,zero,allowed,uses);
            Require(b.Outcome==Status.UnprovenOrigin&&b.OriginSlots==0&&b.Regions.Length==0);cases++;
            allowed[0]=~uses;
            var c=SharedReturnLifetimeV1.Instantiate(64,64,slots,63,slots,chain,zero,allowed,uses);
            Require(c.Outcome==Status.Infeasible&&c.OriginSlots==0&&c.Regions.Length==0);cases++;
            allowed[0]=ulong.MaxValue;
        }
        var dense=slots.SelectMany(a=>slots.Select(b=>(a,b))).ToArray();
        Require(dense.Length==4096);
        var full=SharedReturnLifetimeV1.Instantiate(64,64,slots,63,slots,dense,zero,allowed,ulong.MaxValue);
        Require(full.Outcome==Status.Accepted&&full.OriginSlots==ulong.MaxValue&&full.Regions.SequenceEqual(allowed));cases++;
        var duplicate=(int[])slots.Clone();duplicate[63]=0;
        try{SharedReturnLifetimeV1.Instantiate(64,64,slots,63,slots,dense.Append((0,0)).ToArray(),zero,allowed,ulong.MaxValue);throw new Exception("oversized accepted");}catch(ArgumentException){cases++;}
        try{SharedReturnLifetimeV1.Instantiate(64,64,slots,63,duplicate,chain,zero,allowed,ulong.MaxValue);throw new Exception("duplicate accepted");}catch(ArgumentException){cases++;}
        Require(cases==259);
        Console.WriteLine("SHARED_RETURN_FULL_WIDTH_PASS cases=259 accepted=129 unproven=64 infeasible=64 malformed=2");
    }
    static void Main()
    {
        FullWidth();
        (int,int)[] pairs={(0,1),(0,2),(1,0),(1,2),(2,0),(2,1)};
        int[][] originSets={new[]{0},new[]{1},new[]{0,1}};
        long cases=0,accepted=0,infeasible=0,unproven=0,coincident=0;
        for(int g=0;g<64;g++){
            var edges=pairs.Where((_,i)=>(g&(1<<i))!=0).ToArray();
            var candidates=Enumerable.Range(0,8).Where(v=>edges.All(e=>!Bit(v,e.Item2)||Bit(v,e.Item1))).ToArray();
            for(int a=0;a<3;a++)for(int b=0;b<3;b++)for(int result=0;result<3;result++){
                int[] inputs={a,b};
                foreach(var origins in originSets){
                    bool universal=origins.All(i=>candidates.All(v=>!Bit(v,result)||Bit(v,inputs[i])));
                    for(int points=1;points<=2;points++){
                        ulong range=1UL<<points,lowers=points==1?range:1;
                        for(ulong u=0;u<range;u++)for(ulong w=0;w<range;w++)for(ulong uses=0;uses<range;uses++)
                        for(ulong r=0;r<lowers;r++)for(ulong s=0;s<lowers;s++){
                            ulong[] lo={r,s},up={u,w};
                            var got=SharedReturnLifetimeV1.Instantiate(points,3,inputs,result,origins,edges,lo,up,uses);
                            cases++;
                            if(!universal){
                                unproven++;if(u==w&&r==s)coincident++;
                                Require(got.Outcome==Status.UnprovenOrigin&&got.OriginSlots==0&&got.Regions.Length==0);
                                continue;
                            }
                            ulong[] expected=new ulong[3];bool feasible=true;
                            for(int p=0;p<points;p++){
                                ulong m=1UL<<p;int intersection=7;bool any=false;
                                foreach(int v in candidates){
                                    bool ok=(uses&m)==0||Bit(v,result);
                                    for(int i=0;i<2;i++){
                                        bool live=Bit(v,inputs[i]);
                                        ok&=((lo[i]&m)==0||live)&&(!live||(up[i]&m)!=0);
                                    }
                                    if(ok){any=true;intersection&=v;}
                                }
                                if(!any){feasible=false;break;}
                                for(int i=0;i<3;i++)if(Bit(intersection,i))expected[i]|=m;
                            }
                            if(feasible){
                                accepted++;ulong slots=0;foreach(int i in origins)slots|=1UL<<i;
                                Require(got.Outcome==Status.Accepted&&got.OriginSlots==slots&&got.Regions.SequenceEqual(expected));
                            }else{
                                infeasible++;Require(got.Outcome==Status.Infeasible&&got.OriginSlots==0&&got.Regions.Length==0);
                            }
                        }
                    }
                }
            }
        }
        Require((cases,accepted,infeasible,unproven,coincident)==(497664L,139320L,215496L,142848L,35712L));
        ulong high=1UL<<63;
        var full=SharedReturnLifetimeV1.Instantiate(64,2,new[]{0},1,new[]{0},new[]{(0,1)},new[]{high},new[]{high},high);
        Require(full.Outcome==Status.Accepted&&full.OriginSlots==1&&full.Regions.SequenceEqual(new[]{high,high}));
        full.Regions[0]=0;Require(full.Regions[0]==high);
        int invalid=0;
        foreach(var slots in new[]{new[]{0,0},new[]{1,1},Array.Empty<int>()}){
            try{SharedReturnLifetimeV1.Instantiate(1,2,new[]{1,1},0,slots,Array.Empty<(int,int)>(),new ulong[]{0,0},new ulong[]{1,1},0);}
            catch(ArgumentException){invalid++;}
        }
        Require(invalid==3);
        Console.WriteLine($"shared-return cases={cases} accepted={accepted} infeasible={infeasible} unproven={unproven} coincident-mask-denials={coincident}");
    }
}
