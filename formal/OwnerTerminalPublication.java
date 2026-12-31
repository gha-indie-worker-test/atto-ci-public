// HOST_ONLY: one-shot JVM receipt publication; no production scheduler integration.
import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;

public final class OwnerTerminalPublication {
    record Receipt(long accepted, long successful, long failed, long abandoned,
                   long code, long owner) {}
    static boolean valid(Receipt r) {
        return r.owner() != 0 && Long.compareUnsigned(r.successful(), r.accepted()) <= 0
            && Long.compareUnsigned(r.failed(), r.accepted() - r.successful()) <= 0
            && r.abandoned() == r.accepted() - r.successful() - r.failed()
            && (r.code() == 0 || r.failed() != 0);
    }
    static final class Publication {
        private static final VarHandle STATE;
        static {
            try {
                STATE = MethodHandles.lookup().findVarHandle(Publication.class, "state", int.class);
            } catch (ReflectiveOperationException e) {
                throw new ExceptionInInitializerError(e);
            }
        }
        private int state;
        private Receipt value;
        // Quiescence and stable instance lifetime are trusted caller preconditions.
        boolean publish(boolean quiescent, Receipt r) {
            if (!quiescent || r == null || !valid(r)) return false;
            if (!STATE.compareAndSet(this, 0, 1)) return false;
            value = r;
            STATE.setRelease(this, 2);
            return true;
        }
        Receipt read() {
            return (int) STATE.getAcquire(this) == 2 ? value : null;
        }
    }
    static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    static Thread launch(CountDownLatch start, AtomicReference<Throwable> failure, Runnable body) {
        Thread thread = new Thread(() -> {
            try {
                start.await();
                body.run();
            } catch (Throwable e) {
                failure.compareAndSet(null, e);
            }
        });
        thread.setDaemon(true);
        thread.start();
        return thread;
    }
    public static void main(String[] args) throws InterruptedException {
        final int rounds = 512, producers = 4, readers = 2;
        for (int round = 0; round < rounds; round++) {
            Publication p = new Publication();
            check(p.read() == null);
            check(!p.publish(false, new Receipt(1, 1, 0, 0, 0, 1)));
            check(!p.publish(true, new Receipt(1, 1, 1, 0, 0, 1)));
            check(!p.publish(true, new Receipt(1, 1, 0, 0, 1, 1)));
            check(!p.publish(true, null));
            check(p.read() == null);
            Receipt[] inputs = new Receipt[producers], observed = new Receipt[readers];
            boolean[] wins = new boolean[producers];
            Thread[] threads = new Thread[producers + readers];
            CountDownLatch start = new CountDownLatch(1);
            AtomicReference<Throwable> failure = new AtomicReference<>();
            for (int i = 0; i < producers; i++) {
                final int j = i;
                inputs[i] = new Receipt(-1L, -2L-i, 1, i, i+1, i+1);
                threads[i] = launch(start, failure, () -> wins[j] = p.publish(true, inputs[j]));
            }
            for (int i = 0; i < readers; i++) {
                final int j = i;
                threads[producers+i] = launch(start, failure, () -> {
                    Receipt r;
                    while ((r = p.read()) == null) {
                        if (failure.get() != null) throw new AssertionError("publisher failed");
                        Thread.onSpinWait();
                    }
                    observed[j] = r;
                    for (int k = 0; k < 32; k++) check(p.read() == r);
                });
            }
            start.countDown();
            for (Thread t : threads) {
                t.join(5000);
                check(!t.isAlive());
            }
            if (failure.get() != null) throw new AssertionError(failure.get());
            int count = 0, winner = -1;
            for (int i = 0; i < producers; i++) if (wins[i]) { count++; winner = i; }
            check(count == 1);
            for (Receipt r : observed) check(r == inputs[winner]);
            for (Receipt r : inputs) check(!p.publish(true, r));
            check(p.read() == inputs[winner]);
        }
        System.out.printf("TERMINAL_PUBLICATION_PASS rounds=%d contenders=%d readers=%d stable_reads=%d late_denials=%d%n",
            rounds, rounds*producers, rounds*readers, rounds*readers*32, rounds*producers);
    }
}
