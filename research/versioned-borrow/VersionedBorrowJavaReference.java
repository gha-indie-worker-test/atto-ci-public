import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.LongAdder;

/** Research-only Java VarHandle snapshot/replay host reference; not an AttoLang guest runtime. */
public final class VersionedBorrowJavaReference {
    private static final int READER_COUNT = 8;
    private static final int MAX_LOG = 8;
    private static final long MAX_GENERATION = Long.MAX_VALUE - 1;
    private static final VarHandle LONG_ARRAY = MethodHandles.arrayElementVarHandle(long[].class);

    enum Kind { ADD, SET }
    record Op(int field, Kind kind, long value) {}
    record State(long a, long b) {}
    enum Result { OK, BUSY, INVALID, EXHAUSTED }

    static final class Guard implements AutoCloseable {
        private final Replay owner;
        private final int readerId;
        private final long generation;
        private final AtomicBoolean closed = new AtomicBoolean(false);

        private Guard(Replay owner, int readerId, long generation) {
            this.owner = owner;
            this.readerId = readerId;
            this.generation = generation;
        }

        State snapshot() {
            if (closed.get()) throw new IllegalStateException("reader guard is closed");
            return owner.slots[(int) (generation & 1L)];
        }

        long generation() { return generation; }

        @Override public void close() {
            if (closed.compareAndSet(false, true)) {
                LONG_ARRAY.setVolatile(owner.readerTokens, readerId, 0L);
            }
        }
    }

    static final class Replay {
        private final long[] generation = new long[] { 0L };
        private final long[] readerTokens = new long[READER_COUNT];
        private final AtomicBoolean writer = new AtomicBoolean(false);
        private final State[] slots = new State[] { new State(0, 0), new State(0, 0) };
        private List<Op> pending = null;

        Optional<Guard> tryRead(int readerId) {
            if (readerId < 0 || readerId >= READER_COUNT) return Optional.empty();
            long g = (long) LONG_ARRAY.getVolatile(generation, 0);
            long token = g + 1;
            if (!(boolean) LONG_ARRAY.compareAndSet(readerTokens, readerId, 0L, token)) return Optional.empty();
            if ((long) LONG_ARRAY.getVolatile(generation, 0) != g) {
                LONG_ARRAY.setVolatile(readerTokens, readerId, 0L);
                return Optional.empty();
            }
            return Optional.of(new Guard(this, readerId, g));
        }

        Result tryPublish(List<Op> sourceBatch) {
            final List<Op> batch;
            try { batch = List.copyOf(sourceBatch); }
            catch (RuntimeException invalidInput) { return Result.INVALID; }
            if (batch.isEmpty() || batch.size() > MAX_LOG || !validOps(batch)) return Result.INVALID;
            if (!writer.compareAndSet(false, true)) return Result.BUSY;
            try {
                long g = (long) LONG_ARRAY.getVolatile(generation, 0);
                if (g >= MAX_GENERATION) return Result.EXHAUSTED;
                int target = (int) ((g + 1) & 1L);
                for (int i = 0; i < READER_COUNT; i++) {
                    long token = (long) LONG_ARRAY.getVolatile(readerTokens, i);
                    if (token != 0 && (((token - 1) & 1L) == target)) return Result.BUSY;
                }
                if (pending != null) {
                    State replayed = apply(slots[target], pending);
                    if (replayed == null || !replayed.equals(slots[(int) (g & 1L)])) return Result.INVALID;
                    slots[target] = replayed;
                    pending = null;
                }
                State candidate = apply(slots[target], batch);
                if (candidate == null) return Result.INVALID;
                slots[target] = candidate;
                pending = batch;
                LONG_ARRAY.setVolatile(generation, 0, g + 1);
                return Result.OK;
            } finally { writer.set(false); }
        }

        private static boolean validOps(List<Op> ops) {
            for (Op op : ops) {
                if (op == null || op.field() < 0 || op.field() > 1 || op.kind() == null) return false;
            }
            return true;
        }

        private static State apply(State initial, List<Op> ops) {
            long a = initial.a(), b = initial.b();
            try {
                for (Op op : ops) {
                    if (op.field() == 0) a = op.kind() == Kind.SET ? op.value() : Math.addExact(a, op.value());
                    else if (op.field() == 1) b = op.kind() == Kind.SET ? op.value() : Math.addExact(b, op.value());
                    else return null;
                }
                return new State(a, b);
            } catch (ArithmeticException overflow) { return null; }
        }
    }

    private static List<Op> add(long a, long b) {
        return List.of(new Op(0, Kind.ADD, a), new Op(1, Kind.ADD, b));
    }

    private static void deterministic() {
        Replay r = new Replay();
        if (r.tryPublish(List.of()) != Result.INVALID) throw new AssertionError("empty log accepted");
        List<Op> tooLong = new ArrayList<>();
        for (int i = 0; i < MAX_LOG + 1; i++) tooLong.add(new Op(0, Kind.ADD, 1));
        if (r.tryPublish(tooLong) != Result.INVALID) throw new AssertionError("oversized log accepted");
        if (r.tryPublish(List.of(new Op(2, Kind.ADD, 1))) != Result.INVALID) throw new AssertionError("bad field accepted");

        Guard old = r.tryRead(0).orElseThrow();
        if (r.tryRead(0).isPresent()) throw new AssertionError("duplicate reader id admitted");
        if (r.tryPublish(add(2, 3)) != Result.OK) throw new AssertionError("initial publish failed");
        Guard current = r.tryRead(1).orElseThrow();
        if (!old.snapshot().equals(new State(0, 0)) || !current.snapshot().equals(new State(2, 3))) throw new AssertionError("snapshot mismatch");
        if (r.tryPublish(add(1, 1)) != Result.BUSY) throw new AssertionError("pinned slot reused");
        old.close();
        List<Op> ordered = List.of(new Op(0, Kind.SET, 10), new Op(0, Kind.ADD, 5));
        if (r.tryPublish(ordered) != Result.OK) throw new AssertionError("ordered publish failed");
        if (!current.snapshot().equals(new State(2, 3))) throw new AssertionError("old generation changed");
        current.close();
        Guard latest = r.tryRead(2).orElseThrow();
        if (!latest.snapshot().equals(new State(15, 3))) throw new AssertionError("set/add order lost");
        latest.close();
    }

    private static void randomizedDifferential() {
        Replay r = new Replay();
        State expected = new State(0, 0);
        long generation = 0, seed = 0x9abc7812L;
        int accepted = 0, rejected = 0;
        for (int n = 0; n < 20_000; n++) {
            seed ^= seed << 13; seed ^= seed >>> 7; seed ^= seed << 17;
            int size = 1 + (int) Long.remainderUnsigned(seed, MAX_LOG + 2);
            List<Op> ops = new ArrayList<>();
            for (int i = 0; i < Math.min(size, MAX_LOG); i++) {
                seed ^= seed << 13; seed ^= seed >>> 7; seed ^= seed << 17;
                int field = Long.remainderUnsigned(seed, 17) == 0 ? 9 : (int) (seed & 1);
                Kind kind = (seed & 8) != 0 ? Kind.SET : Kind.ADD;
                long value = Long.remainderUnsigned(seed, 31) == 0 ? Long.MAX_VALUE : Long.remainderUnsigned(seed, 50);
                ops.add(new Op(field, kind, value));
            }
            Guard before = r.tryRead(0).orElseThrow();
            if (!before.snapshot().equals(expected) || before.generation() != generation) throw new AssertionError("pre-state mismatch");
            State want = oracle(expected, ops);
            Result result = r.tryPublish(ops);
            if (!before.snapshot().equals(expected)) throw new AssertionError("old snapshot mutated");
            if (want != null) {
                if (result != Result.OK) throw new AssertionError("valid operation rejected: " + result);
                expected = want; generation++; accepted++;
            } else {
                if (result != Result.INVALID) throw new AssertionError("invalid operation accepted: " + result);
                rejected++;
            }
            before.close();
            Guard after = r.tryRead(1).orElseThrow();
            if (!after.snapshot().equals(expected) || after.generation() != generation) throw new AssertionError("post-state mismatch");
            after.close();
        }
        if (accepted == 0 || rejected == 0) throw new AssertionError("randomized corpus did not cover both outcomes");
        System.out.printf("JAVA_DIFFERENTIAL cases=%d accepted=%d rejected=%d%n", accepted + rejected, accepted, rejected);
    }

    private static State oracle(State base, List<Op> ops) {
        if (ops.isEmpty() || ops.size() > MAX_LOG) return null;
        for (int i = 0; i < ops.size(); i++) {
            Op op = ops.get(i);
            if (op == null || op.field() < 0 || op.field() > 1 || op.kind() == null) return null;
            for (int field = 0; field < 2; field++) {
                if (oracleField(field == 0 ? base.a() : base.b(), ops, field, i + 1) == null) return null;
            }
        }
        Long a = oracleField(base.a(), ops, 0, ops.size());
        Long b = oracleField(base.b(), ops, 1, ops.size());
        return a == null || b == null ? null : new State(a, b);
    }

    private static Long oracleField(long base, List<Op> ops, int field, int end) {
        int lastSet = -1;
        for (int i = 0; i < end; i++) if (ops.get(i).field() == field && ops.get(i).kind() == Kind.SET) lastSet = i;
        long value = lastSet >= 0 ? ops.get(lastSet).value() : base;
        for (int i = lastSet + 1; i < end; i++) if (ops.get(i).field() == field) {
            if (ops.get(i).kind() != Kind.ADD) return null;
            try { value = Math.addExact(value, ops.get(i).value()); }
            catch (ArithmeticException overflow) { return null; }
        }
        return value;
    }

    private static void multiWriterStress() throws InterruptedException {
        Replay r = new Replay();
        int writers = 4, each = 10_000;
        AtomicLong committed = new AtomicLong(), sumA = new AtomicLong(), sumB = new AtomicLong(), busy = new AtomicLong();
        AtomicBoolean start = new AtomicBoolean(false), done = new AtomicBoolean(false);
        LongAdder[] reads = new LongAdder[] { new LongAdder(), new LongAdder(), new LongAdder(), new LongAdder() };
        Thread[] writerThreads = new Thread[writers], readerThreads = new Thread[4];
        for (int id = 0; id < writers; id++) {
            final int writerId = id;
            writerThreads[id] = new Thread(() -> {
                long seed = 0xabcde123L + writerId * 0x10203L;
                while (!start.get()) Thread.yield();
                for (int n = 0; n < each;) {
                    seed ^= seed << 13; seed ^= seed >>> 7; seed ^= seed << 17;
                    long a = 1 + Long.remainderUnsigned(seed, 3);
                    seed ^= seed << 13; seed ^= seed >>> 7; seed ^= seed << 17;
                    long b = 1 + Long.remainderUnsigned(seed, 5);
                    Result result = r.tryPublish(add(a, b));
                    if (result == Result.OK) { n++; committed.incrementAndGet(); sumA.addAndGet(a); sumB.addAndGet(b); }
                    else if (result == Result.BUSY) { busy.incrementAndGet(); Thread.yield(); }
                    else throw new AssertionError("unexpected writer result " + result);
                }
            }, "writer-" + id);
        }
        for (int id = 0; id < readerThreads.length; id++) {
            final int readerId = id;
            readerThreads[id] = new Thread(() -> {
                while (!start.get()) Thread.yield();
                do {
                    Optional<Guard> optional = r.tryRead(readerId);
                    if (optional.isPresent()) {
                        try {
                            State state = optional.get().snapshot();
                            if (state.a() < 0 || state.b() < 0) throw new AssertionError("negative state");
                            reads[readerId].increment();
                        } finally { optional.get().close(); }
                    }
                } while (!done.get());
            }, "reader-" + id);
        }
        for (Thread t : writerThreads) t.start();
        for (Thread t : readerThreads) t.start();
        start.set(true);
        for (Thread t : writerThreads) t.join();
        done.set(true);
        for (Thread t : readerThreads) t.join();
        Guard finalGuard = r.tryRead(0).orElseThrow();
        State finalState = finalGuard.snapshot();
        if (committed.get() != (long) writers * each || finalGuard.generation() != committed.get()) throw new AssertionError("publication count mismatch");
        if (finalState.a() != sumA.get() || finalState.b() != sumB.get()) throw new AssertionError("final state mismatch");
        long totalReads = 0;
        for (LongAdder count : reads) { if (count.sum() == 0) throw new AssertionError("reader starvation in test run"); totalReads += count.sum(); }
        finalGuard.close();
        System.out.printf("JAVA_MULTIWRITER publications=%d reads=%d busy=%d final=(%d,%d)%n", committed.get(), totalReads, busy.get(), finalState.a(), finalState.b());
    }

    public static void main(String[] args) throws Exception {
        deterministic();
        randomizedDifferential();
        multiWriterStress();
        System.out.println("JAVA_VARHANDLE_REFERENCE_PASS");
    }
}
