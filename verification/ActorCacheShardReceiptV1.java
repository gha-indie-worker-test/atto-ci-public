// Managed reference of the native shard protocol; trusted host receipts only.
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicInteger;
public final class ActorCacheShardReceiptV1 {
    static final long MAX=0xffffffffL;
    static void check(boolean b) { if(!b) throw new AssertionError(); }
    record Receipt(long shard,long gen,long amount) {}
    enum Result { OK,DENIED,RETRY }
    record Admission(Result result,Receipt receipt) {}
    static final Receipt EMPTY=new Receipt(0,0,0);
    static final class Shard {
        final AtomicLong state; final long id,cap;
        Shard(long i,long c,long g) { check(i!=0&&c>=0&&c<=MAX&&g>=0&&g<=MAX); id=i;cap=c;state=new AtomicLong(pack(g,0)); }
        static long pack(long g,long a) { return (g<<32)|a; }
        long snapshot() { return state.get(); }
        Admission reserve(long a) {
            long old=snapshot(),g=old>>>32;
            if(a<=0||a>cap||(old&MAX)!=0||g==MAX) return new Admission(Result.DENIED,EMPTY);
            if(!state.compareAndSet(old,pack(g+1,a))) return new Admission(Result.RETRY,EMPTY);
            return new Admission(Result.OK,new Receipt(id,g+1,a));
        }
        Result release(Receipt r) {
            if(r.shard()!=id||r.gen()<=0||r.gen()>MAX||r.amount()<=0||r.amount()>cap) return Result.DENIED;
            long old=snapshot();
            if(old!=pack(r.gen(),r.amount())) return Result.DENIED;
            return state.compareAndSet(old,pack(r.gen(),0))?Result.OK:Result.RETRY;
        }
    }
    public static void main(String[] args) throws InterruptedException {
        long cases=0;
        for(long cap=0;cap<=8;cap++) for(long gen:new long[]{0,1,MAX-1,MAX}) for(long n=0;n<=10;n++) {
            Shard s=new Shard(1,cap,gen); long before=s.snapshot(); Admission x=s.reserve(n); Receipt r=x.receipt();
            boolean valid=n>0&&n<=cap&&gen<MAX;
            check((x.result()==Result.OK)==valid);
            if(!valid) { check(s.snapshot()==before&&r.equals(EMPTY)); cases++; continue; }
            check(r.equals(new Receipt(1,gen+1,n))); long live=s.snapshot();
            for(long id:new long[]{0,1,2}) for(long g:new long[]{0,gen,r.gen(),MAX}) for(long a=0;a<=10;a++) {
                if(id==1&&g==r.gen()&&a==n) continue;
                check(s.release(new Receipt(id,g,a))==Result.DENIED&&s.snapshot()==live); cases++;
            }
            check(s.release(r)==Result.OK); check(s.release(r)==Result.DENIED);
            if(r.gen()<MAX) { Admission newer=s.reserve(n); check(newer.result()==Result.OK);check(s.release(r)==Result.DENIED);check(s.release(newer.receipt())==Result.OK); }
            else check(s.reserve(n).result()==Result.DENIED);
            cases++;
        }
        Shard s=new Shard(8,4,0); int races=0;
        for(int k=0;k<1000;k++) {
            Admission x=s.reserve(4);check(x.result()==Result.OK); AtomicInteger wins=new AtomicInteger();
            Runnable release=()->{if(s.release(x.receipt())==Result.OK)wins.incrementAndGet();};
            Thread a=new Thread(release),b=new Thread(release);a.start();b.start();a.join();b.join();check(wins.get()==1);races++;
        }
        Shard a=new Shard(11,2,0),b=new Shard(12,3,0);Admission x=a.reserve(2),y=b.reserve(3);
        check(x.result()==Result.OK&&y.result()==Result.OK);
        check(a.release(y.receipt())==Result.DENIED&&b.release(x.receipt())==Result.DENIED);
        check(a.release(x.receipt())==Result.OK&&b.release(y.receipt())==Result.OK);
        System.out.println("receipt_cases="+cases+" duplicate_release_races="+races);
    }
}
