// Native library reference only; no Atto compiler execution claim.
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
public final class Utf8AdmissionReference {
 static final java.nio.charset.CharsetDecoder DECODER=StandardCharsets.UTF_8.newDecoder()
  .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
 static int checked,accepted;
 static boolean valid(byte[] b){try{DECODER.decode(ByteBuffer.wrap(b));return true;}catch(CharacterCodingException e){return false;}}
 static void check(byte[] b,boolean want){if(valid(b)!=want)throw new AssertionError(Arrays.toString(b));checked++;if(want)accepted++;}
 public static void main(String[] args)throws Exception{
  for(int a=0;a<256;a++){
   check(new byte[]{(byte)a},a<128);
   for(int b=0;b<256;b++)check(new byte[]{(byte)a,(byte)b},(a<128&&b<128)||(a>=194&&a<=223&&b>=128&&b<=191));
  }
  int[][] bad={{0x80},{0xff},{0xc0,0xaf},{0xc2},{0xe0,0x80,0xaf},{0xed,0xa0,0x80},
   {0xf0,0x80,0x80,0xaf},{0xf4,0x90,0x80,0x80},{0xf5,0x80,0x80,0x80},{0xe2,0x82}};
  for(int[] seq:bad){byte[] b=new byte[seq.length];for(int i=0;i<seq.length;i++)b[i]=(byte)seq[i];check(b,false);}
  StringBuilder all=new StringBuilder();int scalars=0;
  for(int cp=0;cp<=0x10ffff;cp++){
   if(cp>=0xd800&&cp<=0xdfff)continue;
   all.appendCodePoint(cp);scalars++;
  }
  String text=all.toString();byte[] encoded=text.getBytes(StandardCharsets.UTF_8);
  String decoded=DECODER.decode(ByteBuffer.wrap(encoded)).toString();
  if(!decoded.equals(text)||!Arrays.equals(decoded.getBytes(StandardCharsets.UTF_8),encoded)||scalars!=1112064||checked!=65802||accepted!=18432)throw new AssertionError("reference mismatch");
  System.out.println("{\"subject\":\"native_library_reference\",\"engine\":\"jvm\",\"checked\":"+checked+",\"accepted\":"+accepted+",\"scalars\":"+scalars+",\"backend_execution\":\"NOT_EXECUTED\"}");
 }
}
