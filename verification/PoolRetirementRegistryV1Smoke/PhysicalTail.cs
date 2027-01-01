using System.Net;
using System.Net.Sockets;
using R=Ores.Net.Runtime.PoolRetirementRegistryV1;

internal static class PhysicalTail
{
    private static readonly TimeSpan Wait=TimeSpan.FromSeconds(10);
    private static void Check(bool ok){if(!ok)throw new Exception("physical receipt invariant");}
    internal static void Run()
    {
        for(int round=0;round<64;round++){
            var r=new R(2,16,4,16,2);var peer=new R(1,8,2,8,1);
            var a=r.Register(1,8);var b=r.Register(1,8);var h=r.BeginHandler();
            var tickets=new[]{r.EnrollPhysical()!,r.EnrollPhysical()!};var foreign=peer.EnrollPhysical()!;
            Check(r.EnrollPhysical() is null&&!r.SettlePhysical(foreign)&&!peer.SettlePhysical(tickets[0]));
            using var wa=r.Launch(a,h);using var wb=r.Launch(b,h);var work=new[]{wa,wb};
            using var listener=new TcpListener(IPAddress.Loopback,0);
            listener.Start();
            using var sender0=new TcpClient();using var sender1=new TcpClient();
            sender0.Connect((IPEndPoint)listener.LocalEndpoint);using var reader0=listener.AcceptTcpClient();
            sender1.Connect((IPEndPoint)listener.LocalEndpoint);using var reader1=listener.AcceptTcpClient();
            var readers=new[]{reader0,reader1};var senders=new[]{sender0,sender1};
            using var ready0=new ManualResetEventSlim();using var ready1=new ManualResetEventSlim();
            using var tail0=new ManualResetEventSlim();using var tail1=new ManualResetEventSlim();
            var ready=new[]{ready0,ready1};var tails=new[]{tail0,tail1};
            var errors=new Exception?[2];var threads=new Thread[2];
            for(int i=0;i<2;i++){
                int index=i;readers[i].ReceiveTimeout=10000;
                threads[i]=new Thread(()=>{
                    try{
                        work[index].Run(buffer=>{
                            Check(readers[index].GetStream().Read(buffer[..1])==1);
                        });
                        Check(work[index].Settle((buffer,error)=>Check(error is null&&buffer[0]==41+index)) is null);
                        ready[index].Set();
                        Check(tails[index].Wait(Wait));
                        readers[index].Dispose();
                    }catch(Exception ex){errors[index]=ex;ready[index].Set();}
                }){IsBackground=true};
                threads[i].Start();
            }
            try{
                r.FinishHandler(h);r.Close();peer.Close();
                Check(r.CancelPhysical(tickets[0])&&!r.CancelPhysical(tickets[0])&&r.EnrollPhysical() is null);
                for(int i=0;i<2;i++)senders[i].GetStream().WriteByte((byte)(41+i));
                foreach(var e in ready)Check(e.Wait(Wait));
                Check(errors.All(e=>e is null));Check(!r.TryRetire());
                var s=r.Observe();
                Check(s.Work==0&&s.Handlers==0&&s.IoBytes==0&&s.Pools.All(x=>x.StorageBytes==0));
                Check(s.PhysicalLive==1&&s.PhysicalCancelled==1);
                int first=round%2;
                for(int step=0;step<2;step++){
                    int i=step==0?first:1-first;
                    tails[i].Set();Check(threads[i].Join(Wait));Check(errors[i] is null);
                    Check(r.SettlePhysical(tickets[i])&&!r.SettlePhysical(tickets[i]));
                    Check(r.TryRetire()==(step==1)&&!peer.TryRetire());
                }
                Check(peer.SettlePhysical(foreign)&&peer.TryRetire());
            }finally{
                foreach(var e in tails)e.Set();
                foreach(var thread in threads)Check(thread.Join(Wait));
            }
        }
        for(int i=0;i<128;i++){
            var r=new R(1,8,2,8,1);
            using var start=new ManualResetEventSlim();
            var enroll=Task.Run(()=>{start.Wait();return r.EnrollPhysical();});
            start.Set();r.Close();bool early=r.TryRetire();
            var t=enroll.WaitAsync(Wait).GetAwaiter().GetResult();Check(early==(t is null));
            if(t is not null)Check(r.SettlePhysical(t));
            Check(r.TryRetire()&&r.EnrollPhysical() is null);
        }
        var q=new R(1,8,2,8,2);var old=q.EnrollPhysical()!;Check(q.SettlePhysical(old));
        var next=q.EnrollPhysical()!;var other=q.EnrollPhysical()!;
        Check(!q.SettlePhysical(old)&&q.QuarantinePhysical(next)&&!q.SettlePhysical(next)&&!q.SettlePhysical(other));
        q.Close();Check(!q.TryRetire()&&q.Observe().PhysicalQuarantine==1&&q.Observe().PhysicalLive==1&&q.Observe().PhysicalFailed);
        var legacy=new R(1,8,2,8);Check(legacy.EnrollPhysical() is null);legacy.Close();Check(legacy.TryRetire());
        Console.WriteLine("NET_PHYSICAL_TAIL_PASS cases=64 reads=128 joins=128 seal_races=128");
    }
}
