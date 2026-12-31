// Independent JVM reference: nonparking tryLock on route and endpoint locks.
// Unsigned long bit patterns model the full uint64 range; trusted local lease release.
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
public final class ActorCacheEscrowV2 {
    static void check(boolean b) { if(!b)throw new AssertionError(); }
    static boolean le(long a,long b){return Long.compareUnsigned(a,b)<=0;}
    enum Result { OK,DENIED,RETRY }
    record Ticket(int route,long gen) {}
    record Outcome(Result result,Ticket ticket) {}
    static final Outcome DENIED=new Outcome(Result.DENIED,null), RETRY=new Outcome(Result.RETRY,null);
    static final class Shard { final ReentrantLock lock=new ReentrantLock();long cap,used;boolean online=true; }
    static final class Route { final ReentrantLock lock=new ReentrantLock();long gen,pending; }
    static final class Ledger {
        final Shard[] s={new Shard(),new Shard(),new Shard()};
        final Route[] r={new Route(),new Route()};
        Ledger(long a,long b,long c,long gen){check(le(b,-1L-a)&&le(c,-1L-a-b));s[0].cap=a;s[1].cap=b;s[2].cap=c;r[0].gen=gen;r[1].gen=gen;}
        Result lease(int i,long n,boolean reserve){
            if(i<0||i>=3||n==0)return Result.DENIED;Shard x=s[i];if(!x.lock.tryLock())return Result.RETRY;
            try{if(reserve){if(!x.online||x.used!=0||!le(n,x.cap))return Result.DENIED;x.used=n;}
                else{if(x.used!=n)return Result.DENIED;x.used=0;}return Result.OK;
            }finally{x.lock.unlock();}
        }
        Result online(int i,boolean on){if(i<0||i>=3)return Result.DENIED;Shard x=s[i];if(!x.lock.tryLock())return Result.RETRY;
            try{x.online=on;return Result.OK;}finally{x.lock.unlock();}}
        Outcome prepare(int i,long n){
            if(i<0||i>=2||n==0)return DENIED;Route x=r[i];if(!x.lock.tryLock())return RETRY;
            try{if(x.pending!=0||x.gen==-1L)return DENIED;Shard a=s[i],b=s[i+1];if(!a.lock.tryLock())return RETRY;
                try{if(!b.lock.tryLock())return RETRY;try{
                    if(!a.online||!b.online||!le(n,a.cap-a.used))return DENIED;
                    // Allocate the outcome before mutation; OOM cannot strand a new ticket.
                    Outcome out=new Outcome(Result.OK,new Ticket(i,x.gen+1));
                    a.cap-=n;x.pending=n;++x.gen;return out;
                }finally{b.lock.unlock();}}finally{a.lock.unlock();}
            }finally{x.lock.unlock();}
        }
        Result settle(Ticket t,boolean commit){
            if(t==null||t.route<0||t.route>=2||t.gen==0)return Result.DENIED;Route x=r[t.route];if(!x.lock.tryLock())return Result.RETRY;
            try{if(x.pending==0||x.gen!=t.gen)return Result.DENIED;Shard a=s[t.route+(commit?1:0)];if(!a.lock.tryLock())return Result.RETRY;
                try{check(le(x.pending,-1L-a.cap));a.cap+=x.pending;x.pending=0;return Result.OK;}finally{a.lock.unlock();}
            }finally{x.lock.unlock();}
        }
        Outcome pending(int i){if(i<0||i>=2)return DENIED;Route x=r[i];if(!x.lock.tryLock())return RETRY;
            try{return x.pending==0?DENIED:new Outcome(Result.OK,new Ticket(i,x.gen));}finally{x.lock.unlock();}}
        // Test-only quiescent snapshot; all workers have joined.
        long[] snapshot(){return new long[]{s[0].cap,s[1].cap,s[2].cap,s[0].used,s[1].used,s[2].used,r[0].pending,r[1].pending};}
    }
    static Result retry(java.util.function.Supplier<Result> f){for(int i=0;i<100000;i++){Result x=f.get();if(x!=Result.RETRY)return x;Thread.yield();}throw new AssertionError("retry limit");}
    public static void main(String[] args)throws InterruptedException{
        int cases=0;
        for(int a=0;a<=4;a++)for(int b=0;b<=4-a;b++)for(int c=0;c<=4-a-b;c++)
          for(int i=0;i<2;i++)for(int live=0;live<=(i==0?a:b);live++)for(int n=0;n<=5;n++)
          for(boolean commit:new boolean[]{false,true})for(int mask=0;mask<4;mask++){
            Ledger l=new Ledger(a,b,c,0);if(live!=0)check(l.lease(i,live,true)==Result.OK);
            check(l.online(i,(mask&1)!=0)==Result.OK);check(l.online(i+1,(mask&2)!=0)==Result.OK);
            long[] expected=l.snapshot();boolean ok=mask==3&&n>0&&n<=expected[i]-live;
            Outcome t=l.prepare(i,n);check(t.result==(ok?Result.OK:Result.DENIED));
            if(ok){expected[i]-=n;expected[6+i]=n;check(Arrays.equals(l.snapshot(),expected));
                check(l.online(i,false)==Result.OK&&l.online(i+1,false)==Result.OK);
                check(l.settle(new Ticket(i,t.ticket.gen-1),commit)==Result.DENIED);
                check(l.settle(t.ticket,commit)==Result.OK);expected[i+(commit?1:0)]+=n;expected[6+i]=0;
                check(l.settle(t.ticket,!commit)==Result.DENIED);
            }else check(t.ticket==null);
            check(Arrays.equals(l.snapshot(),expected));cases++;
          }
        for(int k=0;k<1000;k++){
            Ledger l=new Ledger(2,1,0,0);Outcome a=l.prepare(0,1),b=l.prepare(1,1),observed=l.pending(0);
            check(a.result==Result.OK&&b.result==Result.OK&&observed.ticket.equals(a.ticket));check(l.online(1,false)==Result.OK);
            AtomicInteger wins=new AtomicInteger();AtomicReference<Throwable> failure=new AtomicReference<>();
            Thread[] workers={new Thread(()->{if(retry(()->l.settle(a.ticket,true))==Result.OK)wins.incrementAndGet();}),
                new Thread(()->{if(retry(()->l.settle(observed.ticket,false))==Result.OK)wins.incrementAndGet();}),
                new Thread(()->check(retry(()->l.settle(b.ticket,true))==Result.OK))};
            for(Thread t:workers){t.setUncaughtExceptionHandler((thread,error)->failure.compareAndSet(null,error));t.start();}
            for(Thread t:workers)t.join();if(failure.get()!=null)throw new AssertionError(failure.get());check(wins.get()==1);
            long[] x=l.snapshot();check(x[0]+x[1]+x[2]==3&&x[6]==0&&x[7]==0&&x[2]==1);
            check(l.settle(a.ticket,false)==Result.DENIED&&l.pending(0).result==Result.DENIED);
        }
        // Lost response after prepare: trusted supervisor discovers and cancels it.
        Ledger recovered=new Ledger(3,0,0,0);Outcome lost=recovered.prepare(0,2),old=recovered.pending(0);
        check(lost.result==Result.OK&&old.result==Result.OK&&old.ticket.equals(lost.ticket));
        check(recovered.online(1,false)==Result.OK&&recovered.settle(old.ticket,false)==Result.OK);
        check(recovered.online(1,true)==Result.OK);Outcome fresh=recovered.prepare(0,2);
        check(fresh.result==Result.OK&&fresh.ticket.gen==old.ticket.gen+1&&recovered.settle(old.ticket,true)==Result.DENIED);
        check(recovered.settle(fresh.ticket,true)==Result.OK);
        check(Arrays.equals(recovered.snapshot(),new long[]{1,2,0,0,0,0,0,0}));
        Ledger end=new Ledger(-1L,0,0,-2L);Outcome t=end.prepare(0,-1L);
        check(t.result==Result.OK&&t.ticket.gen==-1L);check(end.settle(t.ticket,false)==Result.OK&&end.snapshot()[0]==-1L);
        check(end.prepare(0,1).result==Result.DENIED);
        System.out.println("escrow_cases="+cases+" terminal_races=1000 overlapping_routes=1000");
    }
}
