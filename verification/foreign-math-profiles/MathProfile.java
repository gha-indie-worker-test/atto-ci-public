public class MathProfile {
    public static void main(String[] args) {
        long[] v = {Long.MIN_VALUE, Long.MIN_VALUE+1, -65536, -42, -1, 0, 1, 42, 65536, Long.MAX_VALUE-1, Long.MAX_VALUE};
        int cases=0, failures=0;
        for(long a:v) for(long b:v) for(long c:v) {
            long result=Math.max(Math.min(b,c), Math.abs(a));
            long prior=12345;
            boolean ok=true;
            long checked=prior;
            try { checked=Math.max(Math.min(b,c), Math.absExact(a)); }
            catch (ArithmeticException e) {ok=false;}
            System.out.printf("%d,%d,%d,%d,%s,%d%n",a,b,c,result,ok,checked);
            cases++; if(!ok) failures++;
        }
        System.err.printf("cases=%d checked_failures=%d%n",cases,failures);
    }
}
