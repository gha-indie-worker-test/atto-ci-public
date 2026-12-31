import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

// Standalone host witness, not production ActorRuntime. One logical actor,
// two owners, generation 0..3; no distributed authority, storage or liveness.
public final class ActivationLinearizability {
    enum Phase { IDLE, RESERVED, RESTORED, LIVE, FENCED }
    enum Kind { RESERVE, RESTORE, PUBLISH, FENCE, RETIRE, ABORT, READ }
    record State(Phase phase, int generation, int owner) {}
    record Op(Kind kind, int generation, int owner) {}
    record Result(State next, String response) {}
    record Event(Op op, long start, long end, String response) {}
    static final Op READ = new Op(Kind.READ, 0, 0);

    // Independent sequential oracle expressed by source-phase cases.
    static Result spec(State s, Op op) {
        State next = s;
        boolean identity = s.owner() == op.owner() && s.generation() == op.generation();
        switch (s.phase()) {
            case IDLE -> {
                if (op.kind() == Kind.RESERVE && s.generation() < 3)
                    next = new State(Phase.RESERVED, s.generation() + 1, op.owner());
            }
            case RESERVED -> {
                if (identity && op.kind() == Kind.RESTORE)
                    next = new State(Phase.RESTORED, s.generation(), s.owner());
                if (identity && op.kind() == Kind.ABORT)
                    next = new State(Phase.IDLE, s.generation(), 0);
            }
            case RESTORED -> {
                if (identity && op.kind() == Kind.PUBLISH)
                    next = new State(Phase.LIVE, s.generation(), s.owner());
                if (identity && op.kind() == Kind.ABORT)
                    next = new State(Phase.IDLE, s.generation(), 0);
            }
            case LIVE -> {
                if (identity && op.kind() == Kind.FENCE)
                    next = new State(Phase.FENCED, s.generation(), s.owner());
            }
            case FENCED -> {
                if (identity && op.kind() == Kind.RETIRE)
                    next = new State(Phase.IDLE, s.generation(), 0);
            }
        }
        return new Result(next, op.kind() == Kind.READ ? s.toString() :
                next.equals(s) ? "DENY" : "OK:" + next);
    }

    // Independent operation-oriented implementation with a CAS linearization point.
    static final class Directory {
        final AtomicReference<State> value;
        final CyclicBarrier collision;
        final AtomicInteger failedCas = new AtomicInteger();
        Directory(State start) { this(start, null); }
        Directory(State start, CyclicBarrier collision) { value = new AtomicReference<>(start); this.collision = collision; }
        String apply(Op op) {
            boolean firstAttempt = true;
            for (;;) {
                State s = value.get();
                if (op.kind() == Kind.READ) return s.toString();
                State next;
                if (op.kind() == Kind.RESERVE) {
                    if (s.phase() != Phase.IDLE || s.generation() == 3) return "DENY";
                    next = new State(Phase.RESERVED, s.generation() + 1, op.owner());
                } else {
                    if (op.owner() != s.owner() || op.generation() != s.generation()) return "DENY";
                    Phase p = switch (op.kind()) {
                        case RESTORE -> s.phase() == Phase.RESERVED ? Phase.RESTORED : null;
                        case PUBLISH -> s.phase() == Phase.RESTORED ? Phase.LIVE : null;
                        case FENCE -> s.phase() == Phase.LIVE ? Phase.FENCED : null;
                        case RETIRE -> s.phase() == Phase.FENCED ? Phase.IDLE : null;
                        case ABORT -> s.phase() == Phase.RESERVED || s.phase() == Phase.RESTORED ? Phase.IDLE : null;
                        default -> throw new AssertionError(op);
                    };
                    if (p == null) return "DENY";
                    next = new State(p, s.generation(), p == Phase.IDLE ? 0 : s.owner());
                }
                if (firstAttempt && collision != null) {
                    try { collision.await(10, TimeUnit.SECONDS); }
                    catch (Exception e) { throw new AssertionError("forced collision failed", e); }
                }
                firstAttempt = false;
                if (value.compareAndSet(s, next)) return "OK:" + next;
                failedCas.incrementAndGet();
            }
        }
    }

    // Search every sequential order respecting actual invocation/response order.
    // Compare exact responses AND terminal abstract state.
    static boolean check(State s, State terminal, List<Event> history, int used) {
        if (used == (1 << history.size()) - 1) return s.equals(terminal);
        for (int i = 0; i < history.size(); i++) {
            if ((used & (1 << i)) != 0) continue;
            Event e = history.get(i);
            boolean blocked = false;
            for (int j = 0; j < history.size(); j++)
                if ((used & (1 << j)) == 0 && history.get(j).end() < e.start()) blocked = true;
            if (blocked) continue;
            Result r = spec(s, e.op());
            if (r.response().equals(e.response()) &&
                    check(r.next(), terminal, history, used | (1 << i))) return true;
        }
        return false;
    }

    static Event invoke(Directory d, AtomicLong clock, Op op) {
        long start = clock.incrementAndGet();
        String result = d.apply(op);
        return new Event(op, start, clock.incrementAndGet(), result);
    }

    static List<Event> worker(Directory d, AtomicLong clock, CountDownLatch gate, Op op) throws InterruptedException {
        gate.await();
        return List.of(invoke(d, clock, op), invoke(d, clock, READ));
    }

    static void require(boolean value, String detail) {
        if (!value) throw new AssertionError(detail);
    }

    public static void main(String[] args) throws Exception {
        List<State> states = new ArrayList<>();
        for (int g = 0; g <= 3; g++) {
            states.add(new State(Phase.IDLE, g, 0));
            if (g > 0) for (int owner = 1; owner <= 2; owner++)
                for (Phase phase : List.of(Phase.RESERVED, Phase.RESTORED, Phase.LIVE, Phase.FENCED))
                    states.add(new State(phase, g, owner));
        }
        List<Op> ops = new ArrayList<>();
        for (int owner = 1; owner <= 2; owner++) {
            ops.add(new Op(Kind.RESERVE, 0, owner));
            for (int g = 1; g <= 3; g++)
                for (Kind k : List.of(Kind.RESTORE, Kind.PUBLISH, Kind.FENCE, Kind.RETIRE, Kind.ABORT))
                    ops.add(new Op(k, g, owner));
        }
        ops.add(READ);
        int histories = 0, overlapping = 0, accepted = 0, denied = 0, controls = 0;
        int forcedCollisions = 0;
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            for (State start : states) for (Op a : ops) for (Op b : ops) {
                Directory d = new Directory(start);
                AtomicLong clock = new AtomicLong();
                CountDownLatch gate = new CountDownLatch(1);
                Future<List<Event>> left = pool.submit(() -> worker(d, clock, gate, a));
                Future<List<Event>> right = pool.submit(() -> worker(d, clock, gate, b));
                gate.countDown();
                List<Event> h = new ArrayList<>(left.get());
                h.addAll(right.get());
                State terminal = d.value.get();
                require(check(start, terminal, h, 0), "nonlinearizable " + start + " " + h);
                histories++;
                Event e = h.get(0), f = h.get(2);
                if (e.start() < f.end() && f.start() < e.end()) overlapping++;
                for (Event event : List.of(e, f)) {
                    if (event.response().startsWith("OK:")) accepted++;
                    if (event.response().equals("DENY")) denied++;
                }
                // Inject an impossible response on an actual operation.
                h.set(0, new Event(e.op(), e.start(), e.end(), "IMPOSSIBLE"));
                require(!check(start, terminal, h, 0), "oracle admitted impossible response");
                controls++;
            }
            // Both contenders read the very same IDLE snapshot before either CAS.
            // Exercise every non-exhausted initial generation; winner may vary.
            for (int g = 0; g < 3; g++) {
                State start = new State(Phase.IDLE, g, 0);
                Directory d = new Directory(start, new CyclicBarrier(2));
                AtomicLong clock = new AtomicLong();
                CountDownLatch gate = new CountDownLatch(1);
                Future<List<Event>> left = pool.submit(() -> worker(d, clock, gate, new Op(Kind.RESERVE,0,1)));
                Future<List<Event>> right = pool.submit(() -> worker(d, clock, gate, new Op(Kind.RESERVE,0,2)));
                gate.countDown();
                List<Event> h = new ArrayList<>(left.get(15, TimeUnit.SECONDS));
                h.addAll(right.get(15, TimeUnit.SECONDS));
                require(check(start, d.value.get(), h, 0), "forced collision not linearizable");
                require(d.failedCas.get() == 1, "forced collision must lose exactly one CAS");
                long grants = List.of(h.get(0),h.get(2)).stream().filter(e -> e.response().startsWith("OK:")).count();
                require(grants == 1 && d.value.get().generation() == g+1, "duplicate activation");
                forcedCollisions++;
            }
        } finally { pool.shutdownNow(); }
        // Deliberate semantic counterexamples, not merely malformed responses.
        State idle = new State(Phase.IDLE, 0, 0);
        State reserved1 = new State(Phase.RESERVED, 1, 1);
        State reserved2 = new State(Phase.RESERVED, 1, 2);
        List<Event> doubleGrant = List.of(
                new Event(new Op(Kind.RESERVE,0,1),1,3,"OK:"+reserved1),
                new Event(new Op(Kind.RESERVE,0,2),2,4,"OK:"+reserved2));
        require(!check(idle,reserved2,doubleGrant,0), "double authority accepted");
        State live = new State(Phase.LIVE,1,1);
        require(!check(reserved1,live,List.of(new Event(new Op(Kind.PUBLISH,1,1),1,2,"OK:"+live)),0),
                "publish before restore accepted");
        State restored = new State(Phase.RESTORED,1,1);
        require(!check(reserved1,restored,List.of(new Event(new Op(Kind.RESTORE,2,1),1,2,"OK:"+restored)),0),
                "stale generation accepted");
        require(!check(idle,reserved1,List.of(new Event(READ,1,2,idle.toString())),0),
                "unobserved state mutation accepted");
        require(histories == states.size()*ops.size()*ops.size() && overlapping>0 && accepted>0 && denied>0,
                "missing coverage");
        require(forcedCollisions == 3, "missing forced collision");
        System.out.printf("forced_collisions=%d%n", forcedCollisions);
        System.out.printf("states=%d operations=%d histories=%d overlapping=%d accepted=%d denied=%d response_controls=%d semantic_controls=4%n",
                states.size(),ops.size(),histories,overlapping,accepted,denied,controls);
    }
}
