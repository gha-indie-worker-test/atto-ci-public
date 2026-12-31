// Actual merged Java host ledger against a recomputing BigInteger model.
import dev.atto.runtime.memory.MultiPoolReservationLedgerV1;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.*;
public final class LedgerHistory {
    static final long[] V={0,1,2,Long.MAX_VALUE,Long.MIN_VALUE,-2,-1};
    static long seed=0x3c6ef372fe94f82bL;
    static long draw(long n){seed^=seed<<13;seed^=seed>>>7;seed^=seed<<17;return Long.remainderUnsigned(seed,n);}
    static BigInteger wide(long x){return new BigInteger(Long.toUnsignedString(x));}
    static String u(long x){return Long.toUnsignedString(x);}
    static void req(boolean b){if(!b)throw new AssertionError("history mismatch");}
    static final class Record{final long[] amount;final long token;boolean live=true;Record(long[] a,long t){amount=a;token=t;}}
    static long[] total(ArrayList<Record> model,long[] cap){
        BigInteger a=BigInteger.ZERO,b=BigInteger.ZERO;
        for(var r:model)if(r.live){a=a.add(wide(r.amount[0]));b=b.add(wide(r.amount[1]));}
        req(a.compareTo(wide(cap[0]))<=0&&b.compareTo(wide(cap[1]))<=0);return new long[]{a.longValue(),b.longValue()};
    }
    static long[] used(MultiPoolReservationLedgerV1 l){long[] out=new long[2];req(l.snapshot_into(out));return out;}
    static void races() throws Exception {
        ExecutorService pool=Executors.newFixedThreadPool(4);
        try{
            for(int round=0;round<64;round++){
                var l=new MultiPoolReservationLedgerV1(new long[]{2,2},3);
                var foreign=new MultiPoolReservationLedgerV1(new long[]{2,2},3);
                var gate=new CyclicBarrier(4);var futures=new ArrayList<Future<Long>>();
                for(int i=0;i<4;i++)futures.add(pool.submit(()->{gate.await();return l.reserve(new boolean[]{true,true},new long[]{1,1});}));
                var tokens=new ArrayList<Long>();
                for(var f:futures){long t=f.get(10,TimeUnit.SECONDS);if(t!=0){tokens.add(t);req(!foreign.acknowledge_reclaim(t));}}
                req(tokens.size()==2&&Arrays.equals(used(l),new long[]{2,2})&&Arrays.equals(used(foreign),new long[2]));
                for(long t:tokens){var g=new CyclicBarrier(2);var a=pool.submit(()->{g.await();return l.acknowledge_reclaim(t);});var b=pool.submit(()->{g.await();return l.acknowledge_reclaim(t);});req(a.get(10,TimeUnit.SECONDS)!=b.get(10,TimeUnit.SECONDS));}
                req(Arrays.equals(used(l),new long[2]));
            }
        }finally{pool.shutdownNow();}
    }
    public static void main(String[] args)throws Exception{
        int histories=0,calls=0,accepted=0,denied=0;
        for(long c0:V)for(long c1:V){
            long[] cap={c0,c1};var ledger=new MultiPoolReservationLedgerV1(cap,3);var model=new ArrayList<Record>();histories++;
            for(int k=0;k<512;k++){
                boolean book=draw(3)!=0,want=false,got=false;long mask=0,a0=0,a1=0,index=0;
                if(book){
                    mask=draw(4);a0=V[(int)draw(7)];a1=V[(int)draw(7)];
                    boolean[] sel={(mask&1)!=0,(mask&2)!=0};
                    long[] debit={sel[0]?a0:0,sel[1]?a1:0},used=total(model,cap);int live=0;for(var r:model)if(r.live)live++;
                    want=mask!=0&&live<3&&wide(used[0]).add(wide(debit[0])).compareTo(wide(c0))<=0&&wide(used[1]).add(wide(debit[1])).compareTo(wide(c1))<=0;
                    long t=ledger.reserve(sel,new long[]{a0,a1});got=t!=0;req(got==want);if(got)model.add(new Record(debit,t));
                }else{
                    int span=Math.min(8,model.size());index=span!=0?model.size()-1-draw(span):0;
                    if(!model.isEmpty()){var r=model.get((int)index);want=r.live;got=ledger.acknowledge_reclaim(r.token);req(got==want);if(got)r.live=false;}
                }
                long[] used=total(model,cap);req(Arrays.equals(used(ledger),used));calls++;if(got)accepted++;else denied++;
                System.out.println(histories+" "+k+" "+(book?1:0)+" "+mask+" "+u(a0)+" "+u(a1)+" "+index+" "+(got?1:0)+" "+u(used[0])+" "+u(used[1]));
            }
            for(var r:model)req(ledger.acknowledge_reclaim(r.token)==r.live);
            req(Arrays.equals(used(ledger),new long[2]));
        }
        races();req(accepted>0&&denied>0);
        System.err.println("LEDGER_HISTORY_PASS histories="+histories+" calls="+calls+" accepted="+accepted+" denied="+denied+" races=64");
    }
}
