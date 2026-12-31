// Independent BigInteger inventory oracle for the public reference corpus.
// No production compiler, actor runtime or VM implementation claim.
import java.math.BigInteger;
import java.io.BufferedWriter;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;

public final class InventoryAggregateOracle {
    static final BigInteger ZERO=BigInteger.ZERO, ONE=BigInteger.ONE;
    static final BigInteger MAX=ONE.shiftLeft(64).subtract(ONE);
    static final BigInteger HALF=MAX.shiftRight(1);
    static final BigInteger[] VALUES={ZERO,ONE,BigInteger.TWO,BigInteger.valueOf(3),BigInteger.valueOf(7),HALF,HALF.add(ONE),MAX.subtract(ONE),MAX};
    static long seed=0x3c6ef372fe94f82bL;
    static long next(){seed^=seed<<13;seed^=seed>>>7;seed^=seed<<17;return seed;}
    static int draw(int n){return (int)Long.remainderUnsigned(next(),n);}
    record Slot(BigInteger cost,BigInteger gen,int owner){}
    static final Slot BLANK=new Slot(ZERO,ZERO,0);
    static void require(boolean condition,String message){if(!condition)throw new IllegalStateException(message);}
    static BigInteger sum(BigInteger base,Slot[] slots){
        BigInteger s=base;
        for(Slot x:slots){require(x.cost.signum()>=0 && x.gen.signum()>=0 && x.gen.compareTo(MAX)<=0,"invalid slot");require((x.cost.signum()==0)==(x.owner==0),"owner/cost mismatch");s=s.add(x.cost);}
        return s;
    }
    public static void main(String[] args){
        boolean trace=args.length==1&&args[0].equals("--trace");require(args.length==0||trace,"unsupported argument");
        PrintWriter out=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out,StandardCharsets.UTF_8)));
        long histories=0,calls=0,accepted=0,denied=0;
        for(int n=0;n<=16;n++)for(BigInteger cap:VALUES)for(BigInteger base:VALUES){
            if(base.compareTo(cap)>0)continue;
            Slot[] slots=new Slot[n];for(int i=0;i<n;i++)slots[i]=new Slot(ZERO,i%3==0?MAX.subtract(ONE):ZERO,0);
            histories++;
            for(int k=0;k<256;k++){
                int idx=draw(n+1);Slot old=idx<n?slots[idx]:BLANK;
                boolean reserve=draw(2)!=0;BigInteger gen=draw(4)!=0?old.gen:old.gen.subtract(ONE).and(MAX);
                int owner=draw(4)!=0&&old.owner!=0?old.owner:draw(3);
                BigInteger amount=VALUES[draw(VALUES.length)];boolean ok=false;
                if(idx<n && owner!=0 && old.gen.equals(gen)){
                    Slot candidate=null;
                    if(reserve && old.cost.signum()==0 && amount.signum()>0 && old.gen.compareTo(MAX)<0)candidate=new Slot(amount,old.gen.add(ONE),owner);
                    else if(!reserve && old.cost.signum()>0 && old.owner==owner)candidate=new Slot(ZERO,old.gen,0);
                    if(candidate!=null){slots[idx]=candidate;if(sum(base,slots).compareTo(cap)<=0)ok=true;else slots[idx]=old;}
                }
                BigInteger used=sum(base,slots);require(used.compareTo(cap)<=0,"capacity exceeded");
                calls++;if(ok)accepted++;else denied++;
                if(trace){Slot after=idx<n?slots[idx]:BLANK;out.println(histories+" "+k+" "+(reserve?1:0)+" "+idx+" "+gen+" "+owner+" "+amount+" "+(ok?1:0)+" "+used+" "+after.cost+" "+after.gen+" "+after.owner);}
            }
        }
        require(histories==765&&calls==195840&&accepted==12813&&denied==183027,"corpus mismatch");
        out.println("INVENTORY_AGGREGATE_PASS histories="+histories+" operations="+calls+" accepted="+accepted+" denied="+denied+" oracle=BigInteger");
        out.flush();require(!out.checkError(),"trace write failed");
    }
}
