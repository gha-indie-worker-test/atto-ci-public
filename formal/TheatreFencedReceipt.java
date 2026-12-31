import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/** Host-only Java reference. Not a compiled Atto guest. */
public final class TheatreFencedReceipt {
    private static final long MASK = (1L << 20) - 1;
    private static final long PHASE = 3L << 40, WRITING = 1L << 40, READY = 2L << 40;
    private static final long CLOSED = 1L << 42, ISSUED = 255L << 44, PINS = 255L << 52;
    private final AtomicLong state = new AtomicLong(1);
    private final long[] data = new long[8];
    private static void check(boolean b) { if (!b) throw new AssertionError("contract"); }
    private static long identity(long s) { return s & ((1L << 40) - 1); }
    public static final class Ticket {
        private final TheatreFencedReceipt owner;
        private final long id;
        private Ticket(TheatreFencedReceipt owner, long id) { this.owner = owner; this.id = id; }
    }
    public final class Pin implements AutoCloseable {
        private final Ticket ticket;
        private final int reader;
        private boolean live;
        private Pin(Ticket t, int i) { ticket=t; reader=i; }
        public synchronized long read(int i) { if (!live) throw new IllegalStateException("closed pin"); return data[i]; }
        @Override public synchronized void close() {
            if (!live) return;
            long b=1L << (52+reader);
            for (;;) {
                long s=state.get(); check(identity(s)==ticket.id && (s&PHASE)==READY && (s&b)!=0);
                if (state.compareAndSet(s,s&~b)) { live=false; return; }
            }
        }
    }
    public Ticket publish(long base) {
        Ticket ticket;
        for (;;) {
            long s=state.get(); if ((s&(PHASE|CLOSED))!=0 || ((s>>>20)&MASK)==MASK) return null;
            long next=(s+(1L<<20))|WRITING;
            Ticket candidate=new Ticket(this,identity(next)); // allocate before claiming writer debt
            if (state.compareAndSet(s,next)) { ticket=candidate; break; }
        }
        for (int i=0;i<data.length;i++) data[i]=base+i;
        // No allocation is needed after claiming writer debt.
        for (;;) {
            long s=state.get(); check(identity(s)==ticket.id && (s&PHASE)==WRITING);
            boolean closed=(s&CLOSED)!=0;
            if (state.compareAndSet(s,(s&~PHASE)|(closed?0:READY))) return closed?null:ticket;
        }
    }
    public Pin acquire(Ticket t,int reader) {
        if (t==null || t.owner!=this || reader<0 || reader>=8) return null;
        Pin pin=new Pin(t,reader); // allocate before claiming pin debt
        long issued=1L<<(44+reader), held=1L<<(52+reader);
        for (;;) {
            long s=state.get(); if (identity(s)!=t.id || (s&PHASE)!=READY || (s&(CLOSED|issued))!=0) return null;
            if (state.compareAndSet(s,s|issued|held)) { pin.live=true; return pin; }
        }
    }
    public void closeAdmission() { state.getAndUpdate(s->s|CLOSED); }
    public boolean retire() {
        for (;;) {
            long s=state.get(); if ((s&PHASE)!=READY || (s&PINS)!=0 || ((s&CLOSED)==0 && (s&ISSUED)!=ISSUED)) return false;
            if (state.compareAndSet(s,s&~(PHASE|ISSUED))) return true;
        }
    }
    public boolean rotate() {
        for (;;) {
            long s=state.get(); if ((s&CLOSED)==0 || (s&PHASE)!=0 || (s&MASK)==MASK) return false;
            if (state.compareAndSet(s,(s&MASK)+1)) return true;
        }
    }
    private static final class Expected extends RuntimeException { private static final long serialVersionUID=1L; }
    public static void main(String[] args) throws InterruptedException {
        final int rounds=1000; var l=new TheatreFencedReceipt(); var other=new TheatreFencedReceipt();
        Ticket previous=null; int stale=0, exceptions=0, transfers=0;
        for(int n=0;n<rounds;n++) {
            long base=16L*n; Ticket t=l.publish(base); check(t!=null);
            Ticket foreign=other.publish(base+100); check(foreign!=null && foreign.id==t.id);
            check(other.acquire(t,0)==null && l.acquire(foreign,0)==null);
            other.closeAdmission(); check(other.retire() && other.rotate());
            if(previous!=null) { check(l.acquire(previous,0)==null); stale++; }
            Pin[] pins=new Pin[8]; for(int i=0;i<8;i++){pins[i]=l.acquire(t,i);check(pins[i]!=null);check(l.acquire(t,i)==null);}
            var failure=new AtomicReference<Throwable>(); Pin handed=pins[0];
            Thread worker=new Thread(()->{try(Pin p=handed){check(p.read(0)==base);throw new Expected();}catch(Expected e){/* scoped cleanup */}catch(Throwable e){failure.set(e);}});
            worker.start(); worker.join(); check(failure.get()==null); transfers++; exceptions++;
            try{handed.read(0);throw new AssertionError("closed alias");}catch(IllegalStateException expected){/* fail closed */}
            handed.close(); for(int i=1;i<8;i++){check(pins[i].read(i)==base+i);pins[i].close();}
            check(l.retire()); Ticket next=l.publish(base+8); check(next!=null); check(l.acquire(t,0)==null); stale++;
            Pin held=l.acquire(next,0);check(held!=null);l.closeAdmission();check(l.acquire(next,1)==null);check(!l.retire()&&!l.rotate());check(held.read(0)==base+8);held.close();check(l.retire()&&l.rotate()); previous=next;
        }
        System.out.printf("rounds=%d pins=%d stale=%d foreign=%d transfers=%d exception_releases=%d rotations=%d%n",rounds,9*rounds,stale,2*rounds,transfers,exceptions,rounds);
    }
}
