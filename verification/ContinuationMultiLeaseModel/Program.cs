// Capacity-two, three preserved ticket identities; same finite suffix corpus as native.
using F=Ores.Net.Runtime.SelectContinuationFence;
static class Program {
    enum S { Unused, Pending, Held, Settled }
    enum A { Accepted, Closed, Capacity }
    enum V { Advanced, Closed, Stale, Retained, Exhausted }
    static void Need(bool v,string why){if(!v)throw new InvalidOperationException(why);}
    sealed class Model(ulong initial){
        public ulong Gen=initial;
        public bool Closed;
        public readonly S[] States=new S[3];
        public int Count(S x){int n=0;foreach(var y in States)if(x==y)n++;return n;}
        public A Admit(int i){if(Closed)return A.Closed;if(Count(S.Pending)+Count(S.Held)>=2)return A.Capacity;States[i]=S.Pending;return A.Accepted;}
        public bool Change(int i,S from,S to){if(States[i]!=from)return false;States[i]=to;return true;}
        void CancelPending(){for(int i=0;i<3;i++)if(States[i]==S.Pending)States[i]=S.Settled;}
        public V Advance(ulong wanted){
            if(Closed)return V.Closed;if(wanted!=Gen)return V.Stale;
            if(Count(S.Held)>0)return V.Retained;if(Gen==ulong.MaxValue)return V.Exhausted;
            Gen++;CancelPending();return V.Advanced;
        }
        public bool Close(){if(Closed)return false;Closed=true;CancelPending();return true;}
    }
    static A Register(F f,ulong generation,out F.Ticket? ticket){
        ticket=null;try{ticket=f.Register(generation);return A.Accepted;}
        catch(InvalidOperationException e) when(e.Message=="Continuation fence is closed"){return A.Closed;}
        catch(InvalidOperationException e) when(e.Message=="Continuation physical capacity exhausted"){return A.Capacity;}
    }
    static void Check(F f,Model m,F.Ticket?[] t,F.Execution?[] e){
        Need(f.Generation==m.Gen&&f.Closed==m.Closed,"generation/close");
        Need(f.PendingTickets==m.Count(S.Pending)&&f.Executing==m.Count(S.Held),"physical counts");
        Need(f.PendingTickets+f.Executing<=2,"capacity");
        Need(f.RetirementReady==(m.Closed&&m.Count(S.Held)==0&&m.Count(S.Pending)==0),"retirement");
        for(int i=0;i<3;i++){
            Need((t[i]?.Active==true)==(m.States[i]==S.Pending),"ticket identity");
            Need((e[i]?.Active==true)==(m.States[i]==S.Held),"lease identity");
            if(e[i]?.Active==true)Need(e[i]!.Generation==m.Gen,"lease generation");
        }
    }
    static void Run(ulong initial,int profile){
        int steps=0,calls=0,two=0,partial=0,third=0,stale=0,exhaust=0;
        for(int code=0;code<50625;code++){
            var f=new F(initial,2);var m=new Model(initial);var t=new F.Ticket?[3];var e=new F.Execution?[3];
            if(profile!=0){
                for(int i=0;i<2;i++){
                    Need(m.Admit(i)==A.Accepted,"model setup");t[i]=f.Register(initial);
                    if(i==0||profile==2){
                        Need(m.Change(i,S.Pending,S.Held),"model claim setup");e[i]=f.TryClaim(t[i]);Need(e[i] is not null,"claim setup");
                    }
                }
            }
            Check(f,m,t,e);int digits=code;
            for(int j=0;j<4;j++){
                int op=digits%15,i=op%3;digits/=15;
                if(op<3){
                    if(m.States[i]==S.Unused){
                        calls++;bool isThird=i==2&&m.States[0]!=S.Unused&&m.States[1]!=S.Unused;
                        var expected=m.Admit(i);var actual=Register(f,m.Gen,out var ticket);
                        Need(actual==expected,"admission");
                        if(expected==A.Accepted){t[i]=ticket;if(isThird)third++;}
                        else Need(ticket is null,"denied ticket active");
                    }
                }else if(op<6){
                    calls++;bool old=m.States[i]!=S.Unused;bool expected=m.Change(i,S.Pending,S.Held);
                    var actual=f.TryClaim(t[i]);Need((actual is not null)==expected,"claim");
                    if(expected)e[i]=actual;else if(old)stale++;
                }else if(op<9){calls++;Need((t[i]?.Close()??false)==m.Change(i,S.Pending,S.Settled),"cancel");}
                else if(op<12){
                    calls++;bool both=m.Count(S.Held)==2;bool expected=m.Change(i,S.Held,S.Settled);
                    Need((e[i]?.Close()??false)==expected,"release");if(both&&expected)partial++;
                }else if(op<14){
                    calls++;ulong wanted=op==12?m.Gen:m.Gen-1;var expected=m.Advance(wanted);
                    bool advanced=false,overflow=false;try{advanced=f.Advance(wanted);}
                    catch(OverflowException ex) when(ex.Message=="Actor generation exhausted"){overflow=true;}
                    Need(advanced==(expected==V.Advanced)&&overflow==(expected==V.Exhausted),"advance");
                    if(expected==V.Exhausted)exhaust++;
                }else{calls++;Need(f.Close()==m.Close(),"close");}
                steps++;if(m.Count(S.Held)==2)two++;Check(f,m,t,e);
            }
            f.Close();foreach(var lease in e)lease?.Close();Need(f.RetirementReady,"conditional retirement");
        }
        Console.WriteLine($"MULTI_LEASE_PASS initial={(initial==1?"one":"near_max")} profile={profile} words=50625 steps={steps} calls={calls} two_held={two} partial_release={partial} third_admission={third} stale_claims={stale} exhausted={exhaust}");
    }
    static void Main(){foreach(ulong initial in new[]{1UL,ulong.MaxValue-1})for(int p=0;p<3;p++)Run(initial,p);}
}
