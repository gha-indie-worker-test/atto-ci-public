import java.math.BigInteger;
class MathParity {
 public static void main(String[] args) {
  long[] domain={Long.MIN_VALUE+1,-100,-42,-7,-1,0,1,7,19,42,100,Long.MAX_VALUE};
  int checks=0;
  for(long a:domain) for(long b:domain) {
   long expected=BigInteger.valueOf(a).abs().max(BigInteger.valueOf(b)).longValueExact();
   if(Math.max(Math.abs(a),b)!=expected)throw new AssertionError(a+","+b);
   checks++;
  }
  if(Math.max(Math.abs(-42),10)!=42 || Math.max(Math.abs(-7),19)!=19 || Math.max(Math.abs(0),-1)!=0)throw new AssertionError("fixtures");
  if(Math.abs(Long.MIN_VALUE)!=Long.MIN_VALUE)throw new AssertionError("overflow characterization");
  System.out.println("JAVA_HOST_REFERENCE_PASS pairs="+checks+" fixtures=3 min_value_overflow=wrap");
 }
}
