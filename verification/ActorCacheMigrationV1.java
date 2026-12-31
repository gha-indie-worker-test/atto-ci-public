// Managed accounting reference, not physical migration or a production scheduler.
// Copy/discard/drain evidence and ledger-local ticket authority are trusted.
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;
public final class ActorCacheMigrationV1 {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    enum Result { OK,DENIED,RETRY }
    enum Phase { LOCAL,STAGED,COPIED,PUBLISHED }
    record Ticket(int actor,long epoch) {}
    record Outcome(Result result,Ticket ticket) {}
    static final Outcome DENIED=new Outcome(Result.DENIED,null),RETRY=new Outcome(Result.RETRY,null);
    static final class Actor {
        int node; long epoch; Phase phase=Phase.LOCAL; boolean turn,pin;
        Actor(int n,long e){node=n;epoch=e;}
    }
    static final class Ledger {
        final ReentrantLock lock=new ReentrantLock();
        final long[] limit,charge={1,1}; final Actor[] actors;
        int online=3;
        Ledger(long a,long b,long epoch){check(a!=0&&b!=0);limit=new long[]{a,b};actors=new Actor[]{new Actor(0,epoch),new Actor(1,epoch)};}
        boolean valid(Ticket t,Phase p){return t!=null&&t.actor>=0&&t.actor<2&&t.epoch!=0&&actors[t.actor].epoch==t.epoch&&actors[t.actor].phase==p;}
        Result setOnline(int n,boolean value){
            if(n<0||n>=2)return Result.DENIED;if(!lock.tryLock())return Result.RETRY;
            try{if(value)online|=1<<n;else online&=~(1<<n);return Result.OK;}finally{lock.unlock();}
        }
        Result authority(int i,int op){
            if(i<0||i>=2||op<0||op>=4)return Result.DENIED;if(!lock.tryLock())return Result.RETRY;
            try{Actor a=actors[i];switch(op){
                case 0:if(a.turn||a.phase!=Phase.LOCAL||(online&(1<<a.node))==0)return Result.DENIED;a.turn=true;break;
                case 1:if(!a.turn)return Result.DENIED;a.turn=false;break;
                case 2:if(!a.turn||a.pin||a.phase!=Phase.LOCAL)return Result.DENIED;a.pin=true;break;
                case 3:if(!a.pin)return Result.DENIED;a.pin=false;break;
                default:throw new AssertionError();
            }return Result.OK;}finally{lock.unlock();}
        }
        Outcome prepare(int i){
            if(i<0||i>=2)return DENIED;if(!lock.tryLock())return RETRY;
            try{Actor a=actors[i];int dst=1-a.node;
                if(a.phase!=Phase.LOCAL||a.turn||a.pin||a.epoch==-1L||(online&(1<<dst))==0||Long.compareUnsigned(charge[dst],limit[dst])>=0)return DENIED;
                // Create receipt before mutating accounting.
                Outcome out=new Outcome(Result.OK,new Ticket(i,a.epoch+1));
                ++charge[dst];a.phase=Phase.STAGED;++a.epoch;return out;
            }finally{lock.unlock();}
        }
        Result copied(Ticket t){if(!lock.tryLock())return Result.RETRY;try{
            if(!valid(t,Phase.STAGED))return Result.DENIED;actors[t.actor].phase=Phase.COPIED;return Result.OK;
        }finally{lock.unlock();}}
        Result publish(Ticket t){if(!lock.tryLock())return Result.RETRY;try{
            if(!valid(t,Phase.COPIED))return Result.DENIED;Actor a=actors[t.actor];int dst=1-a.node;
            if((online&(1<<dst))==0)return Result.DENIED;a.node=dst;a.phase=Phase.PUBLISHED;return Result.OK;
        }finally{lock.unlock();}}
        Result cancel(Ticket t){if(!lock.tryLock())return Result.RETRY;try{
            if(!valid(t,Phase.STAGED)&&!valid(t,Phase.COPIED))return Result.DENIED;Actor a=actors[t.actor];--charge[1-a.node];a.phase=Phase.LOCAL;return Result.OK;
        }finally{lock.unlock();}}
        Result drain(Ticket t){if(!lock.tryLock())return Result.RETRY;try{
            if(!valid(t,Phase.PUBLISHED))return Result.DENIED;Actor a=actors[t.actor];--charge[1-a.node];a.phase=Phase.LOCAL;return Result.OK;
        }finally{lock.unlock();}}
        // Quiescent test snapshots only.
        long[] snapshot(){return charge.clone();}
        int location(int i){return actors[i].node;}
    }
    static Result retry(Supplier<Result> f){for(int i=0;i<100000;++i){Result r=f.get();if(r!=Result.RETRY)return r;Thread.yield();}throw new AssertionError("retry bound");}
    public static void main(String[] args)throws InterruptedException{
        int histories=0,checkpoints=0;
        for(int code=0;code<32768;code++){
            Ledger l=new Ledger(2,2,0);Ticket t=null;int phase=0,node=0,mask=3,n=code;boolean turn=false;long epoch=0;
            for(int k=0;k<5;k++){
                int op=n%8;n/=8;boolean ok;Result r;
                switch(op){
                    case 0:ok=phase==0&&!turn&&(mask&(1<<(1-node)))!=0;Outcome out=l.prepare(0);r=out.result;t=out.ticket;if(ok){phase=1;++epoch;check(t!=null&&t.actor==0&&t.epoch==epoch);}else check(t==null);break;
                    case 1:ok=phase==1&&t!=null&&t.epoch==epoch;r=l.copied(t);if(ok)phase=2;break;
                    case 2:ok=phase==2&&t!=null&&t.epoch==epoch&&(mask&(1<<(1-node)))!=0;r=l.publish(t);if(ok){phase=3;node=1-node;}break;
                    case 3:ok=(phase==1||phase==2)&&t!=null&&t.epoch==epoch;r=l.cancel(t);if(ok)phase=0;break;
                    case 4:ok=phase==3&&t!=null&&t.epoch==epoch;r=l.drain(t);if(ok)phase=0;break;
                    case 5:mask^=2;ok=true;r=l.setOnline(1,(mask&2)!=0);break;
                    case 6:ok=!turn&&phase==0&&(mask&(1<<node))!=0;r=l.authority(0,0);if(ok)turn=true;break;
                    case 7:ok=turn;r=l.authority(0,1);if(ok)turn=false;break;
                    default:throw new AssertionError();
                }
                check(r==(ok?Result.OK:Result.DENIED));long[] expected={0,1};++expected[node];if(phase!=0)++expected[1-node];
                check(Arrays.equals(l.snapshot(),expected)&&l.location(0)==node);++checkpoints;
            }++histories;
        }
        Ledger constrained=new Ledger(1,2,0);check(constrained.prepare(1).result==Result.DENIED);
        check(constrained.authority(0,0)==Result.OK&&constrained.authority(0,2)==Result.OK&&constrained.authority(0,1)==Result.OK);
        check(constrained.prepare(0).result==Result.DENIED&&constrained.authority(0,3)==Result.OK);
        Outcome t=constrained.prepare(0);check(t.result==Result.OK&&constrained.cancel(t.ticket)==Result.OK);
        Outcome next=constrained.prepare(0);check(next.result==Result.OK&&next.ticket.epoch==t.ticket.epoch+1&&constrained.copied(t.ticket)==Result.DENIED);
        check(constrained.copied(next.ticket)==Result.OK&&constrained.setOnline(1,false)==Result.OK&&constrained.publish(next.ticket)==Result.DENIED);
        check(constrained.setOnline(1,true)==Result.OK&&constrained.publish(next.ticket)==Result.OK);
        check(constrained.setOnline(0,false)==Result.OK&&constrained.drain(next.ticket)==Result.OK&&constrained.drain(next.ticket)==Result.DENIED);
        check(Arrays.equals(constrained.snapshot(),new long[]{0,2}));
        Ledger end=new Ledger(2,2,-2L);Outcome last=end.prepare(0);check(last.result==Result.OK&&last.ticket.epoch==-1L&&end.cancel(last.ticket)==Result.OK&&end.prepare(0).result==Result.DENIED);
        int races=0;
        for(int i=0;i<1000;i++){
            Ledger l=new Ledger(2,2,0);Outcome a=l.prepare(0),b=l.prepare(1);check(a.result==Result.OK&&b.result==Result.OK);
            check(l.copied(a.ticket)==Result.OK&&l.copied(b.ticket)==Result.OK);AtomicInteger wins=new AtomicInteger();AtomicReference<Throwable> failure=new AtomicReference<>();
            Thread[] workers={new Thread(()->{if(retry(()->l.publish(a.ticket))==Result.OK){wins.incrementAndGet();check(retry(()->l.drain(a.ticket))==Result.OK);}}),
                new Thread(()->{if(retry(()->l.cancel(a.ticket))==Result.OK)wins.incrementAndGet();}),
                new Thread(()->{check(retry(()->l.publish(b.ticket))==Result.OK);check(retry(()->l.drain(b.ticket))==Result.OK);})};
            for(Thread w:workers){w.setUncaughtExceptionHandler((thread,error)->failure.compareAndSet(null,error));w.start();}
            for(Thread w:workers)w.join();if(failure.get()!=null)throw new AssertionError(failure.get());
            long[] q=l.snapshot();check(wins.get()==1&&q[0]+q[1]==2&&q[0]>=0&&q[1]>=0&&q[0]<=2&&q[1]<=2);++races;
        }
        System.out.println("migration_histories="+histories+" checkpoints="+checkpoints+" terminal_races="+races);
    }
}
