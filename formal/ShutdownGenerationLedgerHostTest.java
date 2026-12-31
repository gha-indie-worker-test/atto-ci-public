import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

public final class ShutdownGenerationLedgerHostTest {
    record State(int g, int a, int b, boolean seen) {}
    record Op(int kind, int g, int slot, int value) {}
    record Result(State next, String reply) {}
    record Event(long begin, long end, String reply) {}
    static final String NO = "rejected";
    static Result spec(State s, Op o) {
        if (o.g()!=s.g()) return new Result(s,NO);
        if (o.kind()==0 && (o.slot()==0?s.a():s.b())==-1)
            return new Result(new State(s.g(),o.slot()==0?o.value():s.a(),o.slot()==1?o.value():s.b(),s.seen()),"published");
        if (o.kind()==1 && !s.seen() && s.a()>=0 && s.b()>=0)
            return new Result(new State(s.g(),s.a(),s.b(),true),"observed:"+s.a()+","+s.b());
        if (o.kind()==2 && s.seen() && s.g()<2)
            return new Result(new State(s.g()+1,-1,-1,false),"restarted");
        return new Result(s,NO);
    }
    static final class Ledger {
        final AtomicReference<State> state;
        Ledger(State s) { state=new AtomicReference<>(s); }
        String apply(Op o) {
            for (;;) {
                State s=state.get();
                if (s.g()!=o.g()) return NO;
                State next;
                String reply;
                switch(o.kind()) {
                    case 0 -> {
                        if(o.slot()==0 && s.a()==-1) next=new State(s.g(),o.value(),s.b(),s.seen());
                        else if(o.slot()==1 && s.b()==-1) next=new State(s.g(),s.a(),o.value(),s.seen());
                        else return NO;
                        reply="published";
                    }
                    case 1 -> {
                        if(s.seen() || s.a()==-1 || s.b()==-1) return NO;
                        next=new State(s.g(),s.a(),s.b(),true);
                        reply="observed:"+s.a()+","+s.b();
                    }
                    case 2 -> {
                        if(!s.seen() || s.g()==2) return NO;
                        next=new State(s.g()+1,-1,-1,false);
                        reply="restarted";
                    }
                    default -> throw new AssertionError("unknown operation");
                }
                if(state.compareAndSet(s,next)) return reply;
            }
        }
    }
    static boolean serial(State init, State end, Op a, Op b, Event x, Event y) {
        if(y.end()<x.begin()) return false;
        Result p=spec(init,a),q=spec(p.next(),b);
        return x.reply().equals(p.reply()) && y.reply().equals(q.reply()) && end.equals(q.next());
    }
    static Event run(Ledger l, Op o, CyclicBarrier barrier, java.util.concurrent.atomic.AtomicLong clock) throws Exception {
        long begin=clock.incrementAndGet();
        barrier.await(5,TimeUnit.SECONDS);
        String result=l.apply(o);
        return new Event(begin,clock.incrementAndGet(),result);
    }
    public static void main(String[] args) throws Exception {
        int histories=0, controls=0;
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            for(int g=0;g<=2;g++) for(int a=-1;a<=2;a++) for(int b=-1;b<=2;b++) for(boolean seen:new boolean[]{false,true}) {
                if(seen&&(a<0||b<0)) continue;
                State init=new State(g,a,b,seen);
                Op[] ops={new Op(0,g,0,0),new Op(0,g,0,1),new Op(0,g,0,2),
                    new Op(0,g,1,0),new Op(0,g,1,1),new Op(0,g,1,2),
                    new Op(1,g,0,0),new Op(2,g,0,0),new Op(0,g-1,0,1),
                    new Op(0,g+1,1,2),new Op(1,g-1,0,0),new Op(2,g-1,0,0)};
                for(Op x:ops) for(Op y:ops) {
                    Ledger l=new Ledger(init);
                    CyclicBarrier gate=new CyclicBarrier(2);
                    var clock=new java.util.concurrent.atomic.AtomicLong();
                    Future<Event> f=pool.submit(()->run(l,x,gate,clock));
                    Future<Event> h=pool.submit(()->run(l,y,gate,clock));
                    Event e=f.get(5,TimeUnit.SECONDS),z=h.get(5,TimeUnit.SECONDS);
                    State end=l.state.get();
                    if(!serial(init,end,x,y,e,z)&&!serial(init,end,y,x,z,e))
                        throw new AssertionError("nonlinearizable "+init+" "+x+" "+y+" "+e+" "+z+" "+end);
                    // Impossible reply is a negative control for this actual history.
                    Event bad=new Event(e.begin(),e.end(),"impossible");
                    if(serial(init,end,x,y,bad,z)||serial(init,end,y,x,z,bad))
                        throw new AssertionError("oracle admitted impossible reply");
                    histories++;controls++;
                }
            }
        } finally { pool.shutdownNow(); if(!pool.awaitTermination(5,TimeUnit.SECONDS)) throw new AssertionError("workers stuck"); }
        if(histories!=10800||controls!=histories) throw new AssertionError("incomplete");
        System.out.println("HOST_LEDGER_PASS histories="+histories+" negativeControls="+controls+" workers=2");
    }
}
