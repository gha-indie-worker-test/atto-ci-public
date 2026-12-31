import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;

/** Host-only race witness for the Java scoped receipt reference. */
public final class TheatreFencedReceiptRace {
    private static void check(boolean ok) { if (!ok) throw new AssertionError("race contract"); }
    private static void race(Runnable a, Runnable b) throws InterruptedException {
        var start = new CountDownLatch(1);
        var error = new AtomicReference<Throwable>();
        Thread x = new Thread(() -> run(start,error,a));
        Thread y = new Thread(() -> run(start,error,b));
        x.start(); y.start(); start.countDown(); x.join(); y.join();
        if (error.get()!=null) throw new AssertionError(error.get());
    }
    private static void run(CountDownLatch start, AtomicReference<Throwable> error, Runnable f) {
        try { start.await(); f.run(); } catch(Throwable e) { error.compareAndSet(null,e); }
    }
    public static void main(String[] args) throws InterruptedException {
        final int rounds=500;
        int readBefore=0, readAfter=0, published=0, abortedOrDenied=0;
        for(int n=0;n<rounds;n++) {
            final long value=16L*n;
            var l=new TheatreFencedReceipt(); var t=l.publish(value); check(t!=null);
            var p=l.acquire(t,0); check(p!=null); l.closeAdmission();
            var read=new AtomicReference<Boolean>();
            race(()->{try {check(p.read(7)==value+7);read.set(true);}catch(IllegalStateException e){read.set(false);}},
                 ()->{p.close();check(l.retire());check(l.rotate());check(l.publish(value+8)!=null);});
            if(Boolean.TRUE.equals(read.get()))readBefore++;else {check(Boolean.FALSE.equals(read.get()));readAfter++;}
            check(l.acquire(t,0)==null);l.closeAdmission();check(l.retire());check(l.rotate());
            var current=l.publish(value);check(current!=null);
            var a=new AtomicReference<TheatreFencedReceipt.Pin>();var b=new AtomicReference<TheatreFencedReceipt.Pin>();
            race(()->a.set(l.acquire(current,0)),()->b.set(l.acquire(current,0)));
            check((a.get()==null)!=(b.get()==null));var winner=a.get()!=null?a.get():b.get();
            l.closeAdmission();check(!l.retire());check(winner.read(0)==value);winner.close();check(l.retire());check(l.rotate());
            var out=new AtomicReference<TheatreFencedReceipt.Ticket>();
            race(()->out.set(l.publish(value)),l::closeAdmission);
            if(out.get()!=null){published++;check(l.acquire(out.get(),0)==null);check(l.retire());}
            else{abortedOrDenied++;check(!l.retire());}
            check(l.rotate());
        }
        check(readBefore+readAfter==rounds&&published+abortedOrDenied==rounds);
        System.out.printf("profiles=3 histories=%d operations=%d read_before=%d read_after=%d published=%d aborted_or_denied=%d%n",3*rounds,6*rounds,readBefore,readAfter,published,abortedOrDenied);
    }
}
