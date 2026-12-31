using R=Ores.Net.Runtime.PoolRetirementRegistryV1;

internal static class ReceiptProduct
{
    private static void Check(bool ok){if(!ok)throw new Exception("receipt product invariant");}
    private static IEnumerable<int[]> Orders(int[] order,int at)
    {
        if(at==order.Length){yield return (int[])order.Clone();yield break;}
        for(int i=at;i<order.Length;i++){
            (order[at],order[i])=(order[i],order[at]);
            foreach(var p in Orders(order,at+1))yield return p;
            (order[at],order[i])=(order[i],order[at]);
        }
    }
    internal static void Run()
    {
        int histories=0,leases=0,receipts=0,quarantine=0;
        foreach(var order in Orders(new[]{0,1,2,3,4,5},0))for(int mask=0;mask<16;mask++){
            var r=new R(2,32,5,32,2);var peer=new R(1,8,1,8,1);
            var a=r.Register(3,8);var b=r.Register(1,8);var h=r.BeginHandler();
            var old=r.EnrollPhysical()!;Check(r.SettlePhysical(old));
            var tickets=new[]{r.EnrollPhysical()!,r.EnrollPhysical()!};
            var foreign=peer.EnrollPhysical()!;
            Check(r.EnrollPhysical() is null&&!r.SettlePhysical(old)&&!r.SettlePhysical(foreign));
            var work=new R.WorkHandle[4];
            for(int i=0;i<4;i++){int id=i;work[i]=r.Launch(i<3?a:b,h);work[i].Run(v=>v[0]=(byte)(id+1));}
            Check(r.Close());r.FinishHandler(h);peer.Close();
            int cancelled=mask%2;Check(r.CancelPhysical(tickets[cancelled])&&!r.CancelPhysical(tickets[cancelled]));
            Check(r.EnrollPhysical() is null);
            int live=4,driver=2,cancelDebt=1;var left=new[]{3,1};
            foreach(int ev in order){
                Check(!r.TryRetire());var s=r.Observe();
                Check(!s.Retired&&s.Work==live&&s.IoBytes==8*live&&s.Handlers==0);
                Check(s.PhysicalLive+s.PhysicalCancelled==driver&&s.PhysicalCancelled==cancelDebt);
                for(int j=0;j<2;j++)Check(s.Pools[j].Leased==left[j]&&s.Pools[j].StorageBytes==(left[j]==0?0:j==0?24:8));
                if(ev<4){
                    bool fail=(mask&(1<<ev))!=0;var fault=new Exception("callback fault");
                    var result=work[ev].Settle((v,error)=>{
                        Check(error is null&&v[0]==ev+1&&!r.TryRetire());
                        if(fail)throw fault;
                    });
                    Check(ReferenceEquals(result,fail?fault:null));
                    work[ev].Dispose();live--;left[ev<3?0:1]--;leases++;
                }else{
                    int i=ev-4;
                    // Trusted abstract return; actual TCP joins are covered by PhysicalTail.
                    Check(r.SettlePhysical(tickets[i])&&!r.SettlePhysical(tickets[i]));
                    driver--;if(i==cancelled)cancelDebt--;receipts++;
                }
                Check(r.TryRetire()==(live==0&&driver==0));Check(!peer.TryRetire());
            }
            Check(r.Observe().Retired&&peer.SettlePhysical(foreign)&&peer.TryRetire());histories++;
        }
        for(int i=0;i<64;i++){
            var r=new R(1,16,3,16,2);var p=r.Register(2,8);var h=r.BeginHandler();
            var t=r.EnrollPhysical()!;var u=r.EnrollPhysical()!;
            using var a=r.Launch(p,h);using var b=r.Launch(p,h);
            r.Close();r.FinishHandler(h);
            if((i&1)!=0)Check(r.CancelPhysical(t));
            Check(r.QuarantinePhysical(t)&&!r.SettlePhysical(t)&&!r.SettlePhysical(u));
            foreach(var w in new[]{a,b}){w.Run(v=>v[0]=7);Check(w.Settle((v,e)=>Check(e is null&&v[0]==7)) is null);}
            Check(!r.TryRetire());var s=r.Observe();
            Check(s.Pools[0].StorageBytes==0&&s.IoBytes==0&&!s.Retired&&s.PhysicalFailed&&s.PhysicalQuarantine==1&&s.PhysicalLive==1);quarantine++;
        }
        Check(histories==11520&&leases==46080&&receipts==23040&&quarantine==64);
        Console.WriteLine("NET_RECEIPT_PRODUCT_PASS histories=11520 leases=46080 receipts=23040 quarantine=64");
    }
}
