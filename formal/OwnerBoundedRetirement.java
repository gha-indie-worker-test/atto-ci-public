// HOST_ONLY: trusted scalar ticket ABI; not unforgeable guest capabilities.
import java.lang.management.ManagementFactory;
import java.util.concurrent.atomic.AtomicLong;
import com.sun.management.ThreadMXBean;

public final class OwnerBoundedRetirement {
    private static final AtomicLong LAST_OWNER = new AtomicLong();
    private static long nextOwner() {
        for (;;) {
            long old = LAST_OWNER.get();
            if (old == -1L) throw new IllegalStateException("owner exhausted");
            if (LAST_OWNER.compareAndSet(old, old + 1)) return old + 1;
        }
    }
    private static final class Gate {
        private final long owner = nextOwner();
        private final long[] active = new long[2], serial = new long[2];
        private long generation;
        private int phase;
        Gate(long generation, long initialSerial) {
            if (generation == 0) throw new IllegalArgumentException();
            this.generation = generation;
            serial[0] = serial[1] = initialSerial;
        }
        synchronized long admit(int slot) {
            if (phase != 0 || slot < 0 || slot >= active.length ||
                active[slot] != 0 || serial[slot] == -1L) return 0;
            return active[slot] = ++serial[slot];
        }
        synchronized boolean returned(long o, long g, int slot, long s) {
            if (o != owner || g != generation || slot < 0 || slot >= active.length ||
                s == 0 || active[slot] != s) return false;
            active[slot] = 0; return true;
        }
        synchronized boolean seal() {
            if (phase != 0) return false;
            phase = 1; return true;
        }
        synchronized long issue() {
            if (phase != 1 || active[0] != 0 || active[1] != 0) return 0;
            phase = 2; return generation;
        }
        synchronized boolean publish(long o, long g) {
            if (phase != 2 || o != owner || g != generation) return false;
            phase = 3; return true;
        }
        synchronized boolean restart() {
            if (phase != 3 || generation == -1L) return false;
            generation++; phase = 0; serial[0] = serial[1] = 0; return true;
        }
    }
    private static volatile Object escape;
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static void cycles(Gate gate, long start, int count, long foreign) {
        long previous = 0;
        for (int i = 0; i < count; i++) {
            long g = start + i, o = gate.owner;
            long a = gate.admit(0), b = gate.admit(1);
            check(a != 0 && b != 0 && gate.admit(0) == 0 && gate.admit(2) == 0);
            check(!gate.returned(foreign, g, 0, a));
            if (i != 0) check(!gate.returned(o, g - 1, 0, previous));
            check(gate.returned(o, g, 0, a));
            long c = gate.admit(0);
            check(c != 0 && c != a && !gate.returned(o, g, 0, a));
            check(gate.seal() && gate.admit(0) == 0 && gate.issue() == 0 && !gate.restart());
            check(gate.returned(o, g, 1, b) && gate.returned(o, g, 0, c));
            check(!gate.returned(o, g, 0, c));
            long r = gate.issue();
            check(r == g && gate.issue() == 0 && !gate.restart());
            check(!gate.publish(foreign, g) && !gate.publish(o, g - 1));
            check(gate.publish(o, r) && !gate.publish(o, r) && gate.restart());
            previous = c;
        }
    }
    public static void main(String[] args) throws InterruptedException {
        var raw = ManagementFactory.getThreadMXBean();
        check(raw instanceof ThreadMXBean);
        ThreadMXBean bean = (ThreadMXBean) raw;
        check(bean.isThreadAllocatedMemorySupported());
        bean.setThreadAllocatedMemoryEnabled(true);
        final int count = 16384;
        Gate warm = new Gate(1, 0), gate = new Gate(1, 0);
        cycles(warm, 1, count, gate.owner);
        long before = bean.getCurrentThreadAllocatedBytes();
        escape = new byte[1024];
        long control = bean.getCurrentThreadAllocatedBytes() - before;
        check(control >= 1024);
        before = bean.getCurrentThreadAllocatedBytes();
        cycles(gate, 1, count, warm.owner);
        long bytes = bean.getCurrentThreadAllocatedBytes() - before;
        check(bytes == 0);
        Gate edge = new Gate(-1L, -2L);
        long a = edge.admit(0), b = edge.admit(1);
        check(a == -1L && b == -1L);
        check(edge.returned(edge.owner, -1L, 0, a) && edge.returned(edge.owner, -1L, 1, b));
        check(edge.admit(0) == 0 && edge.admit(1) == 0);
        check(edge.seal() && edge.issue() == -1L && edge.publish(edge.owner, -1L) && !edge.restart());
        final int races = 128, contenders = 4;
        long concurrentBytes = 0;
        for (int i = 0; i < races; i++) {
            long g = 1L + count + i;
            check(gate.seal() && gate.issue() == g);
            var start = new java.util.concurrent.CountDownLatch(1);
            boolean[] won = new boolean[contenders];
            long[] measured = new long[contenders];
            Thread[] threads = new Thread[contenders];
            for (int j = 0; j < contenders; j++) {
                final int k = j;
                threads[j] = new Thread(() -> {
                    try { start.await(); }
                    catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
                    bean.getCurrentThreadAllocatedBytes();
                    long begin = bean.getCurrentThreadAllocatedBytes();
                    won[k] = gate.publish(gate.owner, g);
                    measured[k] = bean.getCurrentThreadAllocatedBytes() - begin;
                });
                threads[j].setDaemon(true); threads[j].start();
            }
            start.countDown();
            int wins = 0;
            for (int j = 0; j < contenders; j++) {
                threads[j].join(5000); check(!threads[j].isAlive());
                if (won[j]) wins++;
                check(measured[j] == 0); concurrentBytes += measured[j];
            }
            check(wins == 1 && gate.restart());
        }
        System.out.printf("BOUNDED_JVM_PASS cycles=%d races=%d attempts=%d allocation_controls=1 allocated_bytes=%d concurrent_bytes=%d%n",
            count, races, races * contenders, bytes, concurrentBytes);
    }
}
