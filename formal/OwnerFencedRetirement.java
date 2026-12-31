// HOST_ONLY: synchronized capability reference, not a scheduler or zero-GC proof.
public final class OwnerFencedRetirement {
    private static final class Work {
        private final long generation;
        private final int slot;
        private Work(long generation, int slot) { this.generation = generation; this.slot = slot; }
    }
    private static final class Retirement {
        private final long generation;
        private Retirement(long generation) { this.generation = generation; }
    }
    private static final class Gate {
        private final Work[] live;
        private long generation;
        private int phase; // open, sealed, issued, published
        private Retirement issued;
        Gate(int capacity, long generation) {
            if (capacity <= 0 || generation == 0) throw new IllegalArgumentException();
            this.live = new Work[capacity]; this.generation = generation;
        }
        synchronized Work admit() {
            if (phase != 0) return null;
            for (int i = 0; i < live.length; i++) if (live[i] == null) {
                live[i] = new Work(generation, i); return live[i];
            }
            return null;
        }
        // Possession is checked; the trusted caller must actually have returned.
        synchronized boolean returned(Work w) {
            if (w == null || w.generation != generation || w.slot < 0 || w.slot >= live.length
                || live[w.slot] != w) return false;
            live[w.slot] = null; return true;
        }
        synchronized boolean seal() {
            if (phase != 0) return false;
            phase = 1; return true;
        }
        synchronized Retirement issue() {
            if (phase != 1) return null;
            for (Work w : live) if (w != null) return null;
            issued = new Retirement(generation); phase = 2; return issued;
        }
        synchronized boolean publish(Retirement r) {
            if (phase != 2 || r == null || r != issued || r.generation != generation) return false;
            phase = 3; return true;
        }
        synchronized boolean restart() {
            if (phase != 3 || generation == -1L) return false;
            generation++; phase = 0; issued = null; return true;
        }
    }
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    public static void main(String[] args) throws InterruptedException {
        final int rounds = 128, contenders = 4;
        int races = 0, wins = 0, denials = 0;
        for (int round = 0; round < rounds; round++) {
            Gate a = new Gate(2, -2L), b = new Gate(2, -2L);
            Retirement stale = null;
            Work staleWork = null;
            for (int incarnation = 0; incarnation < 2; incarnation++) {
                Work first = a.admit(), second = a.admit(), foreignWork = b.admit();
                check(first != null && second != null && foreignWork != null && a.admit() == null);
                check(!a.returned(foreignWork) && b.returned(foreignWork));
                check(!a.returned(staleWork) && a.seal() && a.admit() == null);
                check(a.issue() == null && !a.restart());
                check(a.returned(first) && !a.returned(first) && a.issue() == null);
                check(a.returned(second));
                Retirement r = a.issue();
                check(r != null && a.issue() == null && !a.restart());
                check(!a.publish(stale) && !a.publish(new Retirement(r.generation)));
                check(b.seal()); Retirement foreign = b.issue();
                check(foreign != null && !a.publish(foreign) && b.publish(foreign));
                java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
                boolean[] won = new boolean[contenders]; Thread[] threads = new Thread[contenders];
                for (int i = 0; i < contenders; i++) {
                    final int j = i;
                    threads[i] = new Thread(() -> {
                        try { start.await(); won[j] = a.publish(r); }
                        catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
                    });
                    threads[i].setDaemon(true); threads[i].start();
                }
                start.countDown();
                for (Thread t : threads) { t.join(5000); check(!t.isAlive()); }
                int count = 0; for (boolean w : won) if (w) count++;
                check(count == 1 && !a.publish(r)); races++; wins += count; denials += contenders-count;
                stale = r; staleWork = second;
                check(a.restart() == (incarnation == 0) && b.restart() == (incarnation == 0));
            }
        }
        System.out.printf("FENCED_RETIREMENT_PASS races=%d attempts=%d wins=%d denials=%d%n",
            races, races*contenders, wins, denials);
    }
}
