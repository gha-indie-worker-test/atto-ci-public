import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

// One identity authority; zero denotes exhaustion, never a valid identity.
public final class OwnerIdentity {
    private final AtomicLong last;
    OwnerIdentity(long initial) { last = new AtomicLong(initial); }
    long allocate() {
        long old = last.get();
        while (old != -1L) {
            if (last.compareAndSet(old, old + 1)) return old + 1;
            old = last.get();
        }
        return 0;
    }
    static void require(boolean p) { if (!p) throw new AssertionError(); }
    static void census(long first, int count, int perThread) throws InterruptedException {
        OwnerIdentity ids = new OwnerIdentity(first);
        long[][] values = new long[4][perThread];
        int[] sizes = new int[4];
        AtomicInteger rejected = new AtomicInteger();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread[] workers = new Thread[4];
        for (int i=0;i<4;i++) {
            final int k=i;
            workers[i]=new Thread(() -> {
                try {
                    for (int j=0;j<perThread;j++) {
                        long v=ids.allocate();
                        if(v==0) rejected.incrementAndGet();
                        else values[k][sizes[k]++]=v;
                    }
                } catch (Throwable e) { failure.compareAndSet(null,e); }
            });
            workers[i].start();
        }
        for(Thread t:workers)t.join();
        if(failure.get()!=null)throw new AssertionError(failure.get());
        long[] all=new long[count];int used=0;
        for(int i=0;i<4;i++)for(int j=0;j<sizes[i];j++)all[used++]=values[i][j]^Long.MIN_VALUE;
        require(used==count);Arrays.sort(all);
        for(int i=0;i<count;i++)require((all[i]^Long.MIN_VALUE)==first+i+1);
        require(rejected.get()==4*perThread-count);
        if(first==-1L-count)for(int i=0;i<100;i++)require(ids.allocate()==0);
        System.out.println("issued="+used+" rejected="+rejected.get());
    }
    public static void main(String[] args) throws InterruptedException {
        census(0,100000,25000);census(-1L-257,257,1000);census(-1L,0,1000);
        census(Long.MAX_VALUE-128,4000,1000);
    }
}
