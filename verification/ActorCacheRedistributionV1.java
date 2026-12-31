// Standalone managed reference, not production scheduler or physical cache placement.
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicInteger;
public final class ActorCacheRedistributionV1 {
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    record State(int cap,int a,int b,int g0,int g1,int online) {}
    static long pack(State s) {
        return (long)s.cap | ((long)s.a<<10) | ((long)s.b<<20) |
            ((long)s.g0<<30) | ((long)s.g1<<46) | ((long)s.online<<62);
    }
    static State unpack(long w) {
        return new State((int)(w&1023),(int)((w>>>10)&1023),(int)((w>>>20)&1023),
            (int)((w>>>30)&65535),(int)((w>>>46)&65535),(int)(w>>>62));
    }
    enum Op { RESERVE, RELEASE, TRANSFER, OFFLINE, ONLINE }
    enum Result { OK, DENIED, RETRY }
    record Outcome(Result result,int issued) {}
    static final Outcome DENIED=new Outcome(Result.DENIED,0), RETRY=new Outcome(Result.RETRY,0);
    static final class Ledger {
        final AtomicLong word; final int total;
        Ledger(int t,State s) { check(t>=0&&t<=1023&&s.cap<=t&&s.a<=s.cap&&s.b<=t-s.cap);total=t;word=new AtomicLong(pack(s)); }
        State snapshot() { return unpack(word.get()); }
        Outcome apply(Op op,int i,int n,int receipt) {
            if(i<0||i>1)return DENIED;
            long old=word.get(); State s=unpack(old);
            int cap=i==0?s.cap:total-s.cap, used=i==0?s.a:s.b, gen=i==0?s.g0:s.g1;
            int nextCap=s.cap,online=s.online,issued=0;
            check(s.cap<=total&&s.a<=s.cap&&s.b<=total-s.cap);
            switch(op) {
                case RESERVE: if((online&(1<<i))==0||used!=0||n<=0||n>cap||gen==65535)return DENIED;
                    used=n;issued=++gen;break;
                case RELEASE: if(n<=0||receipt<=0||used!=n||gen!=receipt)return DENIED;used=0;break;
                case TRANSFER: if(n<=0||n>cap-used)return DENIED;nextCap=i==0?s.cap-n:s.cap+n;break;
                case OFFLINE: online&=~(1<<i);break;
                case ONLINE: online|=1<<i;break;
            }
            State next=new State(nextCap,i==0?used:s.a,i==1?used:s.b,i==0?gen:s.g0,i==1?gen:s.g1,online);
            return word.compareAndSet(old,pack(next))?new Outcome(Result.OK,issued):RETRY;
        }
    }
    public static void main(String[] args) throws InterruptedException {
        long cases=0; int[] generations={0,1,65534,65535}; Op[] ops=Op.values();
        for(int t=0;t<=4;t++)for(int c=0;c<=t;c++)for(int a=0;a<=c;a++)for(int b=0;b<=t-c;b++)
          for(int g0:generations)for(int g1:generations)for(int mask=0;mask<4;mask++) {
            if((a!=0&&g0==0)||(b!=0&&g1==0))continue;
            State initial=new State(c,a,b,g0,g1,mask);
            for(int i=0;i<2;i++)for(int n=0;n<=5;n++)for(int r:generations)for(Op op:ops) {
                int[] caps={c,t-c},used={a,b},gens={g0,g1};int online=mask,issued=0;boolean ok=false;
                switch(op) {
                    case RESERVE:ok=(mask&(1<<i))!=0&&used[i]==0&&n>0&&n<=caps[i]&&gens[i]<65535;
                        if(ok){used[i]=n;issued=++gens[i];}break;
                    case RELEASE:ok=n>0&&r>0&&used[i]==n&&gens[i]==r;if(ok)used[i]=0;break;
                    case TRANSFER:ok=n>0&&(long)used[i]+n<=caps[i];if(ok){caps[i]-=n;caps[1-i]+=n;}break;
                    case OFFLINE:ok=true;online&=~(1<<i);break;
                    case ONLINE:ok=true;online|=1<<i;break;
                }
                Ledger l=new Ledger(t,initial);Outcome x=l.apply(op,i,n,r);
                check(x.result==(ok?Result.OK:Result.DENIED)&&x.issued==issued);
                check(l.snapshot().equals(new State(caps[0],used[0],used[1],gens[0],gens[1],online)));cases++;
            }
          }
        Ledger l=new Ledger(4,new State(2,0,0,0,0,3));AtomicInteger[] completed={new AtomicInteger(),new AtomicInteger()};
        Thread[] workers=new Thread[2];
        // Propagate failures from worker threads to the main test thread.
        java.util.concurrent.atomic.AtomicReference<Throwable> failure=new java.util.concurrent.atomic.AtomicReference<>();
        for(int i=0;i<2;i++){final int slot=i;workers[i]=new Thread(()->{
            for(int k=0;k<4000;k++){
                Outcome a=l.apply(Op.RESERVE,slot,1,0);if(a.result!=Result.OK)continue;
                Outcome r=RETRY;for(int retry=0;retry<100000&&r.result==Result.RETRY;retry++)r=l.apply(Op.RELEASE,slot,1,a.issued);
                check(r.result==Result.OK);completed[slot].incrementAndGet();
            }
        });workers[i].setUncaughtExceptionHandler((thread,error)->failure.compareAndSet(null,error));}
        Thread redistributor=new Thread(()->{for(int k=0;k<4000;k++){l.apply(Op.TRANSFER,k&1,1,0);l.apply(Op.OFFLINE,k&1,0,0);l.apply(Op.ONLINE,k&1,0,0);}});
        redistributor.setUncaughtExceptionHandler((thread,error)->failure.compareAndSet(null,error));
        workers[0].start();workers[1].start();redistributor.start();workers[0].join();workers[1].join();redistributor.join();
        if(failure.get()!=null)throw new AssertionError(failure.get());
        State end=l.snapshot();check(end.a==0&&end.b==0&&end.g0==completed[0].get()&&end.g1==completed[1].get()&&end.cap<=4);
        Ledger edge=new Ledger(2,new State(2,0,0,65534,0,3));Outcome a=edge.apply(Op.RESERVE,0,1,0);
        check(a.result==Result.OK&&a.issued==65535);
        check(edge.apply(Op.OFFLINE,0,0,0).result==Result.OK);
        check(edge.apply(Op.TRANSFER,0,2,0).result==Result.DENIED);
        check(edge.apply(Op.RELEASE,0,1,65534).result==Result.DENIED);
        check(edge.apply(Op.RELEASE,0,1,a.issued).result==Result.OK);
        check(edge.apply(Op.TRANSFER,0,2,0).result==Result.OK);
        check(edge.apply(Op.ONLINE,0,0,0).result==Result.OK);
        check(edge.apply(Op.RESERVE,0,1,0).result==Result.DENIED);
        System.out.println("redistribution_cases="+cases+" concurrent_attempts=20000 completed="+(completed[0].get()+completed[1].get()));
    }
}
