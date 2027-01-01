// Same sealed-pump histories as native Forge/LLVM; host-only.
internal static class OwnerCompletionComposedDrain
{
    private static void Check(bool ok) { if (!ok) throw new InvalidOperationException("composed drain"); }
    private static int Rank(OwnerCompletionPump p)
    {
        var s = p.Snapshot();
        Check(s.Sealed && s.Capacity == s.Free+s.Reserved+s.Ready+s.Running+s.Retired && s.Running<=1);
        int rank = 3*s.Reserved+2*s.Ready+s.Running;
        Check(s.Drained==(rank==0));
        return rank;
    }
    public static void Run()
    {
        int histories=0,steps=0,claims=0;
        for(int roles=0;roles<2;roles++)
        for(int cancels=0;cancels<16;cancels++)
        for(int mask=0;mask<256;mask++)
        {
            if(System.Numerics.BitOperations.PopCount((uint)mask)!=4)continue;
            var p=new[]{new OwnerCompletionPump(2),new OwnerCompletionPump(2)};
            var t=new OwnerCompletionPump.Ticket[2,2];
            for(int i=0;i<2;i++)
            {
                for(int j=0;j<2;j++)t[i,j]=p[i].Reserve() ?? throw new InvalidOperationException("reservation");
                p[i].Seal();Check(Rank(p[i])==6);
            }
            var pos=new int[2];var delivered=new int[2];
            for(int k=0;k<8;k++)
            {
                int i=((mask>>k)&1)^roles,j=1-i,op=pos[i]++;
                int before=Rank(p[i]),peer=Rank(p[j]);
                Check(p[i].Reserve() is null);
                Check(!p[i].Complete(t[j,0],999)&&!p[i].Cancel(t[j,0]));
                Check(Rank(p[i])==before&&Rank(p[j])==peer);
                if(op<2)
                {
                    bool cancel=((cancels>>(2*i+op))&1)!=0;
                    if(cancel){Check(p[i].Cancel(t[i,op]));Check(Rank(p[i])+3==before);}
                    else{Check(p[i].Complete(t[i,op],(ulong)(10*i+op)));Check(Rank(p[i])+1==before);}
                }
                else
                {
                    int expected=delivered[i];
                    while(expected<2&&((cancels>>(2*i+expected))&1)!=0)expected++;
                    var outcome=p[i].RunOne(0,v=>{
                        Check(expected<2&&v==(ulong)(10*i+expected));
                        Check(Rank(p[i])+1==before&&Rank(p[j])==peer&&!p[i].SealedAndDrained());
                        claims++;delivered[i]=expected+1;
                    });
                    if(expected==2)Check(outcome==OwnerCompletionPump.Outcome.Drained&&Rank(p[i])==before&&before==0);
                    else Check(outcome==OwnerCompletionPump.Outcome.Ran&&Rank(p[i])+2==before);
                }
                Check(Rank(p[j])==peer);steps++;
            }
            for(int i=0;i<2;i++)
            {
                Check(Rank(p[i])==0&&p[i].SealedAndDrained());
                for(int j=0;j<2;j++)Check(!p[i].Cancel(t[i,j])&&!p[i].Complete(t[i,j],999));
            }
            histories++;
        }
        Check(histories==2240&&steps==17920&&claims==4480);
        Console.WriteLine($"DOTNET_COMPOSED_DRAIN_PASS histories={histories} steps={steps} claims={claims} guest=no");
    }
}
