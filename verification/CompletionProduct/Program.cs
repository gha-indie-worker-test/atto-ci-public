// Same bounded projection as Forge #496 and LLVM #1319, actual managed fence.
using Ores.Net.Runtime;
enum Phase { Pending, Running, Retired, Cancelled }
static class Program {
    static void Require(bool v) { if (!v) throw new Exception("completion product mismatch"); }
    public static void Main() {
        long histories=0,steps=0,claims=0,cancellations=0,releases=0,advances=0,blockedAdvances=0,closes=0,denials=0,retainedClosed=0;
        for(int word=0;word<161051;word++){
            var f=new SelectContinuationFence(1,3);
            var tickets=new[]{f.Register(1),f.Register(1),f.Register(1)};
            var leases=new SelectContinuationFence.Execution?[3];
            var p=new[]{Phase.Pending,Phase.Pending,Phase.Pending};
            bool closed=false;ulong gen=1;
            int Count(Phase phase){int n=0;foreach(var x in p)if(x==phase)n++;return n;}
            void CancelPending(){for(int i=0;i<3;i++)if(p[i]==Phase.Pending)p[i]=Phase.Cancelled;}
            void Verify(){
                int pending=Count(Phase.Pending),running=Count(Phase.Running);
                Require(f.Generation==gen&&f.Closed==closed&&f.PendingTickets==pending&&f.Executing==running);
                Require(pending+running<=3&&f.RetirementReady==(closed&&running==0));
                for(int i=0;i<3;i++){
                    Require(tickets[i].Active==(p[i]==Phase.Pending));
                    Require((leases[i]?.Active??false)==(p[i]==Phase.Running));
                    if(leases[i] is {Active:true} lease)Require(lease.Generation==1);
                }
                if(closed&&running>0)retainedClosed++;
            }
            Verify();int digits=word;
            for(int d=0;d<5;d++){
                int op=digits%11;digits/=11;
                if(op<3){
                    int i=op;bool accepted=p[i]==Phase.Pending;
                    var lease=f.TryClaim(tickets[i]);Require((lease is not null)==accepted);
                    if(accepted){leases[i]=lease;p[i]=Phase.Running;claims++;}else denials++;
                }else if(op<6){
                    int i=op-3;bool accepted=p[i]==Phase.Pending;Require(tickets[i].Close()==accepted);
                    if(accepted){p[i]=Phase.Cancelled;cancellations++;}else denials++;
                }else if(op<9){
                    int i=op-6;bool accepted=p[i]==Phase.Running;Require((leases[i]?.Close()??false)==accepted);
                    if(accepted){p[i]=Phase.Retired;releases++;}else denials++;
                }else if(op==9){
                    Require(f.Close()==!closed);if(!closed){closed=true;CancelPending();closes++;}else denials++;
                }else{
                    bool running=Count(Phase.Running)>0,accepted=!closed&&!running;
                    Require(f.Advance(gen)==accepted);
                    if(accepted){gen++;CancelPending();advances++;}else{denials++;if(!closed&&running)blockedAdvances++;}
                }
                steps++;Verify();
            }
            _=f.Close();closed=true;CancelPending();Verify();
            for(int i=0;i<3;i++){Require((leases[i]?.Close()??false)==(p[i]==Phase.Running));if(p[i]==Phase.Running)p[i]=Phase.Retired;Verify();}
            Require(f.RetirementReady);histories++;
        }
        Require((histories,steps,claims,cancellations,releases,advances,blockedAdvances,closes,denials,retainedClosed)==(161051L,805255L,111429L,111429L,25224L,41887L,19164L,61051L,454235L,188384L));
        Console.WriteLine($"NATIVE_COMPLETION_PRODUCT_PASS histories={histories} steps={steps} claims={claims} cancellations={cancellations} releases={releases} advances={advances} blocked_advances={blockedAdvances} closes={closes} denials={denials} retained_closed={retainedClosed}");
        SelectContinuationFenceSelfTest.Run();
    }
}
