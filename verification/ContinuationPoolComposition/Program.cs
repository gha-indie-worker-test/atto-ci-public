using Ores.Net.Runtime;
internal static class Program {
    private static readonly ulong[][] Cost = [[ulong.MaxValue-1,2],[1,ulong.MaxValue-2]];
    private static readonly int[][] Plans = [[0,1,2,2],[3,0,2,4,2,2],[3,0,4,5,2],[3,4,2,0,2],[3,0,2,4,5,2]];
    private sealed class Model { public bool Queued=true, Running, Closed, Held=true, Failed; }
    private static long histories,steps,denied,refunds,quarantines;
    private static void Require(bool ok,string why) { if(!ok)throw new Exception(why); }
    private static void Run(int[] a,int[] b,List<int> order) {
        var pool=new MultiPoolReservationLedgerV1([ulong.MaxValue,ulong.MaxValue],3);
        var fences=new[]{new SelectContinuationFence(1,1),new SelectContinuationFence(1,1)};
        var receipts=Cost.Select(v=>pool.Reserve([v[0],v[1]]) ?? throw new Exception("initial reserve")).ToArray();
        var tickets=fences.Select(f=>f.Register(1)).ToArray();
        var execution=new SelectContinuationFence.Execution?[2];
        var m=new[]{new Model(),new Model()};
        bool[] held=[true,true],failed=[false,false];
        int[][] plans=[a,b];int[] pos=[0,0];
        foreach(int i in order) {
            int op=plans[i][pos[i]++];var f=fences[i];var s=m[i];
            switch(op) {
                case 0: Require(f.Close()==!s.Closed,"close");s.Closed=true;s.Queued=false;break;
                case 1: Require(f.RetirementReady==(s.Closed&&!s.Running),"ready");break;
                case 2:
                    bool expect=s.Closed&&!s.Running&&s.Held&&!s.Failed;
                    bool actual=f.RetirementReady&&held[i]&&!failed[i]&&pool.AcknowledgeReclaim(receipts[i]);
                    Require(actual==expect,"refund gate");
                    if(actual){held[i]=false;s.Held=false;refunds++;Require(!pool.AcknowledgeReclaim(receipts[i]),"refund replay");}
                    else denied++;
                    break;
                case 3: execution[i]=f.TryClaim(tickets[i]);Require((execution[i]!=null)==(s.Queued&&!s.Closed),"claim");s.Queued=false;s.Running=true;break;
                case 4: Require(execution[i]!.Close()==s.Running,"release");s.Running=false;Require(!execution[i]!.Close(),"release replay");break;
                case 5: Require(f.RetirementReady&&held[i],"external failure precondition");failed[i]=true;s.Failed=true;quarantines++;break;
                default: throw new Exception("operation");
            }
            ulong[] expected=[0,0];
            for(int j=0;j<2;j++) {
                Require(fences[j].PendingTickets==(m[j].Queued?1:0),"pending");
                Require(fences[j].Executing==(m[j].Running?1:0),"execution");
                Require(fences[j].RetirementReady==(m[j].Closed&&!m[j].Running),"local retirement");
                if(m[j].Held)for(int k=0;k<2;k++)expected[k]=checked(expected[k]+Cost[j][k]);
            }
            ulong[] actualUsed=[0,0];
            Require(pool.SnapshotInto(actualUsed)&&actualUsed.SequenceEqual(expected),"vector conservation");
            for(int k=0;k<2;k++) {
                ulong?[] request=[null,null];request[k]=1;
                var probe=pool.Reserve(request);Require((probe!=null)==(expected[k]!=ulong.MaxValue),"capacity");
                if(probe!=null){Require(pool.AcknowledgeReclaim(probe),"probe refund");Require(!pool.AcknowledgeReclaim(probe),"probe replay");}
                Require(pool.SnapshotInto(actualUsed)&&actualUsed.SequenceEqual(expected),"probe nonmutation");
            }
            steps++;
        }
        Require(pos[0]==a.Length&&pos[1]==b.Length,"complete schedule");histories++;
        foreach(var lease in execution)lease?.Dispose();
    }
    private static void Enumerate(int[] a,int[] b,int i,int j,List<int> order) {
        if(i==a.Length&&j==b.Length){Run(a,b,order);return;}
        if(i<a.Length){order.Add(0);Enumerate(a,b,i+1,j,order);order.RemoveAt(order.Count-1);}
        if(j<b.Length){order.Add(1);Enumerate(a,b,i,j+1,order);order.RemoveAt(order.Count-1);}
    }
    public static void Main() {
        // Independent binomial schedule census and fixed local outcomes.
        int[][] outcomes=[[1,1,0],[2,1,0],[1,0,1],[1,1,0],[2,0,1]];
        for(int i=0;i<Plans.Length;i++)for(int j=0;j<Plans.Length;j++){
            var a=Plans[i];var b=Plans[j];long n=1;
            for(int k=1;k<=a.Length;k++)n=n*(b.Length+k)/k;
            long h=histories,s=steps,d=denied,r=refunds,q=quarantines;
            Enumerate(a,b,0,0,new List<int>());
            Require(histories-h==n&&steps-s==n*(a.Length+b.Length),"per-plan schedule census");
            Require(denied-d==n*(outcomes[i][0]+outcomes[j][0]),"per-plan denial census");
            Require(refunds-r==n*(outcomes[i][1]+outcomes[j][1]),"per-plan refund census");
            Require(quarantines-q==n*(outcomes[i][2]+outcomes[j][2]),"per-plan quarantine census");
        }
        Require(histories==9814&&steps==108584&&denied==31556&&refunds==10556&&quarantines==9072,"census");
        Console.WriteLine($"MANAGED_POOL_COMPOSITION_PASS histories={histories} operations={steps} capacity_probes={steps*2} denied={denied} refunds={refunds} quarantines={quarantines}");
    }
}
